/**
 * OpenAQ public S3 archive · daily country PM2.5 / PM10 from station-hourly
 * measurements (wave I). Keyless mirror of the gated OPENAQ_API_KEY v3 API.
 *
 * Endpoint (verified live 30 Sep 2026): OpenAQ's own AWS Open Data bucket,
 * readable anonymously over plain HTTPS:
 *   GET https://openaq-data-archive.s3.amazonaws.com/records/csv.gz/
 *       locationid={id}/year={YYYY}/month={MM}/location-{id}-{YYYYMMDD}.csv.gz
 * One gzipped CSV per location per day. Header (9 columns, fixed):
 *   "location_id","sensors_id","location","datetime","lat","lon","parameter","units","value"
 * The bucket lags the v3 API by ~3-4 days. It has NO keyless country index,
 * so the LATAM station list is a committed artifact
 * (openaq-archive-stations.json) produced by openaq-archive-index.ts
 * (ListObjectsV2 over every locationid prefix, first CSV row for lat/lon,
 * point-in-polygon against public/geo/boundaries/countries.geojson).
 *
 * The CSV layout is not an API contract (docs describe the bucket, not a
 * schema). `parseArchiveCsv` is a parser guard: any header drift throws
 * `OpenaqArchiveShapeError`, and the adapter reports it loudly
 * (console.error, affected station-days omitted) instead of guessing.
 *
 * Method (aggregates only, no imputation):
 *   1. station-day = mean of that day's hourly values for a sensor, only when
 *      >= 18 of 24 hours are present (75 % completeness, the WHO / US EPA
 *      daily-mean convention). Values < 0 or > 1000 µg/m³ are instrument
 *      error codes and are dropped; units other than µg/m³ are ignored.
 *   2. several sensors of one parameter at a location are averaged.
 *   3. country-day = unweighted mean of station-days, emitted only when
 *      >= OPENAQ_MIN_STATIONS stations report. No population weighting;
 *      the value describes the monitored sites, not national exposure.
 * Missing files (403/404 from S3) mean "no data that day", never zero.
 *
 * Why HF and not country_series: the archive is daily and only ~3 years of
 * station history are reliably dense; the station index (Sep 2026) finds 448
 * active LATAM stations in 14 geos, of which 9 clear the 3-station daily
 * floor. The station mix combines government reference networks (e.g.
 * SINCA Chile, Rio de Janeiro MonitorAr, Lima) with community low-cost
 * sensor networks (e.g. Sustenta Honduras, Paraguay community sites), so values describe monitored sites,
 * not national exposure. Stays unpublished behind the HF publish gate until
 * the operator opens it. The annual country_series stays with the keyed
 * adapterOpenAQ (adapters.ts, reference monitors only).
 *
 * License: the AWS Open Data registry entry for OpenAQ states "License:
 * Varies, depends on data provider"; OpenAQ passes through each agency's
 * terms. Cite OpenAQ plus the originating network (e.g. SINCA, Chile).
 * Only daily aggregates are emitted; no raw hourly rows are stored.
 */
import { ISO3_COUNTRIES, mapLimit } from "../lib";
import stationIndex from "./openaq-archive-stations.json";
import {
  type HfAdapter,
  type HfAdapterResult,
  type HfObservation,
  type HfSource,
  periodToTs,
} from "./types";

/** Integrator adds "OPENAQ_ARCHIVE" to HF_SOURCES; the double cast keeps this file compiling before that. */
export const OPENAQ_ARCHIVE_SOURCE = "OPENAQ_ARCHIVE" as string as HfSource;
export const OPENAQ_ARCHIVE_VERSION = "openaq-archive-daily-v1";
export const GEO_METHOD_OPENAQ_STATIONS = "station-mean";
export const OPENAQ_ARCHIVE_BASE = "https://openaq-data-archive.s3.amazonaws.com";
export const OPENAQ_ARCHIVE_REGISTRY_URL =
  "https://raw.githubusercontent.com/awslabs/open-data-registry/main/datasets/openaq.yaml";

export const OPENAQ_EXPECTED_HEADER = [
  "location_id",
  "sensors_id",
  "location",
  "datetime",
  "lat",
  "lon",
  "parameter",
  "units",
  "value",
] as const;

export const OPENAQ_MIN_HOURS = 18;
export const OPENAQ_MIN_STATIONS = 3;
/** Days fetched per run, ending at the newest archived day (store prunes at 90). */
export const OPENAQ_WINDOW_DAYS = 30;
/** The archive lags ~3-4 days; the newest day we ask for is today - LAG. */
export const OPENAQ_LAG_DAYS = 3;
export const OPENAQ_MAX_UGM3 = 1000;

export type OpenaqParam = "pm25" | "pm10";
export const OPENAQ_PARAMS: readonly OpenaqParam[] = ["pm25", "pm10"];

/** Metric fields this adapter writes. Integrator adds them to HfObservation as optional. */
export type OpenaqArchiveObservation = HfObservation & {
  pm25_ugm3?: number;
  pm10_ugm3?: number;
  n_stations_pm25?: number;
  n_stations_pm10?: number;
  /** OpenAQ location ids that contributed (any parameter); each maps to one exact day-file GET. */
  openaq_location_ids?: number[];
};

export interface OpenaqStation {
  id: number;
  iso3: string;
  name: string;
  lat: number;
  lon: number;
  params: string[];
}

export interface OpenaqStationIndex {
  built_at: string;
  method: string;
  scanned_locations: number;
  stations: OpenaqStation[];
}

export class OpenaqArchiveShapeError extends Error {
  constructor(msg: string) {
    super(`[openaq-archive] PARSER GUARD: ${msg}`);
    this.name = "OpenaqArchiveShapeError";
  }
}

/** Exact keyless GET for one location-day. This is what `source_url` cites. */
export function openaqDayUrl(locationId: number, ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new Error(`bad ymd ${ymd}`);
  const [y, m, d] = ymd.split("-");
  return `${OPENAQ_ARCHIVE_BASE}/records/csv.gz/locationid=${locationId}/year=${y}/month=${m}/location-${locationId}-${y}${m}${d}.csv.gz`;
}

/** Keyless S3 ListObjectsV2 for one location-month (used by the index builder). */
export function openaqMonthListUrl(locationId: number, year: number, month: number): string {
  const mm = String(month).padStart(2, "0");
  return `${OPENAQ_ARCHIVE_BASE}/?list-type=2&prefix=records/csv.gz/locationid=${locationId}/year=${year}/month=${mm}/`;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

export interface OpenaqRow {
  location_id: number;
  sensors_id: number;
  location: string;
  datetime: string;
  lat: number;
  lon: number;
  parameter: string;
  units: string;
  value: number | null;
}

/** Parse one day-file. Throws OpenaqArchiveShapeError on header / column drift. */
export function parseArchiveCsv(text: string): OpenaqRow[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) throw new OpenaqArchiveShapeError("empty body");
  const header = splitCsvLine(lines[0]).map((h) => h.trim());
  if (header.join(",") !== OPENAQ_EXPECTED_HEADER.join(",")) {
    throw new OpenaqArchiveShapeError(`header drift: got [${header.join(",")}]`);
  }
  const rows: OpenaqRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const c = splitCsvLine(lines[i]);
    if (c.length !== OPENAQ_EXPECTED_HEADER.length) {
      throw new OpenaqArchiveShapeError(`row ${i} has ${c.length} columns`);
    }
    const locationId = Number(c[0]);
    const sensorsId = Number(c[1]);
    if (!Number.isInteger(locationId) || !Number.isInteger(sensorsId)) {
      throw new OpenaqArchiveShapeError(`row ${i} non-integer ids (${c[0]}, ${c[1]})`);
    }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}([+-]\d{2}:\d{2}|Z)$/.test(c[3])) {
      throw new OpenaqArchiveShapeError(`row ${i} datetime not ISO-8601 (${c[3]})`);
    }
    const v = c[8].trim() === "" ? null : Number(c[8]);
    rows.push({
      location_id: locationId,
      sensors_id: sensorsId,
      location: c[2],
      datetime: c[3],
      lat: Number(c[4]),
      lon: Number(c[5]),
      parameter: c[6].trim().toLowerCase(),
      units: c[7].trim(),
      value: v !== null && Number.isFinite(v) ? v : null,
    });
  }
  return rows;
}

function isUgm3(units: string): boolean {
  const u = units.toLowerCase().replace(/\s/g, "");
  return u === "µg/m³" || u === "μg/m³" || u === "ug/m3" || u === "µg/m3" || u === "μg/m3";
}

/**
 * Station-day means for one location-day file. Returns a value per parameter
 * only when a sensor has >= OPENAQ_MIN_HOURS valid hourly values; multiple
 * qualifying sensors are averaged. Never imputes.
 */
export function stationDailyMeans(rows: OpenaqRow[]): Partial<Record<OpenaqParam, number>> {
  const bySensor = new Map<string, { param: OpenaqParam; hours: Set<string>; sum: number; n: number }>();
  for (const r of rows) {
    if (!(OPENAQ_PARAMS as readonly string[]).includes(r.parameter)) continue;
    if (!isUgm3(r.units)) continue;
    if (r.value === null || r.value < 0 || r.value > OPENAQ_MAX_UGM3) continue;
    const key = `${r.parameter}|${r.sensors_id}`;
    let s = bySensor.get(key);
    if (!s) {
      s = { param: r.parameter as OpenaqParam, hours: new Set(), sum: 0, n: 0 };
      bySensor.set(key, s);
    }
    const hour = r.datetime.slice(0, 13);
    if (s.hours.has(hour)) continue; // duplicate hour: keep the first
    s.hours.add(hour);
    s.sum += r.value;
    s.n += 1;
  }
  const acc: Record<string, number[]> = {};
  for (const s of bySensor.values()) {
    if (s.n < OPENAQ_MIN_HOURS) continue;
    (acc[s.param] ??= []).push(s.sum / s.n);
  }
  const out: Partial<Record<OpenaqParam, number>> = {};
  for (const p of OPENAQ_PARAMS) {
    const xs = acc[p];
    if (xs && xs.length) out[p] = round2(xs.reduce((a, b) => a + b, 0) / xs.length);
  }
  return out;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

export interface StationDay {
  iso3: string;
  location_id: number;
  day: string;
  means: Partial<Record<OpenaqParam, number>>;
}

/** Country-day aggregation over station-days. Drops country-days below the station floor. */
export function aggregateCountryDays(
  stationDays: StationDay[],
  availableTs: string,
  minStations = OPENAQ_MIN_STATIONS,
): OpenaqArchiveObservation[] {
  const groups = new Map<string, StationDay[]>();
  for (const sd of stationDays) {
    const k = `${sd.iso3}|${sd.day}`;
    const g = groups.get(k);
    if (g) g.push(sd);
    else groups.set(k, [sd]);
  }
  const out: OpenaqArchiveObservation[] = [];
  for (const [k, g] of groups) {
    const [iso3, day] = k.split("|");
    if (!(ISO3_COUNTRIES as readonly string[]).includes(iso3)) continue;
    const obs: OpenaqArchiveObservation = {
      iso3,
      period: day,
      observation_ts: periodToTs(day),
      available_ts: availableTs,
      source: OPENAQ_ARCHIVE_SOURCE,
      version: OPENAQ_ARCHIVE_VERSION,
      source_url: "",
      geo_method: GEO_METHOD_OPENAQ_STATIONS,
    };
    const contributing = new Set<number>();
    let any = false;
    for (const p of OPENAQ_PARAMS) {
      const xs = g.filter((sd) => typeof sd.means[p] === "number");
      if (xs.length < minStations) continue;
      const mean = xs.reduce((a, sd) => a + (sd.means[p] as number), 0) / xs.length;
      if (p === "pm25") {
        obs.pm25_ugm3 = round2(mean);
        obs.n_stations_pm25 = xs.length;
      } else {
        obs.pm10_ugm3 = round2(mean);
        obs.n_stations_pm10 = xs.length;
      }
      for (const sd of xs) contributing.add(sd.location_id);
      any = true;
    }
    if (!any) continue;
    const ids = [...contributing].sort((a, b) => a - b);
    obs.openaq_location_ids = ids;
    obs.source_url = openaqDayUrl(ids[0], day);
    out.push(obs);
  }
  return out.sort((a, b) => a.iso3.localeCompare(b.iso3) || a.period.localeCompare(b.period));
}

export function windowDays(now: Date, days = OPENAQ_WINDOW_DAYS, lag = OPENAQ_LAG_DAYS): string[] {
  const out: string[] = [];
  for (let i = lag + days - 1; i >= lag; i--) {
    out.push(new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10));
  }
  return out;
}

export function loadStations(): OpenaqStation[] {
  const idx = stationIndex as unknown as OpenaqStationIndex;
  if (!idx || !Array.isArray(idx.stations)) throw new Error("[openaq-archive] station index missing");
  return idx.stations.filter(
    (s) =>
      (ISO3_COUNTRIES as readonly string[]).includes(s.iso3) &&
      s.params.some((p) => (OPENAQ_PARAMS as readonly string[]).includes(p)),
  );
}

/** gunzip'd text of one day-file; null when absent (403/404) or dead. Never throws. */
async function fetchDayFile(url: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.status === 403 || res.status === 404) return null;
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        const { gunzipSync } = await import("node:zlib");
        return gunzipSync(buf).toString("utf8");
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }
  return null;
}

export async function runOpenaqArchive(
  now: Date = new Date(),
  opts: { days?: number; concurrency?: number; stations?: OpenaqStation[] } = {},
): Promise<HfAdapterResult> {
  const availableTs = now.toISOString();
  const stations = opts.stations ?? loadStations();
  const days = windowDays(now, opts.days ?? OPENAQ_WINDOW_DAYS);
  const jobs: Array<{ st: OpenaqStation; day: string }> = [];
  for (const st of stations) for (const day of days) jobs.push({ st, day });
  const stationDays: StationDay[] = [];
  let files = 0;
  let guardTrips = 0;
  await mapLimit(jobs, opts.concurrency ?? 32, async ({ st, day }) => {
    const text = await fetchDayFile(openaqDayUrl(st.id, day));
    if (text === null) return;
    files++;
    try {
      const rows = parseArchiveCsv(text);
      const means = stationDailyMeans(rows);
      if (Object.keys(means).length) stationDays.push({ iso3: st.iso3, location_id: st.id, day, means });
    } catch (e) {
      guardTrips++;
      if (guardTrips <= 5) console.error((e as Error).message, `(${openaqDayUrl(st.id, day)})`);
    }
  });
  if (guardTrips) {
    console.error(`  [openaq-archive] parser guard tripped on ${guardTrips} file(s): archive shape changed, those station-days omitted`);
  }
  const observations = aggregateCountryDays(stationDays, availableTs);
  const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
  console.log(
    `  [openaq-archive] ${stations.length} stations × ${days.length} days · ${files} files · ` +
      `${stationDays.length} station-days · ${observations.length} country-days · ${coverage.join(",") || "none"}`,
  );
  return { source: OPENAQ_ARCHIVE_SOURCE, observations, coverage_iso3: coverage };
}

export const adapterOpenaqArchive: HfAdapter = {
  name: "OpenAQ S3 archive (PM2.5/PM10 daily, station mean)",
  source: OPENAQ_ARCHIVE_SOURCE,
  run: () => runOpenaqArchive(),
};
