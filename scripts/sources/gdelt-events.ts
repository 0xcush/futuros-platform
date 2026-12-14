/**
 * gdelt-events.ts — GDELT Events (CAMEO) harvester: the civic-activity signal.
 *
 * Complements the GKG *topic* pulse (gkg.ts) with GDELT's *other* export — the
 * **Events 2.0 table** — which is machine-coded political/civic events: protests,
 * strikes, unrest, government↔citizen cooperation & conflict. Each event carries a
 * CAMEO code, a **Goldstein score** (−10 conflict … +10 cooperation), a QuadClass
 * (verbal/material × cooperation/conflict), an article-count salience, and a
 * geocoded action location. Published on the SAME un-throttled CDN as the GKG
 * (`data.gdeltproject.org/gdeltv2/<stamp>.export.CSV.zip`, new file every 15 min),
 * so it reuses the GKG harvest infra (zip inflate, nearest-ADM1 snap, FIPS maps,
 * timestamp window).
 *
 * Honesty: events are GDELT's MACHINE-CODING of news (imperfect — the coded event
 * and the source URL don't always align). We treat this as a directional, method-
 * tagged civic signal, cited to source articles, with aggregates DERIVED from real
 * coded events — never presented as ground-truth counts. A missing/corrupt file is
 * dropped, never thrown.
 *
 * Events 2.0 columns used (1-indexed, verified against a live file):
 *   [2] SQLDATE  [29] EventRootCode  [30] QuadClass  [31] GoldsteinScale
 *   [34] NumArticles  [35] AvgTone  [52] ActionGeo_Type  [54] ActionGeo_CountryCode
 *   [55] ActionGeo_ADM1Code  [57] Lat  [58] Long  [61] SOURCEURL  [1] GlobalEventID
 */

import { mapLimit } from "./lib";
import {
  unzipSingle, nearestAdm1, FIPS_TO_ISO3, LATAM_FIPS,
  latestStamp, stampToMs, msToStamp,
} from "./gkg";

const CDN = "http://data.gdeltproject.org/gdeltv2";
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
/** Window (each hour = four 15-min files). Default ~3 days for civic trends. */
const EVENTS_HOURS = num(process.env.EVENTS_HOURS, 72);
const EVENTS_MAX_FILES = num(process.env.EVENTS_MAX_FILES, 48);
const EVENTS_CONCURRENCY = num(process.env.EVENTS_CONCURRENCY, 4);

// ─── CAMEO EventRootCode → readable category (the 20 CAMEO roots) ──────────────

export const CAMEO_ROOT: Record<number, { es: string; en: string }> = {
  1: { es: "Declaración pública", en: "Public statement" },
  2: { es: "Llamado / petición", en: "Appeal" },
  3: { es: "Intención de cooperar", en: "Intent to cooperate" },
  4: { es: "Consulta", en: "Consult" },
  5: { es: "Cooperación diplomática", en: "Diplomatic cooperation" },
  6: { es: "Cooperación material", en: "Material cooperation" },
  7: { es: "Ayuda / asistencia", en: "Provide aid" },
  8: { es: "Concesión", en: "Yield" },
  9: { es: "Investigación", en: "Investigate" },
  10: { es: "Exigencia", en: "Demand" },
  11: { es: "Desaprobación", en: "Disapprove" },
  12: { es: "Rechazo", en: "Reject" },
  13: { es: "Amenaza", en: "Threaten" },
  14: { es: "Protesta", en: "Protest" },
  15: { es: "Postura de fuerza", en: "Force posture" },
  16: { es: "Ruptura de relaciones", en: "Reduce relations" },
  17: { es: "Coerción", en: "Coerce" },
  18: { es: "Agresión", en: "Assault" },
  19: { es: "Enfrentamiento armado", en: "Fight" },
  20: { es: "Violencia masiva", en: "Mass violence" },
};

/** Roots that constitute civic unrest / instability (protest → mass violence). */
export const UNREST_ROOTS = new Set([14, 15, 17, 18, 19, 20]);
export const PROTEST_ROOT = 14;

// ─── Harvested civic event + result ───────────────────────────────────────────

export interface CivicEvent {
  id: string;
  day: string;            // YYYY-MM-DD
  iso3: string;
  adm1: string | null;    // nearest ADM1 code (sub-national geo), else null
  root: number;           // EventRootCode 1..20
  quad: number;           // QuadClass 1=verbal-coop 2=material-coop 3=verbal-conflict 4=material-conflict
  goldstein: number;      // −10..+10
  articles: number;       // NumArticles (salience)
  tone: number;           // AvgTone
  url: string;
}

export interface CivicHarvest {
  events: CivicEvent[];
  files: number;
  filesOk: number;
  rows: number;
}

function windowStamps(latest: string): string[] {
  const slots = EVENTS_HOURS * 4;
  const stride = Math.max(1, Math.ceil(slots / EVENTS_MAX_FILES));
  const latestMs = stampToMs(latest);
  const out: string[] = [];
  for (let i = 0; i < slots && out.length < EVENTS_MAX_FILES; i += stride) {
    out.push(msToStamp(latestMs - i * 15 * 60_000));
  }
  return out;
}

function parseRow(cols: string[], seen: Set<string>): CivicEvent | null {
  const id = cols[0];
  if (!id || seen.has(id)) return null;              // dedupe across 15-min updates
  const date = cols[1] || "";                        // SQLDATE YYYYMMDD
  if (date.length < 8) return null;
  const fips = cols[53];                             // ActionGeo_CountryCode
  if (!fips || !LATAM_FIPS.has(fips)) return null;
  const iso3 = FIPS_TO_ISO3[fips];
  const root = parseInt(cols[28], 10);               // EventRootCode
  if (!Number.isFinite(root) || root < 1 || root > 20) return null;
  const quad = parseInt(cols[29], 10) || 0;
  const goldstein = parseFloat(cols[30]);
  const articles = parseInt(cols[33], 10) || 1;
  const tone = parseFloat(cols[34]);
  const geoType = parseInt(cols[51], 10) || 0;
  const url = cols[60] || "";
  if (!url) return null;

  // Sub-national action location (city=3 / worldcity=4 / adm1=5) → nearest ADM1.
  let adm1: string | null = null;
  if (geoType >= 3) {
    const lat = parseFloat(cols[56]);
    const lon = parseFloat(cols[57]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) adm1 = nearestAdm1(iso3, lon, lat);
  }

  seen.add(id);
  return {
    id,
    day: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
    iso3,
    adm1,
    root,
    quad,
    goldstein: Number.isFinite(goldstein) ? goldstein : 0,
    articles,
    tone: Number.isFinite(tone) ? tone : 0,
    url,
  };
}

async function fetchFile(stamp: string): Promise<string | null> {
  try {
    const res = await fetch(`${CDN}/${stamp}.export.CSV.zip`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return null;
    return unzipSingle(Buffer.from(await res.arrayBuffer()));
  } catch { return null; }
}

/** Harvest a recent window of Events files → deduped LATAM civic events. */
export async function harvestCivicEvents(): Promise<CivicHarvest> {
  const latest = await latestStamp();
  if (!latest) {
    console.warn("[civic] CDN unreachable (lastupdate.txt)");
    return { events: [], files: 0, filesOk: 0, rows: 0 };
  }
  const stamps = windowStamps(latest);
  console.log(`[civic] harvesting ${stamps.length} Events files (${EVENTS_HOURS}h window) from ${latest} …`);
  const texts = await mapLimit(stamps, EVENTS_CONCURRENCY, fetchFile);

  const seen = new Set<string>();
  const events: CivicEvent[] = [];
  let filesOk = 0, rows = 0;
  for (const text of texts) {
    if (!text) continue;
    filesOk++;
    for (const line of text.split("\n")) {
      if (!line) continue;
      rows++;
      const ev = parseRow(line.split("\t"), seen);
      if (ev) events.push(ev);
    }
  }
  console.log(`[civic] harvested ${events.length} LATAM civic events from ${filesOk}/${stamps.length} files (${rows} rows)`);
  return { events, files: stamps.length, filesOk, rows };
}
