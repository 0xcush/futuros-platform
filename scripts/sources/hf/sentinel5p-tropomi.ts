/**
 * Sentinel-5P TROPOMI · daily country-mean CO total column and NO2
 * tropospheric column (wave I). Keyless mirror of the gated CDSE_CREDENTIALS
 * path (Copernicus Data Space Ecosystem needs an account + OAuth token for
 * downloads; this adapter needs neither).
 *
 * Endpoint (verified live 30 Sep 2026): the AWS Open Data Registry bucket
 * "Sentinel-5P Level 2" (s3://meeo-s5p), readable anonymously over HTTPS:
 *   GET https://meeo-s5p.s3.amazonaws.com/?list-type=2&prefix=OFFL/{PRODUCT}/{YYYY}/{MM}/{DD}/
 *   GET https://meeo-s5p.s3.amazonaws.com/OFFL/{PRODUCT}/{YYYY}/{MM}/{DD}/S5P_OFFL_{PRODUCT}_{start}_{end}_{orbit}_{coll}_{proc}_{prod}.nc
 * Each orbit file is a 170-600 MB netCDF4 swath. We never download it: the
 * HDF5 reader in s5p-hdf5.ts issues HTTP Range reads for four variables
 * (qa_value, latitude, longitude, the column), ~5.8 MB per CO orbit and
 * ~11 MB per NO2 orbit. The bucket layout and the netCDF variable names are
 * not an API contract, so both are behind parser guards
 * (`S5pShapeError`, `S5pHdf5Error`) that fail loudly instead of guessing.
 *
 * Method (aggregates only, no imputation):
 *   1. Take the newest OFFL day whose orbits fully cover the LAC daytime
 *      window 14:00-23:30 UTC (TROPOMI crosses at ~13:30 local solar time).
 *      A day with a gap in that window, or with any orbit that fails to read,
 *      is skipped whole: a partial day would bias country means.
 *   2. Keep pixels with the Product User Manual quality filter
 *      (CO: qa_value > 0.5; NO2 tropospheric: qa_value > 0.75), drop fill
 *      values (9.96921e36) and qa fill (255).
 *   3. Assign each pixel centre to a country by point-in-polygon against
 *      public/geo/boundaries/countries.geojson (Natural Earth 50m, CC0).
 *   4. country-day = unweighted mean of the retained pixels over all LAC
 *      orbits of that UTC day; emitted only when >= S5P_MIN_PIXELS pixels
 *      survive. Cloud cover removes pixels, so a cloudy day describes the
 *      clear-sky part of the country only; `s5p_pixels` is published with
 *      every value so consumers can judge.
 * Units: CO in mol/m² (the product unit); NO2 converted to µmol/m²
 * (x 1e6) so values are readable. No other transformation.
 *
 * License: Copernicus Sentinel data, free and open under the Legal Notice on
 * the use of Copernicus Sentinel Data and Service Information (EU Delegated
 * Regulation 1159/2013); commercial and non-commercial reuse allowed with
 * attribution: "Contains modified Copernicus Sentinel data {year}".
 *
 * HF layer (daily, not year-grained). Stays unpublished behind the HF
 * publish gate until the operator opens it.
 */
import { readFileSync } from "node:fs";
import { mapLimit } from "../lib";
import { S5pHdf5Error, S5pHdf5File, type RangeSource, httpRangeSource } from "./s5p-hdf5";
import { type HfAdapter, type HfAdapterResult, type HfObservation, type HfSource, periodToTs, ymd } from "./types";

/** Integrator adds both keys to HF_SOURCES; the double cast keeps this file compiling before that. */
export const S5P_CO_SOURCE: HfSource = "SENTINEL5P_CO";
export const S5P_NO2_SOURCE: HfSource = "SENTINEL5P_NO2";
export const S5P_VERSION = "s5p-offl-l2-country-mean-v1";
export const GEO_METHOD_S5P = "country-polygon-pixel-mean";
export const S5P_BUCKET = "https://meeo-s5p.s3.amazonaws.com";
export const S5P_REGISTRY_URL = "https://registry.opendata.aws/sentinel5p/";
export const S5P_ATTRIBUTION = "Contains modified Copernicus Sentinel data";
export const S5P_MIN_PIXELS = 25;
/** Days emitted per run (newest complete days). The store prunes daily rows at 90 days. */
export const S5P_DAYS = 2;
/** How far back to search for complete OFFL days (the mirror lags ~5-10 days). */
export const S5P_SEARCH_DAYS = 21;
/** LAC daytime overpass window, minutes after 00:00 UTC. */
export const S5P_WINDOW_UTC_MIN: readonly [number, number] = [14 * 60, 23 * 60 + 30];
/** Fast reject box around LAC before point-in-polygon. */
const LAC_BOX = { south: -60, north: 35, west: -120, east: -30 };

export type S5pProductKey = "co" | "no2";

export interface S5pProduct {
  key: S5pProductKey;
  source: HfSource;
  code: string;
  variable: string;
  /** Raw qa_value (0-100, scale 0.01) must be strictly greater than this. */
  qaRawMin: number;
  field: "co_column_mol_m2" | "no2_trop_column_umol_m2";
  multiplier: number;
  label: string;
}

export const S5P_PRODUCTS: Record<S5pProductKey, S5pProduct> = {
  co: {
    key: "co",
    source: S5P_CO_SOURCE,
    code: "L2__CO____",
    variable: "carbonmonoxide_total_column",
    qaRawMin: 50,
    field: "co_column_mol_m2",
    multiplier: 1,
    label: "CO total column",
  },
  no2: {
    key: "no2",
    source: S5P_NO2_SOURCE,
    code: "L2__NO2___",
    variable: "nitrogendioxide_tropospheric_column",
    qaRawMin: 75,
    field: "no2_trop_column_umol_m2",
    multiplier: 1e6,
    label: "NO2 tropospheric column",
  },
};

/** Metric fields this adapter writes. Integrator adds them to HfObservation as optional. */
export type S5pObservation = HfObservation & {
  co_column_mol_m2?: number;
  no2_trop_column_umol_m2?: number;
  /** Quality-filtered pixels averaged into the value. */
  s5p_pixels?: number;
  /** Absolute orbit numbers that contributed (each is one exact file GET). */
  s5p_orbits?: number[];
  /** Processor version from the file name, e.g. "020901". */
  s5p_processor?: string;
};

export class S5pShapeError extends Error {
  constructor(msg: string) {
    super(`[sentinel5p] PARSER GUARD: ${msg}`);
    this.name = "S5pShapeError";
  }
}

// ---------------------------------------------------------------- listing

export interface S5pFile {
  key: string;
  url: string;
  size: number;
  start: Date;
  end: Date;
  orbit: number;
  collection: string;
  processor: string;
  production: string;
}

export function s5pDayPrefix(product: S5pProduct, day: string): string {
  const [y, m, d] = day.split("-");
  return `OFFL/${product.code}/${y}/${m}/${d}/`;
}

export function s5pListUrl(product: S5pProduct, day: string): string {
  return `${S5P_BUCKET}/?list-type=2&prefix=${s5pDayPrefix(product, day)}`;
}

const FILE_RE =
  /^S5P_OFFL_(L2__[A-Z0-9_]{6})_(\d{8}T\d{6})_(\d{8}T\d{6})_(\d{5})_(\d{2})_(\d{6})_(\d{8}T\d{6})\.nc$/;

function compactTs(s: string): Date {
  return new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}Z`);
}

/**
 * Parse one S3 ListObjectsV2 page. Throws S5pShapeError when the body is not
 * a ListBucketResult, is truncated (a day holds ~15 orbits, never 1000), or a
 * key under the prefix does not match the TROPOMI file-name convention.
 * Keeps the newest production of each orbit.
 */
export function parseS5pListing(xml: string, product: S5pProduct): S5pFile[] {
  if (!/<ListBucketResult[\s>]/.test(xml)) throw new S5pShapeError("listing body is not an S3 ListBucketResult");
  if (/<IsTruncated>true<\/IsTruncated>/.test(xml)) throw new S5pShapeError("listing unexpectedly truncated");
  const byOrbit = new Map<number, S5pFile>();
  for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const key = /<Key>([^<]+)<\/Key>/.exec(m[1])?.[1];
    const size = Number(/<Size>(\d+)<\/Size>/.exec(m[1])?.[1]);
    if (!key) throw new S5pShapeError("listing entry without <Key>");
    const name = key.split("/").pop() ?? "";
    const f = FILE_RE.exec(name);
    if (!f) throw new S5pShapeError(`unexpected object name ${JSON.stringify(name)}`);
    if (f[1] !== product.code) throw new S5pShapeError(`object ${name} is not ${product.code}`);
    const file: S5pFile = {
      key,
      url: `${S5P_BUCKET}/${key}`,
      size,
      start: compactTs(f[2]),
      end: compactTs(f[3]),
      orbit: Number(f[4]),
      collection: f[5],
      processor: f[6],
      production: f[7],
    };
    const prev = byOrbit.get(file.orbit);
    if (!prev || `${file.processor}${file.production}` > `${prev.processor}${prev.production}`) {
      byOrbit.set(file.orbit, file);
    }
  }
  return [...byOrbit.values()].sort((a, b) => a.start.getTime() - b.start.getTime());
}

/**
 * Orbits overlapping the LAC daytime window of `day`, or null when the
 * listed orbits leave a gap in that window (OFFL processing incomplete).
 */
export function selectLacOrbits(files: S5pFile[], day: string): S5pFile[] | null {
  const t0 = new Date(`${day}T00:00:00Z`).getTime();
  const w0 = t0 + S5P_WINDOW_UTC_MIN[0] * 60_000;
  const w1 = t0 + S5P_WINDOW_UTC_MIN[1] * 60_000;
  const sel = files.filter((f) => f.end.getTime() > w0 && f.start.getTime() < w1);
  let covered = w0;
  for (const f of sel) {
    if (f.start.getTime() > covered + 60_000) return null; // gap > 1 min
    covered = Math.max(covered, f.end.getTime());
  }
  return covered >= w1 ? sel : null;
}

// ---------------------------------------------------------------- geometry

type Ring = number[][];
interface CountryShape {
  iso3: string;
  bbox: [number, number, number, number];
  polygons: Ring[][];
}

export interface CountryIndex {
  countryOf(lat: number, lon: number): string | null;
  isos: string[];
}

interface GeoFeature {
  properties: { iso_a3: string; bbox?: number[] };
  geometry: { type: "Polygon" | "MultiPolygon"; coordinates: unknown };
}

export function buildCountryIndex(geojson: { features: GeoFeature[] }): CountryIndex {
  const shapes: CountryShape[] = [];
  for (const f of geojson.features) {
    const polys = (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates) as Ring[][];
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const p of polys)
      for (const [x, y] of p[0]) {
        if (x < w) w = x;
        if (x > e) e = x;
        if (y < s) s = y;
        if (y > n) n = y;
      }
    shapes.push({ iso3: f.properties.iso_a3, bbox: [w, s, e, n], polygons: polys });
  }
  return {
    isos: shapes.map((s) => s.iso3).sort(),
    countryOf(lat, lon) {
      for (const c of shapes) {
        const [w, s, e, n] = c.bbox;
        if (lon < w || lon > e || lat < s || lat > n) continue;
        for (const poly of c.polygons) {
          if (!inRing(poly[0], lon, lat)) continue;
          let hole = false;
          for (let h = 1; h < poly.length; h++) if (inRing(poly[h], lon, lat)) hole = true;
          if (!hole) return c.iso3;
        }
      }
      return null;
    },
  };
}

function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

let cachedIndex: CountryIndex | null = null;
export function loadCountryIndex(): CountryIndex {
  if (!cachedIndex) {
    const path = new URL("../../../public/geo/boundaries/countries.geojson", import.meta.url);
    cachedIndex = buildCountryIndex(JSON.parse(readFileSync(path, "utf8")));
  }
  return cachedIndex;
}

// ---------------------------------------------------------------- aggregation

export interface SwathArrays {
  lat: ArrayLike<number>;
  lon: ArrayLike<number>;
  qa: ArrayLike<number>;
  value: ArrayLike<number>;
}

/** iso3 -> running sum / count, plus per-orbit pixel counts. */
export type S5pAccumulator = Map<string, { sum: number; n: number; byOrbit: Map<number, number> }>;

export function accumulateSwath(
  acc: S5pAccumulator,
  sw: SwathArrays,
  product: S5pProduct,
  orbit: number,
  index: CountryIndex,
): number {
  const len = sw.lat.length;
  if (sw.lon.length !== len || sw.qa.length !== len || sw.value.length !== len) {
    throw new S5pShapeError(`swath arrays differ in length (${len}/${sw.lon.length}/${sw.qa.length}/${sw.value.length})`);
  }
  let kept = 0;
  for (let i = 0; i < len; i++) {
    const q = sw.qa[i];
    if (!(q > product.qaRawMin && q <= 100)) continue;
    const v = sw.value[i];
    if (!Number.isFinite(v) || Math.abs(v) > 1e30) continue;
    const la = sw.lat[i];
    const lo = sw.lon[i];
    if (!(la >= LAC_BOX.south && la <= LAC_BOX.north && lo >= LAC_BOX.west && lo <= LAC_BOX.east)) continue;
    const iso = index.countryOf(la, lo);
    if (!iso) continue;
    let a = acc.get(iso);
    if (!a) acc.set(iso, (a = { sum: 0, n: 0, byOrbit: new Map() }));
    a.sum += v;
    a.n++;
    a.byOrbit.set(orbit, (a.byOrbit.get(orbit) ?? 0) + 1);
    kept++;
  }
  return kept;
}

function sig4(v: number): number {
  return Number(v.toPrecision(4));
}

export function finalizeCountryDays(
  acc: S5pAccumulator,
  product: S5pProduct,
  day: string,
  files: S5pFile[],
  availableTs: string,
  minPixels: number = S5P_MIN_PIXELS,
): S5pObservation[] {
  const byOrbit = new Map(files.map((f) => [f.orbit, f]));
  const out: S5pObservation[] = [];
  for (const [iso3, a] of [...acc.entries()].sort(([x], [y]) => x.localeCompare(y))) {
    if (a.n < minPixels) continue;
    const orbits = [...a.byOrbit.entries()].sort((x, y) => y[1] - x[1]);
    const main = byOrbit.get(orbits[0][0]);
    if (!main) throw new S5pShapeError(`orbit ${orbits[0][0]} not in the day's file list`);
    const obs: S5pObservation = {
      iso3,
      period: day,
      observation_ts: periodToTs(day),
      available_ts: availableTs,
      source: product.source,
      version: S5P_VERSION,
      source_url: main.url,
      geo_method: GEO_METHOD_S5P,
      s5p_pixels: a.n,
      s5p_orbits: orbits.map(([o]) => o).sort((x, y) => x - y),
      s5p_processor: main.processor,
    };
    obs[product.field] = sig4((a.sum / a.n) * product.multiplier);
    out.push(obs);
  }
  return out;
}

/** Read the four variables of one orbit file and fold them into `acc`. */
export async function readOrbitInto(
  acc: S5pAccumulator,
  src: RangeSource,
  product: S5pProduct,
  orbit: number,
  index: CountryIndex,
): Promise<number> {
  const f = await S5pHdf5File.open(src);
  const read = async (name: string) => {
    const { info, data } = await f.readDataset(`PRODUCT/${name}`);
    return { info, data };
  };
  const [lat, lon, qa, val] = await Promise.all([
    read("latitude"),
    read("longitude"),
    read("qa_value"),
    read(product.variable),
  ]);
  if (qa.info.dtype.kind !== "uint" || qa.info.dtype.size !== 1) {
    throw new S5pShapeError(`qa_value is ${qa.info.dtype.kind}${qa.info.dtype.size * 8}, expected uint8 (scale 0.01)`);
  }
  for (const d of [lat, lon, val]) {
    if (d.info.dtype.kind !== "float") throw new S5pShapeError(`expected float variable, got ${d.info.dtype.kind}`);
  }
  const shape = lat.info.shape.join("x");
  for (const d of [lon, qa, val]) {
    if (d.info.shape.join("x") !== shape) throw new S5pShapeError(`shape mismatch ${d.info.shape.join("x")} vs ${shape}`);
  }
  return accumulateSwath(acc, { lat: lat.data, lon: lon.data, qa: qa.data, value: val.data }, product, orbit, index);
}

// ---------------------------------------------------------------- run

async function fetchListing(url: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.ok) return await res.text();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
  }
  return null;
}

export interface S5pRunOptions {
  days?: number;
  searchDays?: number;
  concurrency?: number;
  now?: Date;
  /** Override for tests / probes; default reads over HTTP Range. */
  sourceFor?: (file: S5pFile) => RangeSource;
  listing?: (url: string) => Promise<string | null>;
  index?: CountryIndex;
}

export async function runSentinel5p(product: S5pProduct, opts: S5pRunOptions = {}): Promise<HfAdapterResult> {
  const now = opts.now ?? new Date();
  const want = opts.days ?? S5P_DAYS;
  const index = opts.index ?? loadCountryIndex();
  const listing = opts.listing ?? fetchListing;
  let bytes = 0;
  const sourceFor = opts.sourceFor ?? ((f: S5pFile) => httpRangeSource(f.url, { onBytes: (n) => (bytes += n) }));
  const observations: S5pObservation[] = [];
  let done = 0;
  let guardTrips = 0;
  let notYet = 0;
  const tag = `[sentinel5p-${product.key}]`;

  for (let back = 1; back <= (opts.searchDays ?? S5P_SEARCH_DAYS) && done < want; back++) {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - back);
    const day = ymd(d);
    const xml = await listing(s5pListUrl(product, day));
    if (xml == null) {
      console.warn(`  ${tag} ${day}: listing unreachable, skipped`);
      continue;
    }
    let files: S5pFile[];
    try {
      files = parseS5pListing(xml, product);
    } catch (e) {
      guardTrips++;
      console.error((e as Error).message, `(${s5pListUrl(product, day)})`);
      continue;
    }
    if (!files.length) {
      notYet++;
      continue; // not yet mirrored
    }
    const lac = selectLacOrbits(files, day);
    if (!lac) {
      console.warn(`  ${tag} ${day}: ${files.length} orbits listed but the 14:00-23:30 UTC window has a gap, skipped`);
      continue;
    }
    const acc: S5pAccumulator = new Map();
    let failed = false;
    await mapLimit(lac, opts.concurrency ?? 3, async (f) => {
      try {
        await readOrbitInto(acc, sourceFor(f), product, f.orbit, index);
      } catch (e) {
        failed = true;
        if (e instanceof S5pHdf5Error || e instanceof S5pShapeError) guardTrips++;
        console.error(`  ${tag} orbit ${f.orbit}: ${(e as Error).message} (${f.url})`);
      }
    });
    if (failed) {
      console.error(`  ${tag} ${day}: at least one LAC orbit failed, whole day omitted (no partial country means)`);
      continue;
    }
    const availableTs = lac
      .map((f) => compactTs(f.production).toISOString())
      .sort()
      .pop() as string;
    const rows = finalizeCountryDays(acc, product, day, lac, availableTs);
    observations.push(...rows);
    done++;
    console.log(`  ${tag} ${day}: ${lac.length} orbits · ${rows.length} countries >= ${S5P_MIN_PIXELS} px`);
  }
  if (notYet) console.log(`  ${tag} ${notYet} newer day(s) not yet on the mirror`);
  if (guardTrips) {
    console.error(`  ${tag} parser guard tripped ${guardTrips} time(s): mirror layout or file format changed`);
  }
  const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
  console.log(
    `  ${tag} ${observations.length} country-days · ${coverage.length} ISO3 · ${(bytes / 1e6).toFixed(1)} MB range-read`,
  );
  return { source: product.source, observations, coverage_iso3: coverage };
}

export const adapterSentinel5pCo: HfAdapter = {
  name: "Sentinel-5P TROPOMI CO (AWS meeo-s5p, country mean)",
  source: S5P_CO_SOURCE,
  run: () => runSentinel5p(S5P_PRODUCTS.co),
};

export const adapterSentinel5pNo2: HfAdapter = {
  name: "Sentinel-5P TROPOMI NO2 (AWS meeo-s5p, country mean)",
  source: S5P_NO2_SOURCE,
  run: () => runSentinel5p(S5P_PRODUCTS.no2),
};
