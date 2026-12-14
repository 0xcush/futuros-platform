import { expect, test } from "bun:test";
import { bundleBlindIds, goldBands, rowsToJudgeExport } from "./run.js";
import { judgedCellKeys, skipJudgedRows } from "../analyze.js";
import { assertJudgeModelAllowed, judgeModel, OPENROUTER_JUDGE_MODELS } from "./cursor-models.js";
import { exportJudgeBundles } from "./export.js";
import type { QuestionSet } from "../types.js";

const set: QuestionSet = {
  version: "test",
  seed: 1,
  anchors: [],
  jobTasks: [{
    id: "d3-reg-x-001",
    dimension: "D3",
    audience: "regulator",
    lang: "es",
    question: "¿Cuál es la cifra?",
    category: "test",
    homeTurfSlice: false,
    expectedValues: [],
    mustMention: [],
    expectAbstention: false,
    rubric: ["nombra la cifra"],
  }],
};

test("OpenRouter judges are GPT and Gemini, never Claude", () => {
  expect(OPENROUTER_JUDGE_MODELS.gpt).toMatch(/gpt/i);
  expect(OPENROUTER_JUDGE_MODELS.gemini).toMatch(/gemini/i);
  expect(judgeModel("gpt", "openrouter")).not.toMatch(/claude|anthropic/i);
  expect(judgeModel("gemini", "openrouter")).not.toMatch(/claude|anthropic/i);
  expect(() => assertJudgeModelAllowed("anthropic/claude-sonnet-4.6")).toThrow(/never judge/);
});

test("rowsToJudgeExport drops anchors and empty answers", () => {
  const rows = rowsToJudgeExport([
    { id: "d3-reg-x-001", arm: "A", framing: "matched", text: "77.8" },
    { id: "d3-reg-x-001", arm: "B", framing: "matched", text: "   " },
    { id: "d1-global-mmlu-x", arm: "A", framing: "matched", text: "B" },
  ], set);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.id).toBe("d3-reg-x-001");
});

test("bundleBlindIds matches export order and golds stay in the map only", () => {
  const { bundles, map } = exportJudgeBundles([{
    id: "d3-reg-x-001",
    arm: "A",
    framing: "matched",
    question: "q",
    answer: "a",
    rubric: [],
  }], 20260823, 5);
  const ids = bundleBlindIds(bundles[0]!);
  expect(ids.length).toBeGreaterThan(1);
  expect(ids.every((id) => id in map)).toBe(true);
  const golds = goldBands(map);
  expect(Object.keys(golds).length).toBeGreaterThan(0);
  expect(bundles[0]!).not.toContain("gold-1");
});

test("judgedCellKeys reads real map entries only", () => {
  const keys = judgedCellKeys({
    "item-001": { kind: "real", id: "d3-reg-x-001", arm: "A" },
    "item-002": { kind: "gold", goldId: "gold-1" },
  });
  expect([...keys]).toEqual(["d3-reg-x-001:A"]);
  expect(skipJudgedRows([{ id: "d3-reg-x-001", arm: "A" }, { id: "d3-reg-x-001", arm: "B" }], keys)).toEqual([
    { id: "d3-reg-x-001", arm: "B" },
  ]);
});
