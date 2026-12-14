// evals/h2h/pilot.test.ts
import { expect, test } from "bun:test";
import {
  AFFORDABILITY_MULTIPLIER,
  MODEL_CALL_ALLOCATION_USD,
  OBSERVED_TRANSPORT_FAILURE_RATE,
  TRANSPORT_FAILURE_RATE_WILSON_HI,
  projectCost,
  retryMultiplier,
} from "./pilot.js";
import { R1_RETRY_CAP } from "./r1-pilot.js";

/** No retries — isolates the pre-§5.2 arithmetic in tests that predate it. */
const NO_RETRY = { transportFailureRate: 0 } as const;

// claude-sonnet-4-6: $3/M input, $15/M output, cache reads ~0.1x input.
test("projects native arm B cost from measured usage", () => {
  const samples = Array.from({ length: 10 }, () => ({
    inputTokens: 100_000, cacheReadTokens: 20_000, outputTokens: 3_000,
  }));
  const p = projectCost(samples, { anchorAB: 400, matchedAB: 320, nativeAB: 320 });
  // per question: (100k * 3 + 20k * 0.3 + 3k * 15) / 1e6 = 0.351
  expect(p.perQuestionUsd).toBeCloseTo(0.351, 3);
  expect(p.cacheHitRate).toBeCloseTo(20_000 / 120_000, 3);
});

test("flags a breach of the $300 allocation", () => {
  const samples = Array.from({ length: 10 }, () => ({
    inputTokens: 400_000, cacheReadTokens: 0, outputTokens: 8_000,
  }));
  const p = projectCost(samples, { anchorAB: 400, matchedAB: 320, nativeAB: 320 });
  expect(p.withinBudget).toBe(false);
});

test("zero cache reads surface as a zero hit rate", () => {
  const p = projectCost(
    [{ inputTokens: 50_000, cacheReadTokens: 0, outputTokens: 1_000 }],
    { anchorAB: 400, matchedAB: 320, nativeAB: 320 },
  );
  expect(p.cacheHitRate).toBe(0);
});

/** perQuestionUsd alone cannot detect a change to the allocation constant or to
 *  the anchor/matched cost ratios — totalUsd is the number the budget gate reads,
 *  so it is pinned explicitly. Arithmetic, from perQuestionUsd = 0.351:
 *    native  320 × 0.351                        = 112.32
 *    anchor  400 × 0.351 × (19/400) ÷ (72/320)  =  29.64
 *    matched 320 × 0.351 × (13/320) ÷ (72/320)  =  20.28
 *                                          total = 162.24 */
test("baseUsd is pinned: allocation constant and anchor/matched ratios", () => {
  const samples = Array.from({ length: 10 }, () => ({
    inputTokens: 100_000, cacheReadTokens: 20_000, outputTokens: 3_000,
  }));
  const p = projectCost(samples, { anchorAB: 400, matchedAB: 320, nativeAB: 320 }, NO_RETRY);
  // The retry-free line is unchanged by §5.2 — it is still the spec §10 figure.
  expect(p.baseUsd).toBeCloseTo(162.24, 6);
  expect(p.totalUsd).toBeCloseTo(162.24, 6); // no retries → total is base
  expect(p.withinBudget).toBe(false); // 162.24 > the $149.40 ceiling
});

// ───────────────────────────── §5.2.e.1 — the gate is no longer retry-blind

/** Usage that bills exactly $1 per native call, so a `nativeAB` count reads
 *  directly as dollars and the boundary arithmetic is legible. */
const ONE_DOLLAR_CALL = [{ inputTokens: 0, cacheReadTokens: 0, outputTokens: 1e6 / 15 }];
const NATIVE_ONLY = (n: number) => ({ anchorAB: 0, matchedAB: 0, nativeAB: n });

test("the gate now sits at the §5.2.a/b ceiling, NOT the bare allocation", () => {
  expect(MODEL_CALL_ALLOCATION_USD).toBe(104.4);
  expect(AFFORDABILITY_MULTIPLIER).toBe(1.431);
  // The reserve-inclusive x2.149 is explicitly NOT the ceiling (§5.2.b).
  expect(AFFORDABILITY_MULTIPLIER).not.toBeCloseTo(2.149, 3);

  const ceiling = MODEL_CALL_ALLOCATION_USD * AFFORDABILITY_MULTIPLIER;
  expect(ceiling).toBeCloseTo(149.3964, 4);

  // Spend above the allocation but below the ceiling: allowed, and the
  // unallocated draw is visible rather than silent.
  const drawing = projectCost(ONE_DOLLAR_CALL, NATIVE_ONLY(120), NO_RETRY);
  expect(drawing.withinAllocation).toBe(false);
  expect(drawing.withinBudget).toBe(true);
  expect(drawing.ruling).toMatch(/unallocated line/);
  expect(drawing.ruling).toMatch(/reserve stays untouched/);
});

/** ONE native call billed at exactly `usd`. Sizing a single call is exact in
 *  floating point where scaling a count is not — `n × perQuestion` accumulates
 *  error that straddles the boundary and would make an "at the ceiling" test
 *  report whichever side the rounding fell on. */
const callCosting = (usd: number) => [
  { inputTokens: 0, cacheReadTokens: 0, outputTokens: (usd * 1e6) / 15 },
];
const ONE_CALL = { anchorAB: 0, matchedAB: 0, nativeAB: 1 };

test("the ×1.431 boundary: at, just below, and just above", () => {
  const ceiling = MODEL_CALL_ALLOCATION_USD * AFFORDABILITY_MULTIPLIER; // 149.3964

  const below = projectCost(callCosting(ceiling - 0.01), ONE_CALL, NO_RETRY);
  expect(below.totalUsd).toBeLessThan(ceiling);
  expect(below.withinBudget).toBe(true);

  // Exactly at the ceiling — the gate is inclusive, and this lands on the
  // boundary bit-for-bit rather than near it.
  const at = projectCost(callCosting(ceiling), ONE_CALL, NO_RETRY);
  expect(at.totalUsd).toBe(ceiling);
  expect(at.ceilingUsd).toBe(ceiling);
  expect(at.withinBudget).toBe(true);

  const above = projectCost(callCosting(ceiling + 0.01), ONE_CALL, NO_RETRY);
  expect(above.totalUsd).toBeGreaterThan(ceiling);
  expect(above.withinBudget).toBe(false);
  expect(above.ruling).toMatch(/THE RUN DOES NOT START/);
});

test("the allocation boundary is reported separately from the ceiling", () => {
  // Exactly $104.40 — inside the allocation, so no unallocated draw.
  const at = projectCost(callCosting(MODEL_CALL_ALLOCATION_USD), ONE_CALL, NO_RETRY);
  expect(at.totalUsd).toBe(MODEL_CALL_ALLOCATION_USD);
  expect(at.withinAllocation).toBe(true);
  expect(at.withinBudget).toBe(true);
  expect(at.ruling).toMatch(/drawing nothing from the \$45 unallocated line/);

  const over = projectCost(callCosting(MODEL_CALL_ALLOCATION_USD + 0.01), ONE_CALL, NO_RETRY);
  expect(over.withinAllocation).toBe(false);
  expect(over.withinBudget).toBe(true);
});

test("a projection affordable WITHOUT retries can be unaffordable WITH them", () => {
  // $140 base sits under the $149.40 ceiling; x1.2918 puts it over. This is the
  // exact case a retry-blind gate would have waved through.
  const counts = NATIVE_ONLY(140);
  expect(projectCost(ONE_DOLLAR_CALL, counts, NO_RETRY).withinBudget).toBe(true);

  const withRetries = projectCost(ONE_DOLLAR_CALL, counts);
  expect(withRetries.baseUsd).toBeCloseTo(140, 6);
  expect(withRetries.totalUsd).toBeGreaterThan(149.3964);
  expect(withRetries.withinBudget).toBe(false);
});

test("the retry multiplier is 1 + p + p² — §P.4.3.c's cap of 2, and it agrees with the driver", () => {
  expect(retryMultiplier(0)).toBe(1);
  expect(retryMultiplier(0.05)).toBeCloseTo(1.0525, 6);
  expect(retryMultiplier(TRANSPORT_FAILURE_RATE_WILSON_HI)).toBeCloseTo(1.2918, 4);
  expect(retryMultiplier(1)).toBe(3); // the x3 arithmetic worst case
  // The cap is declared in two places; they must not drift.
  expect(R1_RETRY_CAP).toBe(2);
  expect(retryMultiplier(0.5)).toBeCloseTo(retryMultiplier(0.5, R1_RETRY_CAP), 12);
  expect(() => retryMultiplier(-0.1)).toThrow(/0\.\.1/);
  expect(() => retryMultiplier(1.5)).toThrow(/0\.\.1/);
});

test("the DEFAULT rate is the Wilson upper bound, not the 1-of-20 point estimate", () => {
  const p = projectCost(ONE_DOLLAR_CALL, NATIVE_ONLY(100));
  expect(OBSERVED_TRANSPORT_FAILURE_RATE).toBe(0.05);
  expect(p.transportFailureRate).toBe(TRANSPORT_FAILURE_RATE_WILSON_HI);
  expect(p.transportFailureRate).not.toBe(OBSERVED_TRANSPORT_FAILURE_RATE);
  // §5.2.c: "the defensible upper end is x1.29, not x1.05."
  expect(p.retryMultiplier).toBeCloseTo(1.2918, 4);
  expect(p.totalUsd).toBeCloseTo(129.18, 2);
});

test("the projection names WHICH §5.2.e decision point it is evaluating", () => {
  const over = NATIVE_ONLY(200);
  const phase0 = projectCost(ONE_DOLLAR_CALL, over, { ...NO_RETRY, decisionPoint: "phase-0" });
  expect(phase0.decisionPoint).toBe("phase-0");
  expect(phase0.ruling).toMatch(/§5\.2\.e\.1/);
  // The pre-declared reduction order, in order, so it cannot be reordered later.
  expect(phase0.ruling).toMatch(/D1, then the D2 anchor, then D6/);
  expect(phase0.ruling).toMatch(/never dropping items within one/);

  const midRun = projectCost(ONE_DOLLAR_CALL, over, { ...NO_RETRY, decisionPoint: "mid-run" });
  expect(midRun.decisionPoint).toBe("mid-run");
  expect(midRun.ruling).toMatch(/§5\.2\.e\.2/);
  expect(midRun.ruling).toMatch(/HALT AT A PHASE BOUNDARY/);
  expect(midRun.ruling).toMatch(/NO partially completed phase enters any analysis/);
  // A phase-0 refusal and a mid-run halt must never read the same.
  expect(midRun.ruling).not.toBe(phase0.ruling);

  // Default is phase-0: projectCost exists to serve §5.2.e.1.
  expect(projectCost(ONE_DOLLAR_CALL, over, NO_RETRY).decisionPoint).toBe("phase-0");
});

/** A wholly empty usage sample — the arm reported no tokens at all — must not
 *  divide by zero. This is the denom === 0 branch; the existing zero-cache test
 *  still has 50k input tokens, so it never reaches it. */
test("an all-zero usage sample yields zero cost and a zero hit rate, not NaN", () => {
  const p = projectCost(
    [{ inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 }],
    { anchorAB: 400, matchedAB: 320, nativeAB: 320 },
  );
  expect(p.perQuestionUsd).toBe(0);
  expect(p.totalUsd).toBe(0);
  expect(p.cacheHitRate).toBe(0);
  expect(Number.isNaN(p.cacheHitRate)).toBe(false);
  expect(p.withinBudget).toBe(true);
});
