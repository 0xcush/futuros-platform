/**
 * gkg.ts — GDELT GKG static-file social provider (the un-throttled pulse path).
 *
 * GDELT's DOC API enforces 1 request / 5 seconds and aggressively penalizes IPs
 * that test against it (a penalised IP can 429 for days). Its **GKG 2.1 export**,
 * by contrast, is published as plain CSV.zip files on a CDN
 * (`data.gdeltproject.org/gdeltv2/<YYYYMMDDHHMMSS>.gkg.csv.zip`, a new file every
 * 15 minutes) with **no per-request rate limit**. This provider harvests a recent
 * window of those files ONCE per bake, parses every record, and serves each
 * (pillar × country) cell from the in-memory index — so the whole social bake makes
 * a few dozen plain CDN downloads instead of hundreds of throttled API calls.
 *
 * What the GKG gives us that the DOC API did not:
 *   - **Real ADM1 geo.** Each record's V1LOCATIONS carry GDELT-geocoded lat/long;
 *     we snap sub-national locations to the nearest ADM1 centroid (real geo-coding),
 *     instead of text-matching state names in headlines.
 *   - **GDELT's own theme taxonomy** (V1THEMES) → pillar classification, not a
 *     keyword guess on the title.
 *   - **Real headlines** (<PAGE_TITLE> in V2EXTRASXML) + extracted entity names
 *     (V2.1ALLNAMES) for honest display + topic clustering.
 *   - **Tone** (V1.5TONE) for sentiment.
 *
 * Honesty contract (shared): every post is a real URL + real title (PAGE_TITLE) +
 * real domain; aggregates (volume, tone, per-state counts) are DERIVED from real
 * records, never faked; ADM1 is GDELT's geocoded point snapped to the nearest unit
 * (a real location claim, unlike the DOC path's "mentions that name the state").
 * A missing file / parse error drops that file, never throws.
 *
 * GKG 2.1 column layout (1-indexed, verified against a live file):
 *   [2] date  [4] domain  [5] url  [8] V1THEMES  [10] V1LOCATIONS
 *   [16] V1.5TONE  [24] V2.1ALLNAMES  [27] V2EXTRASXML (<PAGE_TITLE>)
 */

import zlib from "node:zlib";
import { ISO3_TO_FIPS, mapLimit } from "./lib";
import { ADM1_BY_ISO3 } from "../../src/data/adm1-units";

// ─── Tunables (env-overridable; defaults keep downloads bounded) ──────────────

const CDN = "http://data.gdeltproject.org/gdeltv2";
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
/** How many hours back to harvest (each hour = four 15-min files). Default spans
 *  ~5 days so the daily volume series has enough buckets for a velocity z-score. */
const GKG_HOURS = num(process.env.GKG_HOURS, 120);
/** Cap on files actually downloaded; stride is auto-chosen to spread them across
 *  the window (≈12 files/day at the defaults), shared by ALL cells (single harvest). */
const GKG_MAX_FILES = num(process.env.GKG_MAX_FILES, 60);
const GKG_CONCURRENCY = num(process.env.GKG_CONCURRENCY, 4);

// ─── FIPS ⇄ ISO3 (only LATAM scope; bounds harvest memory) ────────────────────

export const FIPS_TO_ISO3: Record<string, string> = {};
for (const [iso3, fips] of Object.entries(ISO3_TO_FIPS)) FIPS_TO_ISO3[fips] = iso3;
export const LATAM_FIPS = new Set(Object.values(ISO3_TO_FIPS));

// ─── Theme → pillar classification (GDELT's own GKG theme taxonomy) ───────────
//
// Each pillar matches a record if ANY of its theme substrings appears in the
// record's V1THEMES. Substrings are chosen to be specific enough to be meaningful
// (GDELT themes are upper-snake tags like ECON_INFLATION, NATURAL_DISASTER,
// EDUCATION, SECURITY_SERVICES). A record may match several pillars (multi-theme).

const PILLAR_THEMES: Record<string, string[]> = {
  salud: ["MEDICAL", "HEALTH", "DISEASE", "INFECT", "PANDEMIC", "EPIDEMIC", "HOSPITAL", "VACCIN", "MENTAL_HEALTH", "MORTALITY", "WB_621_HEALTH"],
  educacion: ["EDUCATION", "SCHOOL", "UNIVERSITY", "LITERACY", "TEACHER", "STUDENT", "WB_470_EDUCATION", "CURRICULUM"],
  "trabajo-economia": ["ECON_", "EMPLOY", "UNEMPLOY", "LABOR", "JOB", "INFLATION", "WAGE", "INFORMAL", "TRADE", "MANUFACTURING", "INDUSTRY", "ENTREPRENEUR", "POVERTY", "GDP", "FISCAL", "TAXATION", "WB_2024_ANTI_CORRUPTION"],
  seguridad: ["SECURITY_SERVICES", "ARREST", "KILL", "CRIME", "ARMEDCONFLICT", "TERROR", "DRUG", "KIDNAP", "TRAFFICKING", "GANG", "HOMICIDE", "VIOLEN", "WEAPON", "POLICE", "EXTORTION"],
  "justicia-estado-derecho": ["TRIAL", "JUDICIAL", "CORRUPTION", "RULE_OF_LAW", "IMPUNITY", "LEGISLATION", "COURT", "PRISON", "LEGAL", "JUSTICE", "CONSTITUTIONAL"],
  "medio-ambiente-clima": ["ENV_", "NATURAL_DISASTER", "CLIMATE", "DEFOREST", "EMISSION", "WATER", "POLLUTION", "WILDFIRE", "DROUGHT", "FLOOD", "BIODIVERSITY", "RENEWABLE", "CARBON", "ECOSYSTEM"],
  infraestructura: ["INFRASTRUCTURE", "TRANSPORT", "ROAD", "BRIDGE", "RAIL", "PORT", "AIRPORT", "BROADBAND", "TELECOM", "ELECTRICITY", "ENERGY", "CONSTRUCTION", "HOUSING", "URBAN"],
  "innovacion-soberania-tecnologica": ["SCIENCE", "TECHNOLOGY", "INNOVATION", "ARTIFICIAL_INTELLIGENCE", "CYBER", "STARTUP", "DIGITAL", "SEMICONDUCTOR", "DATA_CENTER", "ROBOT", "SPACE", "INTERNET"],
  "cohesion-social-inclusion": ["DISCRIMINATION", "ETHNIC", "INDIGENOUS", "GENDER", "MIGRATION", "REFUGEE", "WELFARE", "HUMAN_RIGHTS", "INEQUALITY", "DISABILITY", "MINORITY", "SLUM", "SOC_"],
  "gobernanza-democratica": ["ELECTION", "DEMOCRACY", "GOVERNMENT", "PROTEST", "CONSTITUTION", "LEADER", "POLITICAL_TURMOIL", "GENERAL_GOVERNMENT", "FREEDOM", "CORRUPTION", "CENSORSHIP", "REFERENDUM", "LEGISLATURE"],
};

function pillarsForThemes(themesField: string): string[] {
  if (!themesField) return [];
  const T = themesField.toUpperCase();
  const out: string[] = [];
  for (const [pillar, needles] of Object.entries(PILLAR_THEMES)) {
    if (needles.some((n) => T.includes(n))) out.push(pillar);
  }
  return out;
}

// ─── Nearest ADM1 centroid (real geo from GKG lat/long) ───────────────────────

interface Centroid { code: string; lon: number; lat: number }
const centroidCache = new Map<string, Centroid[]>();
function centroidsFor(iso3: string): Centroid[] {
  const c = centroidCache.get(iso3);
  if (c) return c;
  const units = (ADM1_BY_ISO3[iso3] ?? [])
    .filter((u) => Array.isArray(u.centroid) && u.centroid.length === 2)
    .map((u) => ({ code: u.code, lon: u.centroid[0], lat: u.centroid[1] }));
  centroidCache.set(iso3, units);
  return units;
}
/** Snap a geocoded point to the nearest ADM1 centroid of the country. */
export function nearestAdm1(iso3: string, lon: number, lat: number): string | null {
  const units = centroidsFor(iso3);
  let best: string | null = null;
  let bestD = Infinity;
  for (const u of units) {
    const dLon = (u.lon - lon) * Math.cos((lat * Math.PI) / 180); // crude lon scaling by latitude
    const d = dLon * dLon + (u.lat - lat) * (u.lat - lat);
    if (d < bestD) { bestD = d; best = u.code; }
  }
  return best;
}

// ─── HTML-entity decode for PAGE_TITLE ────────────────────────────────────────

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => safeCp(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCp(parseInt(d, 10)))
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .trim();
}
function safeCp(cp: number): string {
  try { return Number.isFinite(cp) && cp > 0 ? String.fromCodePoint(cp) : ""; } catch { return ""; }
}

// ─── Single-entry ZIP inflate (dependency-free, node:zlib) ────────────────────
//
// GKG .CSV.zip files are a single DEFLATE-stored entry. Parse the local file
// header, slice the compressed bytes, inflate raw. Handles the size-in-header
// case (GDELT's zips) and falls back to inflating up to the central directory.

export function unzipSingle(buf: Buffer): string {
  if (buf.length < 30 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error("not a zip");
  const method = buf.readUInt16LE(8);
  const compSize = buf.readUInt32LE(18);
  const nameLen = buf.readUInt16LE(26);
  const extraLen = buf.readUInt16LE(28);
  const start = 30 + nameLen + extraLen;
  let end = compSize > 0 ? start + compSize : buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), start);
  if (end < 0 || end <= start) end = buf.length;
  const comp = buf.subarray(start, end);
  if (method === 0) return comp.toString("utf8"); // stored
  return zlib.inflateRawSync(comp).toString("utf8");
}

// ─── Timestamp window (walk back from the published latest pointer) ───────────

/** Parse the YYYYMMDDHHMMSS stamp of the newest gkg file. */
export async function latestStamp(): Promise<string | null> {
  try {
    const res = await fetch(`${CDN}/lastupdate.txt`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const txt = await res.text();
    const m = txt.match(/(\d{14})\.gkg\.csv\.zip/);
    return m ? m[1] : null;
  } catch { return null; }
}

export function stampToMs(s: string): number {
  return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14));
}
export function msToStamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}00`;
}

/** File stamps over the window, strided so we download at most GKG_MAX_FILES. */
function windowStamps(latest: string): string[] {
  const slots = GKG_HOURS * 4;                       // 15-min slots in the window
  const stride = Math.max(1, Math.ceil(slots / GKG_MAX_FILES));
  const latestMs = stampToMs(latest);
  const out: string[] = [];
  for (let i = 0; i < slots && out.length < GKG_MAX_FILES; i += stride) {
    out.push(msToStamp(latestMs - i * 15 * 60_000));
  }
  return out;
}

// ─── Harvested record + index ─────────────────────────────────────────────────

export interface GkgRecord {
  day: string;            // YYYY-MM-DD
  iso: string;            // full ISO timestamp
  url: string;
  domain: string;
  title: string;          // PAGE_TITLE (may be "")
  topicText: string;      // title + extracted entity names (clustering input)
  tone: number;           // normalized [-1,1]
  pillars: string[];
  /** Per-country attribution: iso3 → ADM1 codes named sub-nationally (may be []). */
  geo: Record<string, string[]>;
}

export interface GkgHarvest {
  records: GkgRecord[];
  files: number;
  filesOk: number;
  rows: number;
}

const PAGE_TITLE_RE = /<PAGE_TITLE>([\s\S]*?)<\/PAGE_TITLE>/;

function parseRow(cols: string[]): GkgRecord | null {
  const date = cols[1] || "";
  const domain = cols[3] || "";
  const url = cols[4] || "";
  const themes = cols[7] || "";
  const locations = cols[9] || "";
  const tone = cols[15] || "";
  const allNames = cols[23] || "";
  const extras = cols[26] || "";
  if (!url || date.length < 14) return null;

  const pillars = pillarsForThemes(themes);
  if (!pillars.length) return null;                  // not pillar-relevant → drop

  // Country attribution + ADM1 from V1LOCATIONS:
  // Type#FullName#FIPS#ADM1Code#Lat#Long#FeatureID (";"-separated).
  //
  // Precision: a country mention ≠ a country being the story. We tally location
  // mentions per country across the WHOLE record and attribute it only to the
  // country (or countries, on a tie) with the PLURALITY of mentions — GDELT's own
  // geographic emphasis. This keeps national-policy news (country-point only) but
  // drops articles that merely name-drop a country while being about elsewhere.
  const mentions = new Map<string, number>();          // FIPS → mention count
  const adm1ByIso: Record<string, Set<string>> = {};   // LATAM iso3 → snapped ADM1 codes
  for (const loc of locations.split(";")) {
    if (!loc) continue;
    const p = loc.split("#");
    const type = +p[0];
    const fips = p[2];
    if (!fips) continue;
    mentions.set(fips, (mentions.get(fips) ?? 0) + 1);
    if (!LATAM_FIPS.has(fips)) continue;
    const iso3 = FIPS_TO_ISO3[fips];
    if (!adm1ByIso[iso3]) adm1ByIso[iso3] = new Set();
    // Sub-national point (worldcity=4 / worldstate=5) → snap to nearest ADM1.
    if (type >= 4) {
      const lat = parseFloat(p[4]);
      const lon = parseFloat(p[5]);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        const code = nearestAdm1(iso3, lon, lat);
        if (code) adm1ByIso[iso3].add(code);
      }
    }
  }
  if (!mentions.size) return null;
  const maxMentions = Math.max(...mentions.values());
  const geo: Record<string, string[]> = {};
  for (const [fips, n] of mentions) {
    if (n < maxMentions || !LATAM_FIPS.has(fips)) continue; // only the dominant LATAM country(ies)
    const iso3 = FIPS_TO_ISO3[fips];
    geo[iso3] = [...(adm1ByIso[iso3] ?? [])];
  }
  if (!Object.keys(geo).length) return null;          // no dominant LATAM country → drop

  const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${date.slice(8, 10)}:${date.slice(10, 12)}:${date.slice(12, 14)}.000Z`;
  const titleM = extras.match(PAGE_TITLE_RE);
  const title = titleM ? decodeEntities(titleM[1]).slice(0, 300) : "";
  // Clustering input: prefer the real headline; fall back to GDELT-extracted entity
  // names only when there's no title (names are joined by a lowercase sentinel so
  // entity-run extraction can't fuse distinct names into one phantom phrase).
  const names = allNames
    ? allNames.split(";").map((n) => n.split(",")[0]).filter((n) => n && n.length > 2).slice(0, 8).join(" y ")
    : "";
  const toneVal = parseFloat((tone.split(",")[0] || "").trim());
  const normTone = Number.isFinite(toneVal) ? Math.max(-1, Math.min(1, toneVal / 10)) : 0;

  return {
    day: iso.slice(0, 10),
    iso,
    url,
    domain,
    title,
    topicText: (title || names).trim(),
    tone: normTone,
    pillars,
    geo,
  };
}

async function fetchFile(stamp: string): Promise<string | null> {
  const url = `${CDN}/${stamp}.gkg.csv.zip`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return unzipSingle(buf);
  } catch { return null; }
}

// ─── Single-flight global harvest (runs once per bake, cached) ────────────────

let harvestPromise: Promise<GkgHarvest> | null = null;

async function doHarvest(): Promise<GkgHarvest> {
  const latest = await latestStamp();
  if (!latest) {
    console.warn("[gkg] could not read lastupdate.txt — CDN unreachable");
    return { records: [], files: 0, filesOk: 0, rows: 0 };
  }
  const stamps = windowStamps(latest);
  console.log(`[gkg] harvesting ${stamps.length} files (${GKG_HOURS}h window) from ${latest} …`);

  const records: GkgRecord[] = [];
  let filesOk = 0, rows = 0;
  const texts = await mapLimit(stamps, GKG_CONCURRENCY, fetchFile);
  for (const text of texts) {
    if (!text) continue;
    filesOk++;
    for (const line of text.split("\n")) {
      if (!line) continue;
      rows++;
      const rec = parseRow(line.split("\t"));
      if (rec) records.push(rec);
    }
  }
  console.log(`[gkg] harvested ${records.length} LATAM pillar-records from ${filesOk}/${stamps.length} files (${rows} rows scanned)`);
  return { records, files: stamps.length, filesOk, rows };
}

export function getGkgHarvest(): Promise<GkgHarvest> {
  return (harvestPromise ??= doHarvest());
}

/** Test/CLI hook: force a fresh harvest. */
export function resetGkgHarvest(): void { harvestPromise = null; }
