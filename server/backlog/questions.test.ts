// The PRIVATE question log. Three things under test:
//   buildQuestionEntry() — pure: does a turn become a row with the right shape,
//                          caps and join key?
//   recordQuestion()/readQuestions() — the sink: durable over Upstash, honest in
//                          memory when unconfigured, never throwing.
//   the separation from the PUBLIC backlog — different key, and the public
//                          sanitizer still refuses to carry a question.
// No network: the Upstash paths run against a scripted fetch. Run with `bun test`.

import { test, expect, beforeEach } from "bun:test";
import {
  buildQuestionEntry,
  memoryQuestions,
  QUESTIONS_KEY,
  readQuestions,
  recordQuestion,
  resetMemoryQuestions,
} from "./questions.js";
import { GAPS_KEY, detectGap, readGaps, recordGap, resetMemoryGaps } from "./gaps.js";
import { createTracker, recordToolOutcome } from "../chat/completeness.js";

beforeEach(() => {
  resetMemoryQuestions();
  resetMemoryGaps();
});

const ENV = { UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "t" };

/** Scripted Upstash: records every command, replies with `results` in order. */
function scriptedFetch(results: unknown[] = []) {
  const calls: (string | number)[][] = [];
  let i = 0;
  const impl = async (_url: string, init: { body?: string }) => {
    calls.push(JSON.parse(init.body ?? "[]"));
    const result = i < results.length ? results[i++] : 1;
    return { ok: true, status: 200, json: async () => ({ result }) };
  };
  return { calls, impl: impl as unknown as typeof fetch };
}

/* ── buildQuestionEntry ───────────────────────────────────────────────────── */

test("builds a row carrying the question, the context and the join key", () => {
  const e = buildQuestionEntry({
    question: "  ¿Qué piloto bancable existe en Bolivia?  ",
    lang: "es",
    country: "BOL",
    pillar: "salud",
    route: "/pilotos",
    mode: "brief",
    generation_id: "abc-123",
  })!;
  expect(e).not.toBeNull();
  // The words ARE kept here — that is the point of this store.
  expect(e.question).toBe("¿Qué piloto bancable existe en Bolivia?");
  expect(e.lang).toBe("es");
  expect(e.country).toBe("BOL");
  expect(e.pillar).toBe("salud");
  expect(e.route).toBe("/pilotos");
  expect(e.mode).toBe("brief");
  expect(e.generation_id).toBe("abc-123");
  // The row id IS the join key when one was supplied, so a PostHog `chat_query`
  // and its logged text line up on a single string.
  expect(e.id).toBe("abc-123");
  expect(Date.parse(e.created_at)).toBeGreaterThan(0);
});

test("an empty or whitespace-only turn is not a datum", () => {
  expect(buildQuestionEntry({ question: "", lang: "es" })).toBeNull();
  expect(buildQuestionEntry({ question: "   \n ", lang: "es" })).toBeNull();
});

test("mints an id when the client sent none, and caps a pathological question", () => {
  const e = buildQuestionEntry({ question: "x".repeat(9_000), lang: "en" })!;
  expect(e.id.length).toBeGreaterThan(0);
  expect(e.generation_id).toBeUndefined();
  expect(e.question.length).toBe(2_000);
});

/* ── the sink ─────────────────────────────────────────────────────────────── */

test("persists to the questions key — never the public backlog key", async () => {
  const { calls, impl } = scriptedFetch();
  const res = await recordQuestion({ question: "¿cuánto invierte Perú en I+D?", lang: "es", generation_id: "g1" }, ENV, impl);
  expect(res.persisted).toBe(true);

  const rpush = calls.find((c) => c[0] === "RPUSH")!;
  expect(rpush[1]).toBe(QUESTIONS_KEY);
  expect(QUESTIONS_KEY).not.toBe(GAPS_KEY);
  // The list is trimmed on every write, so the store stays bounded.
  expect(calls.some((c) => c[0] === "LTRIM" && c[1] === QUESTIONS_KEY)).toBe(true);

  const stored = JSON.parse(String(rpush[2]));
  expect(stored.question).toBe("¿cuánto invierte Perú en I+D?");
  expect(stored.generation_id).toBe("g1");
});

test("unconfigured store is honest: persisted:false, held in a bounded ring", async () => {
  const res = await recordQuestion({ question: "hola", lang: "es" }, {}, (() => {
    throw new Error("must not call the network when unconfigured");
  }) as unknown as typeof fetch);
  expect(res.persisted).toBe(false);
  expect(res.reason).toBe("store_not_configured");
  expect(memoryQuestions()[0]?.question).toBe("hola");
});

test("a store failure never throws and never reports success", async () => {
  const boom = (async () => {
    throw new Error("upstash down");
  }) as unknown as typeof fetch;
  const res = await recordQuestion({ question: "hola", lang: "es" }, ENV, boom);
  expect(res.persisted).toBe(false);
  expect(res.reason).toContain("upstash down");
});

test("reads newest-first and drops corrupt rows", async () => {
  const rows = [
    JSON.stringify({ id: "a", question: "first", created_at: "2026-01-01T00:00:00Z", lang: "es" }),
    "not json",
    JSON.stringify({ id: "b", question: "second", created_at: "2026-01-02T00:00:00Z", lang: "en" }),
  ];
  const { impl } = scriptedFetch([rows]);
  const out = await readQuestions(50, ENV, impl);
  expect(out.configured).toBe(true);
  expect(out.questions.map((q) => q.question)).toEqual(["second", "first"]);
});

test("read is allow-listed: a field nobody declared cannot ride out of the store", async () => {
  const rows = [
    JSON.stringify({
      id: "a",
      question: "q",
      created_at: "2026-01-01T00:00:00Z",
      lang: "es",
      // A field written by some future/rogue writer must not be echoed back.
      session_cookie: "leak-me",
      ip: "203.0.113.9",
    }),
  ];
  const { impl } = scriptedFetch([rows]);
  const out = await readQuestions(10, ENV, impl);
  expect(out.questions).toHaveLength(1);
  expect(Object.keys(out.questions[0])).not.toContain("session_cookie");
  expect(Object.keys(out.questions[0])).not.toContain("ip");
});

/* ── the separation from the PUBLIC backlog ───────────────────────────────── */

test("the public backlog still refuses to carry a question, even a stored one", async () => {
  // A legacy/rogue row that DOES carry the user's words, sitting in the public key.
  const rows = [
    JSON.stringify({
      id: "gap-per-salud-1",
      created_at: "2026-01-01T00:00:00Z",
      lang: "es",
      country: "PER",
      empty: ["get_dataset:regulation"],
      candidate_sources: [],
      question: "the user's actual words",
    }),
  ];
  const { impl } = scriptedFetch([rows, []]);
  const out = await readGaps(10, ENV, impl);
  expect(out.gaps).toHaveLength(1);
  // sanitizeTicket rebuilds field by field, so `question` cannot survive.
  expect(JSON.stringify(out.gaps[0])).not.toContain("actual words");
  expect(Object.keys(out.gaps[0])).not.toContain("question");
});

test("a gap ticket built from a real turn still stores no question text", async () => {
  const t = createTracker();
  recordToolOutcome(
    t,
    "get_dataset",
    { dataset_id: "regulation", parameter: "salud", country: "BOL" },
    { dataset: "regulation", total_matches: 0, records: [] },
    [],
  );
  const ticket = detectGap({
    tracker: t,
    question: "¿qué regulación de salud digital tiene Bolivia?",
    lang: "es",
    target: { country: "BOL", pillar: "salud" },
  })!;
  expect(ticket).not.toBeNull();
  expect(JSON.stringify(ticket)).not.toContain("regulación de salud digital");

  // …while the question log, fed the same turn, keeps exactly that text.
  await recordQuestion({ question: "¿qué regulación de salud digital tiene Bolivia?", lang: "es", country: "BOL", pillar: "salud" }, {});
  expect(memoryQuestions()[0].question).toContain("regulación de salud digital");

  // And recording a gap does not write anything into the question list.
  const { calls, impl } = scriptedFetch([0, 1, 1]);
  await recordGap(ticket, ENV, impl);
  expect(calls.every((c) => c[1] !== QUESTIONS_KEY)).toBe(true);
});

/* ── the request field that carries the join key ──────────────────────────── */

test("parseChatRequest accepts an opaque generation_id and rejects smuggled text", async () => {
  const { parseChatRequest } = await import("../chat/handler.js");
  const base = { messages: [{ role: "user", content: "hola" }] };

  expect(parseChatRequest({ ...base, generation_id: "0b9c1f4e-1234-4a2b-8c7d-aa11bb22cc33" }).generation_id).toBe(
    "0b9c1f4e-1234-4a2b-8c7d-aa11bb22cc33",
  );
  expect(parseChatRequest(base).generation_id).toBeUndefined();

  // The field is an opaque token, never a second free-text channel into the log.
  expect(parseChatRequest({ ...base, generation_id: "a b c" }).generation_id).toBeUndefined();
  expect(parseChatRequest({ ...base, generation_id: "¿pregunta del usuario?" }).generation_id).toBeUndefined();
  expect(parseChatRequest({ ...base, generation_id: "x".repeat(65) }).generation_id).toBeUndefined();
  expect(parseChatRequest({ ...base, generation_id: 42 as unknown as string }).generation_id).toBeUndefined();
});
