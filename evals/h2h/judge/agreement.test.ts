// evals/h2h/judge/agreement.test.ts
import { expect, test } from "bun:test";
import { blandAltman, cohensKappa, discardedJudgeFamilies, judgeIsTrustworthy, quadraticWeightedKappa } from "./agreement.js";

test("perfect agreement is kappa 1", () => {
  expect(cohensKappa([0, 1, 2, 3, 2], [0, 1, 2, 3, 2])).toBeCloseTo(1, 5);
});

test("chance-level agreement is near zero", () => {
  const a = [0, 1, 2, 3, 0, 1, 2, 3];
  const b = [3, 2, 1, 0, 3, 2, 1, 0];
  expect(cohensKappa(a, b)).toBeLessThan(0.1);
});

test("a judge below the threshold is not trustworthy", () => {
  expect(judgeIsTrustworthy(0.59)).toBe(false);
  expect(judgeIsTrustworthy(0.60)).toBe(true);
});

test("mismatched lengths throw rather than silently truncating", () => {
  expect(() => cohensKappa([1, 2], [1])).toThrow(/length/i);
});

test("quadratic-weighted kappa credits near-misses more than unweighted kappa", () => {
  const a = [0, 1, 2, 3, 2, 1];
  const b = [0, 1, 3, 2, 2, 1]; // two off-by-one disagreements
  const unweighted = cohensKappa(a, b);
  const weighted = quadraticWeightedKappa(a, b);
  expect(weighted).toBeGreaterThan(unweighted);
  expect(weighted).toBeGreaterThan(0.6);
});

test("quadratic-weighted kappa is 0 when both raters are constant", () => {
  expect(quadraticWeightedKappa([2, 2, 2], [2, 2, 2])).toBe(0);
});

test("Bland–Altman mean diff is zero on identical raters; n=1 leaves SD NaN", () => {
  const same = blandAltman([1, 2, 3, 2], [1, 2, 3, 2]);
  expect(same.meanDiff).toBe(0);
  expect(same.sd).toBe(0);
  expect(same.loa.lo).toBe(0);
  expect(same.loa.hi).toBe(0);
  const one = blandAltman([2], [1]);
  expect(one.meanDiff).toBe(1);
  expect(Number.isNaN(one.sd)).toBe(true);
});

test("F-D: kappa below 0.60 discards that judge family", () => {
  expect(discardedJudgeFamilies({ gpt: 0.72, gemini: 0.41 })).toEqual(["gemini"]);
  expect(discardedJudgeFamilies({ gpt: 0.60, gemini: 0.61 })).toEqual([]);
});
