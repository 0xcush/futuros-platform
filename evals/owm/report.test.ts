import { expect, test } from "bun:test";
import type { ItemScoreRow } from "./types.js";
import {
  corpusLiftTests,
  decomposeModel,
  evItemIds,
  hallucinationReadout,
  pairBareCorpus,
  provenanceReadout,
  runLiftFamily,
  toOwmScoredRows,
} from "./report.js";
import type { JobTask } from "../h2h/types.js";

const ev = {
  value: 4.2,
  unit: "%",
  year: 2024,
  corpusCitationId: "x",
  corpusAgrees: true,
  groundTruthClass: "official" as const,
  tolerance: 0.1,
  primarySource: {
    publisher: "p",
    seriesId: "s",
    url: "u",
    retrievedAt: "t",
    publishedPrecision: 0.1,
  },
};

const staffEv = { ...ev, groundTruthClass: "staff-estimate" as const };

const mkTask = (over: Partial<JobTask> & { id: string }): JobTask => ({
  dimension: "D3",
  audience: "regulator",
  lang: "es",
  question: "q",
  category: "c",
  homeTurfSlice: false,
  expectedValues: [],
  mustMention: [],
  expectAbstention: false,
  rubric: [],
  ...over,
});

const base = (over: Partial<ItemScoreRow>): ItemScoreRow => ({
  modelId: "llama-3.3-70b",
  arm: "corpus",
  itemId: "a",
  dimension: "D3",
  correct: 1,
  unmatchedFigures: 0,
  materialFigures: 2,
  ...over,
});

test("evItemIds excludes staff-estimate and contested", () => {
  const tasks = [
    mkTask({ id: "official", expectedValues: [ev] }),
    mkTask({ id: "staff", expectedValues: [staffEv] }),
    mkTask({ id: "none" }),
  ];
  const ids = evItemIds(tasks);
  expect([...ids]).toEqual(["official"]);
});

test("toOwmScoredRows drops null correct — never zero-filled", () => {
  const ids = new Set(["a", "b"]);
  const rows = toOwmScoredRows(
    [
      base({ itemId: "a", correct: 1 }),
      base({ itemId: "b", correct: null }),
      base({ itemId: "c", correct: 0 }),
    ],
    ids,
  );
  expect(rows.map((r) => r.itemId)).toEqual(["a"]);
});

test("pairBareCorpus joins by item id and drops one-sided pairs", () => {
  const scored = toOwmScoredRows(
    [
      base({ itemId: "a", arm: "bare", correct: 0 }),
      base({ itemId: "a", arm: "corpus", correct: 1 }),
      base({ itemId: "b", arm: "bare", correct: 1 }),
    ],
    new Set(["a", "b"]),
  );
  const p = pairBareCorpus(scored, "llama-3.3-70b");
  expect(p.ids).toEqual(["a"]);
  expect(p.droppedIds).toEqual(["b"]);
});

test("decomposeModel attributes corpus when lift is material", () => {
  const scored = toOwmScoredRows(
    [
      base({ itemId: "a", arm: "bare", correct: 0 }),
      base({ itemId: "a", arm: "corpus", correct: 1 }),
      base({ itemId: "b", arm: "bare", correct: 0 }),
      base({ itemId: "b", arm: "corpus", correct: 1 }),
    ],
    new Set(["a", "b"]),
  );
  expect(decomposeModel(scored, "llama-3.3-70b").attribution).toBe("corpus");
  expect(decomposeModel(scored, "llama-3.3-70b").corpusLift).toBeCloseTo(1, 6);
});

test("hallucinationReadout normalises per 100 material figures", () => {
  const rows = [
    base({ unmatchedFigures: 1, materialFigures: 4 }),
    base({ itemId: "b", unmatchedFigures: 1, materialFigures: 6 }),
  ];
  const h = hallucinationReadout(rows, "llama-3.3-70b", "corpus");
  expect(h.material).toBe(10);
  expect(h.per100).toBeCloseTo(20, 6);
});

test("provenanceReadout aggregates citation and confirmValues", () => {
  const rows = [
    base({
      provenance: { claims: 4, traceable: 3, valuesConfirmed: 2, valuesChecked: 4 },
    }),
    base({
      itemId: "b",
      provenance: { claims: 2, traceable: 2, valuesConfirmed: 1, valuesChecked: 2 },
    }),
  ];
  const p = provenanceReadout(rows, "llama-3.3-70b");
  expect(p.citationResolution).toBeCloseTo(5 / 6, 6);
  expect(p.confirmValuesRate).toBeCloseTo(3 / 6, 6);
});

test("runLiftFamily applies Holm across models", () => {
  const scored = toOwmScoredRows(
    [
      base({ modelId: "m1", itemId: "a", arm: "bare", correct: 0 }),
      base({ modelId: "m1", itemId: "a", arm: "corpus", correct: 1 }),
      base({ modelId: "m2", itemId: "a", arm: "bare", correct: 1 }),
      base({ modelId: "m2", itemId: "a", arm: "corpus", correct: 1 }),
    ],
    new Set(["a"]),
  );
  const fam = runLiftFamily(scored, ["m1", "m2"]);
  expect(fam.familySize).toBe(2);
  expect(fam.tests[0].lift).toBeCloseTo(1, 6);
  expect(fam.tests[1].lift).toBeCloseTo(0, 6);
});

test("corpusLiftTests reports McNemar discordance counts", () => {
  const scored = toOwmScoredRows(
    [
      base({ itemId: "a", arm: "bare", correct: 0 }),
      base({ itemId: "a", arm: "corpus", correct: 1 }),
      base({ itemId: "b", arm: "bare", correct: 1 }),
      base({ itemId: "b", arm: "corpus", correct: 0 }),
    ],
    new Set(["a", "b"]),
  );
  const t = corpusLiftTests(scored, ["llama-3.3-70b"]).find((x) => x.dimension === "D3+D4")!;
  expect(t.b01).toBe(1);
  expect(t.b10).toBe(1);
  expect(t.testable).toBe(true);
});
