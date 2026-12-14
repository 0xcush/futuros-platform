/**
 * Ruta Regional — CELAC/regional investment roll-up synthesis core (Phase 4).
 *
 * Where Ruta País (`./strategy.ts`) answers "where should THIS country
 * invest?", Ruta Regional answers "where should the REGION invest, TOGETHER?" —
 * the CELAC / IDB / CAF framing that is the platform's core mission.
 *
 * PURE, deterministic aggregation over already-cited evidence. This module
 * NEVER invents a number: every figure it emits is a sum or count of the FLAT
 * pilots-index's own cited fields (each pilot's `capex_base_usd` is that pilot's
 * own cited capex), plus composite scores read from the in-bundle composite
 * primitives (the same figures /atlas renders per country). No new "X% impact"
 * is computed; any forward-looking framing in the UI is sequencing only.
 *
 * PERFORMANCE: it aggregates straight from `pilots/_index.json` (one flat
 * entry per record, already carrying slug / archetype / parameter_primary /
 * parameter_tags / country_* / scope / maturity / readiness /
 * time_to_first_impact / capex_base_usd). NO per-pilot hydration — so the
 * regional view costs exactly two fetches (the pilots index + the
 * financing-instruments index) no matter how large the catalogue grows.
 *
 * It reuses the `StrategyInstrument` type and `instrumentEligibleFor`
 * from `./strategy.ts` so eligibility stays consistent with Ruta País.
 */

import { compositeScore } from "./composite-score";
import { latestScore } from "./parameter-scores";
import { PARAMETERS } from "../data/parameters";
import { COUNTRIES } from "../data/geographies";
import {
  instrumentEligibleFor,
  type StrategyInstrument,
  type Lang,
} from "./strategy";

export type { StrategyInstrument, Lang };

// ---------------------------------------------------------------------------
// Narrow input interface — ONLY the flat-index fields the roll-up reads.
// (No nested economics/risks/bankability: those require hydration, which the
// regional roll-up deliberately avoids. capex_base_usd IS the cited capex.)
// ---------------------------------------------------------------------------

export interface RegionalPilot {
  slug: string;
  archetype?: string;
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
   * enforced by `scripts/check-pilots.ts`. Never re-cut capex here.
   */
  capital_tier?: string;
  readiness?: string; // "12mo" | "24mo" | "36mo"
  time_to_first_impact_months?: number;
  capex_base_usd?: number;
  impact_unit?: string;
  /**
   * the countries this pilot is designed to cover, carried on the flat
   * index so the map can highlight them without hydrating the record.
   */
  scope?: { kind?: string; countries_iso3?: string[]; bloc?: string | null };
}

// ---------------------------------------------------------------------------
// Output types — the RegionalStrategy artifact.
// ---------------------------------------------------------------------------

export type HorizonId = "H1" | "H2" | "H3";

export interface RegionalCountry {
  iso3: string;
  region: string;
  /** Composite Futuros score (0–100), from compositeScore — same as /atlas. */
  composite: number;
  /** Pilots whose PRIMARY country is this ISO3 (no double-counting). */
  pilotCount: number;
  /** Σ capex_base_usd over this country's PRIMARY pilots (each cited to slug). */
  capexUsd: number;
}

export interface RegionalParameter {
  /** Parameter slug — the citable source id for this dimension. */
  slug: string;
  name: string;
  /** Pilots addressing it (parameter_primary OR in parameter_tags). */
  pilotCount: number;
  /** Σ capex of the pilots addressing it (each cited to its pilot slug). */
  capexUsd: number;
  /** Mean latestScore for this parameter across the 25 countries (0–100). */
  meanScore: number;
}

export interface RegionalArchetype {
  /** Archetype key — the grouping id (replicable play). */
  archetype: string;
  /** Representative localized names from one member pilot (UI display only). */
  name_es?: string;
  name_en?: string;
  name_pt?: string;
  /** Distinct PRIMARY countries this archetype is deployed in (≥2). Sorted. */
  countries: string[];
  /** countries.length — how many countries run this play. */
  countryCount: number;
  /** Total pilots of this archetype across the region. */
  pilotCount: number;
  /** Σ capex over all pilots of this archetype (each cited to its slug). */
  capexUsd: number;
  /** The pilot slugs composing the totals (provenance). */
  pilotSlugs: string[];
}

export interface RegionalHorizonBucket {
  id: HorizonId;
  /** Stable year-band label, e.g. "2026–2027". */
  label: string;
  /** Pilot count bucketed into this horizon. */
  pilotCount: number;
  /** Σ capex of the pilots in this horizon (each cited to its slug). */
  capexUsd: number;
}

export interface RegionalInstrument {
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
  /** Regional gap-parameter slugs this instrument's sectors cover. */
  matchedGapSlugs: string[];
  /** How many of the 25 countries this instrument is eligible for. */
  eligibleCountryCount: number;
  /** Raw eligibility string carried through (for the UI to show + cite). */
  countriesEligible?: string;
}

export interface RegionalStrategy {
  lang: Lang;
  /** Σ capex_base_usd over ALL pilots in the index (each cited to its slug). */
  totalCapitalUsd: number;
  /** Number of pilots aggregated. */
  pilotCount: number;
  /** Number of distinct PRIMARY countries with ≥1 pilot. */
  countryCount: number;
  /** Number of distinct archetypes present. */
  archetypeCount: number;
  /** Per-country roll-up, ranked by composite desc then iso asc. (25 rows.) */
  byCountry: RegionalCountry[];
  /**
   * Per-parameter roll-up, ranked weakest-mean-score FIRST (the regional gaps),
   * tie-broken by fewest pilots (least-covered gap surfaces first), then slug.
   */
  byParameter: RegionalParameter[];
  /** Archetypes deployed across ≥2 countries — the replicable-at-scale plays. */
  crossCountryArchetypes: RegionalArchetype[];
  /** Pilot counts + capex per H1/H2/H3 (always 3 buckets, partition all pilots). */
  horizonDistribution: RegionalHorizonBucket[];
  /** Instruments ranked by how many regional gap-sectors × countries they cover. */
  topInstruments: RegionalInstrument[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Year-band labels per horizon — kept IDENTICAL to strategy.ts (consistency). */
const HORIZON_LABELS: Record<HorizonId, string> = {
  H1: "2026–2027",
  H2: "2028–2030",
  H3: "2031–2035",
};

/** How many regional-gap parameters drive the instrument-coverage ranking. */
const GAP_PARAM_COUNT = 4;

/** How many instruments the top-instruments list surfaces. */
const TOP_INSTRUMENT_COUNT = 8;

const ALL_ISO = COUNTRIES.map((c) => c.iso3);

// ---------------------------------------------------------------------------
// Small pure helpers (capex + horizon rule, kept consistent with strategy.ts)
// ---------------------------------------------------------------------------

/** Read the cited capex straight off the flat index field (0 if absent). */
function capexOf(p: RegionalPilot): number {
  const v = p.capex_base_usd;
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** The parameters a pilot addresses: parameter_primary ∪ parameter_tags. */
function pilotParams(p: RegionalPilot): string[] {
  return Array.from(
    new Set(
      [p.parameter_primary, ...(p.parameter_tags ?? [])].filter(Boolean) as string[],
    ),
  );
}

/** Maturity → ordinal (higher = more mature/scaled). Mirrors strategy.ts. */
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

/** Readiness label → months (best-effort parse; default 24). Mirrors strategy.ts. */
function readinessMonths(r?: string): number {
  if (!r) return 24;
  const n = parseInt(r, 10);
  return Number.isFinite(n) && n > 0 ? n : 24;
}

/**
 * Bucket a pilot into a delivery horizon — IDENTICAL rule to strategy.ts's
 * `horizonFor` so the regional roll-up sequences pilots exactly as Ruta País
 * does per country.
 *
 * Primary signal is time_to_first_impact_months (≤12 → H1, 13–36 → H2,
 * >36 → H3). A low-readiness / concept-maturity build is pushed to H3 even with
 * a low ttfi; a 24-month readiness lands in H2.
 */
function horizonFor(p: RegionalPilot): HorizonId {
  const ttfi = p.time_to_first_impact_months;
  const months = readinessMonths(p.readiness);
  const mat = maturityRank(p.maturity);

  if ((typeof ttfi === "number" && ttfi > 36) || months >= 36 || mat === 0) {
    return "H3";
  }
  if ((typeof ttfi === "number" && ttfi > 12) || months >= 24) {
    return "H2";
  }
  return "H1";
}

/** Mean of a parameter's latest score across a set of ISO3 codes (rounded 0.1). */
function meanParamScore(slug: string, isos: string[]): number {
  if (!isos.length) return 0;
  let acc = 0;
  for (const iso of isos) acc += latestScore(iso, slug);
  return Math.round((acc / isos.length) * 10) / 10;
}

// ---------------------------------------------------------------------------
// byCountry — per-ISO3 composite + primary-pilot count + primary capex.
// ---------------------------------------------------------------------------

function buildByCountry(pilots: RegionalPilot[]): RegionalCountry[] {
  // Tally PRIMARY pilots + their capex per ISO3 (no double counting alternates).
  const pilotCount = new Map<string, number>();
  const capex = new Map<string, number>();
  for (const p of pilots) {
    const iso = p.country_primary_iso3;
    if (!iso) continue;
    pilotCount.set(iso, (pilotCount.get(iso) ?? 0) + 1);
    capex.set(iso, (capex.get(iso) ?? 0) + capexOf(p));
  }

  const rows: RegionalCountry[] = COUNTRIES.map((c) => ({
    iso3: c.iso3,
    region: c.region,
    composite: compositeScore(c.iso3),
    pilotCount: pilotCount.get(c.iso3) ?? 0,
    capexUsd: capex.get(c.iso3) ?? 0,
  }));

  // Ranked: composite desc, then iso asc (deterministic).
  rows.sort((a, b) => b.composite - a.composite || (a.iso3 < b.iso3 ? -1 : 1));
  return rows;
}

// ---------------------------------------------------------------------------
// byParameter — pilot coverage + capex + regional mean score per parameter.
// ---------------------------------------------------------------------------

function buildByParameter(pilots: RegionalPilot[]): RegionalParameter[] {
  const pilotCount = new Map<string, number>();
  const capex = new Map<string, number>();
  for (const p of pilots) {
    const cap = capexOf(p);
    for (const slug of pilotParams(p)) {
      pilotCount.set(slug, (pilotCount.get(slug) ?? 0) + 1);
      capex.set(slug, (capex.get(slug) ?? 0) + cap);
    }
  }

  const rows: RegionalParameter[] = PARAMETERS.map((param) => ({
    slug: param.slug,
    name: param.name,
    pilotCount: pilotCount.get(param.slug) ?? 0,
    capexUsd: capex.get(param.slug) ?? 0,
    meanScore: meanParamScore(param.slug, ALL_ISO),
  }));

  // Surface the regional gaps: weakest mean score FIRST. Tie-break by fewest
  // pilots (the least-covered gap is the more urgent), then slug for stability.
  rows.sort(
    (a, b) =>
      a.meanScore - b.meanScore ||
      a.pilotCount - b.pilotCount ||
      (a.slug < b.slug ? -1 : 1),
  );
  return rows;
}

// ---------------------------------------------------------------------------
// crossCountryArchetypes — replicable-at-regional-scale plays (≥2 countries).
// ---------------------------------------------------------------------------

function buildCrossCountryArchetypes(pilots: RegionalPilot[]): RegionalArchetype[] {
  interface Acc {
    archetype: string;
    name_es?: string;
    name_en?: string;
    name_pt?: string;
    countries: Set<string>;
    pilotSlugs: string[];
    capexUsd: number;
  }
  const byArch = new Map<string, Acc>();

  for (const p of pilots) {
    const arch = p.archetype;
    if (!arch) continue;
    let acc = byArch.get(arch);
    if (!acc) {
      acc = {
        archetype: arch,
        // Representative names from the first-seen member pilot.
        name_es: p.name_es,
        name_en: p.name_en,
        name_pt: p.name_pt,
        countries: new Set<string>(),
        pilotSlugs: [],
        capexUsd: 0,
      };
      byArch.set(arch, acc);
    }
    if (p.country_primary_iso3) acc.countries.add(p.country_primary_iso3);
    acc.pilotSlugs.push(p.slug);
    acc.capexUsd += capexOf(p);
  }

  const rows: RegionalArchetype[] = [];
  for (const acc of byArch.values()) {
    // Only archetypes deployed across ≥2 DISTINCT primary countries qualify.
    if (acc.countries.size < 2) continue;
    rows.push({
      archetype: acc.archetype,
      name_es: acc.name_es,
      name_en: acc.name_en,
      name_pt: acc.name_pt,
      countries: Array.from(acc.countries).sort(),
      countryCount: acc.countries.size,
      pilotCount: acc.pilotSlugs.length,
      capexUsd: acc.capexUsd,
      pilotSlugs: [...acc.pilotSlugs].sort(),
    });
  }

  // Most-replicable first: country span desc, then pilot count desc, then capex
  // desc, then archetype asc (deterministic).
  rows.sort(
    (a, b) =>
      b.countryCount - a.countryCount ||
      b.pilotCount - a.pilotCount ||
      b.capexUsd - a.capexUsd ||
      (a.archetype < b.archetype ? -1 : 1),
  );
  return rows;
}

// ---------------------------------------------------------------------------
// horizonDistribution — H1/H2/H3 pilot counts + capex (partitions all pilots).
// ---------------------------------------------------------------------------

function buildHorizonDistribution(pilots: RegionalPilot[]): RegionalHorizonBucket[] {
  const counts: Record<HorizonId, number> = { H1: 0, H2: 0, H3: 0 };
  const capex: Record<HorizonId, number> = { H1: 0, H2: 0, H3: 0 };
  for (const p of pilots) {
    const h = horizonFor(p);
    counts[h] += 1;
    capex[h] += capexOf(p);
  }
  const order: HorizonId[] = ["H1", "H2", "H3"];
  return order.map((id) => ({
    id,
    label: HORIZON_LABELS[id],
    pilotCount: counts[id],
    capexUsd: capex[id],
  }));
}

// ---------------------------------------------------------------------------
// topInstruments — instruments by gap-sector × country eligibility coverage.
// ---------------------------------------------------------------------------

function buildTopInstruments(
  instruments: StrategyInstrument[],
  gapSlugs: Set<string>,
): RegionalInstrument[] {
  const out: RegionalInstrument[] = [];

  for (const inst of instruments) {
    const sectors = inst.sectors ?? [];
    const matchedGapSlugs = sectors.filter((s) => gapSlugs.has(s));
    if (matchedGapSlugs.length === 0) continue;

    // Count how many of the 25 countries this instrument is eligible for, using
    // the strategy.ts eligibility test (consistency with Ruta País).
    let eligibleCountryCount = 0;
    for (const iso of ALL_ISO) {
      if (instrumentEligibleFor(inst, iso)) eligibleCountryCount += 1;
    }
    if (eligibleCountryCount === 0) continue;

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
      matchedGapSlugs: matchedGapSlugs.slice().sort(),
      eligibleCountryCount,
      countriesEligible: inst.countries_eligible,
    });
  }

  // Rank by reach across the regional gaps: gap-sectors covered desc, then
  // country eligibility desc, then ticket ceiling desc, then slug (stable).
  out.sort(
    (a, b) =>
      b.matchedGapSlugs.length - a.matchedGapSlugs.length ||
      b.eligibleCountryCount - a.eligibleCountryCount ||
      (b.ticketMaxUsd ?? 0) - (a.ticketMaxUsd ?? 0) ||
      (a.slug < b.slug ? -1 : 1),
  );
  return out.slice(0, TOP_INSTRUMENT_COUNT);
}

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

/**
 * Compose the full, cited regional investment roll-up from the FLAT pilots
 * index plus the financing-instruments index.
 *
 * Pure + deterministic: identical inputs always yield an identical artifact.
 * Every numeric figure is a sum/count of the index's own cited fields, or a
 * composite/parameter score read from the in-bundle primitives — nothing is
 * invented.
 *
 * @param pilots      Flat pilots-index entries. NOT hydrated full records.
 * @param instruments Financing-instrument index entries.
 * @param lang        UI language carried through for downstream localization.
 *                    The lib returns slugs + raw multilingual name fields rather
 *                    than baked sentences, so `lang` is pass-through only.
 */
export function buildRegionalStrategy(
  pilots: RegionalPilot[],
  instruments: StrategyInstrument[],
  lang: Lang = "es",
): RegionalStrategy {
  // Headline totals — pure sums/counts over the index.
  let totalCapitalUsd = 0;
  const primaryCountries = new Set<string>();
  const archetypes = new Set<string>();
  for (const p of pilots) {
    totalCapitalUsd += capexOf(p);
    if (p.country_primary_iso3) primaryCountries.add(p.country_primary_iso3);
    if (p.archetype) archetypes.add(p.archetype);
  }

  const byCountry = buildByCountry(pilots);
  const byParameter = buildByParameter(pilots);
  const crossCountryArchetypes = buildCrossCountryArchetypes(pilots);
  const horizonDistribution = buildHorizonDistribution(pilots);

  // The regional gaps drive instrument coverage: the GAP_PARAM_COUNT weakest
  // mean-score parameters (byParameter is already weakest-first).
  const gapSlugs = new Set(byParameter.slice(0, GAP_PARAM_COUNT).map((p) => p.slug));
  const topInstruments = buildTopInstruments(instruments, gapSlugs);

  return {
    lang,
    totalCapitalUsd,
    pilotCount: pilots.length,
    countryCount: primaryCountries.size,
    archetypeCount: archetypes.size,
    byCountry,
    byParameter,
    crossCountryArchetypes,
    horizonDistribution,
    topInstruments,
  };
}
