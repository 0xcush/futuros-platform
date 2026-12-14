/**
 * ONS Brazil · reservoir storage (EAR) + natural inflow energy (ENA), daily.
 *
 * Operador Nacional do Sistema Elétrico, Dados Abertos (CKAN packages
 * `ear-diario-por-subsistema` and `ena-diario-por-subsistema`, license_id
 * cc-by). Keyless yearly semicolon CSVs on the ONS open-data S3 bucket:
 *   .../dataset/ear_subsistema_di/EAR_DIARIO_SUBSISTEMA_{YYYY}.csv
 *   .../dataset/ena_subsistema_di/ENA_DIARIO_SUBSISTEMA_{YYYY}.csv
 *
 * Geography: Brazil only (one geo) → HF layer, not country_series (8-geo floor).
 * The files report four subsystems of the SIN (SE/CO, S, NE, N). Subsystems do
 * NOT coincide with states, so nothing is mapped onto ADM1.
 *
 * Rows emitted per day (all iso3 = "BRA"; the row key iso3|period|source|version
 * is kept unique by `version`, and each row cites exactly one CSV GET):
 *   - "ons-ear-<se|s|ne|n>" / "ons-ena-<se|s|ne|n>": upstream values verbatim.
 *   - "ons-ear-sin" / "ons-ena-sin": the national SIN aggregate, DERIVED only
 *     when all four subsystems are present that day:
 *       EAR %  = Σ ear_verif_mwmes / Σ ear_max × 100
 *       ENA %MLT = Σ ena_bruta_mwmed / Σ (ena_bruta_mwmed / (pct_mlt/100)) × 100
 *     (the MLT of each subsystem is recovered exactly from its own MWmed and
 *     %MLT). A day missing any subsystem gets no SIN value for that metric;
 *     nothing is imputed or carried forward.
 *
 * ONS revises published values ("processo de consistência recorrente"), so the
 * adapter re-fetches a trailing window every run and upsert replaces rows.
 * Raw CSVs are discarded; only the per-day aggregates are kept.
 */
import type { HfAdapter, HfAdapterResult, HfObservation, HfSource } from "./types";
import { periodToTs } from "./types";

/**
 * Integrator note: "ONS_RESERVOIRS" must be appended to HF_SOURCES in
 * types.ts. Until then this cast keeps the per-source module self-contained;
 * once registered the cast is a no-op.
 */
export const ONS_SOURCE: HfSource = "ONS_RESERVOIRS";

export const ONS_S3_ROOT = "https://ons-aws-prod-opendata.s3.amazonaws.com/dataset";
export const ONS_EAR_PACKAGE = "https://dados.ons.org.br/dataset/ear-diario-por-subsistema";
export const ONS_ENA_PACKAGE = "https://dados.ons.org.br/dataset/ena-diario-por-subsistema";
export const ONS_GEO_METHOD = "ons-sin-subsystem";
/**
 * One row per (metric, subsystem, day) so each row carries exactly one
 * upstream GET in source_url. Versions: ons-ear-se … ons-ear-sin, ons-ena-*.
 */
export function onsVersion(metric: "ear" | "ena", subsystem: OnsSubsystem | "SIN"): string {
  return `ons-${metric}-${subsystem.toLowerCase()}`;
}

/** Trailing re-fetch window (days). Matches the 90-day daily store retention. */
export const ONS_WINDOW_DAYS = 90;

export type OnsSubsystem = "SE" | "S" | "NE" | "N";
export const ONS_SUBSYSTEMS: readonly OnsSubsystem[] = ["SE", "S", "NE", "N"];

/** Metric fields this source adds. Integrator appends them to HfObservation. */
export interface OnsReservoirFields {
  /** SIN subsystem code (SE = Sudeste/Centro-Oeste, S, NE, N) or "SIN". */
  subsystem?: string;
  /** Stored energy, % of maximum storable energy (EARmax). */
  ear_pct?: number;
  /** Stored energy verified at end of day (MWmes). */
  ear_mwmes?: number;
  /** Maximum storable energy (MWmes). */
  ear_max_mwmes?: number;
  /** Gross natural inflow energy (MWmed). */
  ena_mwmed?: number;
  /** Gross natural inflow energy, % of long-term mean (MLT). */
  ena_pct_mlt?: number;
}

export type OnsObservation = HfObservation & OnsReservoirFields;

export function earUrl(year: number): string {
  return `${ONS_S3_ROOT}/ear_subsistema_di/EAR_DIARIO_SUBSISTEMA_${year}.csv`;
}

export function enaUrl(year: number): string {
  return `${ONS_S3_ROOT}/ena_subsistema_di/ENA_DIARIO_SUBSISTEMA_${year}.csv`;
}

export interface EarRow { subsystem: OnsSubsystem; date: string; ear_max: number; ear_mwmes: number; ear_pct: number }
export interface EnaRow { subsystem: OnsSubsystem; date: string; ena_mwmed: number; ena_pct_mlt: number }

const SUBSYS = new Set<string>(ONS_SUBSYSTEMS);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function num(raw: string | undefined): number | null {
  if (raw == null) return null;
  const t = raw.trim().replace(",", ".");
  if (t === "") return null;
  const v = Number(t);
  // Upstream writes float artifacts (27888.337000000007); 4 dp is the file's own precision.
  return Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null;
}

/** Split a semicolon CSV into header-keyed rows. ONS files have no quoted fields. */
export function parseSemicolonCsv(text: string): Record<string, string>[] {
  if (!text) return [];
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length < 2) return [];
  const header = lines[0].split(";").map((h) => h.trim());
  const out: Record<string, string>[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(";");
    const row: Record<string, string> = {};
    header.forEach((h, i) => { row[h] = cells[i] ?? ""; });
    out.push(row);
  }
  return out;
}

/** id_subsistema carries trailing spaces upstream ("S ", "N "). */
export function normalizeSubsystem(raw: string | undefined): OnsSubsystem | null {
  const t = (raw ?? "").trim().toUpperCase();
  return SUBSYS.has(t) ? (t as OnsSubsystem) : null;
}

export function parseEarCsv(text: string): EarRow[] {
  const out: EarRow[] = [];
  for (const r of parseSemicolonCsv(text)) {
    const subsystem = normalizeSubsystem(r.id_subsistema);
    const date = (r.ear_data ?? "").trim().slice(0, 10);
    if (!subsystem || !DATE_RE.test(date)) continue;
    const ear_max = num(r.ear_max_subsistema);
    const ear_mwmes = num(r.ear_verif_subsistema_mwmes);
    const ear_pct = num(r.ear_verif_subsistema_percentual);
    if (ear_max == null || ear_mwmes == null || ear_pct == null || ear_max <= 0) continue;
    out.push({ subsystem, date, ear_max, ear_mwmes, ear_pct });
  }
  return out;
}

export function parseEnaCsv(text: string): EnaRow[] {
  const out: EnaRow[] = [];
  for (const r of parseSemicolonCsv(text)) {
    const subsystem = normalizeSubsystem(r.id_subsistema);
    const date = (r.ena_data ?? "").trim().slice(0, 10);
    if (!subsystem || !DATE_RE.test(date)) continue;
    const ena_mwmed = num(r.ena_bruta_regiao_mwmed);
    const ena_pct_mlt = num(r.ena_bruta_regiao_percentualmlt);
    if (ena_mwmed == null || ena_pct_mlt == null) continue;
    out.push({ subsystem, date, ena_mwmed, ena_pct_mlt });
  }
  return out;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Σ verified / Σ max over all four subsystems, or null when any is missing. */
export function sinEar(rows: EarRow[]): { ear_pct: number; ear_mwmes: number; ear_max_mwmes: number } | null {
  const bySub = new Map(rows.map((r) => [r.subsystem, r]));
  if (!ONS_SUBSYSTEMS.every((s) => bySub.has(s))) return null;
  let v = 0;
  let m = 0;
  for (const s of ONS_SUBSYSTEMS) { v += bySub.get(s)!.ear_mwmes; m += bySub.get(s)!.ear_max; }
  if (m <= 0) return null;
  return { ear_pct: round((v / m) * 100, 2), ear_mwmes: round(v, 1), ear_max_mwmes: round(m, 1) };
}

/** MLT-weighted SIN %MLT, or null when any subsystem is missing or has a 0 %MLT. */
export function sinEna(rows: EnaRow[]): { ena_mwmed: number; ena_pct_mlt: number } | null {
  const bySub = new Map(rows.map((r) => [r.subsystem, r]));
  if (!ONS_SUBSYSTEMS.every((s) => bySub.has(s))) return null;
  let ena = 0;
  let mlt = 0;
  for (const s of ONS_SUBSYSTEMS) {
    const r = bySub.get(s)!;
    if (r.ena_pct_mlt <= 0) return null; // MLT unrecoverable, do not guess
    ena += r.ena_mwmed;
    mlt += r.ena_mwmed / (r.ena_pct_mlt / 100);
  }
  if (mlt <= 0) return null;
  return { ena_mwmed: round(ena, 1), ena_pct_mlt: round((ena / mlt) * 100, 2) };
}

export interface BuildOpts {
  availableTs: string;
  /** Inclusive lower bound YYYY-MM-DD; rows before are dropped. */
  since?: string;
  /** Map a date's year to the exact CSV GETs that produced it. */
  earUrlFor?: (year: number) => string;
  enaUrlFor?: (year: number) => string;
}

/**
 * Join EAR + ENA rows into per-day observations: one row per subsystem present
 * plus a derived SIN row when the aggregate is computable.
 */
export function buildOnsObservations(ear: EarRow[], ena: EnaRow[], opts: BuildOpts): OnsObservation[] {
  const earFor = opts.earUrlFor ?? earUrl;
  const enaFor = opts.enaUrlFor ?? enaUrl;
  const dates = new Set<string>();
  const earByDate = new Map<string, EarRow[]>();
  const enaByDate = new Map<string, EnaRow[]>();
  for (const r of ear) {
    if (opts.since && r.date < opts.since) continue;
    dates.add(r.date);
    (earByDate.get(r.date) ?? earByDate.set(r.date, []).get(r.date)!).push(r);
  }
  for (const r of ena) {
    if (opts.since && r.date < opts.since) continue;
    dates.add(r.date);
    (enaByDate.get(r.date) ?? enaByDate.set(r.date, []).get(r.date)!).push(r);
  }

  const out: OnsObservation[] = [];
  for (const date of [...dates].sort()) {
    const year = Number(date.slice(0, 4));
    const e = earByDate.get(date) ?? [];
    const n = enaByDate.get(date) ?? [];
    const base = {
      iso3: "BRA",
      period: date,
      observation_ts: periodToTs(date),
      available_ts: opts.availableTs,
      source: ONS_SOURCE,
      geo_method: ONS_GEO_METHOD,
    };

    for (const s of ONS_SUBSYSTEMS) {
      const er = e.find((r) => r.subsystem === s);
      if (er) {
        out.push({
          ...base,
          version: onsVersion("ear", s),
          source_url: earFor(year),
          subsystem: s,
          ear_pct: er.ear_pct,
          ear_mwmes: er.ear_mwmes,
          ear_max_mwmes: er.ear_max,
        });
      }
      const nr = n.find((r) => r.subsystem === s);
      if (nr) {
        out.push({
          ...base,
          version: onsVersion("ena", s),
          source_url: enaFor(year),
          subsystem: s,
          ena_mwmed: nr.ena_mwmed,
          ena_pct_mlt: nr.ena_pct_mlt,
        });
      }
    }

    const se = sinEar(e);
    if (se) out.push({ ...base, version: onsVersion("ear", "SIN"), source_url: earFor(year), subsystem: "SIN", ...se });
    const sn = sinEna(n);
    if (sn) out.push({ ...base, version: onsVersion("ena", "SIN"), source_url: enaFor(year), subsystem: "SIN", ...sn });
  }
  return out;
}

async function fetchCsv(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "FuturosIngest/1.0 (https://futuros.xyz)" },
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      console.warn(`  [ons-reservoirs] ${res.status} ${url}`);
      return null;
    }
    return await res.text();
  } catch (e) {
    console.warn(`  [ons-reservoirs] dead ${url}: ${(e as Error).message}`);
    return null;
  }
}

/** Calendar years touched by the trailing window ending at `now`. */
export function windowYears(now: Date, days = ONS_WINDOW_DAYS): number[] {
  const start = new Date(now.getTime() - days * 86_400_000).getUTCFullYear();
  const end = now.getUTCFullYear();
  const ys: number[] = [];
  for (let y = start; y <= end; y++) ys.push(y);
  return ys;
}

export const adapterOnsReservoirs: HfAdapter = {
  name: "ONS Brazil reservoirs (EAR/ENA)",
  source: ONS_SOURCE,
  run: async (): Promise<HfAdapterResult> => {
    const now = new Date();
    const since = new Date(now.getTime() - ONS_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
    const ear: EarRow[] = [];
    const ena: EnaRow[] = [];
    for (const y of windowYears(now)) {
      const [et, nt] = await Promise.all([fetchCsv(earUrl(y)), fetchCsv(enaUrl(y))]);
      if (et) ear.push(...parseEarCsv(et));
      if (nt) ena.push(...parseEnaCsv(nt));
    }
    if (ear.length === 0 && ena.length === 0) {
      return { source: ONS_SOURCE, observations: [], coverage_iso3: [] };
    }
    const observations = buildOnsObservations(ear, ena, { availableTs: now.toISOString(), since });
    const days = new Set(observations.map((o) => o.period));
    const latest = [...days].sort().at(-1) ?? "none";
    console.log(`  [ons-reservoirs] ${observations.length} rows over ${days.size} days (latest ${latest}); raw CSVs discarded`);
    return { source: ONS_SOURCE, observations, coverage_iso3: observations.length ? ["BRA"] : [] };
  },
};
