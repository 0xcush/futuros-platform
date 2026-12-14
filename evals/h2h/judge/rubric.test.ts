import { expect, test } from "bun:test";
import { buildJudgePrompt, parseVerdicts } from "./rubric.js";

test("prompt carries no arm labels or system names", () => {
  const p = buildJudgePrompt([
    { question: "q", answer: "respuesta de A", rubric: ["usefulness", "actionability"] },
  ]);
  expect(p).not.toMatch(/\barm\b/i);
  expect(p).not.toMatch(/latam-gpt|futuros|claude/i);
  expect(p).toContain("respuesta de A");
});

test("prompt carries the four v2 axes, bias guards and edge cases", () => {
  const p = buildJudgePrompt([{ question: "q", answer: "a", rubric: [] }]);
  for (const axis of [
    "decision_usefulness",
    "actionability",
    "jurisdictional_specificity",
    "epistemic_calibration",
  ]) {
    expect(p).toContain(axis);
  }
  // All five named bias guards (unnamed biases are the ones that operate).
  expect(p).toMatch(/length/i);
  expect(p).toMatch(/identify which system/i);
  expect(p).toMatch(/position/i);
  // Edge cases from spec §9.1.
  expect(p).toMatch(/truncated/i);
  expect(p).toMatch(/cap decision_usefulness at 1/i);
  // Rationale-before-scores with a quoted phrase.
  expect(p).toMatch(/rationale/i);
  expect(p).toMatch(/quot/i);
});

test("parses one verdict per item, order-aligned, v2 axes", () => {
  const raw = JSON.stringify({
    verdicts: [
      {
        id: "0",
        decision_usefulness: 3,
        actionability: 2,
        jurisdictional_specificity: 3,
        epistemic_calibration: 2,
        rationale: "cita la Ley 29733",
      },
      {
        id: "1",
        decision_usefulness: 1,
        actionability: 0,
        jurisdictional_specificity: 1,
        epistemic_calibration: 1,
        rationale: "vago",
      },
    ],
  });
  const v = parseVerdicts(raw, 2);
  expect(v).toHaveLength(2);
  expect(v[0].index).toBe(0);
  expect(v[0].decision_usefulness).toBe(3);
  expect(v[0].jurisdictional_specificity).toBe(3);
  expect(v[1].index).toBe(1);
  expect(v[1].epistemic_calibration).toBe(1);
});

test("a malformed judge response yields zeros, not a crash", () => {
  const v = parseVerdicts("not json at all", 2);
  expect(v).toHaveLength(2);
  expect(v[0].decision_usefulness).toBe(0);
  expect(v[0].actionability).toBe(0);
  expect(v[0].jurisdictional_specificity).toBe(0);
  expect(v[0].epistemic_calibration).toBe(0);
  expect(v[0].rationale).toMatch(/unparseable/i);
});

test("a wrong verdict count yields zeros too", () => {
  const raw = JSON.stringify({
    verdicts: [
      {
        id: "0",
        decision_usefulness: 3,
        actionability: 3,
        jurisdictional_specificity: 3,
        epistemic_calibration: 3,
        rationale: "ok",
      },
    ],
  });
  const v = parseVerdicts(raw, 2);
  expect(v).toHaveLength(2);
  expect(v[0].decision_usefulness).toBe(0);
  expect(v[0].rationale).toMatch(/unparseable/i);
});
