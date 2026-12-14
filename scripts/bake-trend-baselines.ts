/**
 * Enrich public/data/trends/<param>__<ISO>.json files with peer aggregates,
 * projection to 2035, and an auto-generated story sentence.
 *
 * Reads existing series + good_direction + events from each trend file, then
 * adds these fields (all optional — older readers keep working):
 *
 *   peers: {
 *     years: number[]                       // common year axis (union, sorted)
 *     lac_median: (number | null)[]         // LAC median per year
 *     lac_p25: (number | null)[]            // 25th percentile
 *     lac_p75: (number | null)[]            // 75th percentile
 *     lac_best: (number | null)[]           // direction-aware best (min for good=down, max otherwise)
 *     n: number[]                           // sample size per year
 *     rank_latest: number                   // 1 = best (direction-aware)
 *     of_latest: number                     // count in latest-year denominator
 *     gap_to_median_pct: number | null      // direction-aware: positive = better than LAC median
 *     vs_median_qualifier: "better" | "worse" | "near"
 *   }
 *   projection: {
 *     to_year: number                       // 2035
 *     points: { year: number; value: number; lo: number; hi: number }[]
 *     slope_pct_per_year: number
 *     reaches_target_year: number | null    // if a target was provided (currently null)
 *   }
 *   stats: {
 *     latest_year: number
 *     latest_value: number
 *     latest_vs_median_pct: number | null   // direction-aware: positive = better than peers
 *     cagr_5y_pct: number | null
 *     delta_10y_pct: number | null
 *     peak: { year: number; value: number }
 *     trough: { year: number; value: number }
 *     event_deltas: { event_index: number; pre_year: number; post_year: number; delta_pct: number }[]
 *   }
 *   story_es: string                        // one-sentence auto headline
 *   story_en: string
 *
 * Usage:
 *   bun run scripts/bake-trend-baselines.ts
 *   bun run scripts/bake-trend-baselines.ts --params=seguridad
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const TRENDS_DIR = path.join(ROOT, "public", "data", "trends");

type GoodDirection = "up" | "down" | "neutral";

interface TrendEvent {
  date: string;
  label: string;
  kind: string;
  citation_id: string;
}
interface TrendPoint { year: number; value: number }

interface PeersField {
  years: number[];
  lac_median: (number | null)[];
  lac_p25: (number | null)[];
  lac_p75: (number | null)[];
  lac_best: (number | null)[];
  n: number[];
  rank_latest: number;
  of_latest: number;
  gap_to_median_pct: number | null;
  vs_median_qualifier: "better" | "worse" | "near";
}
interface ProjectionField {
  to_year: number;
  points: { year: number; value: number; lo: number; hi: number }[];
  slope_pct_per_year: number;
  reaches_target_year: number | null;
}
interface StatsField {
  latest_year: number;
  latest_value: number;
  latest_vs_median_pct: number | null;
  cagr_5y_pct: number | null;
  delta_10y_pct: number | null;
  peak: { year: number; value: number };
  trough: { year: number; value: number };
  event_deltas: { event_index: number; pre_year: number; post_year: number; delta_pct: number }[];
}

interface TrendFile {
  parameter: string;
  iso3: string;
  primary_indicator: string;
  unit: string;
  good_direction: GoodDirection;
  source: string;
  citation_id: string;
  generated_at: string;
  series: TrendPoint[];
  events: TrendEvent[];
  peers?: PeersField;
  projection?: ProjectionField;
  stats?: StatsField;
  story_es?: string;
  story_en?: string;
}

const PARAM_NAMES_ES: Record<string, string> = {
  "salud": "esperanza de vida",
  "educacion": "gasto educativo",
  "trabajo-economia": "PIB per cápita",
  "seguridad": "homicidios",
  "medio-ambiente-clima": "emisiones per cápita",
  "infraestructura": "conectividad",
  "innovacion-soberania-tecnologica": "inversión en I+D",
  "cohesion-social-inclusion": "desigualdad (Gini)",
  "justicia-estado-derecho": "estado de derecho",
  "gobernanza-democratica": "calidad democrática",
};

const PARAM_NAMES_EN: Record<string, string> = {
  "salud": "life expectancy",
  "educacion": "education spending",
  "trabajo-economia": "GDP per capita",
  "seguridad": "homicides",
  "medio-ambiente-clima": "emissions per capita",
  "infraestructura": "connectivity",
  "innovacion-soberania-tecnologica": "R&D investment",
  "cohesion-social-inclusion": "inequality (Gini)",
  "justicia-estado-derecho": "rule of law",
  "gobernanza-democratica": "democratic quality",
};

/** Spanish baked units → English for story_en (leave identity units alone). */
const UNIT_EN: Record<string, string> = {
  "años": "years",
  "% PIB": "% GDP",
  "tCO2e per cápita": "tCO2e per capita",
};

function unitForLang(unit: string, lang: "es" | "en"): string {
  if (lang === "en") return UNIT_EN[unit] ?? unit;
  return unit;
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function median(arr: number[]): number {
  if (!arr.length) return NaN;
  const sorted = [...arr].sort((a, b) => a - b);
  return quantile(sorted, 0.5);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Linear least-squares regression. Returns slope, intercept, residual std-err.
 * Domain is centered (year - meanYear) for numerical stability.
 */
function linearFit(pts: TrendPoint[]): { slope: number; intercept: number; sigma: number; meanYear: number } {
  const n = pts.length;
  if (n < 2) return { slope: 0, intercept: pts[0]?.value ?? 0, sigma: 0, meanYear: pts[0]?.year ?? 0 };
  const meanYear = pts.reduce((s, p) => s + p.year, 0) / n;
  const meanVal = pts.reduce((s, p) => s + p.value, 0) / n;
  let num = 0, den = 0;
  for (const p of pts) {
    const dx = p.year - meanYear;
    num += dx * (p.value - meanVal);
    den += dx * dx;
  }
  const slope = den === 0 ? 0 : num / den;
  const intercept = meanVal - slope * 0;  // centered domain
  // residual std error
  let ssr = 0;
  for (const p of pts) {
    const pred = intercept + slope * (p.year - meanYear);
    ssr += (p.value - pred) ** 2;
  }
  const sigma = n > 2 ? Math.sqrt(ssr / (n - 2)) : 0;
  return { slope, intercept, sigma, meanYear };
}

function cagrPct(start: number, end: number, years: number): number | null {
  if (start <= 0 || end <= 0 || years <= 0) return null;
  const r = Math.pow(end / start, 1 / years) - 1;
  return r * 100;
}

function readFile(p: string): Promise<TrendFile> {
  return fs.readFile(p, "utf8").then((s) => JSON.parse(s) as TrendFile);
}

async function listTrendFiles(): Promise<string[]> {
  const entries = await fs.readdir(TRENDS_DIR);
  return entries.filter((f) => f.endsWith(".json")).map((f) => path.join(TRENDS_DIR, f));
}

/**
 * Build per-parameter peer aggregate: for each (parameter, year) compute
 * median, IQR, and direction-aware best across all available LAC countries.
 */
function buildParamAggregate(
  files: TrendFile[],
  good: GoodDirection,
): {
  years: number[];
  byYear: Map<number, { values: number[] }>;
  yearAxis: number[];
  median: (number | null)[];
  p25: (number | null)[];
  p75: (number | null)[];
  best: (number | null)[];
  n: number[];
} {
  const yearSet = new Set<number>();
  for (const f of files) for (const p of f.series) yearSet.add(p.year);
  const yearAxis = [...yearSet].sort((a, b) => a - b);
  const byYear = new Map<number, { values: number[] }>();
  for (const y of yearAxis) byYear.set(y, { values: [] });
  for (const f of files) {
    for (const p of f.series) {
      if (isFiniteNum(p.value)) byYear.get(p.year)!.values.push(p.value);
    }
  }
  const medArr: (number | null)[] = [];
  const p25Arr: (number | null)[] = [];
  const p75Arr: (number | null)[] = [];
  const bestArr: (number | null)[] = [];
  const nArr: number[] = [];
  for (const y of yearAxis) {
    const { values } = byYear.get(y)!;
    nArr.push(values.length);
    if (values.length < 3) {
      medArr.push(null); p25Arr.push(null); p75Arr.push(null); bestArr.push(null);
      continue;
    }
    const sorted = [...values].sort((a, b) => a - b);
    medArr.push(quantile(sorted, 0.5));
    p25Arr.push(quantile(sorted, 0.25));
    p75Arr.push(quantile(sorted, 0.75));
    bestArr.push(good === "down" ? sorted[0] : sorted[sorted.length - 1]);
  }
  return { years: yearAxis, byYear, yearAxis, median: medArr, p25: p25Arr, p75: p75Arr, best: bestArr, n: nArr };
}

function directionAwareGapPct(value: number, peer: number, good: GoodDirection): number | null {
  if (!isFiniteNum(value) || !isFiniteNum(peer) || peer === 0) return null;
  const raw = ((value - peer) / Math.abs(peer)) * 100;
  // "positive = better than peer" → flip when lower is better.
  return good === "down" ? -raw : raw;
}

function buildStory(f: TrendFile, peers: PeersField, projection: ProjectionField, stats: StatsField): { es: string; en: string } {
  // One honest sentence: observed value + decade move + peer rank, then a
  // clearly labeled linear extrapolation (never phrased as a forecast).
  const nameEs = PARAM_NAMES_ES[f.parameter] ?? f.parameter;
  const nameEn = PARAM_NAMES_EN[f.parameter] ?? f.parameter;
  const fmt = (n: number) => {
    if (!isFiniteNum(n)) return "—";
    if (Math.abs(n) >= 1000) return n.toFixed(0);
    if (Math.abs(n) >= 10) return n.toFixed(1);
    return n.toFixed(2);
  };
  const fmtPct = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(0)}%`);
  const unitEs = unitForLang(f.unit, "es");
  const unitEn = unitForLang(f.unit, "en");
  const latestEs = `${fmt(stats.latest_value)} ${unitEs}`;
  const latestEn = `${fmt(stats.latest_value)} ${unitEn}`;
  const tenYr = stats.delta_10y_pct;
  const trendVerb = (() => {
    if (tenYr == null) return "sin cambio medible en 10 años";
    const adjusted = f.good_direction === "down" ? -tenYr : tenYr;
    if (Math.abs(tenYr) < 5) return `estable en la última década (${fmtPct(tenYr)})`;
    if (adjusted > 0) return `mejoró ${fmtPct(Math.abs(tenYr))} en 10 años`;
    return `empeoró ${fmtPct(Math.abs(tenYr))} en 10 años`;
  })();
  const trendVerbEN = (() => {
    if (tenYr == null) return "no measurable 10-year change";
    const adjusted = f.good_direction === "down" ? -tenYr : tenYr;
    if (Math.abs(tenYr) < 5) return `roughly flat over the last decade (${fmtPct(tenYr)})`;
    if (adjusted > 0) return `improved ${fmtPct(Math.abs(tenYr))} over 10 years`;
    return `worsened ${fmtPct(Math.abs(tenYr))} over 10 years`;
  })();
  const peerClauseES =
    peers.vs_median_qualifier === "near"
      ? "cerca de la mediana LAC"
      : peers.vs_median_qualifier === "better"
        ? "por delante de la mediana LAC"
        : "por detrás de la mediana LAC";
  const peerClauseEN =
    peers.vs_median_qualifier === "near"
      ? "near the LAC median"
      : peers.vs_median_qualifier === "better"
        ? "ahead of the LAC median"
        : "behind the LAC median";
  const proj2035 = projection.points[projection.points.length - 1]?.value;
  const projStr =
    proj2035 != null
      ? ` Extrapolación lineal (no pronóstico): ${fmt(proj2035)} ${unitEs} en 2035.`
      : "";
  const projEN =
    proj2035 != null
      ? ` Linear extrapolation (not a forecast): ${fmt(proj2035)} ${unitEn} by 2035.`
      : "";
  const es = `${capitalize(nameEs)}: ${latestEs} en ${stats.latest_year}, ${trendVerb}; ${peerClauseES} (puesto ${peers.rank_latest}/${peers.of_latest}).${projStr}`;
  const en = `${capitalize(nameEn)}: ${latestEn} in ${stats.latest_year}, ${trendVerbEN}; ${peerClauseEN} (rank ${peers.rank_latest}/${peers.of_latest}).${projEN}`;
  return { es, en };
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const paramFilter = argv.find((a) => a.startsWith("--params="))?.slice(9).split(",").filter(Boolean);

  const filePaths = await listTrendFiles();
  const allFiles: { path: string; data: TrendFile }[] = [];
  for (const p of filePaths) {
    try {
      const data = await readFile(p);
      if (paramFilter && !paramFilter.includes(data.parameter)) continue;
      if (!data.series || data.series.length < 3) continue;
      allFiles.push({ path: p, data });
    } catch (err) {
      console.warn(`skip ${path.basename(p)}: ${(err as Error).message}`);
    }
  }

  // Group by parameter
  const byParam = new Map<string, TrendFile[]>();
  for (const { data } of allFiles) {
    if (!byParam.has(data.parameter)) byParam.set(data.parameter, []);
    byParam.get(data.parameter)!.push(data);
  }

  console.log(`baking ${allFiles.length} files across ${byParam.size} parameters`);

  // For each parameter, compute the cross-country aggregate once
  const aggregates = new Map<string, ReturnType<typeof buildParamAggregate>>();
  for (const [paramSlug, files] of byParam) {
    const good = files[0]?.good_direction ?? "up";
    aggregates.set(paramSlug, buildParamAggregate(files, good));
  }

  let written = 0;
  for (const { path: filePath, data } of allFiles) {
    const agg = aggregates.get(data.parameter);
    if (!agg) continue;
    const sorted = [...data.series].sort((a, b) => a.year - b.year);
    const latest = sorted[sorted.length - 1];
    const latestIdx = agg.yearAxis.indexOf(latest.year);
    const med = latestIdx >= 0 ? agg.median[latestIdx] : null;

    // Compute rank for latest year among countries that reported
    const latestPeerVals: number[] = [];
    for (const f of byParam.get(data.parameter) ?? []) {
      const pt = f.series.find((p) => p.year === latest.year);
      if (pt && isFiniteNum(pt.value)) latestPeerVals.push(pt.value);
    }
    const sortedPeers = [...latestPeerVals].sort((a, b) => data.good_direction === "down" ? a - b : b - a);
    const rankIdx = sortedPeers.findIndex((v) => Math.abs(v - latest.value) < 1e-9);
    const rank_latest = rankIdx >= 0 ? rankIdx + 1 : 0;
    const of_latest = sortedPeers.length;

    const gap_to_median_pct = directionAwareGapPct(latest.value, med ?? NaN, data.good_direction);
    const vs_median_qualifier: "better" | "worse" | "near" =
      gap_to_median_pct == null
        ? "near"
        : gap_to_median_pct > 10
          ? "better"
          : gap_to_median_pct < -10
            ? "worse"
            : "near";

    const peers: PeersField = {
      years: agg.yearAxis,
      lac_median: agg.median,
      lac_p25: agg.p25,
      lac_p75: agg.p75,
      lac_best: agg.best,
      n: agg.n,
      rank_latest,
      of_latest,
      gap_to_median_pct,
      vs_median_qualifier,
    };

    // Projection — linear fit on last 10 years (or all if fewer), extended to 2035
    const fitWindow = sorted.slice(-10);
    const fit = linearFit(fitWindow);
    const targetYear = 2035;
    const projPoints: { year: number; value: number; lo: number; hi: number }[] = [];
    // 95% CI ~ 1.96 sigma, widened by sqrt(1 + 1/n) per year of extrapolation (rough)
    const z = 1.96;
    for (let yr = latest.year + 1; yr <= targetYear; yr++) {
      const v = fit.intercept + fit.slope * (yr - fit.meanYear);
      const widening = z * fit.sigma * Math.sqrt(1 + (yr - latest.year) / Math.max(fitWindow.length, 1));
      projPoints.push({ year: yr, value: v, lo: v - widening, hi: v + widening });
    }
    const slopePctPerYear = (() => {
      const baseVal = fit.intercept + fit.slope * (latest.year - fit.meanYear);
      if (!isFiniteNum(baseVal) || baseVal === 0) return 0;
      return (fit.slope / Math.abs(baseVal)) * 100;
    })();

    // Stats
    const fiveAgo = sorted.find((p) => p.year >= latest.year - 5);
    const tenAgo = sorted.find((p) => p.year >= latest.year - 10);
    const cagr5 = fiveAgo && fiveAgo.year !== latest.year ? cagrPct(fiveAgo.value, latest.value, latest.year - fiveAgo.year) : null;
    const delta10 = tenAgo && tenAgo.value !== 0
      ? ((latest.value - tenAgo.value) / Math.abs(tenAgo.value)) * 100
      : null;

    const peak = sorted.reduce((a, b) => (b.value > a.value ? b : a));
    const trough = sorted.reduce((a, b) => (b.value < a.value ? b : a));

    // Event deltas — for each event find the closest pre and post points within ±3 years
    const event_deltas: StatsField["event_deltas"] = [];
    data.events.forEach((ev, idx) => {
      const evYear = new Date(ev.date).getFullYear();
      const pre = [...sorted].reverse().find((p) => p.year <= evYear - 1 && p.year >= evYear - 3);
      const post = sorted.find((p) => p.year >= evYear + 1 && p.year <= evYear + 3);
      if (!pre || !post || pre.value === 0) return;
      const deltaPct = ((post.value - pre.value) / Math.abs(pre.value)) * 100;
      event_deltas.push({ event_index: idx, pre_year: pre.year, post_year: post.year, delta_pct: deltaPct });
    });

    const latest_vs_median_pct = gap_to_median_pct;

    const stats: StatsField = {
      latest_year: latest.year,
      latest_value: latest.value,
      latest_vs_median_pct,
      cagr_5y_pct: cagr5,
      delta_10y_pct: delta10,
      peak: { year: peak.year, value: peak.value },
      trough: { year: trough.year, value: trough.value },
      event_deltas,
    };

    const projection: ProjectionField = {
      to_year: targetYear,
      points: projPoints,
      slope_pct_per_year: slopePctPerYear,
      reaches_target_year: null,
    };

    const { es, en } = buildStory(data, peers, projection, stats);

    const enriched: TrendFile = {
      ...data,
      peers,
      projection,
      stats,
      story_es: es,
      story_en: en,
    };

    await fs.writeFile(filePath, JSON.stringify(enriched, null, 2) + "\n", "utf8");
    written++;
  }

  console.log(`wrote ${written} enriched trend files`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
