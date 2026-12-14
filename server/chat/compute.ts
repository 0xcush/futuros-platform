// compute.ts — a deterministic analytical engine over the verified corpus, with
// PROVENANCE-THROUGH-COMPUTATION. The chat could only ever quote numbers that
// already existed as cells; this lets it compute DERIVED quantities — change
// over time, growth rate, cross-country correlation, ranking, gap-to-frontier —
// where every result resolves to its exact input cells (+ their citation_ids)
// and carries the formula. So a derived figure is itself reproducible and cited,
// the one thing a general LLM (whose computed numbers are model-generated and
// unverifiable) cannot do. Pure: a fixed op registry (no arbitrary eval), all
// math in TS, fully unit-testable. The `inputs` it returns carry citation_id +
// value, so the runtime value-verifier (faithfulness.confirmValues) confirms the
// model quoted the engine's inputs correctly, and resolveCitations resolves the
// chips.

import type { DataSource } from "./data.js";
import type { ChatCitation } from "./types.js";
import { loadCatalog, fixCountry } from "./tools-validate.js";

interface SeriesPoint { year: number; value: number }
interface Indicator {
  id: string; label: string; unit?: string; value: number | null;
  citation_id?: string; vintage_year?: number | null; series?: SeriesPoint[];
}
interface Payload { indicators?: Indicator[]; geography_label?: string }
interface Envelope { status?: string; payload?: Payload }

const SLUG_RE = /^[a-z0-9-]{2,40}$/;
const ISO_RE = /^[A-Z]{3}$/;
const ID_RE = /^[a-zA-Z0-9_]{2,60}$/;

export interface ComputeInput {
  country: string;
  year: number | null;
  value: number;
  label: string;
  citation_id?: string;
}
export interface ComputeOutcome {
  result: Record<string, unknown>;
  citations: ChatCitation[];
}

const round = (x: number, d = 2) => {
  const f = Math.pow(10, d);
  return Math.round(x * f) / f;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const err = (message: string): ComputeOutcome => ({ result: { error: message }, citations: [] });

async function loadIndicator(
  data: DataSource,
  parameter: string,
  indicator: string,
  iso: string,
): Promise<{ ind: Indicator; geo: string } | null> {
  if (!SLUG_RE.test(parameter) || !ISO_RE.test(iso) || !ID_RE.test(indicator)) return null;
  const env = await data.readJson<Envelope>(`parameter-cache/${parameter}__${iso}.json`);
  if (!env || env.status !== "ready" || !env.payload?.indicators) return null;
  const ind = env.payload.indicators.find((i) => i.id === indicator);
  if (!ind) return null;
  return { ind, geo: env.payload.geography_label ?? iso };
}

/** Load EVERY indicator for a parameter×country cell (for driver scanning). */
async function loadIndicators(
  data: DataSource,
  parameter: string,
  iso: string,
): Promise<{ inds: Indicator[]; geo: string } | null> {
  if (!SLUG_RE.test(parameter) || !ISO_RE.test(iso)) return null;
  const env = await data.readJson<Envelope>(`parameter-cache/${parameter}__${iso}.json`);
  if (!env || env.status !== "ready" || !env.payload?.indicators) return null;
  return { inds: env.payload.indicators, geo: env.payload.geography_label ?? iso };
}

/** Pearson correlation between two indicator series over the years they share.
 *  Null when fewer than 3 paired points exist (too few to be meaningful). */
function pairedCorr(a: SeriesPoint[], b: SeriesPoint[]): { r: number; n: number } | null {
  const bm = new Map(b.filter((p) => Number.isFinite(p.value)).map((p) => [p.year, p.value]));
  const xs: number[] = [], ys: number[] = [];
  for (const p of a) {
    const v = bm.get(p.year);
    if (Number.isFinite(p.value) && v != null && Number.isFinite(v)) { xs.push(p.value); ys.push(v); }
  }
  if (xs.length < 3) return null;
  const mx = mean(xs), my = mean(ys);
  let nu = 0, dx = 0, dy = 0;
  for (let i = 0; i < xs.length; i++) { const da = xs[i] - mx, db = ys[i] - my; nu += da * db; dx += da * da; dy += db * db; }
  const r = dx && dy ? nu / Math.sqrt(dx * dy) : 0;
  return { r, n: xs.length };
}

/** Resolve an indicator's value at a year (exact series point), or its headline
 *  value when no year is given. Returns null when the figure isn't available. */
function valueAt(ind: Indicator, year: number | null): { value: number; year: number | null } | null {
  if (year == null) {
    return ind.value != null && Number.isFinite(ind.value) ? { value: ind.value, year: ind.vintage_year ?? null } : null;
  }
  const p = (ind.series ?? []).find((s) => s.year === year);
  return p && Number.isFinite(p.value) ? { value: p.value, year } : null;
}

async function resolveCitations(data: DataSource, ids: string[]): Promise<ChatCitation[]> {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return [];
  const all = await data.readJson<ChatCitation[]>("citations.json");
  if (!all) return [];
  const byId = new Map(all.map((c) => [c.id, c]));
  return wanted.map((id) => byId.get(id)).filter((c): c is ChatCitation => !!c);
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Percent change of b vs base a. The ratio formula flips sign whenever the
 *  base is negative — and the corpus carries negative-valued indicators (WGI
 *  z-scores, fiscal balances), where e.g. -0.1 → -0.52 is a DETERIORATION yet
 *  (b/a − 1)×100 reports +420%, shipped with a valid citation so it looks fully
 *  grounded. Only a strictly positive base yields a directionally faithful
 *  percentage (b < 0 is fine then: a drop past zero reads < -100%, which is
 *  correct). Everything else returns null; callers attach PCT_UNDEFINED_NOTE so
 *  the model reports the absolute change instead of a misleading percent. */
const pctChange = (a: number, b: number): number | null =>
  a > 0 ? round((b / a - 1) * 100, 1) : null;
const PCT_UNDEFINED_NOTE =
  "percent change is not meaningful from a zero or negative base (index/z-score style values); quote the absolute change and the endpoint values instead";

/** Cross-country ops with `year` omitted resolve each country's HEADLINE value,
 *  which carries that country's own vintage year — so a ranking can quietly pit
 *  a 2019 figure against 2024 figures. When the assembled rows span more than
 *  one vintage, flag it so the model states the caveat (per-row years are
 *  already in the result; this makes the mix impossible to miss). */
function vintageSpread(years: Array<number | null>): { mixed_vintages: true; vintage_note: string } | undefined {
  const ys = [...new Set(years.filter((y): y is number => y != null))];
  if (ys.length <= 1) return undefined;
  return {
    mixed_vintages: true,
    vintage_note: `values span vintages ${Math.min(...ys)}-${Math.max(...ys)} (each country's latest); state the year per country when quoting, or pass year= for a same-year comparison`,
  };
}

/** Requested countries that DID resolve to a catalog ISO3 but yielded no usable
 *  value are dropped from the cross-country ops — and a 6-country ranking that
 *  quietly returns 5 rows presents itself as the complete answer. Name each
 *  drop with why (indicator absent vs no point at the requested year) and the
 *  series' last available year, so the model states the exclusion without
 *  being pushed into a false "Futuros holds nothing for X" claim.
 *  (`ignored_countries` is the sibling field for ISO-resolution failures.) */
interface DroppedCountry { country: string; reason: string; last_available_year?: number }

function lastSeriesYear(ind: Indicator): number | undefined {
  const ys = (ind.series ?? []).filter((p) => Number.isFinite(p.value)).map((p) => p.year);
  return ys.length ? Math.max(...ys) : undefined;
}

function droppedCountry(iso: string, cell: { ind: Indicator; geo: string } | null, year: number | null): DroppedCountry {
  if (!cell) return { country: iso, reason: "indicator not available for this country" };
  const last = lastSeriesYear(cell.ind);
  return {
    country: cell.geo,
    reason: year != null ? `no ${year} data point` : "no headline value",
    ...(last != null ? { last_available_year: last } : {}),
  };
}

function missingDataNote(dropped: DroppedCountry[]): Record<string, unknown> {
  if (!dropped.length) return {};
  return {
    countries_without_data: dropped,
    missing_data_note:
      "these requested countries had no usable data point for this indicator/year and are EXCLUDED from the result; never present it as covering them. This is not proof Futuros lacks the country: where last_available_year is present the series exists but ends earlier; re-run at that year (or without year=) to include it",
  };
}

const droppedSuffix = (dropped: DroppedCountry[]): string =>
  dropped.length ? ` (no usable data point for: ${dropped.map((d) => d.country).join(", ")})` : "";

/** Run one analytical op. Validates per-op, resolves operands to corpus cells,
 *  computes deterministically, and returns the result + the resolved citations
 *  of every input cell used. */
export async function runCompute(data: DataSource, args: Record<string, unknown>): Promise<ComputeOutcome> {
  const op = str(args.op);
  const parameter = str(args.parameter);
  const indicator = str(args.indicator);
  const from_year = num(args.from_year);
  const to_year = num(args.to_year);
  const year = num(args.year);
  // The dispatch-level arg guard only rewrites compute's singular `country`, so
  // the peer-set array arrives raw: a "Brasil" / "br" entry would silently drop
  // out of a rank/gap/correlation and the remainder would present itself as the
  // complete answer. Reconcile each entry against the catalog here, and carry
  // the still-unresolvable ones as `ignored` so the omission is visible.
  const rawCountries = (Array.isArray(args.countries) ? args.countries : [])
    .map((c) => str(c).trim())
    .filter(Boolean);
  let canon = rawCountries.map((c) => c.toUpperCase());
  if (rawCountries.some((c) => !ISO_RE.test(c.toUpperCase()))) {
    const cat = await loadCatalog(data).catch(() => null);
    if (cat) canon = rawCountries.map((c) => str(fixCountry(cat, c)).toUpperCase());
  }
  const countries = [...new Set(canon.filter((c) => ISO_RE.test(c)))].slice(0, 25);
  const ignored = rawCountries.filter((_, i) => !ISO_RE.test(canon[i]));
  const ignoredNote = ignored.length
    ? { ignored_countries: ignored, ignored_note: "these countries[] entries did not resolve to a catalog ISO3 and were excluded; the result does NOT cover them" }
    : {};
  const ignoredSuffix = ignored.length ? ` (unrecognized countries excluded: ${ignored.join(", ")})` : "";

  switch (op) {
    // ── change over time + growth rate (one indicator, one country) ──────────
    case "change":
    case "cagr": {
      const iso = str(args.country).toUpperCase();
      if (from_year == null || to_year == null || to_year <= from_year) return err("change/cagr need from_year < to_year");
      const cell = await loadIndicator(data, parameter, indicator, iso);
      if (!cell) return err(`no indicator ${indicator} for ${parameter}/${iso}`);
      const a = valueAt(cell.ind, from_year);
      const b = valueAt(cell.ind, to_year);
      if (!a || !b) return err(`missing series points (${from_year} and/or ${to_year}) for ${indicator} in ${iso}`);
      const inputs: ComputeInput[] = [
        { country: cell.geo, year: a.year, value: a.value, label: cell.ind.label, citation_id: cell.ind.citation_id },
        { country: cell.geo, year: b.year, value: b.value, label: cell.ind.label, citation_id: cell.ind.citation_id },
      ];
      const citations = await resolveCitations(data, inputs.map((i) => i.citation_id ?? ""));
      if (op === "change") {
        const pct = pctChange(a.value, b.value);
        return {
          result: {
            op, indicator: cell.ind.label, country: cell.geo, unit: cell.ind.unit,
            abs_change: round(b.value - a.value, 3),
            pct_change: pct,
            ...(pct == null ? { pct_change_note: PCT_UNDEFINED_NOTE } : {}),
            from: { year: from_year, value: round(a.value, 3) },
            to: { year: to_year, value: round(b.value, 3) },
            method: "Δ = v(to) − v(from); Δ% = (v(to)/v(from) − 1)×100, defined only for a positive base",
            inputs,
          },
          citations,
        };
      }
      const years = to_year - from_year;
      const cagr = a.value > 0 && b.value > 0 ? (Math.pow(b.value / a.value, 1 / years) - 1) * 100 : null;
      return {
        result: {
          op, indicator: cell.ind.label, country: cell.geo, unit: cell.ind.unit,
          cagr_pct_per_year: cagr == null ? null : round(cagr, 2),
          from: { year: from_year, value: round(a.value, 3) }, to: { year: to_year, value: round(b.value, 3) }, years,
          method: "CAGR = (v(to)/v(from))^(1/(to−from)) − 1",
          inputs,
        },
        citations,
      };
    }

    // ── rank a set of countries on one indicator ─────────────────────────────
    case "rank": {
      if (countries.length < 2) return err(`rank needs ≥2 countries${ignoredSuffix}`);
      const order = str(args.order) === "asc" ? "asc" : "desc";
      const cells = await Promise.all(countries.map((iso) => loadIndicator(data, parameter, indicator, iso)));
      const rows: ComputeInput[] = [];
      const dropped: DroppedCountry[] = [];
      cells.forEach((c, i) => {
        const v = c ? valueAt(c.ind, year) : null;
        if (c && v) rows.push({ country: c.geo, year: v.year, value: v.value, label: c.ind.label, citation_id: c.ind.citation_id });
        else dropped.push(droppedCountry(countries[i], c, year));
      });
      if (rows.length < 2) return err(`not enough countries had data for this indicator/year${ignoredSuffix}${droppedSuffix(dropped)}`);
      rows.sort((a, b) => (order === "asc" ? a.value - b.value : b.value - a.value));
      const ranked = rows.map((r, i) => ({ rank: i + 1, country: r.country, value: round(r.value, 3), year: r.year, citation_id: r.citation_id }));
      const citations = await resolveCitations(data, rows.map((r) => r.citation_id ?? ""));
      return {
        result: {
          op, indicator: rows[0].label, unit: cells.find(Boolean)?.ind.unit, order, ranked,
          ...(vintageSpread(rows.map((r) => r.year)) ?? {}),
          ...ignoredNote,
          ...missingDataNote(dropped),
          method: `sorted by value (${order})`, inputs: rows,
        },
        citations,
      };
    }

    // ── gap to frontier (best performer in a peer set) ───────────────────────
    case "gap_to_frontier": {
      const iso = str(args.country).toUpperCase();
      if (!ISO_RE.test(iso)) return err("gap_to_frontier needs a country");
      const set = countries.length >= 2 ? [...countries] : [];
      if (!set.includes(iso)) set.push(iso);
      if (set.length < 2) return err("gap_to_frontier needs a peer set (countries[])");
      const frontierDir = str(args.frontier) === "min" ? "min" : "max"; // "max" = higher is better
      const cells = await Promise.all(set.map((c) => loadIndicator(data, parameter, indicator, c)));
      const pts: Array<ComputeInput & { iso: string }> = [];
      const dropped: DroppedCountry[] = [];
      cells.forEach((c, i) => {
        const v = c ? valueAt(c.ind, year) : null;
        if (c && v) pts.push({ iso: set[i], country: c.geo, year: v.year, value: v.value, label: c.ind.label, citation_id: c.ind.citation_id });
        else dropped.push(droppedCountry(set[i], c, year));
      });
      const subject = pts.find((p) => p.iso === iso);
      if (!subject || pts.length < 2)
        return err(`not enough peer data (need the subject country and ≥1 peer)${ignoredSuffix}${droppedSuffix(dropped)}`);
      const frontier = frontierDir === "max"
        ? pts.reduce((m, p) => (p.value > m.value ? p : m))
        : pts.reduce((m, p) => (p.value < m.value ? p : m));
      const citations = await resolveCitations(data, [subject.citation_id ?? "", frontier.citation_id ?? ""]);
      // gap_pct shares pct_change's negative-base hazard: with a negative
      // frontier (z-score indicators) the ratio inverts, reporting a subject
      // BELOW the frontier as a positive gap. Same guard, same fallback.
      const gapPct = pctChange(frontier.value, subject.value);
      return {
        result: {
          op, indicator: subject.label, unit: cells.find(Boolean)?.ind.unit, frontier_direction: frontierDir,
          country: subject.country, value: round(subject.value, 3),
          frontier_country: frontier.country, frontier_value: round(frontier.value, 3),
          gap_abs: round(subject.value - frontier.value, 3),
          gap_pct: gapPct,
          ...(gapPct == null ? { gap_pct_note: PCT_UNDEFINED_NOTE } : {}),
          ...(vintageSpread([subject.year, frontier.year]) ?? {}),
          ...ignoredNote,
          ...missingDataNote(dropped),
          method: `frontier = ${frontierDir === "max" ? "highest" : "lowest"} in peer set; gap = subject − frontier`,
          inputs: [subject, frontier].map(({ iso: _i, ...rest }) => rest),
        },
        citations,
      };
    }

    // ── cross-country Pearson correlation between two indicators ──────────────
    case "correlation": {
      const parameterB = str(args.parameter_b) || parameter;
      const indicatorB = str(args.indicator_b);
      if (!indicatorB) return err("correlation needs indicator_b (and optionally parameter_b)");
      if (countries.length < 3) return err(`correlation needs ≥3 countries${ignoredSuffix}`);
      const xs: number[] = [], ys: number[] = [];
      const inputs: ComputeInput[] = [];
      const ids: string[] = [];
      const dropped: DroppedCountry[] = [];
      for (const iso of countries) {
        const ca = await loadIndicator(data, parameter, indicator, iso);
        const cb = await loadIndicator(data, parameterB, indicatorB, iso);
        if (!ca || !cb) {
          // One side of the pair is absent outright; keep the display name
          // when the other cell did load.
          dropped.push({ country: (ca ?? cb)?.geo ?? iso, reason: "indicator not available for this country" });
          continue;
        }
        const va = valueAt(ca.ind, year), vb = valueAt(cb.ind, year);
        // Pair-wise op: report the BINDING side. When one side lacks the point,
        // that series' horizon bounds a same-year re-run; when BOTH lack it,
        // the series that ends earlier is the binding one — crediting the other
        // would advise a re-run year that still fails.
        if (!va || !vb) {
          const bind = !va && !vb
            ? ((lastSeriesYear(ca.ind) ?? -1) <= (lastSeriesYear(cb.ind) ?? -1) ? ca : cb)
            : !va ? ca : cb;
          dropped.push(droppedCountry(iso, bind, year));
          continue;
        }
        xs.push(va.value); ys.push(vb.value);
        inputs.push({ country: ca.geo, year: va.year, value: va.value, label: ca.ind.label, citation_id: ca.ind.citation_id });
        inputs.push({ country: cb.geo, year: vb.year, value: vb.value, label: cb.ind.label, citation_id: cb.ind.citation_id });
        ids.push(ca.ind.citation_id ?? "", cb.ind.citation_id ?? "");
      }
      if (xs.length < 3) return err(`not enough paired country data for a correlation${ignoredSuffix}${droppedSuffix(dropped)}`);
      const mx = mean(xs), my = mean(ys);
      let nu = 0, dx = 0, dy = 0;
      for (let i = 0; i < xs.length; i++) { const a = xs[i] - mx, b = ys[i] - my; nu += a * b; dx += a * a; dy += b * b; }
      const r = dx && dy ? nu / Math.sqrt(dx * dy) : 0;
      const citations = await resolveCitations(data, ids);
      return {
        result: {
          op, n: xs.length, pearson_r: round(r, 3),
          indicator_a: inputs[0]?.label, indicator_b: inputs[1]?.label,
          strength: Math.abs(r) > 0.7 ? "strong" : Math.abs(r) > 0.4 ? "moderate" : "weak",
          ...(vintageSpread(inputs.map((i) => i.year)) ?? {}),
          ...ignoredNote,
          ...missingDataNote(dropped),
          method: year != null
            ? "Pearson r across countries (paired A,B at the same year)"
            : "Pearson r across countries (paired A,B per country, each at its latest vintage)",
          inputs,
        },
        citations,
      };
    }

    // ── forward projection (deterministic trend extrapolation) ───────────────
    // The corpus only holds observed cells; this projects ONE indicator forward
    // from its own series so the chat can answer "where is X heading" without the
    // model inventing a number. The projected value is a derived output (like
    // pct_change), reproducible from the cited fit-window inputs + the stated
    // method — never presented as observed data (projection: true).
    case "forecast": {
      const iso = str(args.country).toUpperCase();
      if (!ISO_RE.test(iso)) return err("forecast needs a country (ISO3)");
      if (to_year == null) return err("forecast needs a target to_year (the projection horizon)");
      const method = str(args.method) === "cagr" ? "cagr" : "linear";
      const cell = await loadIndicator(data, parameter, indicator, iso);
      if (!cell) return err(`no indicator ${indicator} for ${parameter}/${iso}`);
      const pts = (cell.ind.series ?? [])
        .filter((p) => Number.isFinite(p.value) && (from_year == null || p.year >= from_year))
        .sort((a, b) => a.year - b.year);
      if (pts.length < 3) return err(`need ≥3 historical points to project ${indicator} in ${iso}`);
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (to_year <= last.year)
        return err(`to_year (${to_year}) must be beyond the last observed year (${last.year}); use op=change for historical movement`);
      // The fit-window endpoints carry the indicator's citation_id (its source),
      // so the projection threads provenance exactly like the other ops.
      const inputs: ComputeInput[] = [first, last].map((p) => ({
        country: cell.geo, year: p.year, value: round(p.value, 3), label: cell.ind.label, citation_id: cell.ind.citation_id,
      }));
      const citations = await resolveCitations(data, [cell.ind.citation_id ?? ""]);
      const horizon = to_year - last.year;

      if (method === "cagr") {
        if (first.value <= 0 || last.value <= 0) return err("cagr forecast needs positive endpoint values; try method=linear");
        const span = last.year - first.year || 1;
        const rate = Math.pow(last.value / first.value, 1 / span) - 1;
        const projected = last.value * Math.pow(1 + rate, horizon);
        return {
          result: {
            op, method_type: method, projection: true, indicator: cell.ind.label, country: cell.geo, unit: cell.ind.unit,
            fit_from: first.year, fit_to: last.year, n: pts.length, horizon_years: horizon,
            cagr_pct_per_year: round(rate * 100, 2),
            projected_year: to_year, projected_value: round(projected, 3),
            method: "PROJECTION (not observed): last·(1+CAGR)^horizon, CAGR from the fit window",
            note: "Present explicitly as a projection with its horizon; not a measured figure.",
            inputs,
          },
          citations,
        };
      }

      // OLS linear trend: value ~ year, with a 95% band from in-sample residuals.
      const xs = pts.map((p) => p.year), ys = pts.map((p) => p.value);
      const mx = mean(xs), my = mean(ys);
      let sxy = 0, sxx = 0, ssr = 0;
      for (let i = 0; i < xs.length; i++) { const dx = xs[i] - mx; sxy += dx * (ys[i] - my); sxx += dx * dx; }
      if (sxx === 0) return err("forecast needs ≥2 distinct years");
      const slope = sxy / sxx;
      const intercept = my - slope * mx;
      const fit = (yr: number) => intercept + slope * yr;
      for (let i = 0; i < xs.length; i++) { const e = ys[i] - fit(xs[i]); ssr += e * e; }
      const residSd = Math.sqrt(ssr / Math.max(1, xs.length - 2));
      const projected = fit(to_year);
      const band = 1.96 * residSd;
      return {
        result: {
          op, method_type: method, projection: true, indicator: cell.ind.label, country: cell.geo, unit: cell.ind.unit,
          fit_from: first.year, fit_to: last.year, n: pts.length, horizon_years: horizon,
          slope_per_year: round(slope, 4),
          projected_year: to_year, projected_value: round(projected, 3),
          ci95_low: round(projected - band, 3), ci95_high: round(projected + band, 3),
          method: "PROJECTION (not observed): OLS linear trend over the fit window; 95% band from in-sample residuals",
          note: "Present explicitly as a projection, with its horizon and ±band; not a measured figure.",
          inputs,
        },
        citations,
      };
    }

    // ── explain a movement: rank same-country co-movers (candidate drivers) ──
    // "Why did indicator X move?" Ranks other indicators (in the chosen pillars,
    // same country) by how tightly their series move WITH the subject's over the
    // window — the Power-BI "explain the increase" / Trace metric-tree move, made
    // honest: it reports ASSOCIATION (Pearson r), never causation, and cites every
    // input cell. The candidate set defaults to the subject's own pillar.
    case "explain_change": {
      const iso = str(args.country).toUpperCase();
      if (!ISO_RE.test(iso)) return err("explain_change needs a country (ISO3)");
      if (from_year == null || to_year == null || to_year <= from_year) return err("explain_change needs from_year < to_year");
      const subj = await loadIndicator(data, parameter, indicator, iso);
      if (!subj) return err(`no indicator ${indicator} for ${parameter}/${iso}`);
      const sa = valueAt(subj.ind, from_year), sb = valueAt(subj.ind, to_year);
      if (!sa || !sb) return err(`missing subject series points (${from_year}/${to_year}) for ${indicator} in ${iso}`);
      const subjSeries = (subj.ind.series ?? []).filter((p) => Number.isFinite(p.value));
      if (subjSeries.length < 3) return err("subject has too few series points to explain its movement");

      const pillars = (Array.isArray(args.candidate_pillars) ? args.candidate_pillars : [])
        .map((p) => str(p)).filter((p) => SLUG_RE.test(p));
      const pset = pillars.length ? [...new Set(pillars)].slice(0, 4) : [parameter];

      const drivers: Array<{ pillar: string; indicator: string; label: string; unit?: string; r: number; n: number; change_pct: number | null; co_direction: string; citation_id?: string }> = [];
      for (const pil of pset) {
        const grp = await loadIndicators(data, pil, iso);
        if (!grp) continue;
        for (const cand of grp.inds) {
          if (pil === parameter && cand.id === indicator) continue; // skip self
          const corr = pairedCorr(subjSeries, cand.series ?? []);
          if (!corr) continue;
          const ca = valueAt(cand, from_year), cb = valueAt(cand, to_year);
          const change_pct = ca && cb ? pctChange(ca.value, cb.value) : null;
          drivers.push({
            pillar: pil, indicator: cand.id, label: cand.label, unit: cand.unit,
            r: round(corr.r, 3), n: corr.n, change_pct,
            co_direction: corr.r >= 0 ? "same" : "opposite",
            citation_id: cand.citation_id,
          });
        }
      }
      if (!drivers.length) return err("no candidate indicators with overlapping series to rank as drivers");
      drivers.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
      const top = drivers.slice(0, 6);
      const subjChange = pctChange(sa.value, sb.value);
      const inputs: ComputeInput[] = [
        { country: subj.geo, year: sa.year, value: round(sa.value, 3), label: subj.ind.label, citation_id: subj.ind.citation_id },
        { country: subj.geo, year: sb.year, value: round(sb.value, 3), label: subj.ind.label, citation_id: subj.ind.citation_id },
      ];
      const citations = await resolveCitations(data, [subj.ind.citation_id ?? "", ...top.map((d) => d.citation_id ?? "")]);
      return {
        result: {
          op, country: subj.geo,
          subject: {
            indicator: subj.ind.label, unit: subj.ind.unit,
            from: { year: from_year, value: round(sa.value, 3) }, to: { year: to_year, value: round(sb.value, 3) },
            change_pct: subjChange,
            ...(subjChange == null ? { change_pct_note: PCT_UNDEFINED_NOTE } : {}),
            abs_change: round(sb.value - sa.value, 3),
            citation_id: subj.ind.citation_id,
          },
          drivers: top,
          method: "co-movement ranking: Pearson r of each candidate indicator's series vs the subject's over shared years, ranked by |r|",
          note: "ASSOCIATION, not causation — these indicators moved in step with the subject (co_direction same/opposite); candidate drivers to investigate, not proven causes. Cite each driver's citation_id when you name it.",
          inputs,
        },
        citations,
      };
    }

    default:
      return err(`unknown compute op: ${op || "(none)"} — use change, cagr, rank, gap_to_frontier, correlation, forecast, or explain_change`);
  }
}
