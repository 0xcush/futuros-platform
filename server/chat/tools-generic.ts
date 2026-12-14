// Generic, catalog-driven tools. These give the agent access to EVERY dataset
// in the registry (server/chat/datasets.ts) without a hand-written tool per
// dataset — so a new dataset becomes queryable from one registry entry.
//
//   get_dataset(dataset_id, …keys/filters)  → compact cited records
//   search_corpus(query, …)                 → cross-dataset discovery
//
// Phase 1 ships search_corpus as a keyword/metadata ranker over the index-type
// datasets; phase 2 swaps in vector cosine behind the same signature (the model
// never sees the difference). Self-contained: imported by tools.ts (one
// direction) — only a type import from tools.ts, so no runtime import cycle.

import type Anthropic from "@anthropic-ai/sdk";
import type { DataSource } from "./data.js";
import { DATASETS, getDatasetSpec, type DatasetSpec, type ProjectResult } from "./datasets.js";
import type { ChatCitation, ChatLang } from "./types.js";
import type { ToolOutcome } from "./tools.js"; // type-only → erased, no cycle
import { fold } from "./fold.js";
import { MAX_QUERY_CHARS, rerank, semanticSearch } from "./search.js";
import { buildContextMaps, contextualize, entryIso, entryParam, type ContextMaps } from "./contextual.js";

const ISO_RE = /^[A-Z]{3}$/;
const SLUG_RE = /^[a-z0-9-]{2,60}$/;

function err(message: string): ToolOutcome {
  return { result: { error: message }, citations: [], isError: true };
}

/* ── tool schemas ─────────────────────────────────────────────────────── */

export const GENERIC_TOOLS: Anthropic.Tool[] = [
  {
    name: "search_corpus",
    description:
      "Search the ENTIRE Futuros corpus by meaning across personas, pilots, cases, signals, financing, regulation and more. Returns hits, each with its dataset_id and the keys to fetch full detail via get_dataset. Use this FIRST for discovery / fuzzy / cross-dataset / 'who or which' questions when you don't already know the dataset and key.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to look for, in natural language." },
        datasets: { type: "array", items: { type: "string" }, description: "Optional: restrict to these dataset ids." },
        country: { type: "string", description: "Optional ISO3 filter." },
        parameter: { type: "string", description: "Optional parameter-slug filter." },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_dataset",
    description:
      "Generic accessor for ANY dataset in the ## Datasets catalog. Pass dataset_id plus the keys/filters that dataset's catalog line names (e.g. country, parameter, slug, id, role, layer, outcome, status). Returns compact records with citation_ids. For param×country indicators prefer the get_parameter_data shortcut; use this for everything else (personas, cases, regulation, frontier, elections, financing, signals, …).",
    input_schema: {
      type: "object",
      properties: {
        dataset_id: { type: "string", description: "A dataset id from the ## Datasets catalog." },
        country: { type: "string", description: "ISO3 — addresses byCountry/cell datasets and filters index datasets." },
        countries: { type: "array", items: { type: "string" }, description: "Batch ISO3 list for cell/byCountry datasets." },
        parameter: { type: "string", description: "Parameter slug." },
        state: { type: "string", description: "ADM1 state/department slug (subnational)." },
        slug: { type: "string", description: "Record slug (pilot, case)." },
        id: { type: "string", description: "Record id (persona)." },
        role: { type: "string" },
        layer: { type: "integer" },
        status: { type: "string" },
        outcome: { type: "string" },
        type: { type: "string" },
        kind: { type: "string" },
        level: { type: "string" },
        sector: { type: "string" },
        capex_max_usd: { type: "integer", description: "Pilots: keep only designs whose capex is at or below this many USD." },
        capex_min_usd: { type: "integer", description: "Pilots: keep only designs whose capex is at or above this many USD." },
        readiness: { type: "string", description: "Pilots: build/close window — 12mo, 24mo or 36mo." },
        query: { type: "string", description: "Free-text filter, where the dataset's catalog line names it (e.g. regulation-instruments)." },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
      required: ["dataset_id"],
      additionalProperties: false,
    },
  },
];

/* ── shared citation resolution ───────────────────────────────────────── */

/** Resolve bare citation_ids against the global registry (citations.json).
 *  Case-insensitive — mirrors pilot-citations.resolveGlobal so a model-upcased
 *  ISO tail still gets a chip record instead of a dangling CiteRef. */
async function resolveGlobal(data: DataSource, ids: string[]): Promise<ChatCitation[]> {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return [];
  const all = await data.readJson<ChatCitation[]>("citations.json");
  if (!all) return [];
  const byId = new Map(all.map((c) => [c.id.toLowerCase(), c]));
  const out: ChatCitation[] = [];
  const seen = new Set<string>();
  for (const id of wanted) {
    const hit = byId.get(id.toLowerCase());
    if (!hit) continue;
    const key = hit.id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
  }
  return out;
}

/** Merge inline citations + globally-resolved citationIds across projections.
 *  citationFallbacks are appended LAST, so they only land for ids nothing else
 *  resolved — a projected citation_id always gets a chip, real records win. */
async function collectCitations(data: DataSource, results: ProjectResult[]): Promise<ChatCitation[]> {
  const inline: ChatCitation[] = [];
  const ids: string[] = [];
  const fallbacks: ChatCitation[] = [];
  for (const r of results) {
    if (r.citations) inline.push(...r.citations);
    if (r.citationIds) ids.push(...r.citationIds);
    if (r.citationFallbacks) fallbacks.push(...r.citationFallbacks);
  }
  const resolved = await resolveGlobal(data, ids);
  const seen = new Set<string>();
  const out: ChatCitation[] = [];
  for (const c of [...inline, ...resolved, ...fallbacks]) {
    if (c && c.id && !seen.has(c.id)) {
      seen.add(c.id);
      out.push(c);
    }
  }
  return out;
}

/* ── get_dataset ──────────────────────────────────────────────────────── */

async function runGetDataset(args: Record<string, unknown>, data: DataSource, lang: ChatLang): Promise<ToolOutcome> {
  const id = String(args.dataset_id ?? "");
  const spec = getDatasetSpec(id);
  if (!spec) return err(`unknown dataset_id "${id}". Valid ids: ${DATASETS.map((d) => d.id).join(", ")}`);

  const a = spec.addressing;
  const limit = Math.min(Math.max(Number(args.limit) || 12, 1), 50);

  // ── file-addressed: cell / byCountry / bySlug (single or batch) ──
  if (a.mode === "cell" || a.mode === "byCountry" || a.mode === "bySlug") {
    // `keys` = the resolved key record for this read, passed through to
    // spec.project so a shared file can slice per-key (e.g. markets-screener).
    const paths: { path: string; label: string; keys: Record<string, string> }[] = [];

    if (a.mode === "cell") {
      const base: Record<string, string> = {};
      for (const k of a.keys) {
        if (k === "country") continue; // varied below
        const v = String(args[k] ?? "");
        if (k === "parameter" && !SLUG_RE.test(v)) return err(`invalid parameter slug: "${v}"`);
        // `state` flows into a corpus file path (state-history/<ISO>-<STATE>.json),
        // so it needs the same charset guard as the other addressing keys, not a
        // bare non-empty check — ADM1 codes are short alphanumerics (BRA-SP, ARG-B).
        // Reachable via the public MCP endpoint too, so a model-chosen string must
        // never reach path construction on a single `..`/leading-slash guard.
        if (k === "state" && !/^[A-Za-z0-9-]{1,12}$/.test(v)) return err(`invalid state code: "${v}"`);
        base[k] = v;
      }
      const countries = batchCountries(args);
      if (a.keys.includes("country") && !countries.length) return err(`dataset ${id} requires country (ISO3)`);
      const isos = countries.length ? countries : [""];
      for (const iso of isos) {
        if (iso && !ISO_RE.test(iso)) return err(`invalid ISO3: "${iso}"`);
        const k = { ...base, country: iso };
        paths.push({ path: a.path(k), label: iso || id, keys: k });
      }
    } else if (a.mode === "byCountry") {
      const countries = batchCountries(args);
      if (!countries.length) return err(`dataset ${id} requires country (ISO3)`);
      for (const iso of countries) {
        if (!ISO_RE.test(iso)) return err(`invalid ISO3: "${iso}"`);
        // Non-addressing scalar args (e.g. `parameter` on regulation-provisions,
        // which is a per-country FILE but slices per pillar) travel alongside the
        // resolved key, so a projection can narrow what it returns. The resolved
        // addressing key always wins over a same-named filter arg.
        paths.push({ path: a.path(iso), label: iso, keys: { ...scalarArgs(args), country: iso } });
      }
    } else {
      const v = String(args[a.key] ?? "");
      if (!v || !SLUG_RE.test(v)) return err(`dataset ${id} requires ${a.key} (got "${v}")`);
      paths.push({ path: a.path(v), label: v, keys: { ...scalarArgs(args), [a.key]: v } });
    }

    const projections: ProjectResult[] = [];
    const rows: unknown[] = [];
    const missing: string[] = [];
    for (const { path, label, keys } of paths) {
      const raw = await data.readJson<unknown>(path);
      if (raw == null) {
        missing.push(label);
        continue;
      }
      const pr = spec.project(raw, lang, keys);
      if (pr.data == null) {
        missing.push(label);
        continue;
      }
      projections.push(pr);
      rows.push(pr.data);
    }
    if (!rows.length) return err(`no ${id} data for ${missing.join(", ") || "the given keys"}`);
    const citations = await collectCitations(data, projections);
    const result = rows.length === 1 ? { dataset: id, record: rows[0] } : { dataset: id, count: rows.length, records: rows, ...(missing.length ? { missing } : {}) };
    return { result, citations };
  }

  // ── index: load array, filter, slice, project ──
  const file = await data.readJson<unknown>(a.indexPath);
  if (file == null) return err(`index unavailable for dataset ${id}`);
  const array: Record<string, unknown>[] = a.arrayKey
    ? ((file as Record<string, unknown>)[a.arrayKey] as Record<string, unknown>[]) ?? []
    : (file as Record<string, unknown>[]);
  if (!Array.isArray(array)) return err(`malformed index for dataset ${id}`);

  const matched = spec.match ? array.filter((e) => spec.match!(e, args)) : array;
  const slice = matched.slice(0, limit);
  // index mode: pass the flat scalar args (stringified) as the keys record
  const flatArgs = Object.fromEntries(
    Object.entries(args).filter(([, v]) => v != null && typeof v !== "object").map(([k, v]) => [k, String(v)]),
  );
  const projections = slice.map((e) => spec.project(e, lang, flatArgs));
  const citations = await collectCitations(data, projections);
  return {
    result: { dataset: id, total_matches: matched.length, returned: slice.length, records: projections.map((p) => p.data) },
    citations,
  };
}

/** The flat scalar args, stringified — everything a projection might slice on
 *  that is not part of the file address. `dataset_id`/`countries`/`limit` are
 *  dispatch plumbing, not record keys, so they are excluded. */
function scalarArgs(args: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(args)) {
    if (k === "dataset_id" || k === "countries" || k === "limit") continue;
    if (v == null || typeof v === "object") continue;
    out[k] = String(v);
  }
  return out;
}

function batchCountries(args: Record<string, unknown>): string[] {
  if (Array.isArray(args.countries) && args.countries.length) return args.countries.map((c) => String(c).toUpperCase()).slice(0, 8);
  if (args.country) return [String(args.country).toUpperCase()];
  return [];
}

/* ── search_corpus ────────────────────────────────────────────────────── */

// Function words only, in accent-FOLDED form (the tokenizer folds before the
// stop check). Covers ES + EN + PT — the corpus is ES-first but PT is a shipped
// UI language, so "dos/das/uma/nao/pelo/pela" must not pollute PT queries.
const STOP = new Set(
  "de la el los las en y a un una the of for in on to is are que con del al por para dos das uma nao com pelo pela como".split(" "),
);
/** Lowercase + NFD accent fold. Queries typed without accents ("educacion"),
 *  the accented corpus ("educación") and PT cognates ("educação") converge on
 *  one token — same normalization as the resolve_metric tokenizer
 *  (tools-semantic.ts). Without the fold, ç/ã acted as token SEPARATORS and
 *  mangled PT words ("educação" → "educa"). */
function tokens(s: string): string[] {
  return fold(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

/** Lexical ranker over the index-type searchable datasets — proper Okapi BM25
 *  (IDF-weighted, TF-saturated, length-normalized) rather than a flat +1-per-
 *  token count. Rare query terms (a country, an acronym, a person's name)
 *  dominate; common ones are down-weighted by IDF; long records don't win on
 *  length alone. An exact full-query phrase match gets a multiplicative boost.
 *  This is the lexical arm fused with the semantic arm by RRF below. */
export async function keywordSearch(
  args: Record<string, unknown>,
  data: DataSource,
): Promise<Array<{ dataset_id: string; ref: Record<string, string>; title: string; snippet: string; score: number }>> {
  const query = String(args.query ?? "");
  const qtok = tokens(query);
  if (!qtok.length) return [];
  const qset = new Set(qtok);
  const qFold = fold(query);
  const only = Array.isArray(args.datasets) ? new Set(args.datasets.map(String)) : null;
  const filter = { country: args.country, parameter: args.parameter };
  const specs = DATASETS.filter((d) => d.searchable && d.searchText && d.addressing.mode === "index" && (!only || only.has(d.id)));

  // Contextual BM25 (Anthropic's Contextual Retrieval, lexical arm): the semantic
  // index already embeds each record with a "Familia · País · Pilar" prefix so a
  // query naming a country/topic recalls a record whose raw text omits it. Mirror
  // that on the BM25 side by tokenizing the SAME contextualized text — otherwise
  // the lexical arm is blind to context the semantic arm sees. Display snippet and
  // the exact-phrase boost stay on the RAW text (no user-visible change).
  const [geoRows, paramRows] = await Promise.all([
    data.readJson<Record<string, unknown>[]>("geographies.json"),
    data.readJson<Record<string, unknown>[]>("parameters.json"),
  ]);
  const ctxMaps: ContextMaps = buildContextMaps(
    geoRows ?? [],
    paramRows ?? [],
    Object.fromEntries(DATASETS.map((d) => [d.id, String((d as { title_es?: string }).title_es ?? d.id)])),
  );

  // Pass 1: tokenize every record once; gather candidate docs (≥1 query term),
  // document frequency per query term, total doc count N and avg length.
  type Doc = { meta: Hit; tf: Map<string, number>; len: number; phrase: boolean };
  const docs: Doc[] = [];
  const df = new Map<string, number>();
  let totalDocs = 0, sumLen = 0;

  // One code path for both corpora below: tokenize the contextualized text
  // ("Familia · País · Pilar" prefix, mirroring the semantic bake) so a query
  // naming the country/pillar recalls records whose body omits it; snippet and
  // the exact-phrase boost stay on the raw text. Phrase matching is accent-
  // folded like the tokens, so "educacion" still phrase-matches "educación".
  const pushDoc = (rawText: string, ctx: { dataset_id: string; country?: string; parameter?: string }, ref: Record<string, string>, title: string) => {
    const text = contextualize(rawText, ctx, ctxMaps);
    const toks = tokens(text);
    if (!toks.length) return;
    totalDocs++; sumLen += toks.length;
    const tf = new Map<string, number>();
    for (const t of toks) if (qset.has(t)) tf.set(t, (tf.get(t) ?? 0) + 1);
    if (!tf.size) return; // counts toward N/avgdl, but not a candidate
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    docs.push({
      meta: { dataset_id: ctx.dataset_id, ref, title, snippet: rawText.slice(0, 160), score: 0 },
      tf,
      len: toks.length,
      phrase: fold(rawText).includes(qFold), // phrase boost = real content match
    });
  };

  for (const spec of specs) {
    const a = spec.addressing;
    if (a.mode !== "index") continue;
    const file = await data.readJson<unknown>(a.indexPath);
    if (file == null) continue;
    const array: Record<string, unknown>[] = a.arrayKey ? ((file as Record<string, unknown>)[a.arrayKey] as Record<string, unknown>[]) ?? [] : (file as Record<string, unknown>[]);
    if (!Array.isArray(array)) continue;
    const pool = spec.match && (filter.country || filter.parameter) ? array.filter((e) => spec.match!(e, filter)) : array;

    for (const e of pool) {
      const rawText = spec.searchText!(e) || "";
      if (!rawText) continue;
      pushDoc(
        rawText,
        { dataset_id: spec.id, country: entryIso(e), parameter: entryParam(e) },
        spec.searchRef ? spec.searchRef(e) : {},
        spec.searchTitle ? spec.searchTitle(e) : spec.id,
      );
    }
  }

  // Cell-addressed datasets (signals, parameter narratives) have no index file
  // to walk and their per-cell files are not enumerable through an HTTP
  // DataSource — so without this, the lexical arm structurally skips them and
  // they vanish entirely whenever embeddings are unavailable (no key, key
  // rotation, Voyage error). The baked semantic index DOES enumerate them and
  // its title/snippet/metadata are readable without any key, so it doubles as
  // the lexical corpus for every dataset the live walk above did not cover.
  // Records added after the last bake stay invisible here until a re-bake
  // (VOYAGE_API_KEY=... bun run build:search-index) — see semanticIndexDrift.
  const walked = new Set(specs.map((s) => s.id));
  const fCountry = filter.country ? String(filter.country).toUpperCase() : null;
  const fParam = filter.parameter ? String(filter.parameter) : null;
  const baked = await data.readJson<{ entries?: Array<{ dataset_id: string; ref: Record<string, string>; title?: string; snippet?: string; country?: string; parameter?: string }> }>("search-index.json");
  for (const e of baked?.entries ?? []) {
    if (!e || walked.has(e.dataset_id)) continue;
    if (only && !only.has(e.dataset_id)) continue;
    if (fCountry && e.country && e.country.toUpperCase() !== fCountry) continue;
    if (fParam && e.parameter && e.parameter !== fParam) continue;
    const rawText = [e.title, e.snippet].filter(Boolean).join(" ").trim();
    if (!rawText) continue;
    // Baked refs may carry a `dataset` key that just repeats dataset_id; strip
    // it so the ref echoes cleanly into get_dataset args (whose schema has no
    // `dataset` property). Refs naming a SIBLING detail dataset keep theirs.
    const ref = { ...e.ref };
    if (ref.dataset === e.dataset_id) delete ref.dataset;
    pushDoc(rawText, { dataset_id: e.dataset_id, country: e.country, parameter: e.parameter }, ref, e.title || e.dataset_id);
  }
  if (!docs.length) return [];

  // Pass 2: BM25 score.
  const k1 = 1.2, b = 0.75;
  const avgdl = sumLen / Math.max(totalDocs, 1);
  const idf = (t: string) => {
    const n = df.get(t) ?? 0;
    return Math.log(1 + (totalDocs - n + 0.5) / (n + 0.5));
  };
  const hits = docs.map((d) => {
    let s = 0;
    for (const [t, f] of d.tf) {
      s += idf(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * (d.len / avgdl)));
    }
    if (d.phrase) s *= 1.5; // exact full-query phrase is a strong name/acronym signal
    d.meta.score = s;
    return d.meta;
  });
  hits.sort((x, y) => y.score - x.score);
  return hits;
}

/** Per-dataset baked-vs-live doc counts for the semantic index. The bake is a
 *  manual script (VOYAGE_API_KEY=... bun run build:search-index) outside the
 *  prebuild chain, so the baked index TRAILS the corpus after every data-lane
 *  merge; comparing it against the live index files (already LRU-cached by the
 *  search that just ran) makes the drift cheap to surface instead of silent.
 *  Only index-mode datasets are countable at runtime (cell-mode corpora are not
 *  enumerable over HTTP) — that covers the fast-growing surfaces: cases,
 *  personas, positions, financing. */
export async function semanticIndexDrift(data: DataSource): Promise<Array<{ dataset_id: string; baked: number; live: number }>> {
  const baked = await data.readJson<{ entries?: Array<{ dataset_id: string }> }>("search-index.json");
  if (!baked?.entries?.length) return [];
  const bakedCounts = new Map<string, number>();
  for (const e of baked.entries) bakedCounts.set(e.dataset_id, (bakedCounts.get(e.dataset_id) ?? 0) + 1);
  const drift: Array<{ dataset_id: string; baked: number; live: number }> = [];
  for (const spec of DATASETS) {
    const a = spec.addressing;
    if (!spec.searchable || !spec.searchText || a.mode !== "index") continue;
    const file = await data.readJson<unknown>(a.indexPath);
    if (file == null) continue;
    const array: Record<string, unknown>[] = a.arrayKey ? ((file as Record<string, unknown>)[a.arrayKey] as Record<string, unknown>[]) ?? [] : (file as Record<string, unknown>[]);
    if (!Array.isArray(array)) continue;
    // Mirror the bake's collection predicate (non-empty searchText) so equal
    // corpora compare equal and only real drift reports.
    const live = array.filter((e) => !!spec.searchText!(e)).length;
    const b = bakedCounts.get(spec.id) ?? 0;
    if (live !== b) drift.push({ dataset_id: spec.id, baked: b, live });
  }
  return drift;
}

type Hit = { dataset_id: string; ref: Record<string, string>; title: string; snippet: string; score: number };
/** Canonical fusion identity for a hit, by dataset addressing mode:
 *  - Index-mode datasets carry a per-record UNIQUE searchRef (pinned by
 *    datasets-registry.test.ts), so the address IS the record — and must be
 *    the WHOLE key: their titles drift between the baked index and the live
 *    walk (1 350 of 1 407 both-arm records at the 2026-09 audit), so a title
 *    in the key would split one record into two pooled hits — duplicates in
 *    the answer and no both-arms boost, the opposite of fusion.
 *  - Cell-mode corpora (signals, parameter narratives; anything not in the
 *    registry) share ONE get_dataset ref per CELL, so several distinct claims
 *    legitimately carry the same ref and an address-only key collapsed all but
 *    the first. The title is the discriminator, and it is drift-safe here:
 *    BOTH arms read these records from the same baked index, so the spellings
 *    agree. Trim AFTER the 140-slice so a bake-clipped title (which can end in
 *    a space at the boundary) keys identically to its raw form.
 *  Either way the ref is canonicalized — sorted entries, redundant `dataset`
 *  key dropped — because the keyword fallback strips a `dataset` key that just
 *  repeats dataset_id and raw JSON.stringify is key-order-sensitive, so one
 *  record spelled two ways never matched keys and the both-arms RRF boost
 *  never fired for exactly those datasets. */
const hitKey = (h: Hit) => {
  const ref = Object.keys(h.ref)
    .filter((k) => !(k === "dataset" && h.ref[k] === h.dataset_id))
    .sort()
    .map((k) => `${k}=${h.ref[k]}`)
    .join("&");
  if (getDatasetSpec(h.dataset_id)?.addressing.mode === "index") return `${h.dataset_id}|${ref}`;
  const title = h.title.replace(/\s+/g, " ").trim().slice(0, 140).trim();
  return `${h.dataset_id}|${ref}|${title}`;
};

/** Reciprocal Rank Fusion of the semantic (recall) and lexical/BM25 (exact
 *  names, acronyms) rankings: each hit scores Σ 1/(k + rank) across the lists it
 *  appears in. RRF fuses by RANK position, so it's robust to the incomparable
 *  score scales of cosine similarity vs BM25 — the standard, well-behaved hybrid
 *  combiner, and a real upgrade over semantic-first concat-dedup (a hit both
 *  arms rank highly now rises to the top). */
export function fuseRRF(semantic: Hit[], keyword: Hit[], limit: number, k = 60): Hit[] {
  const score = new Map<string, number>();
  const byKey = new Map<string, Hit>();
  const add = (list: Hit[], live = false) => {
    // RRF sums rank contributions ACROSS lists — a duplicate key within one
    // list (a record baked twice) must count once, at its best rank.
    const seen = new Set<string>();
    list.forEach((h, i) => {
      const key = hitKey(h);
      if (seen.has(key)) return;
      seen.add(key);
      score.set(key, (score.get(key) ?? 0) + 1 / (k + i + 1));
      // On a both-arms hit, index-mode records keep the LIVE (keyword-walk)
      // spelling: the lexical arm read the current index files, so its
      // title/snippet/ref carry post-bake state — e.g. the personas
      // "· [ex-cargo]" marker — while the semantic arm echoes the stale bake,
      // and first-writer-wins re-presented departed office-holders as sitting
      // on exactly the hits the both-arms boost pushed to the top. Cell-mode
      // records read the SAME bake in both arms (titles must already agree to
      // fuse), so the first (semantic) hit stays — its snippet is the clean
      // baked one, not the keyword arm's title+snippet re-concat.
      if (!byKey.has(key) || (live && getDatasetSpec(h.dataset_id)?.addressing.mode === "index")) byKey.set(key, h);
    });
  };
  add(semantic);
  add(keyword, true);
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key]) => byKey.get(key)!);
}

async function runSearchCorpus(args: Record<string, unknown>, data: DataSource): Promise<ToolOutcome> {
  const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 20);
  // Cap the caller-chosen query before it can reach the metered Voyage rerank
  // below (see MAX_QUERY_CHARS in search.ts). keywordSearch reads args.query
  // itself and is a pure local computation, so it is deliberately left alone.
  const query = String(args.query ?? "").slice(0, MAX_QUERY_CHARS);
  // Internal, non-schema switch set by server/mcp/handler.ts. /api/mcp is public
  // and unauthenticated, so its callers must never reach Voyage's metered embed
  // and rerank endpoints — one IP would otherwise bill Futuros for arbitrary
  // text at the endpoint's full request rate. Keyword-only (BM25) keeps
  // search_corpus fully useful there while its per-call cost stays a static file
  // read. Absent on the chat path, which is IP + globally rate limited and is
  // the intended paying consumer, so chat keeps full hybrid+rerank quality.
  const keywordOnly = args.keyword_only === true;
  // Hybrid: semantic (baked index) for recall + keyword for exact name/acronym
  // matches embeddings miss. When the index is absent, semantic is null and we
  // run keyword only — zero-config still works.
  const semantic = keywordOnly ? null : await semanticSearch(args, data, Math.max(limit, 24));
  const keyword = await keywordSearch(args, data);
  // Build a wider candidate pool, then let a cross-encoder reranker pick the
  // best — research: retrieval is the dominant driver of attribution quality,
  // and a reranker over hybrid candidates is the highest-leverage next lever.
  const pool = semantic ? fuseRRF(semantic, keyword, 24) : keyword.slice(0, 24);
  if (!pool.length) {
    return {
      result: { query: args.query, hits: [], note: "No corpus matches. If the user's question is outside the Futuros corpus, say so (and only then consider an external source)." },
      citations: [],
    };
  }
  const order = !keywordOnly && pool.length > 1 ? await rerank(query, pool.map((h) => `${h.title} — ${h.snippet}`), limit) : null;
  const hits = (order ? order.map((i) => pool[i]) : pool).slice(0, limit);
  const mode = order ? (semantic ? "hybrid-rrf+rerank" : "bm25+rerank") : semantic ? "hybrid-rrf" : "bm25";
  // When the semantic arm ran, tell the model where its baked index trails the
  // live corpus — otherwise recently-added records silently rank only via the
  // lexical arm and an "it's not in the corpus" reading of thin semantic
  // results would be wrong.
  const drift = semantic ? await semanticIndexDrift(data) : [];
  return {
    result: {
      query: args.query,
      mode,
      hits: hits.map((h) => ({ dataset_id: h.dataset_id, ref: h.ref, title: h.title, snippet: h.snippet })),
      ...(drift.length ? { semantic_index_drift: drift } : {}),
      note:
        "Call get_dataset with each hit's dataset_id + ref keys to fetch full, cited detail before quoting figures." +
        (drift.length ? " semantic_index_drift lists datasets whose baked embeddings trail the live corpus; keyword matching still covers their current records, so do not treat a weak semantic result there as proof of absence." : ""),
    },
    citations: [],
  };
}

/* ── dispatch + activity labels ───────────────────────────────────────── */

export function isGenericTool(name: string): boolean {
  return name === "get_dataset" || name === "search_corpus";
}

export async function executeGenericTool(name: string, input: unknown, data: DataSource, lang: ChatLang): Promise<ToolOutcome> {
  const args = (input ?? {}) as Record<string, unknown>;
  if (name === "get_dataset") return runGetDataset(args, data, lang);
  if (name === "search_corpus") return runSearchCorpus(args, data);
  return err(`unknown generic tool: ${name}`);
}

export function describeGenericToolCall(name: string, input: unknown): string {
  const a = (input ?? {}) as Record<string, unknown>;
  if (name === "search_corpus") return `"${String(a.query ?? "")}"`;
  if (name === "get_dataset") {
    const bits = [a.dataset_id, a.country, a.parameter, a.slug, a.id].filter(Boolean).join(" · ");
    return bits || "get_dataset";
  }
  return name;
}
