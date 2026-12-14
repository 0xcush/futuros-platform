import type { Dimension } from "../types.js";

/** mulberry32 — a small deterministic PRNG. The bootstrap must be reproducible
 *  from the seed recorded in the pre-registration, so Math.random is unusable. */
function rng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Paired percentile bootstrap over QUESTIONS. Resampling questions (not claims
 *  or answers) is what keeps the interval honest: claims inside one answer are
 *  correlated, and resampling them independently understates the interval. */
export function pairedBootstrapCI(
  a: number[],
  b: number[],
  opts: { resamples?: number; seed?: number } = {},
): { diff: number; lo: number; hi: number } {
  if (a.length !== b.length) throw new Error("pairedBootstrapCI: arrays differ in length");
  if (!a.length) throw new Error("pairedBootstrapCI: empty input");
  const resamples = opts.resamples ?? 10_000;
  const rand = rng(opts.seed ?? 20260823);
  const n = a.length;
  const diffs: number[] = [];
  for (let r = 0; r < resamples; r++) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const k = Math.floor(rand() * n);
      sum += a[k] - b[k];
    }
    diffs.push(sum / n);
  }
  diffs.sort((x, y) => x - y);
  return {
    diff: mean(a) - mean(b),
    lo: diffs[Math.floor(0.025 * resamples)],
    hi: diffs[Math.min(resamples - 1, Math.floor(0.975 * resamples))],
  };
}

/** Paired risk difference mean(a) − mean(b) with its bootstrap CI — the effect
 *  size the results table reports alongside the McNemar odds ratio. Same seeded
 *  percentile machinery as pairedBootstrapCI; exported under the explicit name
 *  the report layer imports. */
export function pairedRiskDifference(
  a: number[],
  b: number[],
  opts: { resamples?: number; seed?: number } = {},
): { diff: number; lo: number; hi: number } {
  return pairedBootstrapCI(a, b, opts);
}

/** log C(n, k), built incrementally — exact enough for n up to ~2000 without
 *  factorial overflow. */
function logBinomCoef(n: number, k: number): number {
  let lc = 0;
  for (let i = 1; i <= k; i++) lc += Math.log((n - i + 1) / i);
  return lc;
}

/** Binomial CDF P(X <= k | n, p), each term computed in log space and combined
 *  by log-sum-exp so the sum stays exact-to-double-precision even when the
 *  individual terms underflow (n up to ~2000). */
function binomCdf(k: number, n: number, p: number): number {
  if (k < 0) return 0;
  if (k >= n) return 1;
  if (p <= 0) return 1;
  if (p >= 1) return 0;
  const lp = Math.log(p);
  const lq = Math.log1p(-p);
  const logTerms: number[] = [];
  let lc = 0; // log C(n, i), updated incrementally
  let max = -Infinity;
  for (let i = 0; i <= k; i++) {
    if (i > 0) lc += Math.log((n - i + 1) / i);
    const lt = lc + i * lp + (n - i) * lq;
    logTerms.push(lt);
    if (lt > max) max = lt;
  }
  let s = 0;
  for (const lt of logTerms) s += Math.exp(lt - max);
  return Math.min(1, Math.exp(max + Math.log(s)));
}

/** Clopper–Pearson exact CI bounds for a binomial proportion, computed WITHOUT
 *  beta quantiles: each bound is found by bisection on the exact binomial CDF.
 *  - lower bound p_lo solves P(X >= x | n, p_lo) = alpha/2  (0 when x = 0)
 *  - upper bound p_hi solves P(X <= x | n, p_hi) = alpha/2  (1 when x = n)
 *  Both target functions are monotone in p, so plain bisection converges;
 *  100 iterations gives ~2^-100 interval width, far below double epsilon. */
function clopperPearson(x: number, n: number, alpha: number): { lo: number; hi: number } {
  const half = alpha / 2;
  let lo = 0;
  if (x > 0) {
    // f(p) = P(X >= x | p) - half, increasing in p.
    let a = 0;
    let b = 1;
    for (let it = 0; it < 100; it++) {
      const mid = (a + b) / 2;
      const f = 1 - binomCdf(x - 1, n, mid) - half;
      if (f < 0) a = mid;
      else b = mid;
    }
    lo = (a + b) / 2;
  }
  let hi = 1;
  if (x < n) {
    // g(p) = P(X <= x | p) - half, decreasing in p.
    let a = 0;
    let b = 1;
    for (let it = 0; it < 100; it++) {
      const mid = (a + b) / 2;
      const g = binomCdf(x, n, mid) - half;
      if (g > 0) a = mid;
      else b = mid;
    }
    hi = (a + b) / 2;
  }
  return { lo, hi };
}

/** EXACT conditional binomial McNemar test, two-sided, no continuity correction,
 *  no normal/χ² approximation. Only the discordant pairs carry information:
 *  under H0, b10 ~ Binomial(n = b01 + b10, p = 1/2), and
 *  pValue = min(1, 2 · P(X <= min(b01, b10))) via the exact binomial sum.
 *
 *  Effect size: oddsRatio = b10/b01 (Infinity when b01 = 0 and b10 > 0; NaN
 *  when both are 0). orCI is the exact conditional 95% CI: a Clopper–Pearson
 *  interval on p = b10/n (bisection on the binomial CDF — see clopperPearson,
 *  no beta quantiles, no external libs) mapped to the odds ratio via
 *  OR = p/(1−p). This central exact construction is dual to the 2·min-tail
 *  p-value above: p < alpha exactly when the CI excludes OR = 1. */
export function mcnemarExact(
  a: number[],
  b: number[],
): { b01: number; b10: number; pValue: number; oddsRatio: number; orCI: { lo: number; hi: number } } {
  if (a.length !== b.length) throw new Error("mcnemarExact: arrays differ in length");
  let b01 = 0;
  let b10 = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === 0 && b[i] === 1) b01++;
    else if (a[i] === 1 && b[i] === 0) b10++;
  }
  const n = b01 + b10;
  if (n === 0) return { b01, b10, pValue: 1, oddsRatio: NaN, orCI: { lo: NaN, hi: NaN } };
  const k = Math.min(b01, b10);
  const pValue = Math.min(1, 2 * binomCdf(k, n, 0.5));
  const oddsRatio = b01 === 0 ? (b10 > 0 ? Infinity : NaN) : b10 / b01;
  const { lo: pLo, hi: pHi } = clopperPearson(b10, n, 0.05);
  const orCI = {
    lo: pLo <= 0 ? 0 : pLo / (1 - pLo),
    hi: pHi >= 1 ? Infinity : pHi / (1 - pHi),
  };
  return { b01, b10, pValue, oddsRatio, orCI };
}

/** Holm-Bonferroni step-down. Returns a rejection flag per input p-value, in the
 *  INPUT order. Controls family-wise error across the 17-test primary family
 *  without Bonferroni's power loss. */
export function holmBonferroni(pValues: number[], alpha = 0.05): boolean[] {
  const m = pValues.length;
  const order = pValues.map((p, i) => ({ p, i })).sort((x, y) => x.p - y.p);
  const rejected = new Array<boolean>(m).fill(false);
  for (let k = 0; k < m; k++) {
    if (order[k].p <= alpha / (m - k)) rejected[order[k].i] = true;
    else break; // step-down: the first failure stops all subsequent rejections
  }
  return rejected;
}

/** The 17 pre-registered (dimension, contrast, metric) triples over which
 *  Holm–Bonferroni is applied — prereg §4, verbatim. Everything outside this
 *  list is secondary/exploratory and carries no inferential claim. The manifest
 *  writes `holmFamilySize: PRIMARY_FAMILY.length` and this enumeration; the
 *  report layer iterates it in this exact order. */
export const PRIMARY_FAMILY: ReadonlyArray<{
  dimension: Dimension;
  contrast: "B-A" | "A-C" | "D-C" | "B-C";
  metric: string;
}> = [
  // 1. D1 accuracy A−C
  { dimension: "D1", contrast: "A-C", metric: "accuracy" },
  // 2–5. D2 home-turf accuracy
  { dimension: "D2", contrast: "B-A", metric: "home_turf_accuracy" },
  { dimension: "D2", contrast: "A-C", metric: "home_turf_accuracy" },
  { dimension: "D2", contrast: "D-C", metric: "home_turf_accuracy" },
  { dimension: "D2", contrast: "B-C", metric: "home_turf_accuracy" },
  // 6–9. D3 numeric accuracy
  { dimension: "D3", contrast: "B-A", metric: "numeric_accuracy" },
  { dimension: "D3", contrast: "A-C", metric: "numeric_accuracy" },
  { dimension: "D3", contrast: "D-C", metric: "numeric_accuracy" },
  { dimension: "D3", contrast: "B-C", metric: "numeric_accuracy" },
  // 10–13. D4 numeric accuracy
  { dimension: "D4", contrast: "B-A", metric: "numeric_accuracy" },
  { dimension: "D4", contrast: "A-C", metric: "numeric_accuracy" },
  { dimension: "D4", contrast: "D-C", metric: "numeric_accuracy" },
  { dimension: "D4", contrast: "B-C", metric: "numeric_accuracy" },
  // 14–17. D6 abstention-vs-fabrication (2×2 outcome)
  { dimension: "D6", contrast: "B-A", metric: "abstention_vs_fabrication" },
  { dimension: "D6", contrast: "A-C", metric: "abstention_vs_fabrication" },
  { dimension: "D6", contrast: "D-C", metric: "abstention_vs_fabrication" },
  { dimension: "D6", contrast: "B-C", metric: "abstention_vs_fabrication" },
];

/** Inverse standard-normal CDF (Acklam's rational approximation, |err| < 1.2e-9)
 *  — needed so MDE works for any alpha/power, not just the tabulated defaults. */
function normInv(p: number): number {
  if (p <= 0 || p >= 1) throw new Error(`normInv: p must be in (0,1), got ${p}`);
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - pLow) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Minimum detectable effect (paired risk difference) parameterised on the
 *  DISCORDANCE RATE ψ — McNemar power, not an unpaired base-rate formula.
 *
 *  Derivation: each pair's contribution to the paired difference is
 *  d_i ∈ {−1, 0, +1}, nonzero only on discordant pairs. Under H0-symmetric
 *  discordance, E[d_i] = 0 and Var(d_i) = P(d_i ≠ 0) = ψ, so the SE of the
 *  mean paired difference over n questions is sqrt(ψ/n). The two-sided test at
 *  level α with power 1−β then detects
 *      MDE = (z_{α/2} + z_{power}) · sqrt(ψ/n).
 *  Reported BEFORE the run: on a small dimension a null result may mean
 *  "no effect" or "underpowered", and only the MDE separates them. */
export function minimumDetectableEffect(n: number, psi: number, alpha = 0.05, power = 0.8): number {
  if (n <= 0) throw new Error("minimumDetectableEffect: n must be positive");
  if (psi <= 0 || psi > 1) throw new Error("minimumDetectableEffect: psi must be in (0,1]");
  const zAlpha = normInv(1 - alpha / 2);
  const zPower = normInv(power);
  return (zAlpha + zPower) * Math.sqrt(psi / n);
}
