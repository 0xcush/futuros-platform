/**
 * Ruta País — National AI-Readiness Strategy synthesis core (Phase 1).
 *
 * PURE, deterministic composition over already-cited evidence. This module
 * NEVER invents numbers: every figure it emits is read straight from an
 * existing pilot record, financing instrument, or parameter score that
 * already carries a citation. No new "X% impact" projections are computed —
 * impact figures are quoted verbatim from each pilot's own economics, and
 * each numeric output is tagged with the source id(s) that back it (pilot
 * slug, instrument slug, or parameter slug) so the UI can keep every claim
 * attributable for the check-traced / check-signals / check-source-links
 * gates.
 *
 * Pilots and financing instruments live in static JSON fetched at runtime,
 * so they are passed in as ARGUMENTS (the UI fetches via React Query). Only
 * the in-bundle primitives (compositeScore, latestScore, PARAMETERS,
 * COUNTRIES) are imported directly.
 */

import {
  compositeScore,
  compositeBreakdown,
  compositeDeltaVs5y,
  type CompositeBreakdown,
} from "./composite-score";
import { latestScore } from "./parameter-scores";
import { PARAMETERS } from "../data/parameters";
import { COUNTRIES } from "../data/geographies";

// ---------------------------------------------------------------------------
// Narrow input interfaces — only the fields the synthesis actually reads.
// The lightweight pilots/_index.json carries the flat fields (slug, country,
// parameters, maturity, capex_base_usd, …); a hydrated full record adds the
// rich nested blocks (economics, risks, bankability, financing, citations).
// All rich blocks are OPTIONAL so the UI may pass either shape. When the flat
// `capex_base_usd` is present but `economics` is not, it is used as the capex
// source (same number, same provenance: the pilot slug).
// ---------------------------------------------------------------------------

export type Lang = "es" | "en" | "pt";

/** Bankability check status colour (mirrors types/pilot RiskColor). */
export type BankabilityStatus = "green" | "yellow" | "red";

export interface StrategyPilotEconomics {
  capex_base_usd?: number;
  opex_base_usd_yr?: number;
  revenue_or_savings_usd_yr?: number;
  impact_unit?: string;
  impact_base?: number;
}

export interface StrategyBankabilityCheck {
  id?: string;
  status?: BankabilityStatus;
}

export interface StrategyRiskLine {
  type?: string;
  /** ES label — the canonical fallback and the dedup key. */
  label?: string;
  detail?: string;
  severity?: number;
  mitigation?: string;
  /** EN/PT siblings shipped alongside the ES text in public/data/pilots/*.json.
   *  Carried through verbatim so the UI/exports can localize without refetching. */
  label_en?: string;
  label_pt?: string;
  detail_en?: string;
  detail_pt?: string;
  mitigation_en?: string;
  mitigation_pt?: string;
}

export interface StrategyFinancingEdge {
  from?: string;
  to?: string;
  value?: number;
  kind?: string;
}

/**
 * The slice of a pilot record (index entry OR full record) this lib reads.
 * `country_*`, `parameter_*`, maturity/readiness/ttfi come from BOTH shapes;
 * the nested blocks come only from a hydrated record (hence optional).
 */
export interface StrategyPilot {
  slug: string;
  name_es?: string;
  name_en?: string;
  name_pt?: string;
  parameter_primary?: string;
  parameter_tags?: string[];
  country_primary_iso3?: string;
  country_alternates_iso3?: string[];
  maturity?: string; // "concept" | "mvp" | "scaling"
  /**
   * "low" | "medium" | "high" — DERIVED from `capex_base_usd` by the single
   * ticket-band ladder (`src/lib/ticket-bands.ts`: <10M / 10–50M / ≥50M) and
   * enforced by `scripts/check-pilots.ts`. Pass it through; never re-cut capex
   * here. It used to be an independent 8M/30M banding written by the generator,
   * which disagreed with the catalogue's own 10M/50M filter.
   */
  capital_tier?: string;
  readiness?: string; // "12mo" | "24mo" | "36mo"
  time_to_first_impact_months?: number;
  real_or_designed?: string;
  /** Flat field present on index entries (full record nests this in economics). */
  capex_base_usd?: number;
  impact_unit?: string;
  impact_base?: number;
  economics?: StrategyPilotEconomics;
  bankability?: StrategyBankabilityCheck[];
  risks?: StrategyRiskLine[];
  financing?: StrategyFinancingEdge[];
  citations?: string[];
}

/** The slice of a financing-instrument record this lib reads. */
export interface StrategyInstrument {
  slug: string;
  name_es?: string;
  name_en?: string;
  name_pt?: string;
  issuer?: string;
  type?: string;
  ticket_min_usd?: number;
  ticket_max_usd?: number;
  ticket_range_label?: string;
  sectors?: string[];
  countries_eligible?: string;
  eligibility_es?: string;
}

// ---------------------------------------------------------------------------
// Output types — the CountryStrategy artifact.
// ---------------------------------------------------------------------------

export interface StrategyPosition {
  iso3: string;
  /** Composite Futuros score (0–100), from compositeScore. */
  composite: number;
  /** Per-parameter breakdown (slug + name + score + weight). */
  breakdown: CompositeBreakdown[];
  /** Composite change vs 5 years ago (compositeDeltaVs5y). */
  deltaVs5y: number;
  region: string;
  /** Number of countries in the same region (incl. this one). */
  regionCount: number;
  /** 1 = best (highest composite) in region; regionCount = worst. */
  regionRank: number;
  /**
   * Percentile within region, 0–100, higher = better. Best country = 100.
   * With a single-country region, percentile is 100.
   */
  regionPercentile: number;
}

export interface PriorityGap {
  /** Parameter slug — the citable source id for this gap. */
  slug: string;
  name: string;
  /** This country's latest score for the parameter (0–100). */
  score: number;
  /** Mean score for this parameter across all 25 LATAM countries (0–100). */
  latamMean: number;
  /** Mean score for this parameter across the country's region (0–100). */
  regionMean: number;
  /** score − latamMean. Negative = below the regional benchmark. */
  gapVsLatam: number;
  /** score − regionMean. */
  gapVsRegion: number;
}

export interface MatchedPilot {
  slug: string;
  name_es?: string;
  name_en?: string;
  name_pt?: string;
  parameter_primary?: string;
  parameter_tags: string[];
  maturity?: string;
  capital_tier?: string;
  readiness?: string;
  time_to_first_impact_months?: number;
  real_or_designed?: string;
  /** Capex read from the pilot's own economics (or flat field). Cited to `slug`. */
  capexUsd: number;
  /** Annual opex from the pilot's own economics. Cited to `slug`. */
  opexUsdYr: number;
  /** Annual revenue/savings from the pilot's own economics. Cited to `slug`. */
  benefitUsdYr: number;
  /** Impact unit + base, quoted verbatim from the pilot (never recomputed). */
  impactUnit?: string;
  impactBase?: number;
  /** Count of bankability checks marked green. */
  bankabilityGreen: number;
  /** Total bankability checks present (0 if none). */
  bankabilityTotal: number;
  /** Which priorityGap slugs this pilot addresses (primary ∪ tags). */
  matchedGapSlugs: string[];
  /** Relevance score 0–1+, used to rank within a horizon (deterministic). */
  relevance: number;
  /** Citation ids carried by the pilot (pass-through for provenance). */
  citations: string[];
  /** Source id this pilot's figures trace to (its own slug). */
  sourceId: string;
}

export type HorizonId = "H1" | "H2" | "H3";

export interface StrategyHorizon {
  id: HorizonId;
  /** Year band label, e.g. "2026–2027". */
  label: string;
  /** Pilots in this horizon, ranked by relevance desc (then slug asc). */
  pilots: MatchedPilot[];
  /** Sum of pilot capex in this horizon (each term cited to its pilot slug). */
  capexUsd: number;
  /** Sum of pilot annual opex in this horizon. */
  opexUsdYr: number;
  /** Pilot slugs whose figures compose the aggregates above. */
  sourcePilotSlugs: string[];
}

export interface FinancingStackEntry {
  /** Instrument slug — the citable source id. */
  slug: string;
  name_es?: string;
  name_en?: string;
  name_pt?: string;
  issuer?: string;
  type?: string;
  ticketMinUsd?: number;
  ticketMaxUsd?: number;
  ticketRangeLabel?: string;
  /** Instrument sectors that intersect this country's priorityGap slugs. */
  matchedGapSlugs: string[];
  /** Raw eligibility string carried through (for the UI to show + cite). */
  countriesEligible?: string;
}

export interface RiskRegisterEntry {
  type: string;
  /** ES label (canonical fallback). Localized siblings sit alongside it. */
  label: string;
  detail?: string;
  /** Highest severity seen across the deduped occurrences (1–5). */
  severity: number;
  mitigation?: string;
  /** EN/PT siblings quoted from the same risk line the ES text came from, so a
   *  consumer can resolve `label`/`detail`/`mitigation` for the active language
   *  (pickLocalized) instead of printing Spanish into an English document. */
  label_en?: string;
  label_pt?: string;
  detail_en?: string;
  detail_pt?: string;
  mitigation_en?: string;
  mitigation_pt?: string;
  /** Pilot slugs this risk was collected from (provenance). */
  sourcePilotSlugs: string[];
  /** How many matched pilots surfaced this (type,label) risk. */
  occurrences: number;
}

export interface CapitalRequired {
  /** Σ capex across all matched pilots. Each term cited to its pilot slug. */
  totalCapexUsd: number;
  /** Σ annual opex across all matched pilots. */
  totalOpexUsdYr: number;
  /** Σ annual revenue/savings across all matched pilots (quoted, not modeled). */
  totalBenefitUsdYr: number;
  /** Number of matched pilots contributing. */
  pilotCount: number;
  /** Pilot slugs whose economics compose the totals (provenance). */
  sourcePilotSlugs: string[];
}

export interface CountryStrategy {
  iso3: string;
  lang: Lang;
  position: StrategyPosition;
  priorityGaps: PriorityGap[];
  /** All pilots matched to this country (superset of the horizon buckets). */
  matchedPilots: MatchedPilot[];
  /** Exactly 3 horizons, always returned (may be empty of pilots). */
  horizons: StrategyHorizon[];
  financingStack: FinancingStackEntry[];
  /** Aggregate pilot-side capex/opex financing need (cite each pilot). */
  financingNeed: CapitalRequired;
  riskRegister: RiskRegisterEntry[];
  capitalRequired: CapitalRequired;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** How many of the weakest parameters become priority gaps. */
const PRIORITY_GAP_COUNT = 4;

/** Year-band labels per horizon (stable; not derived from any data figure). */
const HORIZON_LABELS: Record<HorizonId, string> = {
  H1: "2026–2027",
  H2: "2028–2030",
  H3: "2031–2035",
};

// ---------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------

const ALL_ISO = COUNTRIES.map((c) => c.iso3);

function regionOf(iso3: string): string {
  return COUNTRIES.find((c) => c.iso3 === iso3)?.region ?? "";
}

function isoInRegion(region: string): string[] {
  return COUNTRIES.filter((c) => c.region === region).map((c) => c.iso3);
}

/** Mean of a parameter's latest score across a set of ISO3 codes. */
function meanParamScore(slug: string, isos: string[]): number {
  if (!isos.length) return 0;
  let acc = 0;
  for (const iso of isos) acc += latestScore(iso, slug);
  return acc / isos.length;
}

/** Read capex from a pilot's economics, falling back to the flat index field. */
function capexOf(p: StrategyPilot): number {
  const v = p.economics?.capex_base_usd ?? p.capex_base_usd;
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function opexOf(p: StrategyPilot): number {
  const v = p.economics?.opex_base_usd_yr;
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function benefitOf(p: StrategyPilot): number {
  const v = p.economics?.revenue_or_savings_usd_yr;
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function impactUnitOf(p: StrategyPilot): string | undefined {
  return p.economics?.impact_unit ?? p.impact_unit;
}

function impactBaseOf(p: StrategyPilot): number | undefined {
  return p.economics?.impact_base ?? p.impact_base;
}

/** Count bankability checks that are green (and the total present). */
function bankabilityGreenCount(p: StrategyPilot): { green: number; total: number } {
  const checks = p.bankability ?? [];
  let green = 0;
  for (const c of checks) if (c.status === "green") green += 1;
  return { green, total: checks.length };
}

/** Maturity → ordinal (higher = more mature/scaled). */
function maturityRank(m?: string): number {
  switch (m) {
    case "concept":
      return 0;
    case "mvp":
      return 1;
    case "scaling":
      return 2;
    default:
      return 1;
  }
}

/** Readiness label → months (best-effort parse; default 24). */
function readinessMonths(r?: string): number {
  if (!r) return 24;
  const n = parseInt(r, 10);
  return Number.isFinite(n) && n > 0 ? n : 24;
}

// ---------------------------------------------------------------------------
// Position
// ---------------------------------------------------------------------------

function buildPosition(iso3: string): StrategyPosition {
  const region = regionOf(iso3);
  const regionIsos = isoInRegion(region);
  const composite = compositeScore(iso3);

  // Rank by composite within region (desc); 1 = best.
  const scored = regionIsos
    .map((iso) => ({ iso, score: compositeScore(iso) }))
    // Stable ordering: score desc, then iso asc, so ties are deterministic.
    .sort((a, b) => b.score - a.score || (a.iso < b.iso ? -1 : 1));

  const regionCount = scored.length || 1;
  const idx = scored.findIndex((s) => s.iso === iso3);
  const regionRank = idx >= 0 ? idx + 1 : regionCount;
  // Percentile: best = 100, worst = 0 (single-country region → 100).
  const regionPercentile =
    regionCount <= 1
      ? 100
      : Math.round(((regionCount - regionRank) / (regionCount - 1)) * 100);

  return {
    iso3,
    composite,
    breakdown: compositeBreakdown(iso3),
    deltaVs5y: compositeDeltaVs5y(iso3),
    region,
    regionCount,
    regionRank,
    regionPercentile,
  };
}

// ---------------------------------------------------------------------------
// Priority gaps
// ---------------------------------------------------------------------------

function buildPriorityGaps(iso3: string): PriorityGap[] {
  const region = regionOf(iso3);
  const regionIsos = isoInRegion(region);

  const all: PriorityGap[] = PARAMETERS.map((p) => {
    const score = latestScore(iso3, p.slug);
    const latamMean = meanParamScore(p.slug, ALL_ISO);
    const regionMean = meanParamScore(p.slug, regionIsos);
    return {
      slug: p.slug,
      name: p.name,
      score,
      latamMean: Math.round(latamMean * 10) / 10,
      regionMean: Math.round(regionMean * 10) / 10,
      gapVsLatam: Math.round((score - latamMean) * 10) / 10,
      gapVsRegion: Math.round((score - regionMean) * 10) / 10,
    };
  });

  // Weakest first. All 10 parameters share the same good-direction (higher is
  // better — these are 0–100 composite indices), so the lowest score is the
  // weakest. Tie-break by slug for determinism.
  all.sort((a, b) => a.score - b.score || (a.slug < b.slug ? -1 : 1));
  return all.slice(0, PRIORITY_GAP_COUNT);
}

// ---------------------------------------------------------------------------
// Matched pilots
// ---------------------------------------------------------------------------

function belongsToCountry(p: StrategyPilot, iso3: string): boolean {
  if (p.country_primary_iso3 === iso3) return true;
  return (p.country_alternates_iso3 ?? []).includes(iso3);
}

function buildMatchedPilots(
  iso3: string,
  pilots: StrategyPilot[],
  gapSlugs: Set<string>,
): MatchedPilot[] {
  const matched: MatchedPilot[] = [];

  for (const p of pilots) {
    if (!belongsToCountry(p, iso3)) continue;

    const tags = Array.from(
      new Set([p.parameter_primary, ...(p.parameter_tags ?? [])].filter(Boolean) as string[]),
    );
    const matchedGapSlugs = tags.filter((t) => gapSlugs.has(t));
    const { green, total } = bankabilityGreenCount(p);

    // Relevance (deterministic, 0–1+):
    //   gap-hit weight: primary parameter in a gap = 0.6, any tag in a gap = 0.3
    //   readiness bonus: green-count fraction × 0.2
    //   primary-country bonus: 0.1 if this country is the pilot's primary
    const primaryHitsGap = p.parameter_primary && gapSlugs.has(p.parameter_primary);
    const anyTagHitsGap = matchedGapSlugs.length > 0;
    let relevance = 0;
    if (primaryHitsGap) relevance += 0.6;
    else if (anyTagHitsGap) relevance += 0.3;
    if (total > 0) relevance += (green / total) * 0.2;
    if (p.country_primary_iso3 === iso3) relevance += 0.1;
    relevance = Math.round(relevance * 1000) / 1000;

    matched.push({
      slug: p.slug,
      name_es: p.name_es,
      name_en: p.name_en,
      name_pt: p.name_pt,
      parameter_primary: p.parameter_primary,
      parameter_tags: tags,
      maturity: p.maturity,
      capital_tier: p.capital_tier,
      readiness: p.readiness,
      time_to_first_impact_months: p.time_to_first_impact_months,
      real_or_designed: p.real_or_designed,
      capexUsd: capexOf(p),
      opexUsdYr: opexOf(p),
      benefitUsdYr: benefitOf(p),
      impactUnit: impactUnitOf(p),
      impactBase: impactBaseOf(p),
      bankabilityGreen: green,
      bankabilityTotal: total,
      matchedGapSlugs,
      relevance,
      citations: p.citations ?? [],
      sourceId: p.slug,
    });
  }

  // Stable global ordering: relevance desc, then slug asc.
  matched.sort((a, b) => b.relevance - a.relevance || (a.slug < b.slug ? -1 : 1));
  return matched;
}

// ---------------------------------------------------------------------------
// Horizons
// ---------------------------------------------------------------------------

/**
 * Bucket a matched pilot into a delivery horizon.
 *
 * Primary signal is time_to_first_impact_months (≤12 → H1, 13–36 → H2,
 * >36 → H3). Because the dataset caps ttfi at 24mo, the spec's secondary
 * signal is honoured: a low-readiness / high-maturity-build pilot (concept
 * maturity, or 36-month readiness) is pushed to H3 even with a low ttfi, and
 * a 24-month readiness lands in H2.
 */
function horizonFor(p: MatchedPilot): HorizonId {
  const ttfi = p.time_to_first_impact_months;
  const months = readinessMonths(p.readiness);
  const mat = maturityRank(p.maturity);

  // Long-dated / least-ready → H3.
  if ((typeof ttfi === "number" && ttfi > 36) || months >= 36 || mat === 0) {
    return "H3";
  }
  // Mid-term: 13–36mo ttfi, or a 24-month readiness build.
  if ((typeof ttfi === "number" && ttfi > 12) || months >= 24) {
    return "H2";
  }
  // Quick wins: ≤12mo ttfi and short readiness.
  return "H1";
}

function buildHorizons(matched: MatchedPilot[]): StrategyHorizon[] {
  const buckets: Record<HorizonId, MatchedPilot[]> = { H1: [], H2: [], H3: [] };
  for (const p of matched) buckets[horizonFor(p)].push(p);

  const order: HorizonId[] = ["H1", "H2", "H3"];
  return order.map((id) => {
    // Rank within horizon by relevance desc, then slug asc (deterministic).
    const pilots = [...buckets[id]].sort(
      (a, b) => b.relevance - a.relevance || (a.slug < b.slug ? -1 : 1),
    );
    let capexUsd = 0;
    let opexUsdYr = 0;
    const sourcePilotSlugs: string[] = [];
    for (const p of pilots) {
      capexUsd += p.capexUsd;
      opexUsdYr += p.opexUsdYr;
      sourcePilotSlugs.push(p.slug);
    }
    return {
      id,
      label: HORIZON_LABELS[id],
      pilots,
      capexUsd,
      opexUsdYr,
      sourcePilotSlugs,
    };
  });
}

// ---------------------------------------------------------------------------
// Financing stack
// ---------------------------------------------------------------------------

/**
 * Loose country-eligibility test on the free-text `countries_eligible` field.
 * An instrument is eligible if its eligibility string signals LATAM/regional
 * scope, names the country (ISO3 or Spanish name), or is global. Conservative
 * by default: unknown strings are NOT treated as eligible.
 */
export function instrumentEligibleFor(
  inst: StrategyInstrument,
  iso3: string,
): boolean {
  const raw = `${inst.countries_eligible ?? ""} ${inst.eligibility_es ?? ""}`
    .toLowerCase()
    .trim();
  if (!raw) return false;

  // Regional / global scopes that include all of LATAM.
  const regionalSignals = [
    "lac",
    "latam",
    "latin america",
    "américa latina",
    "america latina",
    "global",
    "emergent",
    "en desarrollo",
    "developing",
    "oea", // OAS member states
    "unfccc",
    "gcf",
    "gef",
    "iki",
    "afd",
    "caf", // CAF member countries (all LATAM members)
  ];
  if (regionalSignals.some((s) => raw.includes(s))) return true;

  // World-Bank-Group client scopes ("Países cliente BM / IFC / MIGA"): every
  // corpus country is an IBRD/IFC/MIGA member except Cuba, which never joined
  // the group. Acronyms match only as delimited tokens so "ifc" cannot fire
  // inside an unrelated word. Same logic as server/chat/instrument-eligibility.ts.
  const iso = iso3.toUpperCase();
  if (
    /cliente\s+bm|banco\s+mundial|world\s+bank|(?:^|[^a-z0-9])(?:miga|ifc)(?:$|[^a-z0-9])/.test(raw) &&
    iso !== "CUB" &&
    COUNTRIES.some((c) => c.iso3 === iso)
  ) {
    return true;
  }
  // "Mesoamérica + Belize" is the IDB Salud Mesoamérica footprint: Central
  // America + Belize + Mexico (via Chiapas) — deliberately NOT Proyecto
  // Mesoamérica's wider roster (no COL/DOM); never invent access.
  if (raw.includes("mesoam") && ["BLZ", "CRI", "GTM", "HND", "MEX", "NIC", "PAN", "SLV"].includes(iso)) {
    return true;
  }

  // Country-specific: ISO3 or Spanish/English name appears in the string.
  const country = COUNTRIES.find((c) => c.iso3 === iso3);
  if (country) {
    const names = [
      iso3.toLowerCase(),
      country.name.toLowerCase(),
      (country.name_en ?? "").toLowerCase(),
    ].filter(Boolean);
    if (names.some((n) => n && raw.includes(n))) return true;

    // Sub-regional named groupings list ISO2 codes (e.g.
    // "Cuenca del Plata (AR/BO/BR/PY/UY)"). Match the ISO2 only as a
    // delimited token so "bo" can't match inside an unrelated word.
    const iso2 = country.iso2.toLowerCase();
    if (new RegExp(`(?:^|[^a-z0-9])${iso2}(?:$|[^a-z0-9])`).test(raw)) return true;
  }

  return false;
}

function buildFinancingStack(
  iso3: string,
  instruments: StrategyInstrument[],
  gapSlugs: Set<string>,
): FinancingStackEntry[] {
  const out: FinancingStackEntry[] = [];

  for (const inst of instruments) {
    if (!instrumentEligibleFor(inst, iso3)) continue;
    const sectors = inst.sectors ?? [];
    const matchedGapSlugs = sectors.filter((s) => gapSlugs.has(s));
    if (matchedGapSlugs.length === 0) continue;

    out.push({
      slug: inst.slug,
      name_es: inst.name_es,
      name_en: inst.name_en,
      name_pt: inst.name_pt,
      issuer: inst.issuer,
      type: inst.type,
      ticketMinUsd: inst.ticket_min_usd,
      ticketMaxUsd: inst.ticket_max_usd,
      ticketRangeLabel: inst.ticket_range_label,
      matchedGapSlugs,
      countriesEligible: inst.countries_eligible,
    });
  }

  // Determinism: most gap-intersections first, then ticket ceiling, then slug.
  out.sort(
    (a, b) =>
      b.matchedGapSlugs.length - a.matchedGapSlugs.length ||
      (b.ticketMaxUsd ?? 0) - (a.ticketMaxUsd ?? 0) ||
      (a.slug < b.slug ? -1 : 1),
  );
  return out;
}

// ---------------------------------------------------------------------------
// Risk register
// ---------------------------------------------------------------------------

function normalizeLabel(s?: string): string {
  return (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip accents
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function buildRiskRegister(matched: MatchedPilot[], pilots: StrategyPilot[]): RiskRegisterEntry[] {
  // Index full pilot records by slug so we can read their .risks even when the
  // MatchedPilot projection dropped them.
  const bySlug = new Map<string, StrategyPilot>();
  for (const p of pilots) bySlug.set(p.slug, p);

  const dedup = new Map<string, RiskRegisterEntry>();

  for (const m of matched) {
    const full = bySlug.get(m.slug);
    const risks = full?.risks ?? [];
    for (const r of risks) {
      const type = (r.type ?? "").trim() || "unknown";
      const label = (r.label ?? "").trim();
      const key = `${type}|${normalizeLabel(label)}`;
      const sev = typeof r.severity === "number" ? r.severity : 0;

      const existing = dedup.get(key);
      if (existing) {
        existing.severity = Math.max(existing.severity, sev);
        existing.occurrences += 1;
        if (!existing.sourcePilotSlugs.includes(m.slug)) {
          existing.sourcePilotSlugs.push(m.slug);
        }
        // Keep the mitigation/detail from the highest-severity occurrence. The
        // EN/PT siblings move WITH their ES text (set together, even when
        // undefined) so a localized export never mixes one risk line's Spanish
        // with a different line's English.
        if (sev >= existing.severity && r.mitigation) {
          existing.mitigation = r.mitigation;
          existing.mitigation_en = r.mitigation_en;
          existing.mitigation_pt = r.mitigation_pt;
        }
        if (sev >= existing.severity && r.detail) {
          existing.detail = r.detail;
          existing.detail_en = r.detail_en;
          existing.detail_pt = r.detail_pt;
        }
      } else {
        dedup.set(key, {
          type,
          label,
          detail: r.detail,
          severity: sev,
          mitigation: r.mitigation,
          label_en: r.label_en,
          label_pt: r.label_pt,
          detail_en: r.detail_en,
          detail_pt: r.detail_pt,
          mitigation_en: r.mitigation_en,
          mitigation_pt: r.mitigation_pt,
          sourcePilotSlugs: [m.slug],
          occurrences: 1,
        });
      }
    }
  }

  const out = Array.from(dedup.values());
  // Severity desc, then occurrences desc, then type/label for determinism.
  out.sort(
    (a, b) =>
      b.severity - a.severity ||
      b.occurrences - a.occurrences ||
      (a.type < b.type ? -1 : a.type > b.type ? 1 : a.label < b.label ? -1 : 1),
  );
  return out;
}

// ---------------------------------------------------------------------------
// Capital required (aggregate over matched pilots)
// ---------------------------------------------------------------------------

function buildCapitalRequired(matched: MatchedPilot[]): CapitalRequired {
  let totalCapexUsd = 0;
  let totalOpexUsdYr = 0;
  let totalBenefitUsdYr = 0;
  const sourcePilotSlugs: string[] = [];
  for (const m of matched) {
    totalCapexUsd += m.capexUsd;
    totalOpexUsdYr += m.opexUsdYr;
    totalBenefitUsdYr += m.benefitUsdYr;
    sourcePilotSlugs.push(m.slug);
  }
  return {
    totalCapexUsd,
    totalOpexUsdYr,
    totalBenefitUsdYr,
    pilotCount: matched.length,
    sourcePilotSlugs,
  };
}

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

/**
 * Compose a full, cited country strategy from the in-bundle parameter scores
 * plus the runtime-fetched pilots and financing instruments.
 *
 * Pure + deterministic: identical inputs always yield an identical artifact.
 * Every numeric figure traces to a source id carried through on the output
 * (pilot slug, instrument slug, or parameter slug).
 *
 * @param iso3        Country ISO3 (must be one of the 25 COUNTRIES).
 * @param pilots      Pilot records (index entries or hydrated full records).
 * @param instruments Financing-instrument records.
 * @param lang        UI language for downstream localization (default "es").
 *                    The lib returns slugs/keys + raw multilingual name fields
 *                    rather than baked sentences, so `lang` is carried through
 *                    for the UI to localize.
 */
export function buildCountryStrategy(
  iso3: string,
  pilots: StrategyPilot[],
  instruments: StrategyInstrument[],
  lang: Lang = "es",
): CountryStrategy {
  const position = buildPosition(iso3);
  const priorityGaps = buildPriorityGaps(iso3);
  const gapSlugs = new Set(priorityGaps.map((g) => g.slug));

  const matchedPilots = buildMatchedPilots(iso3, pilots, gapSlugs);
  const horizons = buildHorizons(matchedPilots);
  const financingStack = buildFinancingStack(iso3, instruments, gapSlugs);
  const riskRegister = buildRiskRegister(matchedPilots, pilots);
  const capitalRequired = buildCapitalRequired(matchedPilots);

  return {
    iso3,
    lang,
    position,
    priorityGaps,
    matchedPilots,
    horizons,
    financingStack,
    // The pilot-side financing need IS the aggregate capex/opex; reuse the
    // same cited totals so the UI can show "need" against eligible instruments.
    financingNeed: capitalRequired,
    riskRegister,
    capitalRequired,
  };
}
