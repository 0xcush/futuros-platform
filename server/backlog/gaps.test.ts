// ACT-12 — the automatic data-gap ticket. Two halves under test:
//   detectGap()  — pure: does the already-computed corpus-empty signal become a
//                  ticket, with the right shape, dedupe id and source shortlist?
//   recordGap()/readGaps() — the sink: durable over Upstash, honest in memory
//                  when unconfigured, never throwing on a store failure.
// No network: the Upstash paths run against a scripted fetch. Run with `bun test`.

import { test, expect, beforeEach } from "bun:test";
import { createTracker, recordToolOutcome } from "../chat/completeness.js";
import { detectGap, readGaps, recordGap, resetMemoryGaps, GAPS_KEY, GAPS_COUNT_KEY } from "./gaps.js";
import type { ChatCitation } from "../chat/types.js";

beforeEach(() => resetMemoryGaps());

/** A tracker that has seen `regulation` and `signals` come back empty for
 *  Ecuador x medio-ambiente-clima — the call's worked example (illegal mining). */
function emptyEcuadorTracker() {
  const t = createTracker();
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "regulation", parameter: "medio-ambiente-clima", country: "ECU" },
    { dataset: "regulation", total_matches: 0, records: [] },
    [],
  );
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "signals", parameter: "medio-ambiente-clima", country: "ECU" },
    { records: [] },
    [],
  );
  return t;
}

const BASE = {
  question: "¿Cuánta minería ilegal hay en Ecuador?",
  lang: "es",
  target: { country: "ECU", pillar: "medio-ambiente-clima" },
};

test("an empty corpus retrieval becomes a ticket carrying WHAT was missing", () => {
  const t = detectGap({ tracker: emptyEcuadorTracker(), ...BASE, route: "/atlas" });
  expect(t).toBeTruthy();
  expect(t!.country).toBe("ECU");
  expect(t!.pillar).toBe("medio-ambiente-clima");
  expect(t!.route).toBe("/atlas");
  expect(t!.empty).toEqual(["get_dataset:regulation", "get_dataset:signals"]);
  expect(t!.id).toContain("ecu");
  expect(t!.id).toContain("medio-ambiente-clima");
});

test("the dedupe id keys on the SHAPE of the gap, not the wording", () => {
  const a = detectGap({ tracker: emptyEcuadorTracker(), ...BASE });
  const b = detectGap({
    tracker: emptyEcuadorTracker(),
    ...BASE,
    question: "How much illegal mining is there in Ecuador?",
    lang: "en",
  });
  expect(a!.id).toBe(b!.id); // same hole, two phrasings, one ticket
});

test("a retrieval that returned data raises no ticket", () => {
  const t = createTracker();
  recordToolOutcome(
    t,
    "get_parameter_data",
    { parameter: "educacion", country: "PRY" },
    { indicators: [{ id: "x", citation_id: "c1" }] },
    [{ id: "c1", source: "s", title: "t", url: "u" }],
  );
  expect(detectGap({ tracker: t, question: "q", lang: "es", target: {} })).toBeNull();
});

test("an empty search_corpus is NOT a gap: bad phrasing looks identical to a hole", () => {
  const t = createTracker();
  recordToolOutcome(t, "search_corpus", { query: "zzz" }, { hits: [] }, []);
  recordToolOutcome(t, "web_search", { query: "zzz" }, { records: [] }, []);
  expect(detectGap({ tracker: t, question: "q", lang: "es", target: {} })).toBeNull();
});

test("candidate sources are ONLY external URLs a tool actually returned", () => {
  const cites: ChatCitation[] = [
    { id: "web-1", source: "ambiente.gob.ec", title: "SIMAS", url: "https://ambiente.gob.ec/simas", external: true, year: 2026 },
    { id: "wb-le-ecu", source: "World Bank", title: "corpus record", url: "https://data.worldbank.org/x" }, // not external
    { id: "web-2", source: "mongabay", title: "Mongabay LATAM", url: "https://es.mongabay.com/x", external: true },
  ];
  const t = detectGap({ tracker: emptyEcuadorTracker(), ...BASE, externalCitations: cites });
  expect(t!.candidate_sources.map((s) => s.url)).toEqual([
    "https://ambiente.gob.ec/simas",
    "https://es.mongabay.com/x",
  ]);
  // A corpus citation is not an ingestion candidate: it is already ingested.
  expect(JSON.stringify(t!.candidate_sources)).not.toContain("worldbank");
});

test("a ticket with no external round carries no sources rather than inventing any", () => {
  const t = detectGap({ tracker: emptyEcuadorTracker(), ...BASE });
  expect(t!.candidate_sources).toEqual([]);
});

test("a candidate source whose url is not http(s) is dropped (no clickable javascript:/data: anchor)", () => {
  const cites: ChatCitation[] = [
    { id: "web-1", source: "ambiente.gob.ec", title: "SIMAS", url: "https://ambiente.gob.ec/simas", external: true },
    { id: "web-2", source: "evil", title: "click me", url: "javascript:alert(document.cookie)", external: true },
    { id: "web-3", source: "evil", title: "inline", url: "data:text/html,<script>alert(1)</script>", external: true },
  ];
  const t = detectGap({ tracker: emptyEcuadorTracker(), ...BASE, externalCitations: cites });
  expect(t!.candidate_sources.map((s) => s.url)).toEqual(["https://ambiente.gob.ec/simas"]);
  const wire = JSON.stringify(t);
  expect(wire).not.toContain("javascript:");
  expect(wire).not.toContain("data:text/html");
});

test("a question with no text raises nothing (there is no gap to describe)", () => {
  expect(detectGap({ tracker: emptyEcuadorTracker(), ...BASE, question: "   " })).toBeNull();
});

/* ── the privacy rule ─────────────────────────────────────────────────────
 * `GET /api/backlog` is unauthenticated and `/vacios` renders it publicly, so
 * anything a ticket carries is something the user published without being
 * asked. The ticket must describe the HOLE, never the person who found it. */

test("the ticket carries NO user text: the question never reaches the published shape", () => {
  const secret = "¿cuánta minería ilegal hay cerca de mi finca en Zamora, soy Juan Pérez, 0999123456?";
  const t = detectGap({ tracker: emptyEcuadorTracker(), ...BASE, question: secret, route: "/atlas" });
  expect(t).toBeTruthy();
  // Not merely absent from a named field — absent from the SERIALIZED ticket,
  // which is exactly what gets written to Upstash and served to the public.
  const wire = JSON.stringify(t);
  expect(wire).not.toContain("Juan Pérez");
  expect(wire).not.toContain("0999123456");
  expect(wire).not.toContain("finca");
  expect(wire).not.toContain("Zamora");
  expect("question" in (t as object)).toBe(false);
  // …while still being a useful ingestion ticket.
  expect(t!.country).toBe("ECU");
  expect(t!.pillar).toBe("medio-ambiente-clima");
  expect(t!.empty.length).toBeGreaterThan(0);
});

test("the public read shape DROPS route entirely — a user-supplied field never reaches /api/backlog", async () => {
  // detectGap still carries route on the internal record, but the published
  // projection must not: /api/backlog is unauthenticated and /vacios renders it.
  const row = JSON.stringify({
    id: "gap-ecu-medio-ambiente-clima-deadbeef",
    created_at: "2026-08-10T00:00:00.000Z",
    lang: "es",
    country: "ECU",
    pillar: "medio-ambiente-clima",
    route: "/atlas?injected=spam-and-phishing-text",
    empty: ["get_dataset:regulation"],
    candidate_sources: [],
  });
  const env = { UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" };
  const fetchImpl = (async (_u: string, init?: { body?: string }) => {
    const cmd = JSON.parse(String(init?.body ?? "[]")) as string[];
    const result = cmd[0] === "LRANGE" ? [row] : cmd[0] === "HGETALL" ? [] : null;
    return new Response(JSON.stringify({ result }), { status: 200 });
  }) as unknown as typeof fetch;

  const { gaps } = await readGaps(10, env, fetchImpl);
  expect(gaps).toHaveLength(1);
  expect("route" in (gaps[0] as object)).toBe(false);
  expect(JSON.stringify(gaps[0])).not.toContain("injected");
  // …while the useful, platform-vocabulary shape survives.
  expect(gaps[0].country).toBe("ECU");
  expect(gaps[0].empty).toEqual(["get_dataset:regulation"]);
});

test("the public read shape drops a stored candidate source whose url is not http(s)", async () => {
  const row = JSON.stringify({
    id: "gap-ecu-x-deadbeef",
    created_at: "2026-08-10T00:00:00.000Z",
    lang: "es",
    country: "ECU",
    empty: ["get_dataset:regulation"],
    candidate_sources: [
      { title: "ok", url: "https://ok.example/a", source: "s" },
      { title: "evil", url: "javascript:alert(1)", source: "s" },
    ],
  });
  const env = { UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" };
  const fetchImpl = (async (_u: string, init?: { body?: string }) => {
    const cmd = JSON.parse(String(init?.body ?? "[]")) as string[];
    const result = cmd[0] === "LRANGE" ? [row] : cmd[0] === "HGETALL" ? [] : null;
    return new Response(JSON.stringify({ result }), { status: 200 });
  }) as unknown as typeof fetch;

  const { gaps } = await readGaps(10, env, fetchImpl);
  expect(gaps).toHaveLength(1);
  expect(gaps[0].candidate_sources.map((c) => c.url)).toEqual(["https://ok.example/a"]);
  expect(JSON.stringify(gaps[0])).not.toContain("javascript:");
});

test("a ticket persisted BEFORE this rule is sanitized on read, not served verbatim", async () => {
  // The store outlives the deploy: rows written by the old code still carry the
  // question. Fixing only the write path would leak every historical ticket.
  const legacyRow = JSON.stringify({
    id: "gap-ecu-medio-ambiente-clima-deadbeef",
    created_at: "2026-08-10T00:00:00.000Z",
    question: "pregunta vieja con datos personales de alguien",
    lang: "es",
    country: "ECU",
    pillar: "medio-ambiente-clima",
    empty: ["get_dataset:regulation"],
    candidate_sources: [],
    internal_debug_note: "some other field nobody vetted",
  });
  const env = { UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" };
  const fetchImpl = (async (_u: string, init?: { body?: string }) => {
    const cmd = JSON.parse(String(init?.body ?? "[]")) as string[];
    const result = cmd[0] === "LRANGE" ? [legacyRow] : cmd[0] === "HGETALL" ? [] : null;
    return new Response(JSON.stringify({ result }), { status: 200 });
  }) as unknown as typeof fetch;

  const { configured, gaps } = await readGaps(10, env, fetchImpl);
  expect(configured).toBe(true);
  expect(gaps).toHaveLength(1);
  const wire = JSON.stringify(gaps[0]);
  expect(wire).not.toContain("datos personales");
  expect(wire).not.toContain("internal_debug_note");
  // The useful shape survives the sanitization.
  expect(gaps[0].country).toBe("ECU");
  expect(gaps[0].empty).toEqual(["get_dataset:regulation"]);
});

/* ── the sink ────────────────────────────────────────────────────────────── */

test("unconfigured store: the ticket is still detected, held in memory, honestly persisted:false", async () => {
  const ticket = detectGap({ tracker: emptyEcuadorTracker(), ...BASE })!;
  const first = await recordGap(ticket, {});
  expect(first).toEqual({ persisted: false, hits: 1, reason: "store_not_configured" });
  const second = await recordGap(ticket, {});
  expect(second.hits).toBe(2); // the same shape increments rather than duplicating

  const { configured, gaps } = await readGaps(50, {});
  expect(configured).toBe(false);
  expect(gaps.length).toBe(1);
  expect(gaps[0].hits).toBe(2);
  expect(gaps[0].country).toBe("ECU");
});

test("configured store: first sighting appends, later ones only increment", async () => {
  const env = { UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "t" };
  const sent: string[][] = [];
  let hits = 0;
  const fakeFetch = (async (_url: string, init: { body?: string }) => {
    const cmd = JSON.parse(String(init.body)) as string[];
    sent.push(cmd);
    if (cmd[0] === "HLEN") return { ok: true, status: 200, json: async () => ({ result: 3 }) };
    if (cmd[0] === "HINCRBY") return { ok: true, status: 200, json: async () => ({ result: ++hits }) };
    return { ok: true, status: 200, json: async () => ({ result: 1 }) };
  }) as unknown as typeof fetch;

  const ticket = detectGap({ tracker: emptyEcuadorTracker(), ...BASE })!;
  expect(await recordGap(ticket, env, fakeFetch)).toEqual({ persisted: true, hits: 1 });
  expect(sent.map((c) => c[0])).toEqual(["HLEN", "HINCRBY", "RPUSH"]);
  expect(sent[1][1]).toBe(GAPS_COUNT_KEY);
  expect(sent[2][1]).toBe(GAPS_KEY);

  sent.length = 0;
  expect(await recordGap(ticket, env, fakeFetch)).toEqual({ persisted: true, hits: 2 });
  expect(sent.map((c) => c[0])).toEqual(["HLEN", "HINCRBY"]); // no second RPUSH
});

test("a store failure degrades to persisted:false and never throws", async () => {
  const env = { UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "t" };
  const dead = (async () => {
    throw new Error("connection reset");
  }) as unknown as typeof fetch;
  const ticket = detectGap({ tracker: emptyEcuadorTracker(), ...BASE })!;
  const res = await recordGap(ticket, env, dead);
  expect(res.persisted).toBe(false);
  expect(res.reason).toContain("connection reset");
  // …and the reader degrades to an empty backlog rather than a crash.
  expect(await readGaps(10, env, dead)).toEqual({ configured: true, gaps: [] });
});

test("readGaps joins the hit counter onto each stored ticket, newest first", async () => {
  const env = { UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "t" };
  const older = { ...detectGap({ tracker: emptyEcuadorTracker(), ...BASE })!, id: "gap-a" };
  const newer = { ...older, id: "gap-b" };
  const fakeFetch = (async (_url: string, init: { body?: string }) => {
    const cmd = JSON.parse(String(init.body)) as string[];
    if (cmd[0] === "LRANGE")
      return { ok: true, status: 200, json: async () => ({ result: [JSON.stringify(older), JSON.stringify(newer)] }) };
    // Upstash returns HGETALL as a flat [field, value, …] array.
    return { ok: true, status: 200, json: async () => ({ result: ["gap-a", "7", "gap-b", "2"] }) };
  }) as unknown as typeof fetch;

  const { configured, gaps } = await readGaps(50, env, fakeFetch);
  expect(configured).toBe(true);
  expect(gaps.map((g) => [g.id, g.hits])).toEqual([
    ["gap-b", 2],
    ["gap-a", 7],
  ]);
});
