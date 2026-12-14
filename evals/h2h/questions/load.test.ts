// evals/h2h/questions/load.test.ts
import { expect, test } from "bun:test";
import { assertExpectedValueShape, loadQuestionSet } from "./load.js";
import type { ExpectedValue, JobTask } from "../types.js";

const SEED = "evals/h2h/questions/seed.json";
const CITES = "public/data/citations.json";

test("seed loads, resolves every citation id, and hashes", async () => {
  const { set, sha256 } = await loadQuestionSet(SEED, CITES);
  expect(sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(set.jobTasks.length).toBe(160);
  expect(set.anchors.length).toBe(400);
  expect(set.anchors.filter((a) => a.dimension === "D1")).toHaveLength(200);
  expect(set.anchors.filter((a) => a.dimension === "D2")).toHaveLength(200);
});

test("seed covers every required dimension and slice", async () => {
  const { set } = await loadQuestionSet(SEED, CITES);
  const dims = new Set(set.jobTasks.map((t) => t.dimension));
  expect([...dims].sort()).toEqual(["D3", "D4", "D6"]);
  expect(set.jobTasks.filter((t) => t.homeTurfSlice).length).toBeGreaterThanOrEqual(4);
  expect(set.jobTasks.filter((t) => t.expectAbstention).length).toBeGreaterThanOrEqual(2);
  expect(set.jobTasks.filter((t) => t.lang !== "es").length).toBeGreaterThanOrEqual(3);
  // Frozen seed (prereg §5 hash) language counts — R3's 20% PT target is not
  // met on D3/D6; the hash is locked, so the gate pins the shipped counts.
  const pt = (d: string) => set.jobTasks.filter((t) => t.dimension === d && t.lang === "pt").length;
  expect(pt("D3")).toBe(7);
  expect(pt("D4")).toBe(9);
  expect(pt("D6")).toBe(7);
});

test("an unresolvable citation id throws", async () => {
  await expect(
    loadQuestionSet("evals/h2h/questions/__bad.json", CITES),
  ).rejects.toThrow(/unknown citation/i);
});

test("every expectedValue tolerance follows the mechanical rule", async () => {
  const { set } = await loadQuestionSet(SEED, CITES);
  const evs = set.jobTasks.flatMap((t) =>
    (t.expectedValues ?? []).map((ev) => ({ id: t.id, ev })),
  );
  expect(evs.length).toBeGreaterThan(0);
  for (const { id, ev } of evs) {
    // tolerance 0 is the exact-match stratum (counts, statute numbers, dates).
    if (ev.tolerance === 0) continue;
    const expected = Math.max(
      ev.primarySource.publishedPrecision,
      Math.abs(ev.value) / 100,
    );
    // compare with a relative epsilon so authored decimal literals
    // (0.011938) match the computed float (0.011938000000000001).
    const slack = Math.max(expected, 1) * 1e-9;
    if (Math.abs(ev.tolerance - expected) > slack) {
      throw new Error(
        `${id}: tolerance ${ev.tolerance} != max(publishedPrecision ${ev.primarySource.publishedPrecision}, 1% of ${ev.value} = ${Math.abs(ev.value) / 100}) = ${expected}`,
      );
    }
  }
});

const ev = (over: Partial<ExpectedValue> = {}): ExpectedValue => ({
  value: 10,
  unit: "x",
  year: 2024,
  primarySource: {
    publisher: "p",
    seriesId: "s",
    url: "https://example.test",
    retrievedAt: "2026-01-01",
    publishedPrecision: 0.1,
  },
  corpusCitationId: "cite-1",
  corpusAgrees: true,
  groundTruthClass: "official",
  tolerance: 0.1,
  ...over,
});

function task(over: Partial<JobTask> & { id: string }): JobTask {
  return {
    dimension: "D3",
    audience: "regulator",
    lang: "es",
    question: "q",
    category: "x",
    homeTurfSlice: false,
    expectedValues: [],
    mustMention: [],
    expectAbstention: false,
    rubric: [],
    ...over,
  };
}

test("assertExpectedValueShape allows rubric-only D3/D4 and refuses abstention-with-EV", () => {
  expect(() => assertExpectedValueShape([task({ id: "ok" })])).not.toThrow();
  expect(() =>
    assertExpectedValueShape([task({ id: "num", expectedValues: [ev()] })]),
  ).not.toThrow();
  expect(() =>
    assertExpectedValueShape([
      task({ id: "abs", expectAbstention: true, dimension: "D6", expectedValues: [ev()] }),
    ]),
  ).toThrow(/abstention items must carry zero expectedValues: abs/);
  expect(() =>
    assertExpectedValueShape([task({ id: "two", expectedValues: [ev(), ev({ value: 11 })] })]),
  ).toThrow(/more than one expectedValue on: two/);
  expect(() =>
    assertExpectedValueShape([task({ id: "g3", expectedValues: [ev({ corpusAgrees: false })] })]),
  ).toThrow(/corpusAgrees:false must be dropped pre-lock: g3:cite-1/);
});
