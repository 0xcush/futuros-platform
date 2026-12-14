/**
 * ONS Brazil · Balanço de Energia nos Subsistemas (hourly) → daily + monthly
 * SIN (Sistema Interligado Nacional) load and generation mix for BRA.
 *
 * Keyless, CC-BY 4.0 (CKAN license_id=cc-by on dados.ons.org.br package
 * `balanco-energia-subsistema`). One ';'-delimited CSV per year on the ONS
 * open-data S3 bucket; ~32k rows (~3.4 MB), 5 subsystem ids (N, NE, S, SE,
 * SIN) padded with trailing spaces. We keep ONLY the SIN national total,
 * because ONS subsystems do not map to ADM1 units.
 *
 * Honesty rules:
 *  - A day is emitted only when all 24 hourly SIN rows are present and every
 *    value is finite. A partial day (e.g. today's in-progress file) is dropped,
 *    never extrapolated.
 *  - A month is emitted only when every calendar day in it is complete.
 *  - `val_gersolar` is centralized, ONS-dispatched solar ONLY. Distributed
 *    micro/mini generation (MMGD) is excluded, so the solar share understates
 *    total solar. Label it "solar centralizada".
 *  - Shares are over val_gerhidraulica + val_gertermica + val_gereolica +
 *    val_gersolar (the four columns ONS publishes). They sum to 100.
 *  - Values are MW medios (MWmed): the arithmetic mean of hourly MW.
 *
 * Files are refreshed daily with about a 2-day lag.
 * Dataset page: https://dados.ons.org.br/dataset/balanco-energia-subsistema
 */

import type { HfAdapter, HfAdapterResult, HfObservation, HfSource } from "./types";

export const ONS_LOAD_SOURCE: HfSource = "ONS_LOAD";
export const ONS_LOAD_VERSION = "ons-balanco-sin-v1";
export const ONS_LOAD_GEO_METHOD = "national-grid-sin";
export const ONS_LOAD_DATASET_PAGE = "https://dados.ons.org.br/dataset/balanco-energia-subsistema";

export function onsBalancoUrl(year: number): string {
  return `https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/balanco_energia_subsistema_ho/BALANCO_ENERGIA_SUBSISTEMA_${year}.csv`;
}

export type OnsLoadObservation = HfObservation & {
  iso3: "BRA";
};

export type OnsLoadAdapterResult = HfAdapterResult;

interface HourRow {
  hour: string; // "YYYY-MM-DD HH"
  hydro: number;
  thermal: number;
  wind: number;
  solar: number;
  load: number;
}

const REQUIRED_COLS = [
  "id_subsistema",
  "din_instante",
  "val_gerhidraulica",
  "val_gertermica",
  "val_gereolica",
  "val_gersolar",
  "val_carga",
] as const;

function num(raw: string | undefined): number {
  if (raw == null) return Number.NaN;
  const t = raw.trim();
  if (t === "") return Number.NaN;
  return Number(t);
}

/** Parse the ONS CSV into SIN hourly rows. Unknown header → []. Duplicate hours keep the last row. */
export function parseOnsSinHours(text: string | null | undefined): HourRow[] {
  if (!text) return [];
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(";").map((h) => h.trim().toLowerCase());
  const idx: Record<string, number> = {};
  for (const c of REQUIRED_COLS) {
    const i = header.indexOf(c);
    if (i < 0) return [];
    idx[c] = i;
  }
  const byHour = new Map<string, HourRow>();
  for (let li = 1; li < lines.length; li++) {
    const line = lines[li];
    if (!line) continue;
    const f = line.split(";");
    if ((f[idx.id_subsistema] || "").trim().toUpperCase() !== "SIN") continue;
    const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):00(:00)?$/.exec((f[idx.din_instante] || "").trim());
    if (!m) continue;
    const row: HourRow = {
      hour: `${m[1]} ${m[2]}`,
      hydro: num(f[idx.val_gerhidraulica]),
      thermal: num(f[idx.val_gertermica]),
      wind: num(f[idx.val_gereolica]),
      solar: num(f[idx.val_gersolar]),
      load: num(f[idx.val_carga]),
    };
    byHour.set(row.hour, row);
  }
  return [...byHour.values()].sort((a, b) => a.hour.localeCompare(b.hour));
}

interface Agg {
  load: number;
  hydro: number;
  thermal: number;
  wind: number;
  solar: number;
  n: number;
}

function rowsValid(r: HourRow): boolean {
  return [r.load, r.hydro, r.thermal, r.wind, r.solar].every((v) => Number.isFinite(v));
}

function round(v: number, dp: number): number {
  const k = 10 ** dp;
  return Math.round(v * k) / k;
}

function toObs(period: string, a: Agg, sourceUrl: string, availableTs: string, observationTs: string): OnsLoadObservation | null {
  const gen = a.hydro + a.thermal + a.wind + a.solar;
  if (!(gen > 0) || !(a.load > 0) || a.n <= 0) return null;
  const pct = (x: number) => round((x / gen) * 100, 2);
  return {
    iso3: "BRA",
    period,
    observation_ts: observationTs,
    available_ts: availableTs,
    source: ONS_LOAD_SOURCE,
    version: ONS_LOAD_VERSION,
    source_url: sourceUrl,
    geo_method: ONS_LOAD_GEO_METHOD,
    ons_load_mwavg: round(a.load / a.n, 1),
    ons_generation_mwavg: round(gen / a.n, 1),
    ons_hydro_share_pct: pct(a.hydro),
    ons_thermal_share_pct: pct(a.thermal),
    ons_wind_share_pct: pct(a.wind),
    ons_solar_central_share_pct: pct(a.solar),
    ons_wind_solar_share_pct: pct(a.wind + a.solar),
  };
}

function daysInMonth(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Hourly SIN rows → complete-day observations (YYYY-MM-DD) plus
 * complete-month observations (YYYY-MM). Incomplete days/months are dropped.
 */
export function aggregateOnsSin(
  hours: HourRow[],
  sourceUrl: string,
  availableTs: string,
): OnsLoadObservation[] {
  const days = new Map<string, HourRow[]>();
  for (const h of hours) {
    const d = h.hour.slice(0, 10);
    const arr = days.get(d);
    if (arr) arr.push(h);
    else days.set(d, [h]);
  }
  const out: OnsLoadObservation[] = [];
  const completeDays = new Map<string, Agg>();
  for (const [d, rows] of [...days.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const hoursSeen = new Set(rows.map((r) => r.hour.slice(11, 13)));
    if (rows.length !== 24 || hoursSeen.size !== 24) continue;
    if (!rows.every(rowsValid)) continue;
    const a: Agg = { load: 0, hydro: 0, thermal: 0, wind: 0, solar: 0, n: 24 };
    for (const r of rows) {
      a.load += r.load;
      a.hydro += r.hydro;
      a.thermal += r.thermal;
      a.wind += r.wind;
      a.solar += r.solar;
    }
    const obs = toObs(d, a, sourceUrl, availableTs, `${d}T00:00:00.000Z`);
    if (!obs) continue;
    completeDays.set(d, a);
    out.push(obs);
  }
  const months = new Map<string, Agg & { days: number }>();
  for (const [d, a] of completeDays) {
    const ym = d.slice(0, 7);
    const m = months.get(ym) ?? { load: 0, hydro: 0, thermal: 0, wind: 0, solar: 0, n: 0, days: 0 };
    m.load += a.load;
    m.hydro += a.hydro;
    m.thermal += a.thermal;
    m.wind += a.wind;
    m.solar += a.solar;
    m.n += a.n;
    m.days += 1;
    months.set(ym, m);
  }
  for (const [ym, m] of [...months.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (m.days !== daysInMonth(ym)) continue;
    const obs = toObs(ym, m, sourceUrl, availableTs, `${ym}-01T00:00:00.000Z`);
    if (obs) out.push(obs);
  }
  return out;
}

/** Parse one yearly CSV body into BRA daily + monthly observations. */
export function parseOnsBalancoCsv(text: string | null | undefined, sourceUrl: string, availableTs: string): OnsLoadObservation[] {
  return aggregateOnsSin(parseOnsSinHours(text), sourceUrl, availableTs);
}

/** Current year always; the prior year too during Jan–Mar so the 90-day daily window stays full. */
export function onsYearsToFetch(now: Date): number[] {
  const y = now.getUTCFullYear();
  return now.getUTCMonth() < 3 ? [y - 1, y] : [y];
}

async function fetchYear(year: number): Promise<string | null> {
  const url = onsBalancoUrl(year);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "FuturosIngest/1.0 (https://futuros.xyz)" },
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      console.warn(`  [ons-load] ${year} HTTP ${res.status} · skipped`);
      return null;
    }
    return await res.text();
  } catch (e) {
    console.warn(`  [ons-load] ${year} dead: ${(e as Error).message}`);
    return null;
  }
}

export const adapterOnsLoad: HfAdapter = {
  name: "ONS Brazil SIN load + generation mix",
  source: ONS_LOAD_SOURCE,
  run: async (): Promise<OnsLoadAdapterResult> => {
    const availableTs = new Date().toISOString();
    const observations: OnsLoadObservation[] = [];
    for (const year of onsYearsToFetch(new Date())) {
      const text = await fetchYear(year);
      if (!text) continue;
      observations.push(...parseOnsBalancoCsv(text, onsBalancoUrl(year), availableTs));
    }
    const nDaily = observations.filter((o) => o.period.length === 10).length;
    const nMonthly = observations.length - nDaily;
    console.log(`  [ons-load] BRA SIN: ${nDaily} complete days, ${nMonthly} complete months (raw CSV discarded)`);
    return {
      source: ONS_LOAD_SOURCE,
      observations,
      coverage_iso3: observations.length ? ["BRA"] : [],
    };
  },
};
