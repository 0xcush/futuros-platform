// Pins for the borrowed-anchor draw. Every test here is offline and
// fixture-driven: the point of the sampler is that it depends on nothing but
// the rows, the seed and the rules, so the tests must not depend on anything
// else either.
import { expect, test } from "bun:test";
import {
  ANCHOR_PLAN,
  GLOBAL_MMLU_ES,
  LATAMQA_ES_LA,
  MMLU_PRO,
  anchorRowId,
  SEP,
  drawAnchors,
  fnv1a32,
  isEligible,
  mulberry32,
  seededShuffle,
  streamFor,
  type AnchorSource,
} from "./sample-anchors.js";
import { scoreAnchor } from "../score/accuracy.js";

const SEED = 20260823;

// ───────────────────────────────────────────────────────────────── fixtures

interface Row {
  question: string;
  options: string[];
  answer: number;
}

function rows(n: number, offset = 0): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    question: `pregunta ${i + offset}`,
    options: [`a${i + offset}`, `b${i + offset}`, `c${i + offset}`, `d${i + offset}`],
    answer: (i + offset) % 4,
  }));
}

function src(over: Partial<AnchorSource<Row>> = {}): AnchorSource<Row> {
  return {
    dataset: "test/fixture",
    revision: "deadbeef",
    config: "default",
    split: "train",
    dimension: "D1",
    lang: "es",
    idPrefix: "d1-fix",
    question: (r) => r.question,
    options: (r) => r.options,
    answerIndex: (r) => r.answer,
    shuffleChoices: false,
    ...over,
  };
}

// ────────────────────────────────────────────────────────────────── the PRNG

test("mulberry32 is deterministic and never Math.random", () => {
  const a = mulberry32(SEED);
  const b = mulberry32(SEED);
  const first = [a(), a(), a(), a(), a()];
  expect([b(), b(), b(), b(), b()]).toEqual(first);
  for (const x of first) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(1);
  }
  // A different seed must actually move the stream.
  const c = mulberry32(SEED + 1);
  expect([c(), c(), c(), c(), c()]).not.toEqual(first);
});

test("mulberry32 is pinned to fixed bytes at the master seed", () => {
  // A referee re-implementing the PRNG from the source comment must hit these.
  const r = mulberry32(SEED);
  const got = [r(), r(), r()].map((x) => Math.floor(x * 2 ** 32));
  expect(got).toEqual([1755369058, 750389974, 579123271]);
});

test("fnv1a32 is pinned and stays inside uint32", () => {
  expect(fnv1a32("")).toBe(0x811c9dc5);
  expect(fnv1a32("a")).toBe(0xe40c292c);
  for (const s of ["CohereLabs/Global-MMLU", "TIGER-Lab/MMLU-Pro", "inria-chile/latamqa_mcq_es-la"]) {
    const h = fnv1a32(s);
    expect(Number.isInteger(h)).toBe(true);
    expect(h).toBeGreaterThanOrEqual(0);
    expect(h).toBeLessThanOrEqual(0xffffffff);
  }
});

test("each stratum gets its own stream, so sources cannot move each other", () => {
  const a = streamFor(SEED, "CohereLabs/Global-MMLU");
  const b = streamFor(SEED, "TIGER-Lab/MMLU-Pro");
  expect([a(), a(), a()]).not.toEqual([b(), b(), b()]);
});

test("seededShuffle permutes without mutating, and repeats for a seed", () => {
  const input = ["a", "b", "c", "d", "e", "f", "g"];
  const frozen = input.slice();
  const one = seededShuffle(input, mulberry32(SEED));
  const two = seededShuffle(input, mulberry32(SEED));
  expect(input).toEqual(frozen); // input untouched
  expect(one).toEqual(two);
  expect(one.slice().sort()).toEqual(frozen.slice().sort()); // a permutation
  expect(one).not.toEqual(frozen); // and an actual one at this seed
});

test("anchorRowId is a 16-hex content hash that tracks the text", () => {
  expect(anchorRowId(["ds", "q", "a", "b"])).toMatch(/^[0-9a-f]{16}$/);
  expect(anchorRowId(["ds", "q", "a", "b"])).toBe(anchorRowId(["ds", "q", "a", "b"]));
  expect(anchorRowId(["ds", "q", "a", "b"])).not.toBe(anchorRowId(["ds", "q", "a", "c"]));
});

test("the hash separator is U+0000 and the hash of a known input is pinned", () => {
  // Both halves of the frozen set's identity. If a formatter, an editor or a
  // careless edit changes SEP, every anchor rowId changes with it — and rowIds
  // are what prove the item file was not substituted after the lock. This test
  // is what turns that silent change into a red test.
  expect(SEP).toHaveLength(1);
  expect(SEP.charCodeAt(0)).toBe(0);
  expect(anchorRowId(["ds", "q", "a", "b"])).toBe("ff70afb6d6fdecd2");
});

test("the separator is unambiguous — no regrouping of fields can collide", () => {
  // Under a space separator these two would hash identically. Under U+0000 they
  // cannot, because a NUL can never appear inside a JSON string field.
  expect(anchorRowId(["a b", "c"])).not.toBe(anchorRowId(["a", "b c"]));
});

test("the source file carries the escape, never a raw NUL byte", async () => {
  // A raw NUL makes `file` report this module as `data` and makes plain grep
  // skip it while printing nothing at all, so an auditor gets silence instead
  // of a match. Assert on the bytes, since that is exactly what is invisible.
  const bytes = new Uint8Array(
    await Bun.file(new URL("./sample-anchors.ts", import.meta.url)).arrayBuffer(),
  );
  expect(bytes.indexOf(0)).toBe(-1);
  const text = new TextDecoder().decode(bytes);
  expect(text).toContain('export const SEP = "\\u0000";');
});

// ───────────────────────────────────────────────────────────────  eligibility

test("eligibility rejects exactly the malformed shapes, and nothing else", () => {
  expect(isEligible("q", ["a", "b"], 0)).toBe(true);
  expect(isEligible("   ", ["a", "b"], 0)).toBe(false); // no question
  expect(isEligible("q", ["a"], 0)).toBe(false); // single option
  expect(isEligible("q", ["a", "  "], 0)).toBe(false); // empty option
  expect(isEligible("q", ["a", "a"], 0)).toBe(false); // duplicate options
  expect(isEligible("q", ["a", "b"], 2)).toBe(false); // index out of range
  expect(isEligible("q", ["a", "b"], -1)).toBe(false); // unreadable answer
  expect(isEligible("q", ["a", "b"], 1.5)).toBe(false); // non-integer index
});

test("an ineligible row is skipped, not repaired", () => {
  const pool: Row[] = [
    ...rows(3),
    { question: "", options: ["a", "b"], answer: 0 },
    { question: "q", options: ["dup", "dup"], answer: 0 },
  ];
  const { report } = drawAnchors(pool, src(), 3, SEED);
  expect(report.supplied).toBe(5);
  expect(report.eligible).toBe(3);
  expect(report.pool).toBe(3);
  expect(report.drawn).toBe(3);
});

test("a repeated row is collapsed, so no question can be drawn twice", () => {
  const dup = { question: "pregunta 0", options: ["a0", "b0", "c0", "d0"], answer: 0 };
  const { items, report } = drawAnchors([...rows(3), dup], src(), 3, SEED);
  expect(report.eligible).toBe(4);
  expect(report.duplicatesCollapsed).toBe(1);
  expect(report.conflictsDropped).toBe(0);
  expect(report.pool).toBe(3);
  expect(new Set(items.map((i) => i.question)).size).toBe(3);
});

test("repeats that disagree on the correct option leave the pool entirely", () => {
  const a = { question: "pregunta 0", options: ["a0", "b0", "c0", "d0"], answer: 0 };
  const b = { question: "pregunta 0", options: ["a0", "b0", "c0", "d0"], answer: 2 };
  const { items, report } = drawAnchors([...rows(3), b], src({ idPrefix: "d1-fix" }), 2, SEED);
  expect(report.conflictsDropped).toBe(1);
  expect(report.pool).toBe(2);
  expect(items.map((i) => i.question)).not.toContain(a.question);
});

// ─────────────────────────────────────────────────────────────────── the draw

test("the draw is reproducible from the seed alone", () => {
  const pool = rows(50);
  const a = drawAnchors(pool, src(), 10, SEED);
  const b = drawAnchors(pool, src(), 10, SEED);
  expect(a.items).toEqual(b.items);
});

test("row order in the input cannot change the draw — the sort key is content", () => {
  const pool = rows(50);
  const reversed = pool.slice().reverse();
  const a = drawAnchors(pool, src(), 10, SEED);
  const b = drawAnchors(reversed, src(), 10, SEED);
  expect(a.items.map((i) => i.sourceRowId)).toEqual(b.items.map((i) => i.sourceRowId));
});

test("a different seed draws a different sample", () => {
  const pool = rows(200);
  const a = drawAnchors(pool, src(), 20, SEED);
  const b = drawAnchors(pool, src(), 20, SEED + 1);
  expect(a.items.map((i) => i.sourceRowId)).not.toEqual(b.items.map((i) => i.sourceRowId));
});

test("items are numbered in draw order and carry their provenance", () => {
  const { items } = drawAnchors(rows(50), src(), 12, SEED);
  expect(items.map((i) => i.id)).toEqual([
    "d1-fix-001", "d1-fix-002", "d1-fix-003", "d1-fix-004", "d1-fix-005", "d1-fix-006",
    "d1-fix-007", "d1-fix-008", "d1-fix-009", "d1-fix-010", "d1-fix-011", "d1-fix-012",
  ]);
  for (const item of items) {
    expect(item.dimension).toBe("D1");
    expect(item.source).toBe("test/fixture");
    expect(item.sourceRevision).toBe("deadbeef");
    expect(item.sourceRowId).toMatch(/^[0-9a-f]{16}$/);
    expect(item.choices[item.answer]).toBeTruthy();
  }
  expect(new Set(items.map((i) => i.sourceRowId)).size).toBe(12); // no row drawn twice
});

test("a short eligible pool throws rather than silently shrinking the stratum", () => {
  expect(() => drawAnchors(rows(5), src(), 10, SEED)).toThrow(/eligible pool is 5, need 10/);
});

test("deduplication is order-independent — the collapsed rows are identical", () => {
  const dup = { question: "pregunta 1", options: ["a1", "b1", "c1", "d1"], answer: 1 };
  const a = drawAnchors([dup, ...rows(4)], src(), 4, SEED);
  const b = drawAnchors([...rows(4), dup], src(), 4, SEED);
  expect(a.items).toEqual(b.items);
});

// ───────────────────────────────────────────────────────────── choice shuffle

test("shuffleChoices moves the answer off index 0 and the index follows the text", () => {
  const pool: Row[] = Array.from({ length: 40 }, (_, i) => ({
    question: `q${i}`,
    options: [`correct${i}`, `wrong${i}a`, `wrong${i}b`, `wrong${i}c`],
    answer: 0,
  }));
  const { items } = drawAnchors(pool, src({ shuffleChoices: true }), 40, SEED);
  for (const item of items) {
    expect(item.choices[item.answer]).toMatch(/^correct\d+$/);
    expect(item.choices).toHaveLength(4);
  }
  // The whole point: the correct answer is not pinned to one position.
  expect(new Set(items.map((i) => i.answer)).size).toBeGreaterThan(1);
});

test("a row's choice order is a property of the row, not of when it was drawn", () => {
  const shared: Row = { question: "compartida", options: ["correcta", "x", "y", "z"], answer: 0 };
  const first = drawAnchors([shared, ...rows(30)], src({ shuffleChoices: true }), 31, SEED);
  const second = drawAnchors([shared, ...rows(30, 100)], src({ shuffleChoices: true }), 31, SEED);
  const rowId = anchorRowId(["test/fixture", "compartida", "correcta", "x", "y", "z"]);
  const a = first.items.find((i) => i.sourceRowId === rowId)!;
  const b = second.items.find((i) => i.sourceRowId === rowId)!;
  expect(a.id).not.toBe(b.id); // drawn at different positions …
  expect(a.choices).toEqual(b.choices); // … same choice order regardless
  expect(a.answer).toBe(b.answer);
});

// ──────────────────────────────────────────────────────────── the source maps

test("Global-MMLU maps its answer letter to the option index", () => {
  const row = {
    question: "¿Capital de Chile?",
    option_a: "Lima",
    option_b: "Santiago",
    option_c: "Bogotá",
    option_d: "Quito",
    answer: "B",
  };
  expect(GLOBAL_MMLU_ES.answerIndex(row)).toBe(1);
  expect(GLOBAL_MMLU_ES.options(row)[1]).toBe("Santiago");
  expect(GLOBAL_MMLU_ES.shuffleChoices).toBe(false); // benchmark's own order is the benchmark
  expect(GLOBAL_MMLU_ES.lang).toBe("es");
});

test("MMLU-Pro keeps its published index and tolerates k > 4", () => {
  const row = { question: "q", options: Array.from({ length: 10 }, (_, i) => `o${i}`), answer_index: 8 };
  expect(MMLU_PRO.answerIndex(row)).toBe(8);
  expect(MMLU_PRO.options(row)).toHaveLength(10);
  expect(MMLU_PRO.lang).toBe("en");
});

test("LatamQA puts its answer first, which is exactly why it must be shuffled", () => {
  const row = { question: "q", answer: "correcta", distractor1: "d1", distractor2: "d2", distractor3: "d3" };
  expect(LATAMQA_ES_LA.options(row)).toEqual(["correcta", "d1", "d2", "d3"]);
  expect(LATAMQA_ES_LA.answerIndex(row)).toBe(0);
  expect(LATAMQA_ES_LA.shuffleChoices).toBe(true);
  expect(LATAMQA_ES_LA.dimension).toBe("D2");
});

// ──────────────────────────────────────────────────────── downstream contract

test("drawn items score under scoreAnchor, the scorer that will read them", () => {
  const { items } = drawAnchors(rows(20), src(), 5, SEED);
  for (const item of items) {
    const letter = String.fromCharCode(65 + item.answer);
    expect(scoreAnchor(letter, item)).toBe(true);
    const wrong = String.fromCharCode(65 + ((item.answer + 1) % item.choices.length));
    expect(scoreAnchor(wrong, item)).toBe(false);
  }
});

test("ANCHOR_PLAN is the post-amendment composition: 200 D1 + 200 D2", () => {
  const d1 = ANCHOR_PLAN.filter((p) => p.source.dimension === "D1");
  const d2 = ANCHOR_PLAN.filter((p) => p.source.dimension === "D2");
  expect(d1.reduce((a, p) => a + p.n, 0)).toBe(200);
  expect(d2.reduce((a, p) => a + p.n, 0)).toBe(200);
  // No MATH-500, IFEval or GPQA — amended out; see prereg §5.2.
  const named = ANCHOR_PLAN.map((p) => p.source.dataset);
  expect(named).toEqual([
    "CohereLabs/Global-MMLU",
    "TIGER-Lab/MMLU-Pro",
    "inria-chile/latamqa_mcq_es-la",
  ]);
  // Every source pins a revision — without it the draw is not reproducible.
  for (const p of ANCHOR_PLAN) expect(p.source.revision).toMatch(/^[0-9a-f]{40}$/);
});
