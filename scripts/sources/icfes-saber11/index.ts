/**
 * icfes-saber11 · Colombia ICFES Saber 11 department means (ADM1 series).
 *
 * Publisher: Instituto Colombiano para la Evaluación de la Educación (ICFES),
 * via the national open-data portal datos.gov.co (Socrata). Licence: CC BY-SA
 * 4.0 (dataset metadata, `license.name` on /api/views/<id>.json).
 *
 * What we take: the mean `punt_global` (0-500 scale) of the calendar-A sitting
 * (the second-semester exam, periodo YYYY2 or YYYY4, ~500k students a year),
 * grouped server-side by the school's department (`cole_cod_depto_ubicacion`,
 * DANE 2-digit code). Only aggregates are fetched; no microdata row ever
 * leaves Socrata.
 *
 * Why only 2014+: `punt_global` is null for every row before 2014-2 (the exam
 * was restructured in 2014-2 and the 0-500 global score starts there). Mixing
 * the pre-2014 scale would be a break in series, so it is not attempted.
 *
 * Honest gaps (not filled, not interpolated):
 *   - 2018-2 and 2021-2 are absent from every national datos.gov.co dataset
 *     (checked 2026-09-30: kgxf-xxbe has no periodo 20182/20184/20212/20214;
 *     the only per-year datasets are 2020-1 a8xr-en99 and 2020-2 rnvb-vnyh).
 *   - 2023-2025 national microdata exist only on DataIcfes (icfes.gov.co),
 *     which answers HTTP 403 (AWS ELB WAF) to non-browser clients. The
 *     datos.gov.co dataset has been frozen since 2023-08-23.
 *
 * Known upstream defect handled here: periods 20194 and 20224 hold every row
 * twice (1,096,524 rows vs 546,211 distinct `estu_consecutivo` in 20194). The
 * mean of exact duplicates equals the mean of the distinct rows, so the mean
 * is used as published; the student count reported is
 * count(distinct estu_consecutivo), never the doubled row count.
 *
 * Nothing in this module throws on a network failure: the fetchers return null
 * and the caller decides.
 */

import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";

export const ICFES_SOURCE_KEY = "ICFES";
export const ICFES_SOURCE_NAME =
  "ICFES · Resultados Saber 11 (datos.gov.co, CC BY-SA 4.0)";
export const ICFES_CITATION_PREFIX = "icfes-saber11-";
export const ICFES_INDICATOR_ID = "icfes_saber11_punt_global_mean";
export const ICFES_LABEL_ES =
  "Puntaje global promedio Saber 11 (calendario A, segundo semestre)";
export const ICFES_LABEL_EN =
  "Saber 11 mean global score (calendar A, second-semester sitting)";
export const ICFES_UNIT = "puntos (0-500)";
export const SOCRATA_HOST = "https://www.datos.gov.co";
/** Dataset landing on datos.gov.co; `url_root` of the ICFES SourceMeta. */
export const ICFES_URL_ROOT = `${SOCRATA_HOST}/Educaci-n/Resultados-nicos-Saber-11/kgxf-xxbe`;

export interface IcfesPeriod {
  year: number;
  /** Socrata `periodo` value of the calendar-A (second-semester) sitting. */
  periodo: string;
  /** datos.gov.co 4x4 dataset id that holds this periodo. */
  dataset: string;
  /** True when upstream stores every row twice for this periodo. */
  duplicated_rows: boolean;
}

/**
 * Every calendar-A sitting with a published `punt_global` on datos.gov.co.
 * Adding a year means re-probing: `$select=periodo,count(*)&$group=periodo`.
 */
export const ICFES_PERIODS: readonly IcfesPeriod[] = [
  { year: 2014, periodo: "20142", dataset: "kgxf-xxbe", duplicated_rows: false },
  { year: 2015, periodo: "20152", dataset: "kgxf-xxbe", duplicated_rows: false },
  { year: 2016, periodo: "20162", dataset: "kgxf-xxbe", duplicated_rows: false },
  { year: 2017, periodo: "20172", dataset: "kgxf-xxbe", duplicated_rows: false },
  { year: 2019, periodo: "20194", dataset: "kgxf-xxbe", duplicated_rows: true },
  { year: 2020, periodo: "20204", dataset: "rnvb-vnyh", duplicated_rows: false },
  { year: 2022, periodo: "20224", dataset: "kgxf-xxbe", duplicated_rows: true },
] as const;

/** DANE 2-digit department code → ISO 3166-2:CO subdivision code (geoBoundaries `code`). */
export const DANE_TO_ISO_CODE: Record<string, string> = {
  "05": "ANT", "08": "ATL", "11": "DC", "13": "BOL", "15": "BOY", "17": "CAL",
  "18": "CAQ", "19": "CAU", "20": "CES", "23": "COR", "25": "CUN", "27": "CHO",
  "41": "HUI", "44": "LAG", "47": "MAG", "50": "MET", "52": "NAR", "54": "NSA",
  "63": "QUI", "66": "RIS", "68": "SAN", "70": "SUC", "73": "TOL", "76": "VAC",
  "81": "ARA", "85": "CAS", "86": "PUT", "88": "SAP", "91": "AMA", "94": "GUA",
  "95": "GUV", "97": "VAU", "99": "VID",
};

/** Same algorithm as `slugifyState` in src/lib/state-adm1.ts (asserted in the test). */
export function slugifyStateName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export interface IcfesUnit {
  dane: string;
  code: string;
  name: string;
  slug: string;
}

/** Normalise a Socrata department code ("5", "05", "5.0") to 2 digits, or null. */
export function normDane(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!/^\d{1,2}(\.0+)?$/.test(s)) return null;
  return String(parseInt(s, 10)).padStart(2, "0");
}

/** Resolve a DANE code to the canonical geoBoundaries unit, or null if unknown. */
export function unitForDane(raw: unknown): IcfesUnit | null {
  const dane = normDane(raw);
  if (!dane) return null;
  const code = DANE_TO_ISO_CODE[dane];
  if (!code) return null;
  const u = ADM1_BY_ISO3.COL?.find((x) => x.code === code);
  if (!u) return null;
  return { dane, code, name: u.name, slug: slugifyStateName(u.name) };
}

const SELECT_DEPT =
  "cole_cod_depto_ubicacion as cod,cole_depto_ubicacion as depto," +
  "avg(punt_global::number) as mean,count(punt_global) as n_rows," +
  "count(distinct estu_consecutivo) as n_students";
const SELECT_NAT =
  "avg(punt_global::number) as mean,count(punt_global) as n_rows," +
  "count(distinct estu_consecutivo) as n_students";

function soql(dataset: string, params: Record<string, string>): string {
  const q = Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  return `${SOCRATA_HOST}/resource/${dataset}.json?${q}`;
}

/** Server-side GROUP BY department for one sitting (aggregates only). */
export function icfesDeptQueryUrl(p: IcfesPeriod): string {
  return soql(p.dataset, {
    $select: SELECT_DEPT,
    $where: `periodo='${p.periodo}'`,
    $group: "cole_cod_depto_ubicacion,cole_depto_ubicacion",
    $order: "cole_cod_depto_ubicacion",
    $limit: "200",
  });
}

/** National anchor for one sitting, same computation as the department rows. */
export function icfesNationalQueryUrl(p: IcfesPeriod): string {
  return soql(p.dataset, { $select: SELECT_NAT, $where: `periodo='${p.periodo}'` });
}

/**
 * Per-department deep link: the exact SoQL aggregate that reproduces the
 * cited mean, strictly more specific than the dataset landing (url_root).
 */
export function icfesDeptRecordUrl(p: IcfesPeriod, dane: string): string {
  return soql(p.dataset, {
    $select: SELECT_NAT,
    $where: `periodo='${p.periodo}' AND cole_cod_depto_ubicacion='${parseInt(dane, 10)}'`,
  });
}

export function icfesCitationId(slug: string, year: number): string {
  return `${ICFES_CITATION_PREFIX}global-col-${slug}-${year}`;
}
export function icfesNationalCitationId(year: number): string {
  return `${ICFES_CITATION_PREFIX}global-col-${year}`;
}

export interface DeptRow {
  cod?: string | null;
  depto?: string | null;
  mean?: string | null;
  n_rows?: string | null;
  n_students?: string | null;
}
export interface NatRow {
  mean?: string | null;
  n_rows?: string | null;
  n_students?: string | null;
}

export interface DeptPoint {
  dane: string;
  slug: string;
  name: string;
  year: number;
  value: number;
  n_students: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Socrata department rows → department points for one sitting.
 * Drops: the null-department bucket, codes outside the 33 DANE departments,
 * non-numeric means and empty groups. Several raw name spellings for one
 * code (the portal carries e.g. "BOGOTA" and "BOGOTÁ") are merged by a
 * student-weighted mean, which is exact because each group mean is itself
 * a mean over its rows.
 */
export function parseDeptRows(rows: unknown, p: IcfesPeriod): DeptPoint[] {
  if (!Array.isArray(rows)) return [];
  const acc = new Map<string, { unit: IcfesUnit; sum: number; rows: number; students: number }>();
  for (const r of rows as DeptRow[]) {
    const unit = unitForDane(r?.cod);
    if (!unit) continue;
    const mean = Number(r?.mean);
    const nRows = Number(r?.n_rows);
    const nStud = Number(r?.n_students);
    if (!Number.isFinite(mean) || !Number.isFinite(nRows) || nRows <= 0) continue;
    const a = acc.get(unit.dane) ?? { unit, sum: 0, rows: 0, students: 0 };
    a.sum += mean * nRows;
    a.rows += nRows;
    a.students += Number.isFinite(nStud) ? nStud : 0;
    acc.set(unit.dane, a);
  }
  return [...acc.values()]
    .map((a) => ({
      dane: a.unit.dane,
      slug: a.unit.slug,
      name: a.unit.name,
      year: p.year,
      value: round2(a.sum / a.rows),
      n_students: a.students,
    }))
    .sort((x, y) => x.dane.localeCompare(y.dane));
}

export function parseNationalRow(rows: unknown, p: IcfesPeriod): { year: number; value: number; n_students: number } | null {
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const r = rows[0] as NatRow;
  const mean = Number(r?.mean);
  const nStud = Number(r?.n_students);
  if (!Number.isFinite(mean) || mean <= 0) return null;
  return { year: p.year, value: round2(mean), n_students: Number.isFinite(nStud) ? nStud : 0 };
}

/* ── snapshot (committed derived aggregate, SESNSP pattern) ───────────── */

export interface SnapshotEntity {
  dane: string;
  slug: string;
  name: string;
  series: Array<{ year: number; value: number; n_students: number }>;
}
export interface IcfesSnapshot {
  indicator_id: string;
  label_es: string;
  label_en: string;
  unit: string;
  source_key: string;
  source_name: string;
  license: string;
  url_root: string;
  retrieved_at: string;
  periods: IcfesPeriod[];
  gaps_note: string;
  national_series: Array<{ year: number; value: number; n_students: number }>;
  entities: SnapshotEntity[];
}

export const ICFES_GAPS_NOTE =
  "Sin datos publicados en datos.gov.co para 2018-2 ni 2021-2; 2023-2025 solo en DataIcfes (bloqueado). " +
  "No se interpolan años faltantes. Puntaje global disponible desde 2014-2 (escala 0-500).";

/** Build the snapshot from already-parsed per-period results. Pure. */
export function buildSnapshot(
  perPeriod: Array<{ period: IcfesPeriod; depts: DeptPoint[]; national: { year: number; value: number; n_students: number } | null }>,
  retrievedAt: string,
): IcfesSnapshot {
  const byDane = new Map<string, SnapshotEntity>();
  const national: IcfesSnapshot["national_series"] = [];
  for (const { depts, national: nat } of perPeriod) {
    if (nat) national.push(nat);
    for (const d of depts) {
      const e = byDane.get(d.dane) ?? { dane: d.dane, slug: d.slug, name: d.name, series: [] };
      e.series.push({ year: d.year, value: d.value, n_students: d.n_students });
      byDane.set(d.dane, e);
    }
  }
  for (const e of byDane.values()) e.series.sort((a, b) => a.year - b.year);
  national.sort((a, b) => a.year - b.year);
  return {
    indicator_id: ICFES_INDICATOR_ID,
    label_es: ICFES_LABEL_ES,
    label_en: ICFES_LABEL_EN,
    unit: ICFES_UNIT,
    source_key: ICFES_SOURCE_KEY,
    source_name: ICFES_SOURCE_NAME,
    license: "CC BY-SA 4.0",
    url_root: ICFES_URL_ROOT,
    retrieved_at: retrievedAt,
    periods: perPeriod.map((x) => x.period),
    gaps_note: ICFES_GAPS_NOTE,
    national_series: national,
    entities: [...byDane.values()].filter((e) => e.series.length >= 2).sort((a, b) => a.dane.localeCompare(b.dane)),
  };
}

/* ── live fetch (never throws) ────────────────────────────────────────── */

async function getJson(url: string, timeoutMs: number, retries = 2): Promise<unknown | null> {
  for (let i = 0; i <= retries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" } });
      if (r.ok) return await r.json();
      console.warn(`  icfes: HTTP ${r.status} ${url.slice(0, 120)}`);
    } catch (e) {
      console.warn(`  icfes: ${(e as Error).message} ${url.slice(0, 120)}`);
    }
  }
  return null;
}

/**
 * Fetch every sitting live. A sitting whose department query fails is
 * skipped with a warning (never imputed). Returns null when nothing came back.
 */
export async function fetchIcfesSnapshot(opts: { timeoutMs?: number } = {}): Promise<IcfesSnapshot | null> {
  const timeoutMs = opts.timeoutMs ?? 280_000;
  const perPeriod: Parameters<typeof buildSnapshot>[0] = [];
  for (const p of ICFES_PERIODS) {
    const [dRows, nRows] = await Promise.all([
      getJson(icfesDeptQueryUrl(p), timeoutMs),
      getJson(icfesNationalQueryUrl(p), timeoutMs),
    ]);
    const depts = parseDeptRows(dRows, p);
    const national = parseNationalRow(nRows, p);
    if (!depts.length || !national) {
      console.warn(`  icfes: periodo ${p.periodo} skipped (depts=${depts.length}, national=${national ? "ok" : "none"})`);
      continue;
    }
    console.log(`  icfes: ${p.periodo} → ${depts.length} departments, national ${national.value} (n=${national.n_students})`);
    perPeriod.push({ period: p, depts, national });
  }
  if (!perPeriod.length) return null;
  return buildSnapshot(perPeriod, new Date().toISOString().slice(0, 10));
}
