#!/usr/bin/env bun
/**
 * bake-data-health.ts — turn the static corpus into a SELF-MONITORING one.
 *
 * Research-backed (frontier deep-research, 2026-06): the durable moat for a
 * verified data layer is provenance-by-construction + freshness tracking
 * (OWID `date_accessed`/vintage) + robust anomaly detection + a per-cell trust
 * score. None of our competitors can answer "how fresh and reliable is this
 * figure?" because they don't hold a reconciled, cited corpus. This bake makes
 * the answer a first-class artifact the chat can serve.
 *
 * For every ready parameter-cache cell it computes, per indicator:
 *   - freshness: years since vintage_year (the figure's vintage)
 *   - provenance: does it carry a resolvable citation_id + vintage
 *   - anomaly: robust z-score (median + MAD) on the year-over-year deltas of its
 *     series — flags spikes/drops worth a second look (NOT a quality penalty;
 *     a real shock is real data)
 * and per cell: a 0-100 trust score = provenance · freshness · stated-confidence.
 *
 * Per source it also derives a refresh worklist: a source is "overdue" when even
 * its freshest figure has aged past 3 years — the actionable signal for what to
 * re-ingest next (surfaced in the summary, most-relied-on sources first).
 *
 * And per cell it derives coverage: each parameter's "expected" indicators are
 * the ones most of its countries report; a cell missing one is a coverage gap.
 * The region-wide tally (coverage_gaps) is the "what to source next" signal —
 * the indicators the most countries are missing, biggest gap first.
 *
 * Output: public/data/data-health.json (keyed by `<param>__<iso>` for O(1) chat
 * lookup) + a regional summary. Pure node:fs; no network, no LLM.
 *
 *   bun run scripts/bake-data-health.ts
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STALE_AFTER_YEARS } from "../src/lib/vintage";

const ROOT = new URL("..", import.meta.url).pathname;
const CACHE = join(ROOT, "public", "data", "parameter-cache");
const OUT = join(ROOT, "public", "data", "data-health.json");
const NOW_YEAR = new Date().getFullYear();

interface SeriesPoint { year: number; value: number }
interface Indicator {
  id: string; label: string; unit?: string; value: number | null;
  delta_pct?: number | null; series?: SeriesPoint[]; citation_id?: string;
  vintage_year?: number | null; good_direction?: string; coverage?: string; source?: string;
}
interface Cell {
  status: string; parameter_slug: string; geography_iso: string;
  confidence?: string; evidence_badge?: { recency_months?: number };
  payload?: { indicators?: Indicator[]; parameter_label?: string; geography_label?: string };
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const confFactor = (c?: string) => (c === "high" ? 1 : c === "medium" ? 0.6 : c === "low" ? 0.3 : 0.5);

/** Robust YoY anomalies on a series. A point is flagged only when its YoY change
 *  is BOTH statistically unusual for this series (robust |z| > 4 vs median+MAD of
 *  the deltas) AND materially large in absolute terms (residual ≥ 10 pp of YoY
 *  change). The conjunction is essential: very stable series (life expectancy)
 *  have a tiny MAD, so a normal 2% wobble yields a huge z — the absolute floor
 *  filters those out, while genuinely volatile series only trip on real shocks. */
function anomalies(series: SeriesPoint[] | undefined): Array<{ year: number; value: number; delta_pct: number; z: number; dir: "spike" | "drop" }> {
  const s = (series ?? []).filter((p) => Number.isFinite(p.value)).sort((a, b) => a.year - b.year);
  if (s.length < 6) return [];
  const deltas: Array<{ year: number; value: number; d: number }> = [];
  for (let i = 1; i < s.length; i++) {
    const prev = s[i - 1].value;
    if (!prev) continue;
    deltas.push({ year: s[i].year, value: s[i].value, d: ((s[i].value - prev) / Math.abs(prev)) * 100 });
  }
  if (deltas.length < 5) return [];
  const med = median(deltas.map((x) => x.d));
  const mad = median(deltas.map((x) => Math.abs(x.d - med)));
  if (mad === 0) return [];
  const out: Array<{ year: number; value: number; delta_pct: number; z: number; dir: "spike" | "drop" }> = [];
  for (const x of deltas) {
    const residual = x.d - med;
    const z = (0.6745 * residual) / mad;
    if (Math.abs(z) > 4 && Math.abs(residual) >= 10) {
      out.push({ year: x.year, value: x.value, delta_pct: Math.round(x.d * 10) / 10, z: Math.round(z * 10) / 10, dir: (z > 0 ? "spike" : "drop") as "spike" | "drop" });
    }
  }
  return out.sort((a, b) => b.year - a.year).slice(0, 4);
}

const cells: Record<string, unknown> = {};
const bySource: Record<string, { indicators: number; ages: number[] }> = {};
let totInd = 0, withProv = 0, totAnom = 0;
const trustVals: number[] = [];
let fresh = 0, aging = 0, stale = 0;
// Per-FIGURE staleness, alongside the per-CELL median above. The median hid the
// problem: it reported 2 stale cells out of 260 while 27% of individual figures
// broke the platform's two-year rule, because a cell with 12 fresh indicators
// and 10 six-year-old ones has a median age of 2. Both numbers
// ship — the median drives the existing trust score and chat surfaces, the
// count is the one that goes in front of a funder.
let staleFigures = 0, datedFigures = 0, undatedFigures = 0;

// Coverage: an indicator is "expected" for a parameter when most countries that
// report that parameter carry it (non-null value or a real series). A cell
// missing an expected indicator is a coverage gap — the "what to source next"
// signal that complements the freshness/refresh worklist. It's relative to the
// corpus's own peer set (needs a first-pass tally + a post-pass), so it can only
// be computed once every cell is seen.
const COVERAGE_THRESHOLD = 0.6; // present in ≥60% of a parameter's countries → expected
const labelById = new Map<string, string>();
const presenceByParam: Record<string, { countries: number; byInd: Map<string, number> }> = {};
const cellPresent: Record<string, { slug: string; present: Set<string> }> = {};

for (const f of readdirSync(CACHE).filter((x) => x.endsWith(".json"))) {
  let cell: Cell;
  try {
    cell = JSON.parse(readFileSync(join(CACHE, f), "utf8"));
  } catch {
    continue;
  }
  if (cell.status !== "ready" || !cell.payload?.indicators?.length) continue;
  const inds = cell.payload.indicators;

  let prov = 0;
  const ages: number[] = [];
  const anomList: Array<Record<string, unknown>> = [];
  const staleInds: string[] = [];
  const presentIds = new Set<string>();
  // Figures in THIS cell that break the two-year rule, newest-violation first,
  // with their year — so a country page can name them instead of only scoring.
  const ruleViolations: Array<{ indicator: string; label: string; year: number; source: string }> = [];
  let cellUndated = 0;

  for (const ind of inds) {
    totInd++;
    labelById.set(ind.id, ind.label);
    const hasValue = (ind.value != null && Number.isFinite(ind.value)) || (Array.isArray(ind.series) && ind.series.some((p) => Number.isFinite(p.value)));
    if (hasValue) presentIds.add(ind.id);
    const hasProv = !!ind.citation_id && !!ind.vintage_year;
    if (hasProv) { prov++; withProv++; }
    const vy = ind.vintage_year ?? ind.series?.[ind.series.length - 1]?.year;
    if (vy) {
      const age = NOW_YEAR - vy;
      ages.push(age);
      datedFigures++;
      if (age > STALE_AFTER_YEARS) {
        staleFigures++;
        ruleViolations.push({ indicator: ind.id, label: ind.label, year: vy, source: ind.source ?? "—" });
      }
      if (age > 5) staleInds.push(ind.label);
      const src = ind.source ?? "—";
      (bySource[src] ??= { indicators: 0, ages: [] }).indicators++;
      bySource[src].ages.push(age);
    } else {
      undatedFigures++;
      cellUndated++;
    }
    for (const a of anomalies(ind.series)) {
      anomList.push({ indicator: ind.id, label: ind.label, ...a, cite: ind.citation_id });
      totAnom++;
    }
  }

  const provPct = inds.length ? prov / inds.length : 0;
  const medAge = median(ages);
  const freshness = ages.length ? median(ages.map((a) => clamp01(1 - Math.max(0, a - 2) / 8))) : 0.5;
  const trust = Math.round(100 * (0.45 * provPct + 0.3 * freshness + 0.25 * confFactor(cell.confidence)));
  trustVals.push(trust);
  if (medAge <= 2) fresh++; else if (medAge <= 5) aging++; else stale++;

  const key = `${cell.parameter_slug}__${cell.geography_iso}`;
  const pp = (presenceByParam[cell.parameter_slug] ??= { countries: 0, byInd: new Map() });
  pp.countries++;
  for (const id of presentIds) pp.byInd.set(id, (pp.byInd.get(id) ?? 0) + 1);
  cellPresent[key] = { slug: cell.parameter_slug, present: presentIds };

  cells[key] = {
    parameter: cell.payload.parameter_label ?? cell.parameter_slug,
    country: cell.payload.geography_label ?? cell.geography_iso,
    trust_score: trust,
    provenance_pct: Math.round(provPct * 100),
    indicators: inds.length,
    median_vintage_age_years: medAge,
    freshness: medAge <= 2 ? "fresh" : medAge <= 5 ? "aging" : "stale",
    confidence: cell.confidence ?? "unknown",
    stale_indicators: staleInds.slice(0, 8),
    // The two-year rule, per figure — `freshness` above is a median and will
    // read "fresh" for a cell that still publishes a 2014 observation.
    figures_breaking_vintage_rule: ruleViolations.length,
    undated_figures: cellUndated,
    vintage_rule_violations: ruleViolations
      .sort((a, b) => a.year - b.year)
      .slice(0, 8),
    anomalies: anomList.slice(0, 6),
  };
}

// A source is "overdue" when its freshest figure is itself >3y old — i.e. the
// newest vintage we hold from that source has aged past 3 years (staleness
// derived from vintage, the Glean date_accessed pattern), surfaced for refresh.
const sourceRows = Object.entries(bySource)
  .map(([k, v]) => {
    const newestAge = Math.min(...v.ages);
    return [k, { indicators: v.indicators, median_age_years: median(v.ages), newest_year: NOW_YEAR - newestAge, oldest_year: NOW_YEAR - Math.max(...v.ages), overdue: newestAge > 3 }] as const;
  })
  .sort((a, b) => b[1].indicators - a[1].indicators);
const sources = Object.fromEntries(sourceRows);
// Refresh worklist: overdue sources, the most-relied-on first (by indicator count).
const overdueList = sourceRows
  .filter(([, v]) => v.overdue)
  .map(([k, v]) => ({ source: k, newest_year: v.newest_year, indicators: v.indicators }))
  .slice(0, 15);
const overdueSources = sourceRows.filter(([, v]) => v.overdue).length;

// Coverage-gap pass: derive each parameter's "expected" indicator set (the modal
// set its countries report), then per cell flag the expected indicators it's
// missing. A region-wide tally surfaces the single most actionable sourcing
// signal — the indicators the most countries lack, biggest gap first.
const expectedByParam: Record<string, string[]> = {};
for (const [slug, pp] of Object.entries(presenceByParam)) {
  const need = Math.max(2, Math.ceil(COVERAGE_THRESHOLD * pp.countries));
  expectedByParam[slug] = [...pp.byInd.entries()].filter(([, c]) => c >= need).map(([id]) => id);
}
const missingTally = new Map<string, { label: string; countries: string[] }>();
const coverageVals: number[] = [];
for (const [key, cp] of Object.entries(cellPresent)) {
  const expected = expectedByParam[cp.slug] ?? [];
  if (!expected.length) continue;
  const missing = expected.filter((id) => !cp.present.has(id));
  const covPct = Math.round(((expected.length - missing.length) / expected.length) * 100);
  coverageVals.push(covPct);
  const cellObj = cells[key] as Record<string, unknown>;
  cellObj.coverage_pct = covPct;
  cellObj.missing_indicators = missing.map((id) => labelById.get(id) ?? id).slice(0, 8);
  const country = (cellObj.country as string) ?? key.split("__")[1];
  for (const id of missing) {
    const t = missingTally.get(id) ?? { label: labelById.get(id) ?? id, countries: [] };
    t.countries.push(country);
    missingTally.set(id, t);
  }
}
const avgCoverage = coverageVals.length ? Math.round(coverageVals.reduce((a, b) => a + b, 0) / coverageVals.length) : 100;
const completeCells = coverageVals.filter((c) => c === 100).length;
const coverageGaps = [...missingTally.entries()]
  .map(([id, t]) => ({ indicator: id, label: t.label, missing_countries: t.countries.length, countries: t.countries.slice(0, 12) }))
  .sort((a, b) => b.missing_countries - a.missing_countries)
  .slice(0, 12);

const out = {
  generated_at: new Date().toISOString().slice(0, 10),
  current_year: NOW_YEAR,
  summary: {
    cells: Object.keys(cells).length,
    indicators: totInd,
    provenance_pct: totInd ? Math.round((withProv / totInd) * 100) : 0,
    avg_trust: trustVals.length ? Math.round(trustVals.reduce((a, b) => a + b, 0) / trustVals.length) : 0,
    fresh_cells: fresh,
    aging_cells: aging,
    stale_cells: stale,
    // Per-figure vintage census. `stale_cells` above counts CELLS
    // by median age and is not the same statistic — quoting it as "the corpus
    // is 99% fresh" was the misreading the audit caught.
    vintage_rule_years: STALE_AFTER_YEARS,
    figures_dated: datedFigures,
    figures_undated: undatedFigures,
    figures_breaking_vintage_rule: staleFigures,
    figures_within_vintage_rule: datedFigures - staleFigures,
    vintage_rule_violation_pct: datedFigures ? Math.round((staleFigures / datedFigures) * 1000) / 10 : 0,
    anomalies: totAnom,
    overdue_sources: overdueSources,
    overdue_source_list: overdueList,
    avg_coverage_pct: avgCoverage,
    complete_cells: completeCells,
    coverage_gaps: coverageGaps,
  },
  cells,
  sources,
};

writeFileSync(OUT, JSON.stringify(out, null, 0) + "\n");
console.log(`✓ data-health: ${out.summary.cells} cells · ${totInd} indicators · ${out.summary.provenance_pct}% provenance · avg trust ${out.summary.avg_trust} · ${totAnom} anomalies · ${avgCoverage}% avg coverage (${coverageGaps.length} gap types) · ${overdueSources} overdue sources → public/data/data-health.json`);
console.log(`  vintage rule (≤${STALE_AFTER_YEARS}y): ${out.summary.figures_within_vintage_rule}/${datedFigures} figures inside, ${staleFigures} outside (${out.summary.vintage_rule_violation_pct}%), ${undatedFigures} undated`);
