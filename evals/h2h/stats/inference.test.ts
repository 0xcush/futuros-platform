import { expect, test } from "bun:test";
import * as m from "./inference.js";
import {
  PRIMARY_FAMILY,
  holmBonferroni,
  mcnemarExact,
  minimumDetectableEffect,
  pairedBootstrapCI,
  pairedRiskDifference,
} from "./inference.js";

// ---------------------------------------------------------------------------
// pairedBootstrapCI (kept from the original brief, unchanged)
// ---------------------------------------------------------------------------

test("bootstrap CI brackets a real difference and excludes zero", () => {
  const a = Array.from({ length: 100 }, (_, i) => (i < 90 ? 1 : 0));
  const b = Array.from({ length: 100 }, (_, i) => (i < 50 ? 1 : 0));
  const r = pairedBootstrapCI(a, b, { resamples: 2000, seed: 42 });
  expect(r.diff).toBeCloseTo(0.4, 2);
  expect(r.lo).toBeGreaterThan(0);
  expect(r.hi).toBeLessThan(1);
});

test("bootstrap CI includes zero when arms are identical", () => {
  const a = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0];
  const r = pairedBootstrapCI(a, [...a], { resamples: 2000, seed: 7 });
  expect(r.diff).toBe(0);
  expect(r.lo).toBeLessThanOrEqual(0);
  expect(r.hi).toBeGreaterThanOrEqual(0);
});

test("bootstrap is deterministic for a fixed seed", () => {
  const a = [1, 1, 0, 1, 0, 0, 1, 1];
  const b = [0, 1, 0, 0, 0, 1, 1, 0];
  const x = pairedBootstrapCI(a, b, { resamples: 500, seed: 99 });
  const y = pairedBootstrapCI(a, b, { resamples: 500, seed: 99 });
  expect(x).toEqual(y);
});

// ---------------------------------------------------------------------------
// pairedRiskDifference — the named wrapper the report layer imports
// ---------------------------------------------------------------------------

test("pairedRiskDifference matches pairedBootstrapCI for the same seed", () => {
  const a = [1, 1, 0, 1, 0, 0, 1, 1, 1, 0];
  const b = [0, 1, 0, 0, 0, 1, 1, 0, 1, 0];
  const rd = pairedRiskDifference(a, b, { resamples: 1000, seed: 13 });
  const ci = pairedBootstrapCI(a, b, { resamples: 1000, seed: 13 });
  expect(rd).toEqual(ci);
  expect(rd.diff).toBeCloseTo(0.2, 10); // mean(a)=0.6, mean(b)=0.4
});

// ---------------------------------------------------------------------------
// mcnemarExact — exact conditional binomial, two-sided, no correction
// ---------------------------------------------------------------------------

test("mcnemarExact: b01=1, b10=5 gives the exact two-sided p", () => {
  // 5 items a=1,b=0 (b10); 1 item a=0,b=1 (b01); 4 concordant.
  const a = [1, 1, 1, 1, 1, 0, 1, 1, 0, 0];
  const b = [0, 0, 0, 0, 0, 1, 1, 1, 0, 0];
  const r = mcnemarExact(a, b);
  expect(r.b10).toBe(5);
  expect(r.b01).toBe(1);
  // Hand computation: n = 6, k = min(1,5) = 1.
  // P(X<=1 | n=6, p=0.5) = (C(6,0)+C(6,1)) / 2^6 = (1+6)/64 = 7/64.
  // p = 2 * 7/64 = 14/64 = 0.21875 exactly.
  expect(r.pValue).toBeCloseTo(0.21875, 6);
  expect(r.oddsRatio).toBe(5); // b10/b01 = 5/1
});

test("mcnemarExact: b01=0, b10=8 — one-directional split", () => {
  // 8 items a=1,b=0; 2 concordant; no a=0,b=1.
  const a = [1, 1, 1, 1, 1, 1, 1, 1, 1, 0];
  const b = [0, 0, 0, 0, 0, 0, 0, 0, 1, 0];
  const r = mcnemarExact(a, b);
  expect(r.b01).toBe(0);
  expect(r.b10).toBe(8);
  // Hand computation: n = 8, k = 0. P(X<=0) = 1/2^8 = 1/256.
  // p = 2/256 = 0.0078125 exactly.
  expect(r.pValue).toBeCloseTo(0.0078125, 6);
  expect(r.oddsRatio).toBe(Infinity);
  // Clopper–Pearson lower for x=8, n=8: p_lo = 0.025^(1/8) ≈ 0.63058,
  // so OR lower = 0.63058/0.36942 ≈ 1.7069 — strictly above 1.
  expect(r.orCI.lo).toBeGreaterThan(1);
  expect(r.orCI.lo).toBeCloseTo(1.7069, 2);
  expect(r.orCI.hi).toBe(Infinity); // x = n → CP upper is 1 → OR upper Infinity
});

test("mcnemarExact: symmetric discordance b01=b10=3 clamps to p=1", () => {
  const a = [1, 1, 1, 0, 0, 0, 1, 0];
  const b = [0, 0, 0, 1, 1, 1, 1, 0];
  const r = mcnemarExact(a, b);
  expect(r.b01).toBe(3);
  expect(r.b10).toBe(3);
  // Hand computation: n = 6, k = 3. P(X<=3) = (1+6+15+20)/64 = 42/64.
  // 2 * 42/64 = 1.3125 → clamped to 1.
  expect(r.pValue).toBe(1);
  expect(r.oddsRatio).toBe(1);
});

test("mcnemarExact: no discordant pairs → p=1, OR NaN", () => {
  const a = [1, 0, 1, 0];
  const r = mcnemarExact(a, [...a]);
  expect(r.b01).toBe(0);
  expect(r.b10).toBe(0);
  expect(r.pValue).toBe(1);
  expect(r.oddsRatio).toBeNaN();
});

test("mcnemarExact OR CI: b01=2, b10=10 excludes 1 (exact p < 0.05)", () => {
  // Exact p: n=12, k=2, P(X<=2) = (1+12+66)/4096 = 79/4096; p = 158/4096 ≈ 0.03857.
  const a = [...Array(10).fill(1), 0, 0, 1, 1];
  const b = [...Array(10).fill(0), 1, 1, 1, 1];
  const r = mcnemarExact(a, b);
  expect(r.b10).toBe(10);
  expect(r.b01).toBe(2);
  expect(r.pValue).toBeCloseTo(158 / 4096, 6);
  expect(r.pValue).toBeLessThan(0.05);
  // Central exact test ↔ Clopper–Pearson duality: p < 0.05 → CI excludes OR=1.
  expect(r.orCI.lo).toBeGreaterThan(1);
  expect(r.orCI.hi).toBeGreaterThan(r.orCI.lo);
});

test("mcnemarExact OR CI: b01=5, b10=6 includes 1 (p = 1)", () => {
  // n=11, k=5: P(X<=5) = (1+11+55+165+330+462)/2048 = 1024/2048 = 0.5 → p = 1.
  const a = [...Array(6).fill(1), ...Array(5).fill(0)];
  const b = [...Array(6).fill(0), ...Array(5).fill(1)];
  const r = mcnemarExact(a, b);
  expect(r.b10).toBe(6);
  expect(r.b01).toBe(5);
  expect(r.pValue).toBe(1);
  expect(r.orCI.lo).toBeLessThan(1);
  expect(r.orCI.hi).toBeGreaterThan(1);
});

test("mcnemarExact stays finite and exact at large n (log-space)", () => {
  // n = 2000 discordant pairs, balanced: p must be exactly 1, not NaN/0.
  const a = [...Array(1000).fill(1), ...Array(1000).fill(0)];
  const b = [...Array(1000).fill(0), ...Array(1000).fill(1)];
  const r = mcnemarExact(a, b);
  expect(r.pValue).toBe(1);
  // Heavily lopsided: 1300 vs 700 → p far below 0.05 but a valid number > 0.
  const a2 = [...Array(1300).fill(1), ...Array(700).fill(0)];
  const b2 = [...Array(1300).fill(0), ...Array(700).fill(1)];
  const r2 = mcnemarExact(a2, b2);
  expect(r2.pValue).toBeGreaterThan(0);
  expect(r2.pValue).toBeLessThan(1e-6);
});

// ---------------------------------------------------------------------------
// cohensH must NOT exist (MF3: wrong statistic for a paired design)
// ---------------------------------------------------------------------------

test("module does not export cohensH", () => {
  expect("cohensH" in m).toBe(false);
});

// ---------------------------------------------------------------------------
// holmBonferroni (kept from the original brief) + 17-test primary family (MF5)
// ---------------------------------------------------------------------------

test("holmBonferroni rejects fewer hypotheses than uncorrected alpha would", () => {
  const ps = [0.001, 0.02, 0.03, 0.04];
  const rejected = holmBonferroni(ps, 0.05);
  expect(rejected[0]).toBe(true);
  expect(rejected[3]).toBe(false);
});

test("PRIMARY_FAMILY is exactly the 17 pre-registered triples", () => {
  expect(PRIMARY_FAMILY.length).toBe(17);
  // Composition per prereg §4: D1×1, D2×4, D3×4, D4×4, D6×4.
  const byDim = (d: string) => PRIMARY_FAMILY.filter((t) => t.dimension === d).length;
  expect(byDim("D1")).toBe(1);
  expect(byDim("D2")).toBe(4);
  expect(byDim("D3")).toBe(4);
  expect(byDim("D4")).toBe(4);
  expect(byDim("D5")).toBe(0);
  expect(byDim("D6")).toBe(4);
  // No duplicate triples.
  const keys = new Set(PRIMARY_FAMILY.map((t) => `${t.dimension}|${t.contrast}|${t.metric}`));
  expect(keys.size).toBe(17);
  // holmBonferroni over the full family returns one flag per test.
  const flags = holmBonferroni(PRIMARY_FAMILY.map(() => 0.5));
  expect(flags.length).toBe(17);
});

// ---------------------------------------------------------------------------
// minimumDetectableEffect — discordance-rate parameterisation (MF11)
// ---------------------------------------------------------------------------

test("MDE hand-computed reference: n=30, psi=0.30, alpha=0.05, power=0.8", () => {
  // Hand computation:
  //   z_{alpha/2} = z_{0.975} = 1.959964
  //   z_{power}   = z_{0.80}  = 0.841621
  //   sqrt(psi/n) = sqrt(0.30/30) = sqrt(0.01) = 0.1
  //   MDE = (1.959964 + 0.841621) * 0.1 = 2.801585 * 0.1 = 0.2801585
  expect(minimumDetectableEffect(30, 0.3, 0.05, 0.8)).toBeCloseTo(0.2802, 4);
});

test("MDE shrinks as n grows and grows with discordance", () => {
  const small = minimumDetectableEffect(30, 0.3);
  const large = minimumDetectableEffect(300, 0.3);
  expect(small).toBeGreaterThan(large);
  expect(large).toBeGreaterThan(0);
  // psi up → more discordant noise → larger MDE.
  expect(minimumDetectableEffect(30, 0.45)).toBeGreaterThan(minimumDetectableEffect(30, 0.3));
});
