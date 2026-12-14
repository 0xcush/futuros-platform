/**
 * ols.ts — simple linear regression WITH an inference gate.
 *
 * WHY THIS EXISTS (2026-07-23)
 * ---------------------------------------------------------------------------
 * The convergence bakes used to assign a headline β-convergence verdict from
 * the SIGN of the OLS slope alone (|slope| > 0.05), with no significance or
 * goodness-of-fit test. That published statistically null regressions as
 * verdict cards: trabajo-economia__CUB rendered "Divergencia" from slope 0.054
 * with R² 0.00, and educacion__BLZ rendered "Divergencia" from n=4 points with
 * R² 0.04 (p ≈ 0.8). The R² was printed in small text under a 2xl coloured
 * verdict nobody reads past.
 *
 * So a directional verdict now has to clear a gate: enough points, a fit that
 * explains something (R² >= R2_MIN), and a slope that is significantly
 * different from zero (two-sided p <= P_MAX). Anything that fails returns
 * "no-concluyente" — the fit does not support a claim in either direction.
 *
 * The p-value is exact, not approximated: for OLS with one regressor,
 *   SE(β) = sqrt( (SSE/(n-2)) / Sxx ),  t = β/SE,  df = n-2,
 * and the two-sided p-value is the regularized incomplete beta
 *   p = I_{df/(df+t²)}(df/2, 1/2)
 * (Student-t survival function), implemented below with the standard
 * Lentz continued fraction. No dependencies.
 */

/** Minimum R² for a directional convergence/divergence verdict. */
export const R2_MIN = 0.2;
/** Maximum two-sided p-value for a directional verdict. */
export const P_MAX = 0.1;
/** Slopes smaller than this in absolute value carry no economic signal. */
export const SLOPE_MIN = 0.05;

export interface Fit {
  slope: number;
  intercept: number;
  /** Coefficient of determination, clamped to [0,1]. 0 when x has no variance. */
  r2: number;
  n: number;
  /** Standard error of the slope. null when df < 1 or x has no variance. */
  se: number | null;
  /** Slope t-statistic. null when se is null or zero. */
  t: number | null;
  /** Two-sided p-value for H0: slope = 0. null when t is null. */
  p: number | null;
}

function lgamma(z: number): number {
  // Lanczos approximation (g=7, n=9); accurate to ~1e-13 for z > 0.
  const g = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
  z -= 1;
  let x = g[0];
  for (let i = 1; i < 9; i++) x += g[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Continued fraction for the incomplete beta function (Lentz's method). */
function betacf(a: number, b: number, x: number): number {
  const FPMIN = 1e-300, EPS = 3e-14;
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a,b). */
export function betai(a: number, b: number, x: number): number {
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2)
    ? (bt * betacf(a, b, x)) / a
    : 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** Two-sided p-value of a t-statistic with `df` degrees of freedom. */
export function tTestTwoSided(t: number, df: number): number | null {
  if (!Number.isFinite(t) || df < 1) return null;
  return betai(df / 2, 0.5, df / (df + t * t));
}

/** OLS of y on x, with the slope's standard error, t and two-sided p-value. */
export function linRegInference(pts: { x: number; y: number }[]): Fit {
  const n = pts.length;
  const empty: Fit = { slope: 0, intercept: n ? pts[0].y : 0, r2: 0, n, se: null, t: null, p: null };
  if (n < 2) return empty;
  const mx = pts.reduce((a, p) => a + p.x, 0) / n;
  const my = pts.reduce((a, p) => a + p.y, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) {
    const dx = p.x - mx, dy = p.y - my;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  // Degenerate x (every region at the same initial level) has no slope to
  // estimate. Returning 0/0 here is what previously produced a NEGATIVE R²
  // (salud__PAN r2 = -0.333) out of floating-point cancellation.
  if (!(sxx > 0)) return { ...empty, intercept: my };
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r2 = syy > 0 ? Math.min(1, Math.max(0, (sxy * sxy) / (sxx * syy))) : 0;
  const df = n - 2;
  if (df < 1) return { slope, intercept, r2, n, se: null, t: null, p: null };
  const sse = Math.max(0, syy - slope * sxy);
  const se = Math.sqrt(sse / df / sxx);
  // An exact fit (SSE = 0) has zero residual variance: the slope is estimated
  // without error, so p = 0 rather than undefined.
  if (!(se > 0)) {
    return slope === 0
      ? { slope, intercept, r2, n, se: 0, t: null, p: null }
      : { slope, intercept, r2, n, se: 0, t: Infinity, p: 0 };
  }
  const t = slope / se;
  return { slope, intercept, r2, n, se, t, p: tTestTwoSided(t, df) };
}

export type BetaVerdict =
  | "muestra-insuficiente"
  | "no-concluyente"
  | "convergencia"
  | "divergencia"
  | "sin-señal";

/**
 * β-convergence verdict with the inference gate applied.
 *
 * muestra-insuficiente — fewer than `minN` units to regress on
 * no-concluyente       — R² < R2_MIN or p > P_MAX: the fit supports no claim
 * sin-señal            — significant fit, but |slope| <= SLOPE_MIN
 * convergencia         — significant negative slope (poorer units grew faster)
 * divergencia          — significant positive slope
 */
export function betaConvergenceVerdict(fit: Fit, minN: number): BetaVerdict {
  if (fit.n < minN) return "muestra-insuficiente";
  if (fit.p == null || !(fit.r2 >= R2_MIN) || !(fit.p <= P_MAX)) return "no-concluyente";
  if (fit.slope < -SLOPE_MIN) return "convergencia";
  if (fit.slope > SLOPE_MIN) return "divergencia";
  return "sin-señal";
}

/** Gate description, shipped inside each record so the method is auditable. */
export const BETA_GATE_NOTE_ES =
  `Un veredicto direccional de β-convergencia exige que la regresión lo sostenga: ` +
  `R² ≥ ${R2_MIN}, p ≤ ${P_MAX} (prueba t bilateral sobre la pendiente, gl = n−2) y ` +
  `|pendiente| > ${SLOPE_MIN}. Si no se cumple, el veredicto es "no concluyente": ` +
  `los datos no permiten afirmar convergencia ni divergencia.`;
