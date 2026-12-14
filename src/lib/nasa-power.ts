// NASA POWER country climate — parse at the boundary, reject empty stores.
//
// Published HF feed is nasa-power.json only. Empty observation arrays are a
// defect, not a live country strip. Do not claim CHIRPS / FIRMS / Ember here.

export const NASA_POWER_SOURCE = "NASA_POWER" as const;
export const NASA_POWER_URL = "/data/hf-observations/nasa-power.json";

export interface NasaPowerObservation {
  iso3: string;
  period: string;
  observation_ts: string;
  available_ts: string;
  source: typeof NASA_POWER_SOURCE;
  version: string;
  source_url: string;
  geo_method: string;
  t2m_c?: number;
  prectotcorr_mm?: number;
}

export interface NasaPowerStore {
  source: typeof NASA_POWER_SOURCE;
  version: string;
  updated_at: string;
  geo_method?: string;
  observations: NasaPowerObservation[];
}

export class EmptyHfStoreError extends Error {
  constructor(source: string) {
    super(`${source}: empty observation array — unpublished, not a live store`);
    this.name = "EmptyHfStoreError";
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asNumber(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function parseObservation(raw: unknown): NasaPowerObservation | null {
  if (!isRecord(raw)) return null;
  if (raw.source !== NASA_POWER_SOURCE) return null;
  if (typeof raw.iso3 !== "string" || !/^[A-Z]{3}$/.test(raw.iso3)) return null;
  if (typeof raw.period !== "string" || !raw.period) return null;
  if (typeof raw.source_url !== "string" || !raw.source_url) return null;
  const t2m = asNumber(raw.t2m_c);
  const precip = asNumber(raw.prectotcorr_mm);
  if (t2m == null && precip == null) return null;
  return {
    iso3: raw.iso3,
    period: raw.period,
    observation_ts: typeof raw.observation_ts === "string" ? raw.observation_ts : raw.period,
    available_ts: typeof raw.available_ts === "string" ? raw.available_ts : "",
    source: NASA_POWER_SOURCE,
    version: typeof raw.version === "string" ? raw.version : "",
    source_url: raw.source_url,
    geo_method: typeof raw.geo_method === "string" ? raw.geo_method : "capital_point",
    ...(t2m != null ? { t2m_c: t2m } : {}),
    ...(precip != null ? { prectotcorr_mm: precip } : {}),
  };
}

/**
 * Parse a POWER store. Empty `observations` is a hard reject — ghost files
 * must not render as a climate strip.
 */
export function parseNasaPowerStore(raw: unknown): NasaPowerStore {
  if (!isRecord(raw)) throw new Error("NASA_POWER: not an object");
  if (raw.source !== NASA_POWER_SOURCE) throw new Error("NASA_POWER: wrong source");
  if (!Array.isArray(raw.observations)) throw new Error("NASA_POWER: observations missing");
  if (raw.observations.length === 0) throw new EmptyHfStoreError(NASA_POWER_SOURCE);
  const observations = raw.observations
    .map(parseObservation)
    .filter((o): o is NasaPowerObservation => o != null);
  if (observations.length === 0) throw new EmptyHfStoreError(NASA_POWER_SOURCE);
  return {
    source: NASA_POWER_SOURCE,
    version: typeof raw.version === "string" ? raw.version : "",
    updated_at: typeof raw.updated_at === "string" ? raw.updated_at : "",
    geo_method: typeof raw.geo_method === "string" ? raw.geo_method : undefined,
    observations,
  };
}

export interface CountryClimate {
  iso3: string;
  latest: NasaPowerObservation;
  series: NasaPowerObservation[];
}

export function climateForIso(store: NasaPowerStore, iso3: string): CountryClimate | null {
  const series = store.observations
    .filter((o) => o.iso3 === iso3)
    .slice()
    .sort((a, b) => a.period.localeCompare(b.period));
  if (!series.length) return null;
  const latest = series[series.length - 1];
  if (latest.t2m_c == null && latest.prectotcorr_mm == null) return null;
  return { iso3, latest, series };
}

export async function loadNasaPowerStore(url = NASA_POWER_URL): Promise<NasaPowerStore> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`NASA_POWER: HTTP ${r.status}`);
  return parseNasaPowerStore(await r.json());
}
