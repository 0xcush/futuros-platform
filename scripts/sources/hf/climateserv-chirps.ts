/**
 * ClimateSERV CHIRPS daily rainfall — isolated module.
 *
 * License text on ClimateSERV is thin. This file is the only CHIRPS surface
 * so a legal hold is `HF_SKIP_CHIRPS=1` (or dropping this adapter from the
 * daily feed list) and does not block NASA POWER.
 *
 * Async: dump featureids (layerid=country) → submit → poll → fetch.
 * Country polygons via WMS GetFeatureInfo at each capital (the live dump
 * path on 24 Aug 2026; WFS exposes geometry only). Daily mm; CHIRPS covers
 * 50°S–50°N so every Atlas ISO3 is in range.
 *
 * https://climateserv.servirglobal.net/develop-api
 */
import { fetchJson, fetchText, ISO3_COUNTRIES, mapLimit, sleep } from "../lib";
import { CAPITAL_POINTS } from "./capitals";
import { CHIRPS_FEATURE_ID_SEED } from "./featureids";
import {
  type HfAdapter,
  type HfAdapterResult,
  type HfObservation,
  periodToTs,
} from "./types";

const CS = "https://climateserv.servirglobal.net";
const MAP = `${CS}/servirmap_102100/`;
const VERSION = "chirps-daily-v0";
const POLL_MS = 2_000;
const POLL_TRIES = 45;

export function lonLatToWebMercator(lon: number, lat: number): { x: number; y: number } {
  const x = (lon * 20037508.342789244) / 180;
  const y =
    Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * (20037508.342789244 / Math.PI);
  return { x, y };
}

export function featureInfoUrl(lat: number, lon: number): string {
  const { x, y } = lonLatToWebMercator(lon, lat);
  const pad = 50_000;
  const q = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: "1.3.0",
    REQUEST: "GetFeatureInfo",
    LAYERS: "country",
    QUERY_LAYERS: "country",
    CRS: "EPSG:102100",
    BBOX: `${x - pad},${y - pad},${x + pad},${y + pad}`,
    WIDTH: "101",
    HEIGHT: "101",
    I: "50",
    J: "50",
    INFO_FORMAT: "application/json",
    callback: "cb",
    FEATURE_COUNT: "5",
  });
  return `${MAP}?${q.toString()}`;
}

/** Parse the JSONP `cb({"data":"49"})` body ClimateSERV returns. */
export function parseFeatureIdJsonp(text: string): string | null {
  const m = text.match(/\{\s*"data"\s*:\s*"?(\d+)"?\s*\}/);
  return m ? m[1] : null;
}

export async function dumpCountryFeatureIds(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await mapLimit([...CAPITAL_POINTS], 3, async (cap) => {
    if (!(ISO3_COUNTRIES as readonly string[]).includes(cap.iso3)) return;
    const url = featureInfoUrl(cap.lat, cap.lon);
    const text = await fetchText(url, { timeoutMs: 30_000 });
    if (!text) {
      console.warn(`  [chirps] feature dump ${cap.iso3}: empty — skipped`);
      return;
    }
    const id = parseFeatureIdJsonp(text);
    if (!id) {
      console.warn(`  [chirps] feature dump ${cap.iso3}: no id — skipped`);
      return;
    }
    out[cap.iso3] = id;
    await sleep(80);
  });
  return out;
}

export function submitUrl(featureId: string, begin: string, end: string): string {
  const q = new URLSearchParams({
    datatype: "0",
    begintime: begin,
    endtime: end,
    intervaltype: "0",
    operationtype: "5",
    layerid: "country",
    featureids: featureId,
  });
  return `${CS}/api/submitDataRequest/?${q.toString()}`;
}

export function parseSubmitId(body: unknown): string | null {
  if (Array.isArray(body) && typeof body[0] === "string" && body[0].length > 8) return body[0];
  if (typeof body === "string") {
    const m = body.match(/[0-9a-f-]{36}/i);
    return m ? m[0] : null;
  }
  return null;
}

function mdY(d: Date): string {
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${mm}/${dd}/${d.getUTCFullYear()}`;
}

/** ClimateSERV request + response dates are MM/DD/YYYY (US), not D/M/Y. */
export function parseChirpsDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const month = m[1].padStart(2, "0");
  const day = m[2].padStart(2, "0");
  const year = m[3];
  const nMonth = Number(month);
  const nDay = Number(day);
  if (nMonth < 1 || nMonth > 12 || nDay < 1 || nDay > 31) return null;
  return `${year}-${month}-${day}`;
}

export function parseChirpsGranules(
  body: { data?: Array<{ date?: string; value?: Record<string, number> }> } | null,
  iso3: string,
  sourceUrl: string,
  availableTs: string,
): HfObservation[] {
  const granules = body?.data;
  if (!Array.isArray(granules)) return [];
  const out: HfObservation[] = [];
  for (const g of granules) {
    const period = parseChirpsDate(String(g?.date ?? ""));
    if (!period) continue;
    const val = g?.value?.avg ?? g?.value?.average ?? Object.values(g?.value ?? {})[0];
    if (typeof val !== "number" || !Number.isFinite(val)) continue;
    out.push({
      iso3,
      period,
      observation_ts: periodToTs(period),
      available_ts: availableTs,
      source: "CHIRPS",
      version: VERSION,
      source_url: sourceUrl,
      precip_mm: val,
    });
  }
  return out;
}

async function pollAndFetch(jobId: string): Promise<{ data?: Array<{ date?: string; value?: Record<string, number> }> } | null> {
  for (let i = 0; i < POLL_TRIES; i++) {
    const prog = await fetchJson<number[]>(`${CS}/api/getDataRequestProgress/?id=${jobId}`, { retries: 0, timeoutMs: 20_000 });
    const pct = Array.isArray(prog) ? Number(prog[0]) : NaN;
    if (pct === -1) return null;
    if (pct >= 100) {
      return fetchJson(`${CS}/api/getDataFromRequest/?id=${jobId}`, { timeoutMs: 45_000 });
    }
    await sleep(POLL_MS);
  }
  console.warn(`  [chirps] job ${jobId} timed out`);
  return null;
}

export const adapterChirps: HfAdapter = {
  name: "ClimateSERV CHIRPS",
  source: "CHIRPS",
  run: async (): Promise<HfAdapterResult> => {
    if (process.env.HF_SKIP_CHIRPS === "1") {
      console.warn("  [chirps] HF_SKIP_CHIRPS=1 · skipped (legal-hold isolation)");
      return {
        source: "CHIRPS",
        observations: [],
        skipped: true,
        skip_reason: "HF_SKIP_CHIRPS=1",
        coverage_iso3: [],
      };
    }
    const dumpedLive = await dumpCountryFeatureIds();
    const ids = { ...CHIRPS_FEATURE_ID_SEED, ...dumpedLive };
    const dumped = Object.keys(ids).sort();
    console.log(`  [chirps] dumped featureids for ${dumped.length} ISO3`);
    if (!dumped.length) return { source: "CHIRPS", observations: [], coverage_iso3: [] };

    const end = new Date();
    end.setUTCDate(end.getUTCDate() - 2); // CHIRPS NRT lag
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - 2);
    const beginS = mdY(start);
    const endS = mdY(end);
    const availableTs = new Date().toISOString();
    const observations: HfObservation[] = [];

    for (const iso3 of dumped) {
      const url = submitUrl(ids[iso3], beginS, endS);
      const submitted = await fetchJson(url, { timeoutMs: 45_000 });
      const jobId = parseSubmitId(submitted);
      if (!jobId) {
        console.warn(`  [chirps] ${iso3}: submit failed — skipped`);
        continue;
      }
      const data = await pollAndFetch(jobId);
      observations.push(...parseChirpsGranules(data, iso3, url, availableTs));
    }
    const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
    console.log(`  [chirps] ${observations.length} daily rows across ${coverage.length} ISO3`);
    return { source: "CHIRPS", observations, coverage_iso3: coverage };
  },
};
