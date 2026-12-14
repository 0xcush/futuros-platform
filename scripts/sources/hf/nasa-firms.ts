/**
 * NASA FIRMS — optional FIRMS_MAP_KEY. Unset → skip cleanly (no fail).
 *
 * Country endpoints returned HTTP 400 on 24 Aug 2026; use /api/area + bbox.
 * Sum n_hotspots + frp by ISO3. Never persist points.
 * https://firms.modaps.eosdis.nasa.gov/api/
 */
import { fetchText, parseCsv } from "../lib";
import { bboxPath, COUNTRY_BBOXES, GEO_METHOD_BBOX } from "./bboxes";
import {
  type HfAdapter,
  type HfAdapterResult,
  type HfObservation,
  periodToTs,
  ymd,
} from "./types";

export const FIRMS_KEY_ENV = "FIRMS_MAP_KEY";
const FIRMS_SOURCE = "VIIRS_SNPP_NRT";
const DAY_RANGE = 1;
const VERSION = "firms-area-viirs-snpp-nrt";

export function firmsAreaUrl(mapKey: string, bbox: string, dayRange = DAY_RANGE): string {
  return `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${mapKey}/${FIRMS_SOURCE}/${bbox}/${dayRange}`;
}

/** Cite the exact GET with MAP_KEY redacted so the secret never lands in git. */
export function citeFirmsUrl(url: string, mapKey: string): string {
  if (!mapKey) return url;
  return url.split(mapKey).join("{MAP_KEY}");
}

export function parseFirmsCsv(text: string): { n_hotspots: number; frp: number } {
  // Invalid MAP_KEY / 400 bodies are not CSV — treat as empty, never throw.
  if (!text || !text.includes("latitude") || text.startsWith("Invalid")) {
    return { n_hotspots: 0, frp: 0 };
  }
  const rows = parseCsv(text);
  let n = 0;
  let frp = 0;
  for (const r of rows) {
    const lat = Number(r.latitude);
    const lon = Number(r.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    n += 1;
    const f = Number(r.frp);
    if (Number.isFinite(f)) frp += f;
  }
  return { n_hotspots: n, frp: Math.round(frp * 100) / 100 };
}

export function firmsKey(): string {
  return (process.env[FIRMS_KEY_ENV] ?? "").trim();
}

export const adapterNasaFirms: HfAdapter = {
  name: "NASA FIRMS",
  source: "NASA_FIRMS",
  run: async (): Promise<HfAdapterResult> => {
    const key = firmsKey();
    if (!key) {
      console.warn("  [firms] FIRMS_MAP_KEY unset · skipped (no fail)");
      return {
        source: "NASA_FIRMS",
        observations: [],
        skipped: true,
        skip_reason: "FIRMS_MAP_KEY unset",
        coverage_iso3: [],
      };
    }
    const period = ymd(new Date());
    const availableTs = new Date().toISOString();
    const observations: HfObservation[] = [];
    for (const box of COUNTRY_BBOXES) {
      const bbox = bboxPath(box);
      const url = firmsAreaUrl(key, bbox);
      const text = await fetchText(url, { timeoutMs: 60_000 });
      if (text == null) {
        console.warn(`  [firms] ${box.iso3}: dead endpoint — skipped`);
        continue;
      }
      const agg = parseFirmsCsv(text);
      // A day with zero hotspots is a real zero, not a gap — keep it.
      observations.push({
        iso3: box.iso3,
        period,
        observation_ts: periodToTs(period),
        available_ts: availableTs,
        source: "NASA_FIRMS",
        version: VERSION,
        source_url: citeFirmsUrl(url, key),
        geo_method: GEO_METHOD_BBOX,
        n_hotspots: agg.n_hotspots,
        frp: agg.frp,
      });
    }
    const coverage = observations.map((o) => o.iso3).sort();
    console.log(`  [firms] ${observations.length} ISO3 aggregates for ${period} (points discarded)`);
    return { source: "NASA_FIRMS", observations, coverage_iso3: coverage };
  },
};
