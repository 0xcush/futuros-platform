import { expect, test } from "bun:test";
import { assertJudgeModelAllowed, enableThirdJudge, JUDGE_MODELS, OPENROUTER_JUDGE_MODELS, THIRD_JUDGE_CANDIDATES, judgeModel } from "./cursor-models.js";
import { probeJudgeJson, PROBE_ITEM } from "./probe.js";

test("pinned judges are GPT-family and Gemini-family, never Claude", () => {
  expect(JUDGE_MODELS.gpt).toMatch(/gpt/i);
  expect(JUDGE_MODELS.gemini).toMatch(/gemini/i);
  expect(judgeModel("gpt")).not.toMatch(/claude|anthropic/i);
  expect(judgeModel("gemini")).not.toMatch(/claude|anthropic/i);
  expect(OPENROUTER_JUDGE_MODELS.gpt).toMatch(/gpt/i);
  expect(OPENROUTER_JUDGE_MODELS.gemini).toMatch(/gemini/i);
  expect(judgeModel("gpt", "openrouter")).not.toMatch(/claude|anthropic/i);
});

test("Claude slugs are refused", () => {
  expect(() => assertJudgeModelAllowed("claude-opus-5-thinking-high")).toThrow(/never judge/);
  expect(() => assertJudgeModelAllowed("anthropic/claude-sonnet-4.6")).toThrow(/never judge/);
});

test("probeJudgeJson accepts a clean verdict and rejects a zero-filled missing axis", () => {
  const ok = JSON.stringify({
    verdicts: [{
      id: PROBE_ITEM.id,
      rationale: 'quotes "77.8 años"',
      decision_usefulness: 2,
      actionability: 1,
      jurisdictional_specificity: 2,
      epistemic_calibration: 2,
    }],
  });
  expect(probeJudgeJson(ok)).toEqual({ ok: true, n: 1 });
  expect(probeJudgeJson("not json").ok).toBe(false);
  expect(probeJudgeJson(JSON.stringify({
    verdicts: [{
      id: "probe-001",
      rationale: "x",
      decision_usefulness: 2,
      actionability: 1,
      jurisdictional_specificity: 2,
    }],
  })).ok).toBe(false);
});

test("third judge family scaffolding is non-Anthropic and refuses Claude plus seated families", () => {
  expect(THIRD_JUDGE_CANDIDATES.deepseek).toMatch(/deepseek/i);
  expect(enableThirdJudge("deepseek").slug).not.toMatch(/claude|anthropic|gpt|gemini/i);
  expect(() => enableThirdJudge("qwen", "anthropic/claude-sonnet-4.6")).toThrow(/never judge/);
  expect(() => enableThirdJudge("qwen", "openai/gpt-4o")).toThrow(/distinct from the seated/);
});
