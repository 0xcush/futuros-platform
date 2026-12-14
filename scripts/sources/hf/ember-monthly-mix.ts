/**
 * Ember monthly electricity MIX (wave I) · keyless mirror path for the gated
 * Coordinador Eléctrico Nacional SIP API (CEN_CHILE_API_KEY).
 *
 * What the key would give: SIP hourly marginal costs by bus, hourly plant
 * dispatch, real-time demand. None of that is reachable keylessly (Energía
 * Abierta links expire, api.energiaabierta.cl does not resolve). The best
 * keyless substitute is Ember's monthly bulk release, which carries Chile's
 * monthly generation mix, demand and power-sector CO2 intensity through
 * 2026-04, plus 11 other LATAM countries. Covers what the key would: PARTIAL
 * (monthly aggregates, never hourly prices or plant dispatch).
 *
 * Source (CC BY 4.0, attribution "Ember"), no auth, ~70 MB long format:
 *   https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/monthly_full_release_long_format.csv
 * Verified live 2026-09-30: 12 Futuros geos (ARG BOL BRA CHL COL CRI DOM ECU
 * MEX PER SLV URY), newest CHL month 2026-04.
 *
 * Overlap check (2026-09-30):
 *   hf/ember-monthly.ts (origin/main, EMBER_MONTHLY) already owns the monthly
 *     "Total Generation" TWh tuple. NOT re-emitted here.
 *   adapters.ts adapterEmber, wave-f/ember-fill.ts and wave-I branch
 *     cc/src-i-ember-power-emissions own the ANNUAL tuples (yearly CSV).
 *   This module adds only the MONTHLY mix tuples below (a different file, a
 *   different grain), so nothing already ingested is duplicated.
 *
 * Metrics (one observation per iso3 x month, only fields actually present):
 *   renewables_share_pct     Electricity generation / Aggregate fuel / Renewables      %
 *   wind_solar_share_pct     Electricity generation / Aggregate fuel / Wind and Solar  %
 *   fossil_share_pct         Electricity generation / Aggregate fuel / Fossil          %
 *   coal_share_pct           Electricity generation / Fuel / Coal                      %
 *   demand_twh               Electricity demand / Demand / Demand                      TWh
 *   co2_intensity_gco2_kwh   Power sector emissions / CO2 intensity / CO2 intensity    gCO2/kWh
 *
 * Parser guard: the bulk layout is not a documented contract. If the header
 * lacks a required column, a matched value falls outside its plausibility
 * band, or no LATAM country row matches at all, `parseEmberMonthlyMix` throws
 * `EmberMixShapeError`; `run()` logs it loudly and returns 0 rows.
 *
 * Honesty: blanks dropped, never imputed; Area type must be "Country or
 * economy" (drops regional aggregates like "Latin America and Caribbean");
 * only Futuros ISO3; a geo whose newest month is older than
 * EMBER_MIX_STALE_MONTHS before `now` is dropped whole. Aggregates only.
 *
 * Single contract note: the integrator adds "EMBER_MONTHLY_MIX" to HF_SOURCES
 * and the six metric fields to HfObservation; the double cast below keeps
 * this file compiling before that.
 */
import { ISO3_COUNTRIES } from "../lib";
import {
  type HfAdapter,
  type HfAdapterResult,
  type HfObservation,
  type HfSource,
  periodToTs,
} from "./types";

export const EMBER_MONTHLY_MIX_SOURCE = "EMBER_MONTHLY_MIX" as string as HfSource;

export const EMBER_MONTHLY_MIX_CSV =
  "https://storage.googleapis.com/emb-prod-bkt-publicdata/public-downloads/monthly_full_release_long_format.csv";

/** Ember dataset record page (methodology + licence). Registry deep_link. */
export const EMBER_MONTHLY_MIX_RECORD = "https://ember-energy.org/data/monthly-electricity-data/";

export const EMBER_MONTHLY_MIX_VERSION = "ember-monthly-mix-v1";

/** Geos whose newest month is older than this (vs now) are dropped, not shown as current. */
export const EMBER_MIX_STALE_MONTHS = 18;

export const REQUIRED_COLUMNS = [
  "ISO 3 code", "Date", "Area type", "Category", "Subcategory", "Variable", "Unit", "Value",
] as const;

export type EmberMixMetric =
  | "renewables_share_pct"
  | "wind_solar_share_pct"
  | "fossil_share_pct"
  | "coal_share_pct"
  | "demand_twh"
  | "co2_intensity_gco2_kwh";

export type EmberMixObservation = HfObservation & Partial<Record<EmberMixMetric, number>>;

export interface EmberMixTuple {
  category: string;
  subcategory: string;
  variable: string;
  unit: string;
  metric: EmberMixMetric;
  label_es: string;
  label_en: string;
  /** Plausibility band. Outside it means a column or unit drifted: guard throws. */
  min: number;
  max: number;
}

export const EMBER_MIX_TUPLES: readonly EmberMixTuple[] = [
  { category: "Electricity generation", subcategory: "Aggregate fuel", variable: "Renewables", unit: "%",
    metric: "renewables_share_pct", label_es: "Renovables (% de la generación eléctrica mensual)",
    label_en: "Renewables (% of monthly electricity generation)", min: 0, max: 100.5 },
  { category: "Electricity generation", subcategory: "Aggregate fuel", variable: "Wind and Solar", unit: "%",
    metric: "wind_solar_share_pct", label_es: "Eólica y solar (% de la generación eléctrica mensual)",
    label_en: "Wind and solar (% of monthly electricity generation)", min: 0, max: 100.5 },
  { category: "Electricity generation", subcategory: "Aggregate fuel", variable: "Fossil", unit: "%",
    metric: "fossil_share_pct", label_es: "Fósiles (% de la generación eléctrica mensual)",
    label_en: "Fossil fuels (% of monthly electricity generation)", min: 0, max: 100.5 },
  { category: "Electricity generation", subcategory: "Fuel", variable: "Coal", unit: "%",
    metric: "coal_share_pct", label_es: "Carbón (% de la generación eléctrica mensual)",
    label_en: "Coal (% of monthly electricity generation)", min: 0, max: 100.5 },
  { category: "Electricity demand", subcategory: "Demand", variable: "Demand", unit: "TWh",
    metric: "demand_twh", label_es: "Demanda eléctrica mensual",
    label_en: "Monthly electricity demand", min: 0, max: 200 },
  { category: "Power sector emissions", subcategory: "CO2 intensity", variable: "CO2 intensity", unit: "gCO2/kWh",
    metric: "co2_intensity_gco2_kwh", label_es: "Intensidad de carbono de la electricidad (mensual)",
    label_en: "Carbon intensity of electricity (monthly)", min: 0, max: 1500 },
];

const TUPLE_BY_KEY = new Map(
  EMBER_MIX_TUPLES.map((t) => [`${t.category}|${t.subcategory}|${t.variable}|${t.unit}`, t]),
);
const OURS = new Set<string>(ISO3_COUNTRIES as readonly string[]);

export class EmberMixShapeError extends Error {
  constructor(msg: string) {
    super(`[ember-monthly-mix] PARSER GUARD: ${msg}`);
    this.name = "EmberMixShapeError";
  }
}

/** Minimal RFC-4180 line splitter (Ember quotes "Hydro, Bioenergy and Other Renewables"). */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return (by - ay) * 12 + (bm - am);
}

/**
 * Parse the Ember monthly long CSV into one observation per (iso3, month).
 * Throws EmberMixShapeError on layout drift. Pure: no network, no clock
 * except `now` for the staleness cut.
 */
export function parseEmberMonthlyMix(
  text: string,
  sourceUrl: string,
  availableTs: string,
  now: Date = new Date(),
): EmberMixObservation[] {
  const lines = text.split(/\r?\n/);
  const header = splitCsvLine(lines[0] ?? "").map((h) => h.trim());
  const col: Record<string, number> = {};
  for (const name of REQUIRED_COLUMNS) {
    const i = header.indexOf(name);
    if (i < 0) throw new EmberMixShapeError(`header lacks required column "${name}" (got: ${header.join(" | ")})`);
    col[name] = i;
  }
  const cells = new Map<string, EmberMixObservation>();
  let matched = 0;
  for (let li = 1; li < lines.length; li++) {
    const line = lines[li];
    if (!line) continue;
    const r = splitCsvLine(line);
    if (r.length !== header.length) throw new EmberMixShapeError(`line ${li + 1} has ${r.length} cells, header has ${header.length}`);
    if (r[col["Area type"]].trim() !== "Country or economy") continue;
    const iso = r[col["ISO 3 code"]].trim().toUpperCase();
    if (!OURS.has(iso)) continue;
    const tuple = TUPLE_BY_KEY.get(
      `${r[col.Category].trim()}|${r[col.Subcategory].trim()}|${r[col.Variable].trim()}|${r[col.Unit].trim()}`,
    );
    if (!tuple) continue;
    const raw = r[col.Value].trim();
    if (raw === "" || raw.toUpperCase() === "NA") continue;
    const v = Number(raw);
    if (!Number.isFinite(v)) continue;
    if (v < tuple.min || v > tuple.max) {
      throw new EmberMixShapeError(`${iso} ${r[col.Date]} ${tuple.metric}=${v} outside [${tuple.min}, ${tuple.max}]`);
    }
    const period = r[col.Date].trim().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(period)) throw new EmberMixShapeError(`unparseable Date "${r[col.Date]}" on line ${li + 1}`);
    const key = `${iso}|${period}`;
    let o = cells.get(key);
    if (!o) {
      o = {
        iso3: iso,
        period,
        observation_ts: periodToTs(period),
        available_ts: availableTs,
        source: EMBER_MONTHLY_MIX_SOURCE,
        version: EMBER_MONTHLY_MIX_VERSION,
        source_url: sourceUrl,
      };
      cells.set(key, o);
    }
    o[tuple.metric] = v;
    matched++;
  }
  if (matched === 0) throw new EmberMixShapeError("no LATAM country row matched any mix tuple: layout or tuple names changed");

  const newest = new Map<string, string>();
  for (const o of cells.values()) if ((newest.get(o.iso3) ?? "") < o.period) newest.set(o.iso3, o.period);
  const nowMonth = now.toISOString().slice(0, 7);
  const stale = new Set(
    [...newest].filter(([, p]) => monthsBetween(p, nowMonth) > EMBER_MIX_STALE_MONTHS).map(([iso]) => iso),
  );
  for (const iso of stale) console.warn(`  [ember-monthly-mix] ${iso} newest ${newest.get(iso)} is stale, dropped`);

  return [...cells.values()]
    .filter((o) => !stale.has(o.iso3))
    .sort((a, b) => (a.iso3 === b.iso3 ? a.period.localeCompare(b.period) : a.iso3.localeCompare(b.iso3)));
}

export async function runEmberMonthlyMix(now: Date = new Date()): Promise<HfAdapterResult> {
  const empty: HfAdapterResult = { source: EMBER_MONTHLY_MIX_SOURCE, observations: [], coverage_iso3: [] };
  let text = "";
  try {
    const res = await fetch(EMBER_MONTHLY_MIX_CSV, {
      headers: { "User-Agent": "FuturosIngest/1.0 (https://futuros.xyz)" },
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) {
      console.warn(`  [ember-monthly-mix] HTTP ${res.status}, skipped`);
      return empty;
    }
    text = await res.text();
  } catch (e) {
    console.warn(`  [ember-monthly-mix] dead: ${(e as Error).message}`);
    return empty;
  }
  let observations: EmberMixObservation[];
  try {
    observations = parseEmberMonthlyMix(text, EMBER_MONTHLY_MIX_CSV, now.toISOString(), now);
  } catch (e) {
    console.error((e as Error).message);
    console.error("  [ember-monthly-mix] parser guard tripped: upstream shape changed, 0 rows emitted");
    return empty;
  }
  const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
  if (coverage.length < 8) console.warn(`  [ember-monthly-mix] only ${coverage.length} geos (under the 8-geo floor)`);
  console.log(
    `  [ember-monthly-mix] ${observations.length} month-cells across ${coverage.join(",") || "none"} (raw CSV discarded)`,
  );
  return { source: EMBER_MONTHLY_MIX_SOURCE, observations, coverage_iso3: coverage };
}

export const adapterEmberMonthlyMix: HfAdapter = {
  name: "Ember monthly electricity mix (renewables, wind+solar, fossil, coal, demand, CO2 intensity)",
  source: EMBER_MONTHLY_MIX_SOURCE,
  run: () => runEmberMonthlyMix(),
};
