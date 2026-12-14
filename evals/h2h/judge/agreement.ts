// evals/h2h/judge/agreement.ts
/** Landis-Koch: >=0.61 is "substantial". Below this the judge's qualitative
 *  scores are DISCARDED rather than reported — an unvalidated judge is the
 *  criticism the blinding exists to pre-empt. */
const THRESHOLD = 0.6;

export function cohensKappa(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error("cohensKappa: arrays differ in length");
  if (!a.length) throw new Error("cohensKappa: empty input");

  const categories = [...new Set([...a, ...b])];
  const n = a.length;

  let observed = 0;
  for (let i = 0; i < n; i++) if (a[i] === b[i]) observed++;
  const po = observed / n;

  let pe = 0;
  for (const c of categories) {
    const pa = a.filter((x) => x === c).length / n;
    const pb = b.filter((x) => x === c).length / n;
    pe += pa * pb;
  }

  // Both raters used exactly one category for everything: agreement is entirely
  // chance-explained, so kappa is undefined. Report 0, never 1.
  if (pe === 1) return 0;
  return (po - pe) / (1 - pe);
}

export function judgeIsTrustworthy(kappa: number): boolean {
  return kappa >= THRESHOLD;
}

/** F-D wiring: given per-family agreement kappas (judge-vs-human when the 40
 *  blind items exist; judge-vs-judge as the interim instrument), the families
 *  whose qualitative scores are DISCARDED — reported as discarded, their means
 *  withheld, never silently pooled. */
export function discardedJudgeFamilies(kappaByFamily: Record<string, number>): string[] {
  return Object.entries(kappaByFamily)
    .filter(([, kappa]) => !judgeIsTrustworthy(kappa))
    .map(([family]) => family)
    .sort();
}

/** Quadratic-weighted Cohen's kappa for the 0–3 ordinal rubric axes.
 *
 *  Unweighted kappa treats a 2-vs-3 disagreement exactly like 0-vs-3; on an
 *  ordinal scale that under-credits near-agreement, so the weighted variant is
 *  the honest instrument for the rubric. Weights w_ij = (i−j)² / (k−1)² over
 *  the FIXED category set (default 0..3 — the rubric's range, not the observed
 *  range, so sparse data cannot silently shrink the scale).
 *
 *  Both raters constant on one category → agreement is entirely
 *  chance-explained → 0, mirroring `cohensKappa`. */
export function quadraticWeightedKappa(
  a: number[],
  b: number[],
  categories: number[] = [0, 1, 2, 3],
): number {
  if (a.length !== b.length) throw new Error("quadraticWeightedKappa: arrays differ in length");
  if (!a.length) throw new Error("quadraticWeightedKappa: empty input");
  if (categories.length < 2) throw new Error("quadraticWeightedKappa: need at least 2 categories");
  const index = new Map(categories.map((c, i) => [c, i]));
  const k = categories.length;
  const n = a.length;

  const observed = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const rowMarginal = new Array<number>(k).fill(0);
  const colMarginal = new Array<number>(k).fill(0);
  for (let t = 0; t < n; t++) {
    const i = index.get(a[t]);
    const j = index.get(b[t]);
    if (i === undefined || j === undefined) {
      throw new Error(
        `quadraticWeightedKappa: score outside categories [${categories.join(", ")}]: ` +
          `${i === undefined ? a[t] : b[t]}`,
      );
    }
    observed[i][j] += 1;
    rowMarginal[i] += 1;
    colMarginal[j] += 1;
  }

  const denomW = (k - 1) * (k - 1);
  let disagreementObserved = 0;
  let disagreementExpected = 0;
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < k; j++) {
      const w = ((i - j) * (i - j)) / denomW;
      disagreementObserved += w * (observed[i][j] / n);
      disagreementExpected += w * (rowMarginal[i] / n) * (colMarginal[j] / n);
    }
  }
  if (disagreementExpected === 0) return 0;
  return 1 - disagreementObserved / disagreementExpected;
}

/** Bland–Altman summary for two raters on the same items: mean difference
 *  (bias), its SD, and the 95% limits of agreement (mean ± 1.96·SD). With a
 *  single pair the SD (and both limits) are NaN — a spread that does not exist
 *  is not invented. */
export interface BlandAltmanSummary {
  n: number;
  meanDiff: number;
  sd: number;
  loa: { lo: number; hi: number };
}

export function blandAltman(a: number[], b: number[]): BlandAltmanSummary {
  if (a.length !== b.length) throw new Error("blandAltman: arrays differ in length");
  if (!a.length) throw new Error("blandAltman: empty input");
  const n = a.length;
  const diffs = a.map((x, i) => x - b[i]);
  const meanDiff = diffs.reduce((acc, d) => acc + d, 0) / n;
  const sd =
    n < 2
      ? Number.NaN
      : Math.sqrt(diffs.reduce((acc, d) => acc + (d - meanDiff) * (d - meanDiff), 0) / (n - 1));
  return {
    n,
    meanDiff,
    sd,
    loa: { lo: meanDiff - 1.96 * sd, hi: meanDiff + 1.96 * sd },
  };
}
