// Retrieval-quality tests: BM25 lexical scoring + Reciprocal Rank Fusion.
// fuseRRF is pure; keywordSearch runs BM25 against the REAL corpus index files.
// No network/key (the semantic arm + reranker degrade to null without a Voyage
// key — these test the lexical arm and the fusion math). Run with `bun test`.

import { test, expect } from "bun:test";
import type { DataSource } from "./data.js";
import { FsDataSource } from "./data-fs.js";
import { keywordSearch, fuseRRF, semanticIndexDrift, executeGenericTool } from "./tools-generic.js";
import { MAX_QUERY_CHARS } from "./search.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);
/* eslint-disable @typescript-eslint/no-explicit-any */
const mk = (id: string, ref: Record<string, string> = {}) => ({ dataset_id: id, ref, title: id, snippet: "", score: 0 });

test("fuseRRF ranks a hit that's high in both lists first", () => {
  const [A, B, C] = [mk("a"), mk("b"), mk("c")];
  const out = fuseRRF([A, B, C], [A, B], 3);
  expect(out[0].dataset_id).toBe("a");
  expect(out.map((h) => h.dataset_id)).toContain("b");
});

test("fuseRRF: appearing in BOTH arms beats topping only one", () => {
  const [X, Y] = [mk("x"), mk("y")];
  // x: only in semantic (rank1) but also lexical (rank2) → fused score higher
  // y: lexical rank1 only. x = 1/61 + 1/62 > y = 1/61.
  const out = fuseRRF([X], [Y, X], 2);
  expect(out[0].dataset_id).toBe("x");
});

test("BM25 keywordSearch returns score-sorted hits for a corpus query", async () => {
  const hits = await keywordSearch({ query: "ministro ciencia tecnología" }, data);
  expect(hits.length).toBeGreaterThan(0);
  for (let i = 1; i < Math.min(hits.length, 12); i++) {
    expect(hits[i].score).toBeLessThanOrEqual(hits[i - 1].score);
  }
  expect(hits[0].score).toBeGreaterThan(0);
});

test("BM25 rewards a rarer, more specific query over a single common term", async () => {
  const broad = await keywordSearch({ query: "ministro" }, data);
  const specific = await keywordSearch({ query: "ministro educación" }, data);
  // both return results; the specific multi-term query's top hit scores higher
  // (an extra IDF-weighted matching term raises the BM25 sum).
  expect(broad.length).toBeGreaterThan(0);
  expect(specific.length).toBeGreaterThan(0);
  expect(specific[0].score).toBeGreaterThan(broad[0].score);
});

test("tokenizer folds accents: unaccented query matches the accented corpus", async () => {
  // Users routinely type Spanish without accents on EN keyboards; the corpus
  // is accented. Both spellings must land on the same top hit.
  const accented = await keywordSearch({ query: "ministro educación" }, data);
  const plain = await keywordSearch({ query: "ministro educacion" }, data);
  expect(plain.length).toBeGreaterThan(0);
  expect(plain[0].title).toBe(accented[0].title);
  expect(plain[0].score).toBeCloseTo(accented[0].score, 6);
});

test("PT accents fold instead of splitting the word", async () => {
  // Before the NFD fold, ç/í acted as token separators ("homicídios" → "homic",
  // "dios") and PT queries lexically matched nothing sensible. Folded, the PT
  // spelling converges on the ES corpus token "homicidios".
  const pt = await keywordSearch({ query: "homicídios" }, data);
  const es = await keywordSearch({ query: "homicidios" }, data);
  expect(pt.length).toBeGreaterThan(0);
  expect(pt[0].title).toBe(es[0].title);
});

test("financing hits carry per-instrument refs, not one shared constant", async () => {
  const hits = await keywordSearch({ query: "préstamo de inversión BID", datasets: ["financing"] }, data);
  expect(hits.length).toBeGreaterThan(1);
  const refs = new Set(hits.map((h) => JSON.stringify(h.ref)));
  expect(refs.size).toBe(hits.length); // distinct instruments stay distinct in RRF
  for (const h of hits) expect(h.ref.slug).toBeTruthy(); // and re-fetchable via get_dataset
});

test("cell-mode datasets (signals) are reachable by the lexical arm via the baked index", async () => {
  // Pick a real baked signal and query its own title: the keyword ranker must
  // surface it even though signals live in per-cell files it cannot enumerate.
  const baked = (await data.readJson<{ entries: Array<{ dataset_id: string; title: string; ref: Record<string, string> }> }>("search-index.json"))!;
  const signal = baked.entries.find((e) => e.dataset_id === "signals")!;
  const hits = await keywordSearch({ query: signal.title, datasets: ["signals"] }, data);
  expect(hits.length).toBeGreaterThan(0);
  expect(hits[0].dataset_id).toBe("signals");
  expect(hits[0].ref.parameter).toBe(signal.ref.parameter);
  expect(hits[0].ref.country).toBe(signal.ref.country);
  // the redundant baked `dataset` key must not leak into get_dataset args
  expect(hits[0].ref.dataset).toBeUndefined();
});

test("fuseRRF keeps same-dataset hits with different refs separate", () => {
  const A = mk("financing", { slug: "idb-loan" });
  const B = mk("financing", { slug: "caf-grant" });
  const out = fuseRRF([A, B], [B, A], 5);
  expect(out).toHaveLength(2);
  expect(new Set(out.map((h) => h.ref.slug)).size).toBe(2);
});

test("fuseRRF keeps distinct same-cell records (shared ref) separate", () => {
  // Cell-mode datasets (signals) address several distinct claims through ONE
  // get_dataset ref — the cell file. An address-only fusion key collapsed them
  // into a single pooled hit, silently dropping the other claims.
  const ref = { parameter: "educacion", country: "PER" };
  const A = { dataset_id: "signals", ref, title: "Deserción escolar subió 12%", snippet: "", score: 0 };
  const B = { dataset_id: "signals", ref, title: "Presupuesto educativo cayó 8%", snippet: "", score: 0 };
  const out = fuseRRF([A, B], [B, A], 5);
  expect(out).toHaveLength(2);
  expect(new Set(out.map((h) => h.title)).size).toBe(2);
});

test("fuseRRF fuses one record the two arms spell differently", () => {
  // The semantic arm returns the baked ref verbatim (redundant `dataset` key,
  // baked key order); the keyword fallback strips that key and may reorder.
  // Both spellings are ONE record: it must fuse into a single hit whose
  // both-arms score beats a competitor that tops only one arm.
  const title = "Deserción escolar subió 12%";
  const sem = { dataset_id: "signals", ref: { dataset: "signals", parameter: "educacion", country: "PER" }, title, snippet: "", score: 0 };
  const kw = { dataset_id: "signals", ref: { country: "PER", parameter: "educacion" }, title, snippet: "", score: 0 };
  const other = mk("cases", { slug: "x" });
  // sem/kw: 1/61 + 1/62 (rank 1 semantic, rank 2 keyword) > other: 1/61.
  const out = fuseRRF([sem], [other, kw], 5);
  expect(out).toHaveLength(2);
  expect(out[0].title).toBe(title);
});

test("fuseRRF fuses an index-mode record whose baked title drifted from the live one", () => {
  // Index-mode titles drift between the baked index and the live walk (the
  // bake trails the corpus; 1 350 of 1 407 both-arm records at audit time).
  // Their searchRef is per-record unique, so the ADDRESS is the identity and
  // the drifted spellings must fuse — not split into duplicate visible hits.
  const baked = { dataset_id: "personas", ref: { id: "p-1" }, title: "Adán A. López · Senado", snippet: "", score: 0 };
  const live = { dataset_id: "personas", ref: { id: "p-1" }, title: "Adán A. López Hernández — Senado de la República", snippet: "", score: 0 };
  const solo = mk("cases", { slug: "x" });
  const out = fuseRRF([baked, solo], [live], 5);
  expect(out).toHaveLength(2);
  expect(out[0].ref.id).toBe("p-1"); // both-arms boost fired despite the drift
  // Index-mode both-arm hits keep the LIVE (keyword-walk) spelling — the
  // lexical arm read the current index files, the semantic arm echoes the bake.
  expect(out[0].title).toBe("Adán A. López Hernández — Senado de la República");
});

test("fuseRRF keeps the live-walk [ex-cargo] marker on a both-arm personas hit", () => {
  // The live walk carries post-bake state (e.g. the personas "· [ex-cargo]"
  // marker on departed office-holders); first-writer-wins kept the stale baked
  // title and re-presented ex-office-holders as sitting on exactly the hits the
  // both-arms boost pushed to the top. Index-mode: keyword arm overwrites.
  const sem = { dataset_id: "personas", ref: { id: "p-1" }, title: "Ana Pérez — Ministerio de Energía", snippet: "", score: 0 };
  const live = { dataset_id: "personas", ref: { id: "p-1" }, title: "Ana Pérez — Ministerio de Energía · [ex-cargo]", snippet: "", score: 0 };
  const solo = mk("cases", { slug: "x" });
  const out = fuseRRF([sem, solo], [live], 5);
  expect(out).toHaveLength(2);
  expect(out[0].ref.id).toBe("p-1"); // both-arms boost
  expect(out[0].title).toContain("[ex-cargo]");
});

test("fuseRRF keeps the semantic arm's baked snippet for a cell-mode both-arm hit", () => {
  // Cell-mode records read the SAME bake in both arms (titles must already
  // agree to fuse), so the first (semantic) hit stays: its snippet is the
  // clean baked one, not the keyword arm's title+snippet re-concat.
  const title = "Deserción escolar subió 12%";
  const ref = { parameter: "educacion", country: "PER" };
  const sem = { dataset_id: "signals", ref, title, snippet: "clean baked snippet", score: 0 };
  const kw = { dataset_id: "signals", ref, title, snippet: `${title} — re-concat`, score: 0 };
  const out = fuseRRF([sem], [kw], 5);
  expect(out).toHaveLength(1);
  expect(out[0].snippet).toBe("clean baked snippet");
});

test("fuseRRF counts a within-list duplicate once, at its best rank", () => {
  // RRF sums rank contributions ACROSS arms. A record baked twice must not
  // outscore a record both arms agree on just by occupying two ranks of one
  // list: dup at ranks 1+2 of one arm (old score 1/61+1/62) must lose to
  // `both` at rank 3 there + rank 1 of the other arm (1/63+1/61).
  const dup = mk("cases", { slug: "dup" });
  const both = mk("cases", { slug: "both" });
  const out = fuseRRF([dup, dup, both], [both], 5);
  expect(out).toHaveLength(2);
  expect(out[0].ref.slug).toBe("both");
});

test("semanticIndexDrift reports baked-vs-live count gaps per dataset", async () => {
  // Synthetic corpus: the baked index knows 2 cases, the live index has 3.
  const files = new Map<string, unknown>([
    ["search-index.json", { entries: [{ dataset_id: "cases" }, { dataset_id: "cases" }] }],
    ["cases/_index.json", { cases: [{ name: "a", one_liner: "x" }, { name: "b", one_liner: "y" }, { name: "c", one_liner: "z" }] }],
  ]);
  const stub: DataSource = { readJson: async <T,>(p: string) => ((files.get(p) as T) ?? null) };
  const drift = await semanticIndexDrift(stub);
  expect(drift).toEqual([{ dataset_id: "cases", baked: 2, live: 3 }]);
});

test("semanticIndexDrift is empty when there is no baked index", async () => {
  const stub: DataSource = { readJson: async () => null };
  expect(await semanticIndexDrift(stub)).toEqual([]);
});

test("get_dataset rejects a state code outside the ADM1 charset (path-safety guard)", async () => {
  // `state` flows into a corpus file path; a model-chosen string reaching path
  // construction on a single `..`/leading-slash guard is the risk (reachable via
  // the public MCP endpoint too). A traversal-shaped code is refused up front.
  const bad = await executeGenericTool(
    "get_dataset",
    { dataset_id: "state-history", country: "BRA", state: "../../secret" },
    data,
    "es",
  );
  expect(bad.isError).toBe(true);
  expect(JSON.stringify(bad.result)).toContain("invalid state code");

  // A legitimate short ADM1 code still addresses the file (ARG-B.json exists in
  // the corpus) — the guard must not block real subnational lookups.
  const ok = await executeGenericTool(
    "get_dataset",
    { dataset_id: "state-history", country: "ARG", state: "B" },
    data,
    "es",
  );
  expect(JSON.stringify(ok.result)).not.toContain("invalid state code");
});

/* ── Voyage cost boundary (metered embeddings + rerank) ───────────────── */

/** Swap in a fetch that RECORDS every Voyage request and answers 500, so both
 *  metered arms are exercised (and then degrade to null) without a network call
 *  or a real key. Returns the recorded {url, body} list. */
function captureVoyage(): { calls: Array<{ url: string; body: any }>; restore: () => void } {
  const calls: Array<{ url: string; body: any }> = [];
  const realFetch = globalThis.fetch;
  const savedKey = process.env.VOYAGE_API_KEY;
  process.env.VOYAGE_API_KEY = "test-key";
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(typeof input === "string" ? input : input?.url ?? "");
    if (url.includes("voyageai.com")) {
      calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response("{}", { status: 500 }); // → arm returns null, caller degrades
    }
    return realFetch(input, init);
  }) as unknown as typeof fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = realFetch;
      if (savedKey === undefined) delete process.env.VOYAGE_API_KEY;
      else process.env.VOYAGE_API_KEY = savedKey;
    },
  };
}

test("search_corpus truncates the query before it reaches either metered Voyage endpoint", async () => {
  // The query is caller-chosen and otherwise bounded only by the 256 KB body
  // cap, so an un-truncated one is billed token-for-token against Futuros'
  // Voyage key — a free amplification lever on any caller's part.
  const cap = captureVoyage();
  try {
    const long = "ministro educación ".repeat(400); // ~7.6 KB of caller-chosen text
    expect(long.length).toBeGreaterThan(MAX_QUERY_CHARS * 4);
    await executeGenericTool("search_corpus", { query: long }, data, "es");
    const embed = cap.calls.find((c) => c.url.includes("/embeddings"));
    const rr = cap.calls.find((c) => c.url.includes("/rerank"));
    expect(embed).toBeDefined();
    expect(embed!.body.input[0].length).toBeLessThanOrEqual(MAX_QUERY_CHARS);
    expect(rr).toBeDefined();
    expect(rr!.body.query.length).toBeLessThanOrEqual(MAX_QUERY_CHARS);
    // The reranked pool stays bounded and corpus-derived — never the caller's
    // own text echoed back at volume.
    expect(rr!.body.documents.length).toBeLessThanOrEqual(24);
  } finally {
    cap.restore();
  }
});

test("keyword_only pins search_corpus to the free BM25 arm — zero Voyage calls, real hits", async () => {
  // This is the flag server/mcp/handler.ts forces for the public, unauthenticated
  // MCP endpoint. It must ELIMINATE the metered calls, not merely reduce them.
  const cap = captureVoyage();
  try {
    const out = await executeGenericTool(
      "search_corpus",
      { query: "ministro educación", keyword_only: true },
      data,
      "es",
    );
    expect(cap.calls).toHaveLength(0);
    const r = out.result as any;
    expect(r.mode).toBe("bm25");
    expect(r.hits.length).toBeGreaterThan(0); // still a useful tool, not a stub

    // Without the flag the same query DOES reach the metered endpoints — proof
    // the assertion above tests the pin and not an already-dead code path.
    await executeGenericTool("search_corpus", { query: "ministro educación" }, data, "es");
    expect(cap.calls.length).toBeGreaterThan(0);
  } finally {
    cap.restore();
  }
});
