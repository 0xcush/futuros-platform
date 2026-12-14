/**
 * Shared subnational (ADM1) data layer.
 *
 * Single source of truth for the synthetic universal-indicator baseline, the
 * real GDL/IBGE overlays, and the per-state composite derivation consumed by
 * StateOverviewSection (full right-pane parity with the country view).
 *
 * Honesty contract (mirrors the project's cite-or-flag ethos). Five coverage
 * tiers, of which only the first THREE are a measurement:
 *
 *   official  — the unit's own statistics office (INEGI homicides by state,
 *               IBGE population by state). Unit-specific.
 *   primary   — a unit-level observation from an international dataset
 *               (Global Data Lab SHDI at ADM1 granularity). Unit-specific.
 *   partial   — a real measurement published at a COARSER geography and shared
 *               across the units inside it (a GDL macro-region such as "Gran
 *               Buenos Aires"). Real, but not unit-specific — the chip says so.
 *   anchored  — a hand-authored directional anchor around the national value.
 *               Expert judgement reusing the NATIONAL citation, not a
 *               measurement. Modelled.
 *   synthetic — deterministic offset around the national anchor. Modelled.
 *
 * The audit of 2026-08-13 measured what this actually adds up to and
 * the answer is uncomfortable, so the UI states it rather than averaging it
 * away: no ADM1 unit anywhere carries more than 5 of the 10 ejes on a
 * measurement, and five ejes (justicia, medio ambiente, infraestructura,
 * innovación, gobernanza) are modelled for every one of the 456 units. Run
 * `bun run check:adm1-coverage` for the current table — it is recomputed from
 * the files, never from a manifest.
 */

import { useEffect, useState } from "react";
import { ADM1_BY_ISO3 } from "../data/adm1-units";
import { countryByIso, type AdminUnit } from "../data/geographies";
import { latestScore } from "./parameter-scores";
import { PARAMETERS } from "../data/parameters";

export type Coverage = "official" | "primary" | "partial" | "synthetic" | "anchored";

export interface AdmCacheRow {
  parameter: string;
  state_value: number | null;
  state_value_display?: string;
  state_slug: string;
  national_value: number | null;
  national_unit: string;
  delta_vs_country_pct?: number | null;
  good_direction?: "up" | "down" | "neutral";
  coverage?: Coverage;
  confidence?: "high" | "medium" | "low";
  citation_id?: string;
  source_url?: string;
  generated_at?: string;
  /** As-of year of the observation (or of the national anchor, when modelled).
   *  Backfilled across all 4,554 cells 2026-08-13 — it used to exist only as a
   *  substring of `citation_id`. */
  vintage_year?: number;
  notes_es?: string;
}

/** Coverage tiers that represent a real measurement rather than a derivation. */
export const MEASURED_COVERAGE: ReadonlySet<Coverage> = new Set<Coverage>(["official", "primary", "partial"]);

/**
 * What a single (state × eje) figure actually is. The UI branches on this, so
 * a modelled number can never render with the same affordance as a measured
 * one, and an absent one can never render as a modelled one.
 */
export type RowProvenance = "measured" | "regional" | "anchored" | "modeled" | "absent";

export function rowProvenance(row: AdmCacheRow | null | undefined): RowProvenance {
  if (!row) return "absent";
  const cov = row.coverage;
  if (cov === "official" || cov === "primary") return row.citation_id ? "measured" : "modeled";
  if (cov === "partial") return row.citation_id ? "regional" : "modeled";
  if (cov === "anchored") return "anchored";
  return "modeled";
}

export interface UnivOverlay {
  iso3: string;
  state_slug: string;
  gdl_region: string;
  gdl_year: string;
  coverage: "primary" | "partial";
  source_url: string;
  indicators: {
    life?: { value: number; unit: string; citation_id: string };
    gni_pc?: { value: number; unit: string; citation_id: string };
    esch?: { value: number; unit: string; citation_id: string };
  };
  note_es?: string;
}

/**
 * A plain module cannot call useT(), so the human-readable label — and any unit
 * that is a translatable word rather than a symbol — travel as i18n KEYS and are
 * resolved at the render site (components/StateOverviewSection.tsx), the same
 * pattern as components/pilot/CapitalStack.tsx.
 */
export interface UniversalIndicator {
  id: string;
  /** i18n key in the components-StateOverviewSection namespace. */
  labelKey: string;
  /** Locale-neutral unit symbol (USD, %, /100k) or a unit supplied by the data. */
  unit: string;
  /** i18n key, set instead of `unit` when the unit is a translatable word. */
  unitKey?: string;
  value: number | null;
  citationId: string;
  year: number;
  simulated: boolean;
  coverage?: "primary" | "partial";
  tooltip?: string;
}

/** The 10 pillars, in canonical order, matched to their ADM1 cache slug. */
export const ADM1_PARAM_SLUGS: string[] = [
  "cohesion-social-inclusion",
  "educacion",
  "trabajo-economia",
  "seguridad",
  "justicia-estado-derecho",
  "medio-ambiente-clima",
  "infraestructura",
  "innovacion-soberania-tecnologica",
  "salud",
  "gobernanza-democratica",
];

export function slugifyState(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function hash01(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 1000) / 1000;
}

function clamp(n: number, lo: number, hi: number) {
  return n < lo ? lo : n > hi ? hi : n;
}

// Countries whose per-state population is sourced from the national statistics
// office (real, not modeled) carry that office's citation instead of the
// national World Bank fallback. BRA: IBGE table 6579.
const OFFICIAL_SUBNAT_POP_CITATION: Record<string, string> = {
  BRA: "ibge-pop-bra-estados-2024",
};

const COUNTRY_BASELINES: Record<
  string,
  { gdp_pc: number; school: number; internet: number; homicide: number; life: number }
> = {
  ARG: { gdp_pc: 14200, school: 99.0, internet: 87.2, homicide: 4.6, life: 76.7 },
  BLZ: { gdp_pc: 6500, school: 97.5, internet: 68.5, homicide: 28.7, life: 70.1 },
  BOL: { gdp_pc: 3700, school: 94.0, internet: 65.4, homicide: 4.3, life: 71.5 },
  BRA: { gdp_pc: 10000, school: 96.5, internet: 81.3, homicide: 22.4, life: 75.5 },
  CHL: { gdp_pc: 16500, school: 99.5, internet: 92.0, homicide: 4.6, life: 80.7 },
  COL: { gdp_pc: 7000, school: 95.0, internet: 75.0, homicide: 25.7, life: 77.5 },
  CRI: { gdp_pc: 16000, school: 99.0, internet: 86.0, homicide: 17.2, life: 80.1 },
  CUB: { gdp_pc: 9500, school: 99.7, internet: 71.6, homicide: 4.8, life: 78.7 },
  DOM: { gdp_pc: 11000, school: 96.4, internet: 80.0, homicide: 13.6, life: 73.9 },
  ECU: { gdp_pc: 6800, school: 96.5, internet: 70.7, homicide: 46.2, life: 77.3 },
  GTM: { gdp_pc: 5700, school: 89.0, internet: 67.0, homicide: 17.3, life: 71.5 },
  GUY: { gdp_pc: 20000, school: 91.0, internet: 51.3, homicide: 18.7, life: 65.9 },
  HND: { gdp_pc: 2900, school: 87.0, internet: 65.8, homicide: 31.1, life: 70.7 },
  HTI: { gdp_pc: 1700, school: 80.0, internet: 39.3, homicide: 18.2, life: 64.2 },
  JAM: { gdp_pc: 6500, school: 92.0, internet: 79.6, homicide: 49.4, life: 70.7 },
  MEX: { gdp_pc: 12700, school: 96.5, internet: 81.4, homicide: 25.0, life: 75.5 },
  NIC: { gdp_pc: 2300, school: 90.0, internet: 63.0, homicide: 6.7, life: 74.3 },
  PAN: { gdp_pc: 17500, school: 95.0, internet: 79.3, homicide: 11.4, life: 78.5 },
  PER: { gdp_pc: 7100, school: 95.0, internet: 73.0, homicide: 8.9, life: 76.7 },
  PRY: { gdp_pc: 6300, school: 93.0, internet: 76.5, homicide: 7.4, life: 70.3 },
  SLV: { gdp_pc: 5300, school: 95.0, internet: 70.0, homicide: 1.9, life: 71.2 },
  SUR: { gdp_pc: 6200, school: 88.0, internet: 76.2, homicide: 12.5, life: 71.6 },
  TTO: { gdp_pc: 20500, school: 92.0, internet: 79.0, homicide: 36.6, life: 72.8 },
  URY: { gdp_pc: 22500, school: 99.0, internet: 90.0, homicide: 11.2, life: 78.0 },
  VEN: { gdp_pc: 4000, school: 92.0, internet: 64.0, homicide: 26.8, life: 70.6 },
};

/**
 * Universal indicators for an ADM1 unit. Population is official NSO
 * (`population_2024`) only — never imputed from national ÷ N (letter E).
 * When the NSO figure is absent the pop row is omitted (gap stays listed).
 * Other rows remain national-anchored synthetic estimates until a real overlay
 * flips them via mergeUniversal().
 */
export function universalIndicators(iso3: string, unit: AdminUnit): UniversalIndicator[] {
  const seed = `${iso3}:${unit.code}`;
  const j = (s: string) => 0.85 + 0.3 * hash01(s);
  const base = COUNTRY_BASELINES[iso3] ?? COUNTRY_BASELINES.MEX;
  const gpc = Math.round(base.gdp_pc * j(seed + ":g"));
  const school = clamp(base.school * j(seed + ":s"), 50, 100);
  const internet = clamp(base.internet * j(seed + ":i"), 20, 100);
  const homicide = +(base.homicide * j(seed + ":h")).toFixed(1);
  const life = +(base.life * j(seed + ":l")).toFixed(1);

  // Simulated rows carry a neutral "modeled-anchor" pseudo-citation, never a
  // WB/UNODC-shaped id: the COUNTRY_BASELINES anchors are frozen mixed-vintage
  // constants, so a source-shaped id + 2024 stamp would overstate both the
  // sourcing and the vintage of a jittered estimate. The UI renders these rows
  // with the modeled-estimate chip (no year pill, no source acronym).
  const modeled = (ind: string) => `modeled-anchor-${ind}-${iso3.toLowerCase()}`;
  const popReal = unit.population_2024 != null;

  const rows: UniversalIndicator[] = [];
  if (popReal) {
    rows.push({
      id: "pop",
      labelKey: "components-StateOverviewSection.ind_pop",
      unit: "",
      unitKey: "components-StateOverviewSection.unit_inhabitants",
      value: unit.population_2024!,
      citationId: OFFICIAL_SUBNAT_POP_CITATION[iso3] ?? `wb-pop-${iso3.toLowerCase()}-2024`,
      year: 2024,
      simulated: false,
    });
  }
  rows.push(
    { id: "gdp_pc", labelKey: "components-StateOverviewSection.ind_gdp_pc", unit: "USD", value: gpc, citationId: modeled("gdp-pc"), year: 2024, simulated: true },
    { id: "school", labelKey: "components-StateOverviewSection.ind_school_enrolment", unit: "%", value: +school.toFixed(1), citationId: modeled("school"), year: 2024, simulated: true },
    { id: "internet", labelKey: "components-StateOverviewSection.ind_internet_access", unit: "%", value: +internet.toFixed(1), citationId: modeled("internet"), year: 2024, simulated: true },
    { id: "homicide", labelKey: "components-StateOverviewSection.ind_homicides", unit: "/100k", value: homicide, citationId: modeled("homicide"), year: 2024, simulated: true },
    { id: "life", labelKey: "components-StateOverviewSection.ind_life_expectancy", unit: "", unitKey: "components-StateOverviewSection.unit_years", value: life, citationId: modeled("life"), year: 2024, simulated: true },
  );
  return rows;
}

/**
 * Overlay real GDL indicators onto the synthetic baseline. Each real indicator
 * flips simulated=false and carries its GDL citation; gni_pc/esch slots are
 * relabeled so the metric shown always matches the number it displays.
 */
export function mergeUniversal(base: UniversalIndicator[], ov: UnivOverlay | null): UniversalIndicator[] {
  if (!ov) return base;
  const yr = parseInt(ov.gdl_year, 10) || undefined;
  const tip = ov.note_es;
  // GDL ships its units as Spanish words ("años", "USD PPA") in every one of the
  // 432 overlay files, so a raw passthrough would print Spanish next to an
  // English/Portuguese label. Map the known values to a key (ES value is the
  // verbatim GDL string, so ES rendering is unchanged) and pass anything
  // unrecognised through untouched.
  const unitKeyFor = (u: string): string | undefined =>
    u === "años"
      ? "components-StateOverviewSection.unit_years"
      : u === "USD PPA"
        ? "components-StateOverviewSection.unit_usd_ppp"
        : undefined;
  return base.map((ind) => {
    if (ind.id === "life" && ov.indicators.life) {
      return { ...ind, value: ov.indicators.life.value, citationId: ov.indicators.life.citation_id, year: yr ?? ind.year, simulated: false, coverage: ov.coverage, tooltip: tip };
    }
    if (ind.id === "gdp_pc" && ov.indicators.gni_pc) {
      return { ...ind, labelKey: "components-StateOverviewSection.ind_gni_pc_ppp", unit: ov.indicators.gni_pc.unit, unitKey: unitKeyFor(ov.indicators.gni_pc.unit), value: ov.indicators.gni_pc.value, citationId: ov.indicators.gni_pc.citation_id, year: yr ?? ind.year, simulated: false, coverage: ov.coverage, tooltip: tip };
    }
    if (ind.id === "school" && ov.indicators.esch) {
      return { ...ind, labelKey: "components-StateOverviewSection.ind_expected_schooling", unit: ov.indicators.esch.unit, unitKey: unitKeyFor(ov.indicators.esch.unit), value: ov.indicators.esch.value, citationId: ov.indicators.esch.citation_id, year: yr ?? ind.year, simulated: false, coverage: ov.coverage, tooltip: tip };
    }
    return ind;
  });
}

/* ──────────────────────── per-state composite ─────────────────────────── */

/**
 * True when a cache row represents a real (not modeled) subnational value.
 *
 * `anchored` is deliberately excluded even though it once shipped as
 * `coverage: "partial", confidence: "medium"` and therefore passed this test:
 * a curated directional anchor is expert judgement around the national value
 * and it reuses the NATIONAL citation, so painting it with a source chip told
 * the reader a state-level measurement existed when it did not.
 * Those 11 cells were reclassified in the data; the guard here keeps the class
 * from coming back.
 */
export function isRealRow(row: AdmCacheRow | null | undefined): boolean {
  if (!row) return false;
  if (!MEASURED_COVERAGE.has(row.coverage as Coverage)) return false;
  return !!row.citation_id;
}

/**
 * Delta vs country, corrected for negative national anchors.
 *
 * The ADM1 generator stored delta_vs_country_pct as (state − national) /
 * national. When the national anchor is negative (WGI-style z-scores in
 * justicia / gobernanza cells) that denominator inverts the sign: a state
 * BETTER than the national value carries a negative delta and vice versa
 * (301 cached cells). Until the cells are regenerated, recompute the delta
 * against |national| at render time. Positive anchors pass through unchanged;
 * a stored delta with a negative anchor but no state value is sign-flipped as
 * a fallback (no such cell exists in the current cache).
 */
export function effectiveDelta(row: AdmCacheRow | null | undefined): number | null {
  if (!row || row.delta_vs_country_pct == null) return null;
  const n = row.national_value;
  if (n == null || n >= 0) return row.delta_vs_country_pct;
  if (row.state_value == null) return -row.delta_vs_country_pct;
  return Math.round(((row.state_value - n) / Math.abs(n)) * 1000) / 10;
}

/**
 * Per-state pillar score on the same 0–100 goalpost scale as the country.
 *
 * We anchor on the country's baked pillar score and shift it by the MEASURED
 * subnational delta (effectiveDelta), signed by good_direction. Synthetic /
 * low-confidence cells carry modeled deltas (deterministic variance, not
 * measurement), so they leave the national score unchanged — the composite is
 * disclosed as "índice nacional ajustado por el Δ subnacional medido" and only
 * measured deltas may shift it. This is a transparent derivation — NOT an
 * independent subnational index. Elasticity 1.0, clamped to [0,100]. A
 * missing/neutral delta returns the national score unchanged.
 */
export function stateParamScore(nationalScore: number, row: AdmCacheRow | null | undefined): number {
  if (!row || !isRealRow(row)) return nationalScore;
  const delta = effectiveDelta(row);
  if (delta == null) return nationalScore;
  const dir = row.good_direction;
  const sign = dir === "down" ? -1 : dir === "up" ? 1 : 0;
  if (sign === 0) return nationalScore;
  const adj = nationalScore * (1 + (delta / 100) * sign);
  return Math.round(clamp(adj, 0, 100));
}

export interface StatePillar {
  slug: string;
  name: string;
  score: number;
  nationalScore: number;
  row: AdmCacheRow | null;
  real: boolean;
}

export function statePillars(iso3: string, paramRows: Record<string, AdmCacheRow | null>): StatePillar[] {
  return PARAMETERS.map((p) => {
    const nationalScore = latestScore(iso3, p.slug);
    const row = paramRows[p.slug] ?? null;
    return {
      slug: p.slug,
      name: p.name,
      nationalScore,
      score: stateParamScore(nationalScore, row),
      row,
      real: isRealRow(row),
    };
  });
}

export function stateComposite(pillars: StatePillar[]): number {
  if (!pillars.length) return 0;
  const sum = pillars.reduce((a, p) => a + p.score, 0);
  return Math.round(sum / pillars.length);
}

export type StateCoverageTier = "measured" | "partial" | "modeled";

export interface StateCoverage {
  tier: StateCoverageTier;
  /** Unit-specific measurements (official + primary). */
  measured: number;
  /** Real measurements published at a coarser geography and shared (partial). */
  regional: number;
  /** Curated expert anchors around the national value. */
  anchored: number;
  /** Deterministic derivations of the national value. */
  modeled: number;
  /** Ejes with no subnational cell at all. */
  absent: number;
  /** measured + regional — everything backed by an actual observation. */
  real: number;
  total: number;
}

/**
 * Coverage verdict for the whole state view.
 *
 * The previous rule called a unit "datos reales" (green) at 5 of 10 real ejes.
 * Since no unit anywhere exceeds 5, that painted the *best possible* coverage
 * on the platform as complete — exactly the "you cannot tell researched data
 * from placeholder" problem the audit is about. A unit is now only "measured"
 * when every eje is backed by an observation; anything short of that is
 * "partial" and shows the split, and zero observations is "modeled".
 */
export function stateCoverage(pillars: StatePillar[]): StateCoverage {
  const total = pillars.length;
  let measured = 0, regional = 0, anchored = 0, modeled = 0, absent = 0;
  for (const p of pillars) {
    switch (rowProvenance(p.row)) {
      case "measured": measured++; break;
      case "regional": regional++; break;
      case "anchored": anchored++; break;
      case "absent": absent++; break;
      default: modeled++; break;
    }
  }
  const real = measured + regional;
  const tier: StateCoverageTier = real === 0 ? "modeled" : real >= total ? "measured" : "partial";
  return { tier, measured, regional, anchored, modeled, absent, real, total };
}

/* ──────────────────────────── data hook ───────────────────────────────── */

export interface StateAdm1Data {
  paramRows: Record<string, AdmCacheRow | null>;
  univOverlay: UnivOverlay | null;
  loaded: boolean;
}

/**
 * Fetch the 10 per-parameter ADM1 cache cells + the GDL universal overlay for a
 * focused state. Aborts in-flight requests when the selection changes.
 */
export function useStateAdm1(iso3: string | null, stateName: string | null): StateAdm1Data {
  const [paramRows, setParamRows] = useState<Record<string, AdmCacheRow | null>>({});
  const [univOverlay, setUnivOverlay] = useState<UnivOverlay | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!iso3 || !stateName) return;
    setParamRows({});
    setUnivOverlay(null);
    setLoaded(false);
    const slug = slugifyState(stateName);
    const ctl = new AbortController();

    (async () => {
      const results: Record<string, AdmCacheRow | null> = {};
      await Promise.all(
        ADM1_PARAM_SLUGS.map(async (pslug) => {
          try {
            const r = await fetch(`/data/parameter-cache-adm1/${pslug}__${iso3}__${slug}.json`, { signal: ctl.signal });
            results[pslug] = r.ok ? ((await r.json()) as AdmCacheRow) : null;
          } catch {
            results[pslug] = null;
          }
        }),
      );
      if (!ctl.signal.aborted) {
        setParamRows(results);
        setLoaded(true);
      }
    })();

    (async () => {
      try {
        const r = await fetch(`/data/parameter-cache-adm1-universal/${iso3}__${slug}.json`, { signal: ctl.signal });
        if (!r.ok) return;
        const ov = (await r.json()) as UnivOverlay;
        if (!ctl.signal.aborted) setUnivOverlay(ov);
      } catch {
        /* no overlay → keep synthetic baseline */
      }
    })();

    return () => ctl.abort();
  }, [iso3, stateName]);

  return { paramRows, univOverlay, loaded };
}

/* ─────────────────────── subnational time series ──────────────────────── */

/**
 * A per-state trajectory. Written by `scripts/ingest-adm1-series-gdl.ts` from
 * the Global Data Lab SHDI panel — 34 real observations per unit, alongside
 * the national series for the same years.
 *
 * These 764 files shipped in June and were read by nothing: every state pulled
 * up the COUNTRY trend block under a "nivel nacional" tag even where its own
 * measured trajectory existed. They exist for four ejes
 * (salud, educación, trabajo-economía, cohesión) on 191 of the 456 units.
 */
export interface AdmSeries {
  parameter: string;
  geography_iso: string;
  state_slug: string;
  state_name: string;
  metric_label_es?: string;
  unit?: string;
  source?: string;
  source_url?: string;
  citation_id: string;
  coverage?: Coverage;
  first_year: number;
  last_year: number;
  state_first: number;
  state_last: number;
  state_cagr_pct?: number;
  national_first?: number;
  national_last?: number;
  state_series: Array<{ year: number; value: number }>;
  national_series?: Array<{ year: number; value: number }>;
  vintage_year?: number;
}

/** Ejes for which a per-state GDL series exists. Nothing else is published. */
export const ADM1_SERIES_SLUGS: string[] = ["salud", "educacion", "trabajo-economia", "cohesion-social-inclusion"];

/**
 * Fetch whichever per-state series exist for a focused unit. A 404 is the
 * normal case for 265 of the 456 units and is reported as "no series", never
 * silently substituted with the national one.
 */
export function useStateSeries(iso3: string | null, stateName: string | null): { series: AdmSeries[]; loaded: boolean } {
  const [series, setSeries] = useState<AdmSeries[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!iso3 || !stateName) return;
    setSeries([]);
    setLoaded(false);
    const slug = slugifyState(stateName);
    const ctl = new AbortController();

    (async () => {
      const found = await Promise.all(
        ADM1_SERIES_SLUGS.map(async (pslug) => {
          try {
            const r = await fetch(`/data/parameter-cache-adm1-series/${pslug}__${iso3}__${slug}.json`, { signal: ctl.signal });
            if (!r.ok) return null;
            const j = (await r.json()) as AdmSeries;
            return Array.isArray(j.state_series) && j.state_series.length > 1 ? j : null;
          } catch {
            return null;
          }
        }),
      );
      if (ctl.signal.aborted) return;
      const order = new Map(ADM1_SERIES_SLUGS.map((s, i) => [s, i]));
      setSeries(found.filter((s): s is AdmSeries => s != null).sort((a, b) => (order.get(a.parameter) ?? 99) - (order.get(b.parameter) ?? 99)));
      setLoaded(true);
    })();

    return () => ctl.abort();
  }, [iso3, stateName]);

  return { series, loaded };
}

/** Resolve the AdminUnit record for a (iso3, code) pair. */
export function findAdminUnit(iso3: string, code: string): AdminUnit | undefined {
  return ADM1_BY_ISO3[iso3]?.find((u) => u.code === code);
}
