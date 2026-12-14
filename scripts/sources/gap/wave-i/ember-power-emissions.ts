/**
 * Ember power-sector emissions · wave I, keyless mirror of the key-gated
 * Ember API (EMBER_API_KEY; api.ember-energy.org/v1 returns 403 without it).
 *
 * Source: Ember's own public bulk release on GCS, no auth:
 *   https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/yearly_full_release_long_format.csv
 * Long format, one row per (Area, Year, Category, Subcategory, Variable, Unit).
 * Verified live 2026-09-30: ~49 MB, 2000-2025, all 25 Futuros ISO3 present.
 *
 * Overlap check (2026-09-30): origin/main already ingests from this same CSV
 *   adapters.ts adapterEmber        renewables %, wind+solar %, demand per capita
 *   wave-f/ember-fill.ts            fossil %, coal %, hydro %, RE + W&S capacity GW
 *   hf/ember-monthly.ts             monthly total generation (HF, unpublished)
 * and EDGAR (wave-e/edgar-ghg.ts) carries electricity+heat GHG in Gg CO2e to
 * 2023 on a different method. This module adds only NON-overlapping tuples:
 *   ember_power_co2_intensity_gco2_kwh  Power sector emissions / CO2 intensity   gCO2/kWh  (25 geos)
 *   ember_power_co2_mt                  Power sector emissions / Total           mtCO2     (25 geos)
 *   ember_gas_pct_generation            Electricity generation / Fuel / Gas      %         (24 geos; SLV absent upstream)
 *
 * Considered and REJECTED 2026-09-30: Electricity imports / Net Imports (TWh).
 * The 2025 value repeats 2024 exactly for BRA (11.59) and MEX (-0.31), which
 * reads as an upstream carry-forward rather than a measurement. Not shipped
 * until Ember publishes a measured 2025 figure.
 *
 * Parser guard: the bulk layout is undocumented as a contract. If the header
 * lacks any required column, or none of the three tuples appears for any of
 * our 25 geos, `assertEmberShape` throws; `run()` logs it loudly and returns
 * [] (the ingest contract forbids throwing out of run()).
 *
 * Honesty: blanks/"NA" dropped, never imputed; Area type must be
 * "Country or economy" (drops regional aggregates); a country whose newest
 * point is older than `currentYear - STALE_AFTER_YEARS` is dropped; an
 * indicator under 8 countries is skipped with a warning.
 *
 * License: CC BY 4.0, attribution "Ember". Aggregates only, no microdata.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, ISO3_COUNTRIES, parseCsv, toSeries,
} from "../../lib";
import { STALE_AFTER_YEARS } from "../../../../src/lib/vintage";
import { EMBER_PE_KEY, EMBER_PE_PREFIXES } from "./ember-power-emissions.meta";
import { EMBER_ENTITY, emberCountryUrl as emberUrlFor, emberDatasetFor } from "../ember-links";

export const EMBER_YEARLY_CSV =
  "https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/yearly_full_release_long_format.csv";
/** Identical to the other Ember adapters so the publisher counts once as a "fuente primaria". */
export const EMBER_SOURCE_NAME = "Ember · Yearly Electricity Data";
const COUNTRY_FLOOR = 8;
const OURS = new Set<string>(ISO3_COUNTRIES);

export const REQUIRED_COLUMNS = [
  "ISO 3 code", "Year", "Area type", "Category", "Subcategory", "Variable", "Unit", "Value",
] as const;

/**
 * Per-country Ember record, never the dataset landing: the country page where
 * Ember has one (ARG/BRA/CHL/MEX), else the Electricity Data Explorer filtered
 * to the country and dataset. Shared with the EMBER registry url_template, so
 * adapter source_url and deepLinkFor always agree. The other country-page slugs
 * redirect to /page-not-found/ (live probe 2026-09-30).
 */
export function emberCountryUrl(iso3: string, prefix: string = EMBER_PE_PREFIXES.co2Intensity): string {
  const iso = iso3.toUpperCase();
  if (!EMBER_ENTITY[iso]) throw new Error(`ember-power-emissions: no Ember entity for ${iso3}`);
  return emberUrlFor(iso, emberDatasetFor(prefix));
}

export interface EmberTuple { category: string; subcategory: string; variable: string; unit: string }

export const EMBER_PE_INDICATORS: Array<{ tuple: EmberTuple; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    tuple: {
      category: "Power sector emissions", subcategory: "CO2 intensity",
      variable: "CO2 intensity", unit: "gCO2/kWh",
    },
    spec: {
      id: "ember_power_co2_intensity_gco2_kwh",
      label_es: "Intensidad de carbono de la electricidad",
      label_en: "Carbon intensity of electricity", unit: "gCO2/kWh",
      good_direction: "down", pillars: ["medio-ambiente-clima", "infraestructura"],
      source_key: EMBER_PE_KEY, source_name: EMBER_SOURCE_NAME,
      citation_prefix: EMBER_PE_PREFIXES.co2Intensity,
    },
  },
  {
    // Absolute level: scales with country size, so neutral (kept out of the
    // composite); the intensity above is the comparable measure.
    tuple: {
      category: "Power sector emissions", subcategory: "Total",
      variable: "Total emissions", unit: "mtCO2",
    },
    spec: {
      id: "ember_power_co2_mt",
      label_es: "Emisiones de CO2 del sector eléctrico",
      label_en: "Power-sector CO2 emissions", unit: "MtCO2",
      good_direction: "neutral", pillars: ["medio-ambiente-clima"],
      source_key: EMBER_PE_KEY, source_name: EMBER_SOURCE_NAME,
      citation_prefix: EMBER_PE_PREFIXES.powerCo2,
    },
  },
  {
    // Gas is a subset of fossil (already "down" via ember-fill); as a
    // transition fuel displacing oil and coal its direction is ambiguous.
    tuple: {
      category: "Electricity generation", subcategory: "Fuel",
      variable: "Gas", unit: "%",
    },
    spec: {
      id: "ember_gas_pct_generation",
      label_es: "Gas natural (% de la generación eléctrica)",
      label_en: "Natural gas (% of electricity generation)", unit: "%",
      good_direction: "neutral", pillars: ["medio-ambiente-clima", "infraestructura"],
      source_key: EMBER_PE_KEY, source_name: EMBER_SOURCE_NAME,
      citation_prefix: EMBER_PE_PREFIXES.gasPct,
    },
  },
];

const t = (s: string | undefined) => (s ?? "").trim();

function matches(r: Record<string, string>, tu: EmberTuple): boolean {
  return t(r.Category) === tu.category && t(r.Subcategory) === tu.subcategory &&
    t(r.Variable) === tu.variable && t(r.Unit) === tu.unit;
}

/**
 * Throws when the CSV no longer looks like the Ember long-format release:
 * a missing required column, or none of our tuples present for any Futuros geo.
 */
export function assertEmberShape(rows: Record<string, string>[]): void {
  if (rows.length === 0) throw new Error("ember-power-emissions: CSV parsed to zero rows");
  const header = Object.keys(rows[0]);
  const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) {
    throw new Error(`ember-power-emissions: CSV header missing column(s) ${missing.join(", ")}`);
  }
  const hit = rows.some((r) =>
    OURS.has(t(r["ISO 3 code"]).toUpperCase()) &&
    EMBER_PE_INDICATORS.some((ind) => matches(r, ind.tuple)));
  if (!hit) {
    throw new Error("ember-power-emissions: none of the expected (Category, Subcategory, Variable, Unit) tuples found for any LAC geo");
  }
}

/**
 * Rows → per-country ascending series for one tuple. Drops aggregates,
 * out-of-set ISO codes, blanks and "NA"; drops countries with fewer than
 * `minPoints` points or whose newest point is older than `now - STALE_AFTER_YEARS`.
 */
export function seriesFromEmberRows(
  rows: Record<string, string>[],
  tuple: EmberTuple,
  opts: { now?: number; minPoints?: number } = {},
): Map<string, SeriesPoint[]> {
  const now = opts.now ?? new Date().getUTCFullYear();
  const minPoints = opts.minPoints ?? 2;
  const raw = new Map<string, Array<{ year: number; value: number | null }>>();
  for (const r of rows) {
    if (t(r["Area type"]) !== "Country or economy") continue;
    if (!matches(r, tuple)) continue;
    const iso = t(r["ISO 3 code"]).toUpperCase();
    if (!OURS.has(iso)) continue;
    const sv = t(r.Value);
    if (sv === "" || sv.toUpperCase() === "NA") continue;
    const v = Number(sv);
    const year = Number.parseInt(t(r.Year), 10);
    if (!Number.isFinite(v) || !Number.isFinite(year)) continue;
    const a = raw.get(iso) ?? [];
    a.push({ year, value: v });
    raw.set(iso, a);
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, pts] of raw) {
    const s = toSeries(pts);
    if (s.length < minPoints) continue;
    if (s[s.length - 1].year < now - STALE_AFTER_YEARS) continue;
    out.set(iso, s);
  }
  return out;
}

/** Rows → IndicatorData[], applying the 8-country floor. Throws via the shape guard. */
export function indicatorsFromEmberRows(
  rows: Record<string, string>[],
  opts: { now?: number } = {},
): IndicatorData[] {
  assertEmberShape(rows);
  const out: IndicatorData[] = [];
  for (const ind of EMBER_PE_INDICATORS) {
    const byCountry = seriesFromEmberRows(rows, ind.tuple, opts);
    if (byCountry.size < COUNTRY_FLOOR) {
      console.warn(`  [ember-power-emissions] ${ind.spec.id}: only ${byCountry.size} countries, skipped`);
      continue;
    }
    const prefix = ind.spec.citation_prefix;
    out.push({ spec: { ...ind.spec, source_url: (iso: string) => emberCountryUrl(iso, prefix) }, byCountry });
  }
  return out;
}

export const adapterEmberPowerEmissions: Adapter = {
  name: "Ember power-sector emissions",
  run: async () => {
    const buf = await fetchBuffer(EMBER_YEARLY_CSV, { timeoutMs: 180_000 });
    if (!buf) {
      console.warn("  [ember-power-emissions] fetch failed, no data (not 'nothing there')");
      return [];
    }
    try {
      return indicatorsFromEmberRows(parseCsv(Buffer.from(buf).toString("utf8")));
    } catch (err) {
      console.error(`  [ember-power-emissions] PARSER GUARD TRIPPED: ${(err as Error).message}`);
      return [];
    }
  },
};
