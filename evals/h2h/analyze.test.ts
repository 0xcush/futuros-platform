import { expect, test } from "bun:test";
import {
  asRowArray,
  dedupeAbRows,
  dropForbiddenD1Arms,
  formatReport,
  harvestEvidence,
  ingestAbResults,
  judgeSliceFor,
  mergeJudgePacks,
  namespaceJudgeDir,
  rowsByDimension,
  skipJudgedRows,
  summarizeJudges,
  summarizeJudgesBySlice,
} from "./analyze.js";
import { runPrimaryFamily } from "./orchestrate.js";
import { decompose, toScoredRows } from "./report.js";
import type { JobTask, QuestionSet } from "./types.js";

function task(over: Partial<JobTask> = {}): JobTask {
  return {
    id: "d3-reg-x-001",
    dimension: "D3",
    audience: "regulator",
    lang: "es",
    question: "¿Cuál es la cifra?",
    category: "test",
    homeTurfSlice: false,
    expectedValues: [{
      value: 77.8,
      unit: "years",
      year: 2023,
      primarySource: {
        publisher: "World Bank",
        seriesId: "SP.DYN.LE00.IN",
        url: "https://example.test",
        retrievedAt: "2026-08-24",
        publishedPrecision: 0.1,
      },
      corpusCitationId: "wb-test",
      corpusAgrees: true,
      groundTruthClass: "official",
      tolerance: 0.1,
    }],
    mustMention: [],
    expectAbstention: false,
    rubric: [],
    ...over,
  };
}

const set: QuestionSet = { version: "test", seed: 1, jobTasks: [task()], anchors: [] };

test("ingestAbResults scores a matching figure and drops empty text", () => {
  const r = ingestAbResults([
    { id: "d3-reg-x-001", arm: "A", framing: "matched", text: "La cifra es 77.8 años." },
    { id: "d3-reg-x-001", arm: "B", framing: "matched", text: "" },
  ], set);
  expect(r.outcomes).toHaveLength(1);
  expect(r.outcomes[0]!.numeric?.correct).toBe(1);
  expect(r.dropped).toHaveLength(1);
  expect(r.dropped[0]!.failureClass).toBe("empty_generation");
});

test("asRowArray accepts a bare list or a {rows} wrapper", () => {
  expect(asRowArray<number>([1, 2])).toEqual([1, 2]);
  expect(asRowArray<number>({ rows: [3] })).toEqual([3]);
  expect(asRowArray<number>({})).toEqual([]);
});

test("dropForbiddenD1Arms removes B/D on D1 ids and keeps C", () => {
  const d1Set: QuestionSet = {
    version: "test",
    seed: 1,
    jobTasks: [],
    anchors: [{
      id: "d1-x",
      dimension: "D1",
      source: "x",
      lang: "es",
      question: "q",
      choices: ["a", "b"],
      answer: 0,
    }],
  };
  const kept = dropForbiddenD1Arms([
    { id: "d1-x", arm: "A" as const },
    { id: "d1-x", arm: "C" as const },
    { id: "d1-x", arm: "B" as const },
    { id: "d1-x", arm: "D" as const },
    { id: "d3-y", arm: "D" as const },
  ], d1Set);
  expect(kept.map((r) => `${r.id}:${r.arm}`)).toEqual(["d1-x:A", "d1-x:C", "d3-y:D"]);
});

test("dedupeAbRows keeps one row per id+arm", () => {
  const rows = dedupeAbRows([
    { id: "x", arm: "B", framing: "matched", text: "old" },
    { id: "x", arm: "B", framing: "matched", text: "new" },
    { id: "x", arm: "A", framing: "matched", text: "a" },
  ]);
  expect(rows).toHaveLength(2);
  expect(rows.find((r) => r.arm === "B")?.text).toBe("new");
});

test("harvestEvidence keeps only non-empty arm-B packets", () => {
  const ev = harvestEvidence([
    { id: "d3-reg-x-001", arm: "A", framing: "matched", text: "x", evidence: "should ignore" },
    { id: "d3-reg-x-001", arm: "B", framing: "matched", text: "x", evidence: "packet" },
    { id: "other", arm: "B", framing: "matched", text: "x", evidence: "   " },
  ]);
  expect(ev).toEqual({ "d3-reg-x-001": "packet" });
});

test("formatReport names every dimension and never invents D scores", () => {
  const scored = toScoredRows([
    { id: "d3-reg-x-001", dimension: "D3", arm: "A", framing: "matched", numeric: { correct: 1 } },
    { id: "d3-reg-x-001", dimension: "D3", arm: "B", framing: "matched", numeric: { correct: 1 } },
  ]);
  const family = runPrimaryFamily(rowsByDimension(scored, set));
  const md = formatReport({
    lockSha: "abc",
    scored,
    family,
    decomp: decompose(scored),
    accounting: {
      scored: 2,
      harnessFailures: 0,
      deploymentFailures: 0,
      rankingFailures: 0,
      dropped: 0,
      packetFitRate: null,
      packetFitConsidered: 0,
    },
    droppedAb: 0,
    provenanceB: { claims: 0, traceable: 0, valuesConfirmed: 0, valuesChecked: 0 },
  });
  expect(md).toContain("D3");
  expect(md).toContain("dropped and counted");
  expect(md).toContain("Claude never judges");
});

test("namespaceJudgeDir + mergeJudgePacks keep colliding blind ids apart", () => {
  const a = namespaceJudgeDir("ev", { "item-001": { kind: "real", arm: "A", id: "d3-a" } }, {
    gpt: { verdicts: [{ blindId: "item-001", decision_usefulness: 1 }] },
  });
  const b = namespaceJudgeDir("fill", { "item-001": { kind: "real", arm: "B", id: "ht-b" } }, {
    gpt: { verdicts: [{ blindId: "item-001", decision_usefulness: 3 }] },
  });
  const merged = mergeJudgePacks([a, b]);
  expect(merged.map["ev:item-001"]?.arm).toBe("A");
  expect(merged.map["fill:item-001"]?.arm).toBe("B");
  expect(merged.families.gpt?.verdicts.map((v) => v.blindId)).toEqual(["ev:item-001", "fill:item-001"]);
  const means = summarizeJudges(merged.map, merged.families);
  expect(means.gpt?.A?.n).toBe(1);
  expect(means.gpt?.B?.n).toBe(1);
});

test("summarizeJudgesBySlice isolates home-turf from D3", () => {
  const htSet: QuestionSet = {
    version: "test",
    seed: 1,
    jobTasks: [
      task({ id: "ht-x", homeTurfSlice: true, dimension: "D4", expectedValues: [] }),
      task({ id: "d3-reg-x-001" }),
    ],
    anchors: [],
  };
  expect(judgeSliceFor("ht-x", htSet)).toBe("HT");
  expect(judgeSliceFor("d3-reg-x-001", htSet)).toBe("D3");
  const map = {
    "i-1": { kind: "real" as const, arm: "A" as const, id: "ht-x" },
    "i-2": { kind: "real" as const, arm: "A" as const, id: "d3-reg-x-001" },
  };
  const families = {
    gpt: {
      verdicts: [
        { blindId: "i-1", decision_usefulness: 3, actionability: 1, jurisdictional_specificity: 2, epistemic_calibration: 2 },
        { blindId: "i-2", decision_usefulness: 1, actionability: 0, jurisdictional_specificity: 1, epistemic_calibration: 1 },
      ],
    },
  };
  const by = summarizeJudgesBySlice(map, families, htSet);
  expect(by.HT?.gpt?.A?.n).toBe(1);
  expect(by.HT?.gpt?.A?.decision_usefulness).toBe(3);
  expect(by.D3?.gpt?.A?.decision_usefulness).toBe(1);
});

test("skipJudgedRows drops already-scored cells", () => {
  const kept = skipJudgedRows([
    { id: "ht-x", arm: "A" },
    { id: "ht-x", arm: "B" },
  ], new Set(["ht-x:A"]));
  expect(kept).toEqual([{ id: "ht-x", arm: "B" }]);
});
