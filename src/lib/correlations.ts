// Pure correlation utilities. No DOM, no React — used by CorrelationsBlock
// and by the /comparar route. Keep this module side-effect free so it can
// also be imported by scripts/ during data preparation.

export type Pair = { x: number; y: number };

/** Pearson product-moment correlation. Returns NaN if n < 2 or zero variance. */
export function pearson(pairs: Pair[]): number {
  const n = pairs.length;
  if (n < 2) return NaN;
  let sx = 0, sy = 0;
  for (const p of pairs) { sx += p.x; sy += p.y; }
  const mx = sx / n, my = sy / n;
  let num = 0, dx = 0, dy = 0;
  for (const p of pairs) {
    const ex = p.x - mx;
    const ey = p.y - my;
    num += ex * ey;
    dx += ex * ex;
    dy += ey * ey;
  }
  const den = Math.sqrt(dx * dy);
  return den === 0 ? NaN : num / den;
}

/** Rank values (average ranks for ties). 1-indexed. */
function rank(arr: number[]): number[] {
  const indexed = arr.map((v, i) => ({ v, i }));
  indexed.sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(arr.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    // average rank for ties = ((i+1) + (j+1)) / 2  (1-indexed)
    const avg = (i + 1 + j + 1) / 2;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avg;
    i = j + 1;
  }
  return ranks;
}

/** Spearman rank correlation. Pearson on ranked values. */
export function spearman(pairs: Pair[]): number {
  if (pairs.length < 2) return NaN;
  const xs = pairs.map((p) => p.x);
  const ys = pairs.map((p) => p.y);
  const rx = rank(xs);
  const ry = rank(ys);
  return pearson(rx.map((v, i) => ({ x: v, y: ry[i] })));
}

/**
 * Cross-parameter matrix. For each (i, j) parameter pair compute correlation
 * across countries (one observation per country). Inputs are aligned by
 * country index — pass `null` for a missing observation and we'll drop the
 * row from the (i, j) pair-set.
 */
export function correlationMatrix(
  values: Record<string, (number | null)[]>,
  params: string[],
  method: "pearson" | "spearman" = "pearson",
): { matrix: number[][]; n: number[][] } {
  const k = params.length;
  const matrix: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(NaN));
  const n: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const fn = method === "pearson" ? pearson : spearman;
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < k; j++) {
      if (i === j) { matrix[i][j] = 1; n[i][j] = (values[params[i]] ?? []).filter((v) => v != null).length; continue; }
      const a = values[params[i]] ?? [];
      const b = values[params[j]] ?? [];
      const pairs: Pair[] = [];
      const len = Math.min(a.length, b.length);
      for (let t = 0; t < len; t++) {
        const va = a[t]; const vb = b[t];
        if (va != null && vb != null && Number.isFinite(va) && Number.isFinite(vb)) pairs.push({ x: va, y: vb });
      }
      matrix[i][j] = fn(pairs);
      n[i][j] = pairs.length;
    }
  }
  return { matrix, n };
}

export interface TopPair {
  i: number;
  j: number;
  paramA: string;
  paramB: string;
  r: number;
  n: number;
}

/** Return top-K strongest correlations by |r|, excluding diagonal + duplicates. */
export function topCorrelations(
  matrix: number[][],
  nMatrix: number[][],
  params: string[],
  k = 10,
): TopPair[] {
  const out: TopPair[] = [];
  for (let i = 0; i < params.length; i++) {
    for (let j = i + 1; j < params.length; j++) {
      const r = matrix[i][j];
      if (!Number.isFinite(r)) continue;
      out.push({ i, j, paramA: params[i], paramB: params[j], r, n: nMatrix[i][j] });
    }
  }
  out.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  return out.slice(0, k);
}

/**
 * Time-lagged correlation. For each (param X year N, param Y year N+lag)
 * across the supplied countries, compute Pearson r. `series[param][iso]` is
 * a year→value map.
 */
export function laggedCorrelation(
  series: Record<string, Record<string, Record<number, number>>>,
  paramX: string,
  paramY: string,
  isoList: string[],
  lag: number,
): { r: number; n: number } {
  const pairs: Pair[] = [];
  const xMap = series[paramX] ?? {};
  const yMap = series[paramY] ?? {};
  for (const iso of isoList) {
    const xs = xMap[iso] ?? {};
    const ys = yMap[iso] ?? {};
    for (const yearStr of Object.keys(xs)) {
      const year = Number(yearStr);
      const xVal = xs[year];
      const yVal = ys[year + lag];
      if (xVal != null && yVal != null && Number.isFinite(xVal) && Number.isFinite(yVal)) {
        pairs.push({ x: xVal, y: yVal });
      }
    }
  }
  return { r: pearson(pairs), n: pairs.length };
}

/**
 * Diverging palette mapping for r∈[-1,1]. Negative → red (#b3251f),
 * zero → neutral grey (#eceef1), positive → Oxford blue (#11457e).
 * Light-theme hexes hardcoded; dark mode deferred for JS color scales.
 */
export function correlationColor(r: number): string {
  if (!Number.isFinite(r)) return "transparent";
  const clamp = Math.max(-1, Math.min(1, r));
  if (clamp >= 0) return mix("#eceef1", "#11457e", clamp);
  return mix("#eceef1", "#b3251f", -clamp);
}

function mix(a: string, b: string, t: number): string {
  const pa = hexToRgb(a); const pb = hexToRgb(b);
  const r = Math.round(pa[0] + (pb[0] - pa[0]) * t);
  const g = Math.round(pa[1] + (pb[1] - pa[1]) * t);
  const bb = Math.round(pa[2] + (pb[2] - pa[2]) * t);
  return `rgb(${r},${g},${bb})`;
}

function hexToRgb(h: string): [number, number, number] {
  const s = h.replace("#", "");
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

/**
 * Plain-language interpretation template (ES). Used by the top-10 panel.
 * Voice intentionally direct, no hedging — matches Futuros editorial rule.
 */
export function describeCorrelationES(p: TopPair, paramLabels: Record<string, string>): string {
  const A = paramLabels[p.paramA] ?? p.paramA;
  const B = paramLabels[p.paramB] ?? p.paramB;
  const direction = p.r >= 0 ? "más alto" : "más bajo";
  return `Países con mayor ${A} tienden a tener ${direction} ${B} (r = ${p.r.toFixed(2)}, n = ${p.n}).`;
}

/** EN twin. */
export function describeCorrelationEN(p: TopPair, paramLabels: Record<string, string>): string {
  const A = paramLabels[p.paramA] ?? p.paramA;
  const B = paramLabels[p.paramB] ?? p.paramB;
  const direction = p.r >= 0 ? "higher" : "lower";
  return `Countries with higher ${A} also tend to have ${direction} ${B} (r = ${p.r.toFixed(2)}, n = ${p.n}).`;
}

/** PT twin. */
export function describeCorrelationPT(p: TopPair, paramLabels: Record<string, string>): string {
  const A = paramLabels[p.paramA] ?? p.paramA;
  const B = paramLabels[p.paramB] ?? p.paramB;
  const direction = p.r >= 0 ? "mais alto" : "mais baixo";
  return `Países com maior ${A} tendem a ter ${direction} ${B} (r = ${p.r.toFixed(2)}, n = ${p.n}).`;
}

/** Language dispatcher for the correlation interpretation sentence. */
export function describeCorrelation(
  p: TopPair,
  paramLabels: Record<string, string>,
  lang: string,
): string {
  if (lang === "en") return describeCorrelationEN(p, paramLabels);
  if (lang === "pt") return describeCorrelationPT(p, paramLabels);
  return describeCorrelationES(p, paramLabels);
}

/** 5-year slope as percent change between first and last point in a window. */
export function fivYearSlopePct(series: { year: number; value: number }[]): number | null {
  if (series.length < 2) return null;
  const sorted = [...series].sort((a, b) => a.year - b.year);
  const last = sorted[sorted.length - 1];
  const fiveAgo = sorted.find((p) => p.year >= last.year - 5) ?? sorted[0];
  if (!fiveAgo.value) return null;
  return ((last.value - fiveAgo.value) / Math.abs(fiveAgo.value)) * 100;
}

export type TrendQualitative = "worsening" | "stable" | "improving";

/**
 * Qualitative trend chip. `goodDirection` flips the sign so "improving" always
 * means "moving in the desired direction for this parameter". A health
 * indicator like infant mortality has good_direction=down: a -10% slope is
 * "improving".
 */
export function trendQualitative(slopePct: number | null, goodDirection: "up" | "down" | "neutral"): TrendQualitative | null {
  if (slopePct == null) return null;
  const adjusted = goodDirection === "down" ? -slopePct : slopePct;
  if (adjusted > 5) return "improving";
  if (adjusted < -5) return "worsening";
  return "stable";
}
