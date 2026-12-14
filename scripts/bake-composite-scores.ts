/**
 * Bake the REAL Futuros composite index from public/data/parameter-cache/**.
 *
 * Replaces the synthetic PRNG placeholder in src/lib/parameter-scores.ts.
 * Every number this emits is a documented function of cited indicators — the
 * composite is auditable end-to-end: scores.json → contributing[].citation_id
 * → parameter-cache indicator → citations.json source record.
 *
 * Method (transparent, HDI/SDG-style goalpost normalization):
 *   1. Pool every observation of each indicator id across ALL geos & years.
 *   2. Goalposts = [p5, p95] of that pool (min/max fallback when <8 points),
 *      so a single country's outlier can't define the scale. Constant or
 *      single-value indicators carry no signal and are excluded.
 *   3. Normalize each value to 0–100 within its goalposts; invert when the
 *      indicator's good_direction is "down" (lower = better → higher score).
 *   4. good_direction "neutral" indicators (population, etc.) are descriptive,
 *      not normative → excluded from the score.
 *   5. Forward/back-fill each indicator's normalized series across 2010–2024
 *      (carry nearest observation), tracking observed vs filled for coverage.
 *   6. Pillar score(year) = mean of contributing indicators that year.
 *   7. Composite(year) = mean of available pillar scores (equal weight; the
 *      client re-applies PARAM_WEIGHTS so rebias stays a one-line edit).
 *   Quarantined cells are excluded entirely.
 *
 * Output: public/data/scores.json (UI-facing series + latest + provenance).
 *
 * Usage:
 *   bun run scripts/bake-composite-scores.ts
 *   bun run scripts/bake-composite-scores.ts --verbose
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CACHE_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const OUT_FILE = path.join(ROOT, "public", "data", "scores.json");

const YEAR_MIN = 2010;
const YEAR_MAX = 2024;
const VERBOSE = process.argv.includes("--verbose");

// 10 pillars — equal weight; client re-applies its own PARAM_WEIGHTS.
const PILLAR_WEIGHT = 0.1;

type GoodDir = "up" | "down" | "neutral";

interface SeriesPoint {
  year: number;
  value: number;
}
interface Indicator {
  id: string;
  label?: string;
  unit?: string;
  good_direction?: GoodDir;
  citation_id?: string;
  series?: SeriesPoint[];
  value?: number;
}

interface ScorePoint {
  year: number;
  score: number;
}

interface CellIndicator {
  geo: string;
  param: string;
  ind: Indicator;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const lo = sorted[base];
  const hi = sorted[base + 1] ?? lo;
  return lo + (hi - lo) * rest;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export async function bakeCompositeScores() {
  const files = (await fs.readdir(CACHE_DIR)).filter((f) => f.endsWith(".json"));

  // Pass 1 — load every non-quarantined cell, collect indicator instances and
  // the global value pool per indicator id (for goalposts).
  const cells: CellIndicator[] = [];
  const pool = new Map<string, number[]>(); // indicator id -> all values everywhere
  const dirOf = new Map<string, GoodDir>(); // indicator id -> good_direction (first seen)
  let skippedQuarantine = 0;

  for (const f of files) {
    const env = JSON.parse(await fs.readFile(path.join(CACHE_DIR, f), "utf8"));
    if (env.quarantine) {
      skippedQuarantine++;
      continue;
    }
    // Filename is the source of truth: <slug>__<ISO>.json
    const m = f.replace(/\.json$/, "").split("__");
    const param = m[0];
    const geo = m[1] ?? env.geography_id ?? env.geography_iso;
    const inds: Indicator[] = env.payload?.indicators ?? [];
    for (const ind of inds) {
      if (!ind?.id) continue;
      const dir: GoodDir = (ind.good_direction as GoodDir) ?? "neutral";
      if (!dirOf.has(ind.id)) dirOf.set(ind.id, dir);
      cells.push({ geo, param, ind });
      const arr = pool.get(ind.id) ?? [];
      for (const pt of ind.series ?? []) {
        if (typeof pt?.value === "number" && Number.isFinite(pt.value)) arr.push(pt.value);
      }
      if (typeof ind.value === "number" && Number.isFinite(ind.value)) arr.push(ind.value);
      pool.set(ind.id, arr);
    }
  }

  // Goalposts per indicator id. Returns null when the indicator carries no
  // discriminating signal (constant / single value / neutral direction).
  const goalposts = new Map<string, { lo: number; hi: number } | null>();
  for (const [id, valuesRaw] of pool) {
    const dir = dirOf.get(id) ?? "neutral";
    if (dir === "neutral") {
      goalposts.set(id, null);
      continue;
    }
    const values = valuesRaw.slice().sort((a, b) => a - b);
    const uniq = new Set(values);
    if (values.length < 2 || uniq.size < 2) {
      goalposts.set(id, null);
      continue;
    }
    let lo: number, hi: number;
    if (values.length >= 8) {
      lo = quantile(values, 0.05);
      hi = quantile(values, 0.95);
      if (hi - lo < 1e-9) {
        lo = values[0];
        hi = values[values.length - 1];
      }
    } else {
      lo = values[0];
      hi = values[values.length - 1];
    }
    goalposts.set(id, hi - lo < 1e-9 ? null : { lo, hi });
  }

  const scoredIds = [...goalposts.values()].filter(Boolean).length;
  const excludedIds = goalposts.size - scoredIds;

  // Normalize one observed value to 0–100, direction-aware.
  function normalize(id: string, v: number): number | null {
    const gp = goalposts.get(id);
    if (!gp) return null;
    let s = ((v - gp.lo) / (gp.hi - gp.lo)) * 100;
    if (dirOf.get(id) === "down") s = 100 - s;
    return clamp(s, 0, 100);
  }

  // Build a 2010–2024 filled, normalized series for one indicator instance.
  // Returns null if the indicator contributes no signal.
  function indicatorSeries(
    ind: Indicator,
  ): { series: (number | null)[]; observed: boolean[] } | null {
    if (!goalposts.get(ind.id)) return null;
    const byYear = new Map<number, number>();
    for (const pt of ind.series ?? []) {
      if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
        const norm = normalize(ind.id, pt.value);
        if (norm != null) byYear.set(pt.year, norm);
      }
    }
    if (byYear.size === 0) return null;
    const years = [...byYear.keys()].sort((a, b) => a - b);
    const out: (number | null)[] = [];
    const observed: boolean[] = [];
    for (let y = YEAR_MIN; y <= YEAR_MAX; y++) {
      if (byYear.has(y)) {
        out.push(byYear.get(y)!);
        observed.push(true);
        continue;
      }
      // carry nearest observation (forward-fill preferred, else back-fill)
      let nearest: number | null = null;
      for (let i = years.length - 1; i >= 0; i--) {
        if (years[i] <= y) {
          nearest = byYear.get(years[i])!;
          break;
        }
      }
      if (nearest == null) nearest = byYear.get(years[0])!; // back-fill earliest
      out.push(nearest);
      observed.push(false);
    }
    return { series: out, observed };
  }

  // Group indicator instances by geo -> param.
  const byGeoParam = new Map<string, Map<string, Indicator[]>>();
  const geos = new Set<string>();
  const params = new Set<string>();
  for (const c of cells) {
    geos.add(c.geo);
    params.add(c.param);
    let pm = byGeoParam.get(c.geo);
    if (!pm) byGeoParam.set(c.geo, (pm = new Map()));
    const arr = pm.get(c.param) ?? [];
    arr.push(c.ind);
    pm.set(c.param, arr);
  }

  const years: number[] = [];
  for (let y = YEAR_MIN; y <= YEAR_MAX; y++) years.push(y);

  interface PillarOut {
    series: ScorePoint[];
    latest: number;
    n_indicators: number;
    coverage: number;
    contributing: { id: string; label?: string; citation_id?: string; good_direction?: GoodDir }[];
  }

  const out: Record<string, { composite: number; composite_series: ScorePoint[]; delta_5y: number; pillars: Record<string, PillarOut> }> = {};
  const emptyPillars: string[] = [];

  for (const geo of [...geos].sort()) {
    const pm = byGeoParam.get(geo)!;
    const pillars: Record<string, PillarOut> = {};

    for (const param of [...params].sort()) {
      const inds = pm.get(param) ?? [];
      const contributing: PillarOut["contributing"] = [];
      const normSeries: (number | null)[][] = [];
      const observedFlags: boolean[][] = [];

      for (const ind of inds) {
        const s = indicatorSeries(ind);
        if (!s) continue;
        normSeries.push(s.series);
        observedFlags.push(s.observed);
        contributing.push({
          id: ind.id,
          label: ind.label,
          citation_id: ind.citation_id,
          good_direction: dirOf.get(ind.id),
        });
      }

      if (normSeries.length === 0) {
        emptyPillars.push(`${geo}/${param}`);
        continue;
      }

      // Pillar score per year = mean of contributing indicators that year.
      const series: ScorePoint[] = years.map((year, yi) => {
        let sum = 0;
        let n = 0;
        for (const ns of normSeries) {
          const v = ns[yi];
          if (v != null) {
            sum += v;
            n++;
          }
        }
        return { year, score: n ? Math.round(sum / n) : 0 };
      });

      // coverage = share of observed (non-filled) indicator-year cells
      let observedCells = 0;
      let totalCells = 0;
      for (const of of observedFlags) {
        for (const o of of) {
          totalCells++;
          if (o) observedCells++;
        }
      }

      pillars[param] = {
        series,
        latest: series[series.length - 1]?.score ?? 0,
        n_indicators: contributing.length,
        coverage: totalCells ? +(observedCells / totalCells).toFixed(3) : 0,
        contributing,
      };
    }

    // Composite per year = mean of available pillar scores (equal weight).
    const compositeSeries: ScorePoint[] = years.map((year, yi) => {
      let sum = 0;
      let n = 0;
      for (const p of Object.values(pillars)) {
        const v = p.series[yi]?.score;
        if (typeof v === "number") {
          sum += v;
          n++;
        }
      }
      return { year, score: n ? Math.round(sum / n) : 0 };
    });

    const latest = compositeSeries[compositeSeries.length - 1]?.score ?? 0;
    const fiveAgo = compositeSeries[Math.max(0, compositeSeries.length - 6)]?.score ?? latest;

    out[geo] = {
      composite: latest,
      composite_series: compositeSeries,
      delta_5y: latest - fiveAgo,
      pillars,
    };
  }

  const payload = {
    generated_at: new Date().toISOString(),
    method:
      "goalpost-normalization (p5–p95 pooled across all geos & years), direction-aware, neutral & constant indicators excluded, equal-weight pillar & composite means, 2010–2024",
    year_min: YEAR_MIN,
    year_max: YEAR_MAX,
    pillar_weight: PILLAR_WEIGHT,
    stats: {
      geos: geos.size,
      params: params.size,
      cells_scored: files.length - skippedQuarantine,
      cells_quarantined: skippedQuarantine,
      indicator_ids_scored: scoredIds,
      indicator_ids_excluded_neutral_or_constant: excludedIds,
      empty_pillar_cells: emptyPillars.length,
    },
    geographies: out,
  };

  await fs.writeFile(OUT_FILE, JSON.stringify(payload) + "\n");

  console.log(`✓ baked composite index → public/data/scores.json`);
  console.log(`  geos=${geos.size} pillars=${params.size} cells=${files.length - skippedQuarantine} (quarantined ${skippedQuarantine})`);
  console.log(`  indicator ids scored=${scoredIds} excluded(neutral/constant)=${excludedIds}`);
  console.log(`  empty pillar cells=${emptyPillars.length}${emptyPillars.length ? " → " + emptyPillars.slice(0, 12).join(", ") + (emptyPillars.length > 12 ? " …" : "") : ""}`);
  if (VERBOSE) {
    const sample = ["BRA", "CRI", "ARG", "HTI"].filter((g) => out[g]);
    for (const g of sample) {
      const p = out[g];
      const pillarBits = Object.entries(p.pillars)
        .map(([k, v]) => `${k.split("-")[0]}=${v.latest}(${v.n_indicators})`)
        .join("  ");
      console.log(`  ${g}: composite=${p.composite} Δ5y=${p.delta_5y}\n     ${pillarBits}`);
    }
  }
}

if (import.meta.main) {
  bakeCompositeScores().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
