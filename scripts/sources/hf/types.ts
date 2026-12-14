/**
 * High-frequency observation contract.
 *
 * Daily / monthly feeds do NOT go through parameter-cache (year-grain) or
 * bake-api's observations.csv (already over GitHub's 100 MB wall). Each
 * adapter upserts compact JSON under public/data/hf-observations/, keyed
 * by (iso3, period, source, version). Dead endpoints return [] — never throw.
 */
import type { WfpPriceCell } from "./hdx-wfp-prices";

export const HF_SOURCES = [
  "NASA_POWER",
  "NASA_FIRMS",
  "CHIRPS",
  "EMBER_MONTHLY",
  "WIKIMEDIA_TOP",
  "GHS_COUNTRY_STATS",
  "FAO_ASIS",
  "GFW_INTEGRATED",
  "META_MOVEMENT",
  "BANXICO_SIE",
  "BANXICO_SIE_CSV",
  "CAMMESA_DEMAND",
  "WFP_PRICES",
  "CHILECOMPRA_OC",
  "EMBER_MONTHLY_MIX",
  "OPENAQ_ARCHIVE",
  "ONS_LOAD",
  "ONS_RESERVOIRS",
  "MERCADO_PUBLICO_CL",
  "PAHO_DENGUE",
  "CA_REMITTANCES",
  "SENTINEL5P_CO",
  "SENTINEL5P_NO2",
] as const;

export type HfSource = (typeof HF_SOURCES)[number];

/** Only NASA POWER is published under public/data/hf-observations/. */
export const PUBLISHED_HF_SOURCES: readonly HfSource[] = ["NASA_POWER"];

export function isPublishedHfSource(source: HfSource): boolean {
  return (PUBLISHED_HF_SOURCES as readonly string[]).includes(source);
}

/** One cited cell. `source_url` is the exact GET that produced the values. */
export interface HfObservation {
  iso3: string;
  /** YYYY-MM-DD (daily), YYYY-MM (monthly), or YYYY (annual / GHS epoch). */
  period: string;
  observation_ts: string;
  available_ts: string;
  source: HfSource;
  version: string;
  source_url: string;
  geo_method?: string;
  t2m_c?: number;
  prectotcorr_mm?: number;
  n_hotspots?: number;
  frp?: number;
  precip_mm?: number;
  total_generation_twh?: number;
  views_ceil?: number;
  bucket?: string;
  rank?: number;
  /** JRC GHS built-up surface (km²), sum of DEGURBA UC+UCL+RUR. */
  built_up_km2?: number;
  /** FAO ASIS: % of cropland with VHI below 35 (national ALL). */
  asi_pct?: number;
  /** GFW integrated deforestation alerts (pixel count). */
  n_alerts?: number;
  /** GFW integrated alert area (hectares). */
  alert_area_ha?: number;
  /** Meta Movement Distribution — unweighted polygon-mean ping fractions. */
  frac_0km?: number;
  frac_0_10km?: number;
  frac_10_100km?: number;
  frac_100km_plus?: number;
  /** Per-country source dataset page (citation deep link), when distinct from source_url. */
  dataset_url?: string;
  /** WFP (HDX): per-commodity national medians for this month; never pooled across commodity/unit/pricetype/currency. */
  wfp_prices?: WfpPriceCell[];
  /** Banxico SIE (MEX): monthly remittances + daily SPEI third-party transfers. */
  remesas_musd?: number;
  remesas_electronicas_musd?: number;
  remesas_miles_ops?: number;
  remesa_promedio_usd?: number;
  spei_ops_total?: number;
  spei_ops_bajo_valor?: number;
  spei_monto_mxn?: number;
  /** Banxico SIE CSV mirror: FIX, target rate, TIIE 28d, international reserves. */
  fx_fix_mxn_usd?: number;
  tasa_objetivo_pct?: number;
  tiie28_pct?: number;
  reservas_musd?: number;
  /** CAMMESA (via SSPM datos.gob.ar 367.3): national MEM monthly demand, GWh. */
  demand_gwh?: number;
  demand_residential_gwh?: number;
  demand_commerce_industry_gwh?: number;
  demand_large_users_gwh?: number;
  /** CAMMESA monthly peak demand (potencia maxima), MW. */
  peak_mw?: number;
  /** ChileCompra monthly national purchase-order aggregates. */
  po_count?: number;
  po_value_clp_bn?: number;
  direct_award_value_share_pct?: number;
  direct_award_count_share_pct?: number;
  compra_agil_count_share_pct?: number;
  framework_value_share_pct?: number;
  /** Ember monthly generation mix (distinct from EMBER_MONTHLY total generation). */
  renewables_share_pct?: number;
  wind_solar_share_pct?: number;
  fossil_share_pct?: number;
  coal_share_pct?: number;
  demand_twh?: number;
  co2_intensity_gco2_kwh?: number;
  /** OpenAQ public archive: country-day means of stations with enough hours. */
  pm25_ugm3?: number;
  pm10_ugm3?: number;
  n_stations_pm25?: number;
  n_stations_pm10?: number;
  openaq_location_ids?: number[];
  /** ONS Brazil SIN: mean hourly load / generation mix (MWmed / %). */
  ons_load_mwavg?: number;
  ons_generation_mwavg?: number;
  ons_hydro_share_pct?: number;
  ons_thermal_share_pct?: number;
  ons_wind_share_pct?: number;
  /** Centralized ONS-dispatched solar only; excludes distributed MMGD. */
  ons_solar_central_share_pct?: number;
  ons_wind_solar_share_pct?: number;
  /** ONS Brazil: SIN subsystem code (SE, S, NE, N) or "SIN" (derived national). */
  subsystem?: string;
  /** ONS EAR: stored energy % of EARmax / MWmes. */
  ear_pct?: number;
  ear_mwmes?: number;
  ear_max_mwmes?: number;
  /** ONS ENA: gross natural inflow (MWmed / % of long-term mean). */
  ena_mwmed?: number;
  ena_pct_mlt?: number;
  /** ChileCompra Mercado Publico: records with a lifecycle event on the day. */
  mp_n_listed?: number;
  mp_n_published?: number;
  mp_n_closed?: number;
  mp_n_deserted?: number;
  mp_n_awarded?: number;
  mp_n_revoked?: number;
  mp_n_suspended?: number;
  mp_n_sent?: number;
  mp_n_in_process?: number;
  mp_n_accepted?: number;
  mp_n_cancelled?: number;
  mp_n_received?: number;
  mp_n_other?: number;
  /** PAHO Arbo Portal dengue weekly YTD snapshot (period = epi-week Saturday). */
  dengue_epi_week?: number;
  dengue_cases_ytd?: number;
  dengue_incidence_ytd?: number;
  dengue_lab_confirmed_ytd?: number;
  dengue_lab_confirmed_pct?: number;
  dengue_severe_ytd?: number;
  dengue_deaths_ytd?: number;
  dengue_cfr_pct?: number;
  dengue_serotypes?: string;
  /** Central America monthly remittances (GTM/SLV/HND/DOM). */
  remittances_usd_m?: number;
  remittances_yoy_pct?: number;
  preliminary?: boolean;
  /** Sentinel-5P TROPOMI CO total column, country pixel mean (mol/m²). */
  co_column_mol_m2?: number;
  /** Sentinel-5P TROPOMI NO2 tropospheric column, country pixel mean (µmol/m²). */
  no2_trop_column_umol_m2?: number;
  s5p_pixels?: number;
  s5p_orbits?: number[];
  s5p_processor?: string;
}

export interface HfStoreFile {
  source: HfSource;
  version: string;
  updated_at: string;
  geo_method?: string;
  observations: HfObservation[];
}

export interface HfAdapterResult {
  source: HfSource;
  observations: HfObservation[];
  /** True when an optional key was unset — not a failure. */
  skipped?: boolean;
  skip_reason?: string;
  coverage_iso3: string[];
}

export type HfAdapter = {
  name: string;
  source: HfSource;
  run: () => Promise<HfAdapterResult>;
};

export function observationKey(o: Pick<HfObservation, "iso3" | "period" | "source" | "version">): string {
  return `${o.iso3}|${o.period}|${o.source}|${o.version}`;
}

/** Re-entrant upsert: incoming rows replace matching (iso3, period, source, version). */
export function upsertObservations(
  existing: HfObservation[],
  incoming: HfObservation[],
): HfObservation[] {
  const map = new Map<string, HfObservation>();
  for (const o of existing) map.set(observationKey(o), o);
  for (const o of incoming) map.set(observationKey(o), o);
  return [...map.values()].sort((a, b) => {
    if (a.source !== b.source) return a.source.localeCompare(b.source);
    if (a.iso3 !== b.iso3) return a.iso3.localeCompare(b.iso3);
    return a.period.localeCompare(b.period);
  });
}

/**
 * Drop daily (YYYY-MM-DD) rows older than `days`. Monthly YYYY-MM and
 * annual/epoch YYYY rows stay — they are small (Ember, Wikimedia, GHS, ASIS).
 */
export function pruneDailyOlderThan(
  observations: HfObservation[],
  days: number,
  now: Date = new Date(),
): HfObservation[] {
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  return observations.filter(
    (o) => o.period.length === 7 || o.period.length === 4 || o.period >= cutoff,
  );
}

export function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function ymdCompact(d: Date): string {
  return ymd(d).replace(/-/g, "");
}

export function periodToTs(period: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(period)) return `${period}T00:00:00.000Z`;
  if (/^\d{4}-\d{2}$/.test(period)) return `${period}-01T00:00:00.000Z`;
  if (/^\d{4}$/.test(period)) return `${period}-01-01T00:00:00.000Z`;
  return new Date().toISOString();
}
