/**
 * Builds scripts/sources/hf/openaq-archive-stations.json: the LATAM station
 * index for the keyless OpenAQ S3 archive (the bucket has no country index).
 *
 *   bun run scripts/sources/hf/openaq-archive-index.ts [--month=2026-09] [--concurrency=96]
 *
 * 1. ListObjectsV2 (delimiter "/") over records/csv.gz/ → every locationid.
 * 2. Per location: list year=Y/month=M; skip locations with no file that month
 *    (inactive). Fetch the newest day-file, parse it through the same
 *    parser guard the adapter uses, read lat/lon/name and the parameters.
 * 3. Point-in-polygon against public/geo/boundaries/countries.geojson
 *    (Natural Earth 50m, the Atlas's own 25 polygons). Stations outside every
 *    polygon are dropped, never snapped.
 * Network-heavy (~56k list calls); run by hand, never from tests or ingest.
 */
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { mapLimit } from "../lib";
import {
  OPENAQ_ARCHIVE_BASE,
  type OpenaqRow,
  type OpenaqStation,
  type OpenaqStationIndex,
  openaqMonthListUrl,
  parseArchiveCsv,
} from "./openaq-archive";

type Ring = number[][];
type Poly = Ring[];
export interface CountryShape {
  iso3: string;
  bbox: [number, number, number, number];
  polys: Poly[];
}

export function pointInRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPoly(lon: number, lat: number, poly: Poly): boolean {
  if (!poly.length || !pointInRing(lon, lat, poly[0])) return false;
  for (let h = 1; h < poly.length; h++) if (pointInRing(lon, lat, poly[h])) return false;
  return true;
}

export function loadCountryShapes(file: string): CountryShape[] {
  const gj = JSON.parse(fs.readFileSync(file, "utf8"));
  return gj.features.map((f: any) => ({
    iso3: f.properties.iso_a3,
    bbox: f.properties.bbox,
    polys: f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates,
  }));
}

export function iso3ForPoint(lon: number, lat: number, shapes: CountryShape[]): string | null {
  for (const s of shapes) {
    const [w, so, e, n] = s.bbox;
    if (lon < w || lon > e || lat < so || lat > n) continue;
    if (s.polys.some((p) => pointInPoly(lon, lat, p))) return s.iso3;
  }
  return null;
}

async function get(url: string): Promise<Response | null> {
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (r.ok || r.status === 403 || r.status === 404) return r;
    } catch {
      // retry
    }
    await new Promise((res) => setTimeout(res, 300 * (a + 1)));
  }
  return null;
}

async function listAllLocationIds(): Promise<number[]> {
  const ids = new Set<number>();
  let token = "";
  for (let page = 0; page < 1000; page++) {
    const u =
      `${OPENAQ_ARCHIVE_BASE}/?list-type=2&delimiter=/&prefix=records/csv.gz/` +
      (token ? `&continuation-token=${encodeURIComponent(token)}` : "");
    const r = await get(u);
    if (!r || !r.ok) throw new Error(`listing failed on page ${page}`);
    const xml = await r.text();
    for (const m of xml.matchAll(/locationid=(\d+)\//g)) ids.add(Number(m[1]));
    const next = xml.match(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/);
    if (!next) break;
    token = next[1].replace(/&amp;/g, "&");
  }
  return [...ids].sort((a, b) => a - b);
}

async function main() {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
  const lagDate = new Date(Date.now() - 3 * 86_400_000);
  const month = arg("month") ?? lagDate.toISOString().slice(0, 7);
  const [year, mon] = month.split("-").map(Number);
  const conc = Number(arg("concurrency") ?? 96);
  const root = path.resolve(import.meta.dir, "..", "..", "..");
  const shapes = loadCountryShapes(path.join(root, "public/geo/boundaries/countries.geojson"));

  const ids = await listAllLocationIds();
  console.log(`[openaq-index] ${ids.length} locations in bucket; probing ${month} at ${conc}-way`);
  const stations: OpenaqStation[] = [];
  let done = 0;
  let active = 0;
  let outside = 0;
  let failed = 0;
  await mapLimit(ids, conc, async (id) => {
    done++;
    if (done % 5000 === 0) console.log(`  ${done}/${ids.length} active=${active} latam=${stations.length}`);
    const lr = await get(openaqMonthListUrl(id, year, mon));
    if (!lr) return void failed++;
    if (!lr.ok) return;
    const keys = [...(await lr.text()).matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]);
    if (!keys.length) return;
    active++;
    const fr = await get(`${OPENAQ_ARCHIVE_BASE}/${keys[keys.length - 1]}`);
    if (!fr || !fr.ok) return void failed++;
    let rows: OpenaqRow[];
    try {
      rows = parseArchiveCsv(gunzipSync(Buffer.from(await fr.arrayBuffer())).toString("utf8"));
    } catch (e) {
      console.error(`  location ${id}: ${(e as Error).message}`);
      return void failed++;
    }
    if (!rows.length) return;
    const { lat, lon, location } = rows[0];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const iso3 = iso3ForPoint(lon, lat, shapes);
    if (!iso3) return void outside++;
    stations.push({
      id,
      iso3,
      name: location,
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
      params: [...new Set(rows.map((r) => r.parameter))].sort(),
    });
  });
  stations.sort((a, b) => a.iso3.localeCompare(b.iso3) || a.id - b.id);
  const out: OpenaqStationIndex = {
    built_at: new Date().toISOString(),
    method:
      `S3 ListObjectsV2 over records/csv.gz/ (${ids.length} locationids); kept locations with >=1 day-file in ${month}; ` +
      "lat/lon from the newest day-file; point-in-polygon vs public/geo/boundaries/countries.geojson (Natural Earth 50m). " +
      `active=${active} failed=${failed} outside-LATAM=${outside}.`,
    scanned_locations: ids.length,
    stations,
  };
  const file = path.join(import.meta.dir, "openaq-archive-stations.json");
  fs.writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
  const byIso: Record<string, number> = {};
  for (const s of stations) byIso[s.iso3] = (byIso[s.iso3] ?? 0) + 1;
  console.log(`[openaq-index] wrote ${stations.length} LATAM stations → ${file}`);
  console.log(JSON.stringify(byIso));
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
