#!/usr/bin/env bun
/**
 * bake-earthobs-signals.ts — deterministic earth-observation signals (NO LLM).
 *
 * Fetches machine-readable earth-observation feeds and upserts `earth_obs`
 * signals into public/data/signals/medio-ambiente-clima__<ISO3>.json:
 *
 *   1. Climate TRACE v7 — monthly country-level GHG emissions, all 25 LATAM
 *      countries in ONE GET (the month is encoded in the URL, so the GET is a
 *      per-month permalink). License CC BY 4.0 (climatetrace.org/terms;
 *      dataset of record: Zenodo concept DOI 10.5281/zenodo.15014790,
 *      metadata.license "cc-by-4.0"). Attribution "Climate TRACE" mandatory —
 *      the claim text carries it.
 *   2. INPE DETER (BRA) — near-real-time deforestation alerts, Amazônia Legal,
 *      aggregate area + latest alert date via TerraBrasilis.
 *   3. INPE PRODES (BRA) — consolidated annual deforestation rate.
 *
 * HONESTY: every value is copied from the upstream response by code — no model
 * anywhere in the path. `source_url` is the exact GET that produced the value;
 * `figure` is restated verbatim inside claim_es. Structural gate:
 * earthObsSignalViolation() (scripts/sources/lib.ts), enforced at build time by
 * check-signals.ts. The LLM lane (bake-signals.ts) can never mint this type.
 *
 * Never invents: a country absent or non-finite/zero in the upstream response
 * gets NO signal (existing ones survive untouched). A failed fetch leaves every
 * cell exactly as it was — upserts are per-source, replace-by-source_name.
 *
 * Aggregate statistics only: no imagery, no geometries, no point dumps.
 *
 * Usage:
 *   bun run scripts/bake-earthobs-signals.ts             # all sources
 *   bun run scripts/bake-earthobs-signals.ts --dry-run   # report, write nothing
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Signal,
  EARTH_OBS_PARAMETER,
  ISO3_COUNTRIES,
  earthObsSignalViolation,
  normalizeUrl,
  sha1,
} from "./sources/lib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SIGNALS_DIR = path.join(ROOT, "public", "data", "signals");
const GEOGRAPHIES = path.join(ROOT, "public", "data", "geographies.json");
const PARAMETER = EARTH_OBS_PARAMETER; // the only cell this lane may write
const UA = "FuturosIngest/1.0 (https://futuros.xyz)";
const FETCH_TIMEOUT_MS = 30_000;

/** Baked signals carry claim_pt alongside the typed claim_es/claim_en. */
export type EarthObsSignal = Signal & { claim_pt: string };

// ─── Formatting (deterministic, locale-free) ─────────────────────────────────

const MONTHS_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_PT = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** One decimal, "." for EN and "," for ES/PT. Pure so tests can pin it. */
export function fmtNum(v: number, decimalComma: boolean, decimals = 1): string {
  const s = v.toFixed(decimals);
  return decimalComma ? s.replace(".", ",") : s;
}

/** Integer with thousands separator: "5.731" (ES/PT) or "5,731" (EN). */
export function fmtInt(v: number, thousandsDot: boolean): string {
  return Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, thousandsDot ? "." : ",");
}

/** "2026-08-21" → "21 de agosto de 2026" (es), "21 August 2026" (en), … */
function fmtDayEs(iso: string): string { return `${Number(iso.slice(8, 10))} de ${MONTHS_ES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`; }
function fmtDayEn(iso: string): string { return `${Number(iso.slice(8, 10))} ${MONTHS_EN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`; }
function fmtDayPt(iso: string): string { return `${Number(iso.slice(8, 10))} de ${MONTHS_PT[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`; }

/** Last calendar day of a YYYY-MM period, as YYYY-MM-DD. */
export function periodEndDate(period: string): string {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${period}-${String(last).padStart(2, "0")}`;
}

function signalId(sourceUrl: string, claimEn: string): string {
  return `sig-${sha1(normalizeUrl(sourceUrl) + "|" + claimEn.toLowerCase()).slice(0, 12)}`;
}

/** DocumentItem-style id with the deterministic "earthobs" provider prefix. */
function earthObsDocId(sourceUrl: string): string {
  return `earthobs-${sha1(normalizeUrl(sourceUrl)).slice(0, 12)}`;
}

interface GeoNames { es: string; en: string; pt: string }

async function loadGeoNames(): Promise<Map<string, GeoNames>> {
  const rows: any[] = JSON.parse(await fs.readFile(GEOGRAPHIES, "utf8"));
  const map = new Map<string, GeoNames>();
  for (const g of rows) {
    if (g?.iso_code && g?.level === "country") {
      map.set(String(g.iso_code), { es: g.name_es, en: g.name_en, pt: g.name_pt });
    }
  }
  return map;
}

async function getJson(url: string): Promise<any> {
  const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.json();
}

// ─── Climate TRACE (monthly country emissions, all LATAM in one GET) ─────────

export function traceRankingsUrl(period: string): string {
  return `https://api.climatetrace.org/v7/rankings/countries?gas=co2e_100yr&start=${period}&end=${period}`;
}

/**
 * Pull per-ISO3 tonnes out of a /v7/rankings/countries response. Returns null
 * when the month is not (fully) published — zero/absent global total — so the
 * caller steps back a month instead of baking zeros as facts.
 */
export function parseTraceRankings(
  body: any,
  iso3s: readonly string[],
): { byIso3: Map<string, number>; globalTonnes: number } | null {
  const rankings = body?.rankings;
  const globalTonnes = Number(body?.totals?.emissionsQuantity);
  if (!Array.isArray(rankings) || rankings.length === 0) return null;
  if (!Number.isFinite(globalTonnes) || globalTonnes <= 0) return null;
  const byIso3 = new Map<string, number>();
  for (const r of rankings) {
    const iso = String(r?.country ?? "");
    const v = Number(r?.emissionsQuantity);
    // A missing / zero country-month is omitted, never invented as 0.
    if (iso3s.includes(iso) && Number.isFinite(v) && v > 0) byIso3.set(iso, v);
  }
  return { byIso3, globalTonnes };
}

/** Build the per-country monthly-emissions signal. Pure; exported for tests. */
export function traceSignal(
  iso3: string,
  tonnes: number,
  period: string,
  names: GeoNames,
  extractedAt: string,
): EarthObsSignal {
  const mIdx = Number(period.slice(5, 7)) - 1;
  const year = period.slice(0, 4);
  const mt = tonnes / 1e6;
  const figure = `${fmtNum(mt, true)} Mt CO₂e`;
  const claim_es = `${names.es}: Climate TRACE estima ${figure} de emisiones de gases de efecto invernadero en ${MONTHS_ES[mIdx]} de ${year}.`;
  const claim_en = `${names.en}: Climate TRACE estimates ${fmtNum(mt, false)} Mt CO₂e of greenhouse-gas emissions in ${MONTHS_EN[mIdx]} ${year}.`;
  const claim_pt = `${names.pt}: Climate TRACE estima ${fmtNum(mt, true)} Mt CO₂e de emissões de gases de efeito estufa em ${MONTHS_PT[mIdx]} de ${year}.`;
  const source_url = traceRankingsUrl(period);
  return {
    id: signalId(source_url, claim_en),
    type: "earth_obs",
    claim_es,
    claim_en,
    claim_pt,
    figure,
    date: periodEndDate(period),
    geography_id: iso3,
    parameter: PARAMETER,
    source_url,
    source_name: "Climate TRACE",
    // Extraction fidelity, not certainty of the estimate itself — the value is
    // a deterministic copy of the upstream response, and the claim says
    // "estima". Same convention for the INPE lanes below.
    confidence: 1,
    extracted_at: extractedAt,
    doc_id: earthObsDocId(source_url),
  };
}

/**
 * Latest fully-published month: walk back from last month (UTC) until the
 * rankings GET parses with ≥20 of the 25 LATAM countries present (~2–3 month
 * publication lag upstream; recent months are revisable and re-upserted on
 * every run).
 */
async function fetchLatestTraceMonth(now: Date): Promise<{ period: string; byIso3: Map<string, number> } | null> {
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth(); // 1-based month minus one == last month
  for (let back = 0; back < 8; back++) {
    if (m < 1) { m += 12; y -= 1; }
    const period = `${y}-${String(m).padStart(2, "0")}`;
    try {
      const parsed = parseTraceRankings(await getJson(traceRankingsUrl(period)), ISO3_COUNTRIES);
      if (parsed && parsed.byIso3.size >= 20) return { period, byIso3: parsed.byIso3 };
    } catch (e) {
      console.warn(`  [earthobs] climate-trace ${period}: ${(e as Error).message.slice(0, 120)}`);
    }
    m -= 1;
  }
  return null;
}

// ─── Upsert (replace-by-source, keep everything else) ────────────────────────

/**
 * Replace this run's sources' earth_obs signals, keep every other signal (LLM
 * lane and other earth-obs sources) untouched. Sorted date-desc like
 * bake-signals' writeSignals. Pure; exported for tests.
 */
export function upsertEarthObsSignals(
  existing: Signal[],
  fresh: EarthObsSignal[],
  replaceSourceNames: readonly string[],
): Signal[] {
  const keep = existing.filter(
    (s) => !(s.type === "earth_obs" && replaceSourceNames.includes(s.source_name)),
  );
  return [...keep, ...fresh].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

/** Compare ignoring extracted_at so an unchanged upstream month is a no-op write. */
function sameSubstance(a: Signal[], b: Signal[]): boolean {
  const strip = (xs: Signal[]) => JSON.stringify(xs.map(({ extracted_at, ...rest }) => rest));
  return strip(a) === strip(b);
}

async function upsertCell(
  iso3: string,
  fresh: EarthObsSignal[],
  replaceSourceNames: readonly string[],
  dry: boolean,
): Promise<"written" | "unchanged"> {
  const fp = path.join(SIGNALS_DIR, `${PARAMETER}__${iso3}.json`);
  let existing: Signal[] = [];
  try {
    const parsed = JSON.parse(await fs.readFile(fp, "utf8"));
    if (Array.isArray(parsed)) existing = parsed;
  } catch { /* cell may not exist yet */ }
  const next = upsertEarthObsSignals(existing, fresh, replaceSourceNames);
  if (sameSubstance(existing, next)) return "unchanged";
  if (!dry) await fs.writeFile(fp, JSON.stringify(next, null, 2) + "\n");
  return "written";
}

// ─── Runner ──────────────────────────────────────────────────────────────────

async function run() {
  const dry = process.argv.includes("--dry-run");
  const extractedAt = new Date().toISOString();
  const names = await loadGeoNames();
  await fs.mkdir(SIGNALS_DIR, { recursive: true });

  // Per-cell batches; each source contributes independently so one dead
  // upstream never blocks (or deletes) another source's signals.
  const perCell = new Map<string, { fresh: EarthObsSignal[]; replace: Set<string> }>();
  const cell = (iso3: string) => {
    let c = perCell.get(iso3);
    if (!c) { c = { fresh: [], replace: new Set() }; perCell.set(iso3, c); }
    return c;
  };

  // 1. Climate TRACE — one signal per country for the latest published month.
  try {
    const month = await fetchLatestTraceMonth(new Date());
    if (!month) throw new Error("no published month found in the last 8");
    for (const iso3 of ISO3_COUNTRIES) {
      const tonnes = month.byIso3.get(iso3);
      const geo = names.get(iso3);
      if (tonnes == null || !geo) continue; // omitted upstream → no signal, never invented
      const s = traceSignal(iso3, tonnes, month.period, geo, extractedAt);
      const violation = earthObsSignalViolation(s);
      if (violation) throw new Error(`generator bug — ${iso3}: ${violation}`);
      const c = cell(iso3);
      c.fresh.push(s);
      c.replace.add("Climate TRACE");
    }
    console.log(`[earthobs] climate-trace ${month.period}: ${month.byIso3.size}/25 countries`);
  } catch (e) {
    console.warn(`[earthobs] climate-trace FAILED — cells left untouched: ${(e as Error).message}`);
  }

  // 2–3. INPE DETER + PRODES (BRA) — independent, so one dead upstream never
  // replaces (i.e. deletes) the other's existing signal.
  const inpeLanes: Array<{ label: string; get: () => Promise<EarthObsSignal> }> = [
    { label: "deter", get: () => fetchDeterSignal(extractedAt) },
    { label: "prodes", get: () => fetchProdesSignal(new Date(), extractedAt) },
  ];
  for (const lane of inpeLanes) {
    try {
      const s = await lane.get();
      const violation = earthObsSignalViolation(s);
      if (violation) throw new Error(`generator bug — ${s.source_name}: ${violation}`);
      const c = cell("BRA");
      c.fresh.push(s);
      c.replace.add(s.source_name);
      console.log(`[earthobs] ${lane.label}: ${s.claim_en}`);
    } catch (e) {
      console.warn(`[earthobs] ${lane.label} FAILED — BRA cell left untouched: ${(e as Error).message}`);
    }
  }

  let written = 0, unchanged = 0;
  for (const [iso3, { fresh, replace }] of perCell) {
    const res = await upsertCell(iso3, fresh, [...replace], dry);
    res === "written" ? written++ : unchanged++;
  }
  console.log(`[earthobs] done${dry ? " (dry-run)" : ""} — ${written} cell(s) written, ${unchanged} unchanged.`);
}

// ─── INPE DETER (TerraBrasilis) — Amazônia deforestation alerts, BRA ─────────
//
// GET /file-delivery/download/deter-amz/monthly: aggregates only (geometry is
// null upstream — class × UF × month with `ar` km²), ~740 KB, refreshed daily,
// anonymous. License CC-BY-SA 4.0
// (terrabrasilis.dpi.inpe.br/en/citations-and-use-licence/). The current month
// is always partial (~10-day publication lag), so the signal states the LAST
// COMPLETE month; top-level `updated_date` is the latest alert date (verified
// equal to the max per-alert date in the full daily file).

export const DETER_MONTHLY_URL = "https://terrabrasilis.dpi.inpe.br/file-delivery/download/deter-amz/monthly";

/** The clear-cut/mining subset — stated in the claim text ("y minería"). */
export const DETER_DEFORESTATION_CLASSES: readonly string[] = ["DESMATAMENTO_CR", "DESMATAMENTO_VEG", "MINERACAO"];

/** "2026-08-21" → "2026-07": the month before is the last complete one. */
export function lastCompleteMonth(isoDate: string): string {
  const y = Number(isoDate.slice(0, 4));
  const m = Number(isoDate.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** Sum deforestation-class alert km² per YYYY-MM. Pure; exported for tests. */
export function parseDeterMonthly(body: any): { updatedDate: string; monthlyKm2: Map<string, number> } | null {
  const features = body?.features;
  const updatedDate = String(body?.updated_date ?? "");
  if (!Array.isArray(features) || features.length === 0) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(updatedDate)) return null;
  const monthlyKm2 = new Map<string, number>();
  for (const f of features) {
    const p = f?.properties;
    if (!p || !DETER_DEFORESTATION_CLASSES.includes(String(p.cl ?? ""))) continue;
    const y = String(p.y ?? "");
    const m = String(p.m ?? "");
    const ar = Number(p.ar);
    if (!/^\d{2}$/.test(y) || !/^\d{2}$/.test(m) || !Number.isFinite(ar) || ar < 0) continue;
    const period = `20${y}-${m}`; // DETER data starts 2015 — 2-digit years are all 20xx
    monthlyKm2.set(period, (monthlyKm2.get(period) ?? 0) + ar);
  }
  return monthlyKm2.size ? { updatedDate, monthlyKm2 } : null;
}

/** DETER monthly-alerts signal for BRA. Pure; exported for tests. */
export function deterSignal(km2: number, period: string, updatedDate: string, extractedAt: string): EarthObsSignal {
  const mIdx = Number(period.slice(5, 7)) - 1;
  const year = period.slice(0, 4);
  const figure = `${fmtNum(km2, true)} km²`;
  const claim_es = `Brasil: el sistema DETER (INPE) registró avisos de deforestación y minería en la Amazonía por ${figure} en ${MONTHS_ES[mIdx]} de ${year}; último aviso: ${fmtDayEs(updatedDate)}.`;
  const claim_en = `Brazil: INPE's DETER system registered deforestation and mining alerts in the Amazon totaling ${fmtNum(km2, false)} km² in ${MONTHS_EN[mIdx]} ${year}; latest alert: ${fmtDayEn(updatedDate)}.`;
  const claim_pt = `Brasil: o sistema DETER (INPE) registrou avisos de desmatamento e mineração na Amazônia de ${fmtNum(km2, true)} km² em ${MONTHS_PT[mIdx]} de ${year}; último aviso: ${fmtDayPt(updatedDate)}.`;
  return {
    id: signalId(DETER_MONTHLY_URL, claim_en),
    type: "earth_obs",
    claim_es,
    claim_en,
    claim_pt,
    figure,
    // The latest-alert date, not the month end — this is what the country
    // climate strip surfaces as "última alerta".
    date: updatedDate,
    geography_id: "BRA",
    parameter: PARAMETER,
    source_url: DETER_MONTHLY_URL,
    source_name: "INPE / DETER",
    confidence: 1,
    extracted_at: extractedAt,
    doc_id: earthObsDocId(DETER_MONTHLY_URL),
  };
}

// ─── INPE PRODES (TerraBrasilis) — official annual rate, Legal Amazon ────────
//
// GET /app/prodes/dashboard/deforestation/files/rates{YYYY}.json (the filename
// embeds the release year — fall back through current..current-1). Periods run
// Aug 1 → Jul 31; the official rate is the loi==1 (state) sum of the latest
// period. Same CC-BY-SA 4.0 license as DETER.

export function prodesRatesUrl(releaseYear: number): string {
  return `https://terrabrasilis.dpi.inpe.br/app/prodes/dashboard/deforestation/files/rates${releaseYear}.json`;
}

/** Latest period's summed rate. Pure; exported for tests. */
export function parseProdesRates(body: any): { startYear: number; endYear: number; km2: number } | null {
  const periods = body?.periods;
  if (!Array.isArray(periods) || periods.length === 0) return null;
  let best: any = null;
  for (const p of periods) {
    const ey = Number(p?.endDate?.year);
    if (!Number.isFinite(ey)) continue;
    if (!best || ey > Number(best.endDate.year)) best = p;
  }
  if (!best) return null;
  let km2 = 0;
  let n = 0;
  for (const f of best.features ?? []) {
    // Only loi==1 (state) rows are the official rate; a future aggregate row
    // upstream must not silently double the sum.
    if (f?.loi !== 1) continue;
    for (const a of f?.areas ?? []) {
      const v = Number(a?.area);
      if (Number.isFinite(v) && v > 0) { km2 += v; n++; }
    }
  }
  if (!n || km2 <= 0) return null;
  return { startYear: Number(best.startDate?.year), endYear: Number(best.endDate.year), km2 };
}

/** PRODES annual-rate signal for BRA. Pure; exported for tests. */
export function prodesSignal(
  parsed: { startYear: number; endYear: number; km2: number },
  sourceUrl: string,
  extractedAt: string,
): EarthObsSignal {
  const figure = `${fmtInt(parsed.km2, true)} km²`;
  const claim_es = `Brasil: la tasa PRODES (INPE) de deforestación en la Amazonía Legal fue de ${figure} entre agosto de ${parsed.startYear} y julio de ${parsed.endYear}.`;
  const claim_en = `Brazil: INPE's PRODES deforestation rate for the Legal Amazon was ${fmtInt(parsed.km2, false)} km² between August ${parsed.startYear} and July ${parsed.endYear}.`;
  const claim_pt = `Brasil: a taxa PRODES (INPE) de desmatamento na Amazônia Legal foi de ${fmtInt(parsed.km2, true)} km² entre agosto de ${parsed.startYear} e julho de ${parsed.endYear}.`;
  return {
    id: signalId(sourceUrl, claim_en),
    type: "earth_obs",
    claim_es,
    claim_en,
    claim_pt,
    figure,
    date: `${parsed.endYear}-07-31`, // PRODES year ends Jul 31
    geography_id: "BRA",
    parameter: PARAMETER,
    source_url: sourceUrl,
    source_name: "INPE / PRODES",
    confidence: 1,
    extracted_at: extractedAt,
    doc_id: earthObsDocId(sourceUrl),
  };
}

async function fetchDeterSignal(extractedAt: string): Promise<EarthObsSignal> {
  const parsed = parseDeterMonthly(await getJson(DETER_MONTHLY_URL));
  if (!parsed) throw new Error("deter-amz/monthly: unparseable or empty");
  const period = lastCompleteMonth(parsed.updatedDate);
  const km2 = parsed.monthlyKm2.get(period);
  if (km2 == null || km2 <= 0) throw new Error(`deter-amz/monthly: no data for last complete month ${period}`);
  return deterSignal(km2, period, parsed.updatedDate, extractedAt);
}

async function fetchProdesSignal(now: Date, extractedAt: string): Promise<EarthObsSignal> {
  const year = now.getUTCFullYear();
  for (const y of [year, year - 1]) {
    const url = prodesRatesUrl(y);
    try {
      const parsed = parseProdesRates(await getJson(url));
      if (parsed) return prodesSignal(parsed, url, extractedAt);
    } catch (e) {
      console.warn(`  [earthobs] prodes rates${y}: ${(e as Error).message.slice(0, 120)}`);
    }
  }
  throw new Error("no parseable PRODES rates file (tried current and previous release year)");
}

if (import.meta.main) {
  run().catch((err) => {
    console.error("[earthobs] failed:", err);
    process.exit(1);
  });
}
