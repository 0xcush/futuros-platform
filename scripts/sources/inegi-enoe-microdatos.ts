/**
 * inegi-enoe-microdatos.ts · INEGI ENOE labour informality (TIL1) and
 * underemployment (subocupación) for Mexico, national + 32 entidades
 * federativas, computed from INEGI's KEYLESS open microdata bulk files.
 *
 * Why this module exists
 *   INEGI_TOKEN (the BISE/BIE API token) is not provisioned. The ENOE open
 *   microdata zips are served by INEGI itself with no key:
 *     https://www.inegi.org.mx/contenidos/programas/enoe/15ymas/datosabiertos/{YYYY}/conjunto_de_datos_enoe_{YYYY}_{Q}t_csv.zip
 *   (2020 T3 to 2022 T4 the survey ran as ENOE "Nueva", file stem `enoen`).
 *   The SDEM table (características sociodemográficas) carries INEGI's own
 *   precomputed person-level classifications, so no questionnaire logic is
 *   re-implemented here, only weighted sums:
 *     clase2   = 1 ocupada, 2 desocupada
 *     emp_ppal = 1 empleo informal, 2 empleo formal (primera actividad)
 *     sub_o    = 1 subocupada
 *     fac_tri  = factor de expansión trimestral (older files: `fac`)
 *   Filters follow INEGI's published ENOE processing notes: r_def = 00
 *   (entrevista completa), c_res ∈ {1,3} (residente habitual / nuevo
 *   residente), eda 15..98.
 *
 * Scope vs other streams
 *   The unemployment rate and PEA/ocupada/desocupada levels by entidad are
 *   owned by the wave-H stream cc/src-inegi-enoe (BISE API). This module does
 *   NOT emit them. The unemployment rate is computed only as an internal
 *   cross-check (it must land near INEGI/OECD published values) and printed by
 *   the probe; it is never written.
 *
 * Honesty contract
 *   · Real fetched values only. A quarter whose zip fails to download is
 *     absent, never interpolated. One quarter per year (default T2), never an
 *     annual average.
 *   · Aggregates only. Microdata rows are summed in memory and discarded; no
 *     person-level field ever leaves this module.
 *   · Parser guard: the bulk CSV is documented but its column set has changed
 *     across survey generations. A missing required column, a malformed-row
 *     share above 0.1 %, an entidad code outside 01..32 or an implausible
 *     national total throws EnoeSchemaError. That error is NOT swallowed:
 *     callers let it fail the run loudly. Network failure is the only case
 *     that degrades to "absent" (null + console.warn).
 *
 * License: INEGI "Términos de Libre Uso de la Información"
 *   (https://www.inegi.org.mx/inegi/terminos.html): copy, redistribution,
 *   adaptation and commercial use allowed; attribution "Fuente: INEGI, ENOE"
 *   required and transformations must be disclosed (done in notes_es).
 */

import { fetchBuffer, unzipFindCsv } from "./lib";

export const ENOE_MD_BASE = "https://www.inegi.org.mx/contenidos/programas/enoe/15ymas/datosabiertos";
export const ENOE_PROGRAM_URL = "https://www.inegi.org.mx/programas/enoe/15ymas/#datos_abiertos";
export const INEGI_TERMS_URL = "https://www.inegi.org.mx/inegi/terminos.html";
export const ENOE_MD_SOURCE_NAME = "INEGI · Encuesta Nacional de Ocupación y Empleo (ENOE), microdatos abiertos";

/** Citation-id namespace. `enoe-` already resolves to INEGI in src/lib/source-registry.ts. */
export const ENOE_MD_PREFIX: Record<EnoeMetric, string> = {
  til1: "enoe-til1-mex",
  subocupacion: "enoe-subocup-mex",
};

export type EnoeMetric = "til1" | "subocupacion";

export const ENOE_METRIC_META: Record<
  EnoeMetric,
  { label_es: string; label_en: string; unit: string; good_direction: "down"; definition_es: string }
> = {
  til1: {
    label_es: "Tasa de informalidad laboral (TIL1)",
    label_en: "Labour informality rate (TIL1)",
    unit: "% de la población ocupada",
    good_direction: "down",
    definition_es:
      "Ocupados con empleo informal en su primera actividad (emp_ppal = 1) entre el total de ocupados (clase2 = 1), ponderado con fac_tri.",
  },
  subocupacion: {
    label_es: "Tasa de subocupación",
    label_en: "Underemployment rate",
    unit: "% de la población ocupada",
    good_direction: "down",
    definition_es:
      "Ocupados con necesidad y disponibilidad de trabajar más horas (sub_o = 1) entre el total de ocupados (clase2 = 1), ponderado con fac_tri.",
  },
};

/**
 * INEGI clave de entidad → canonical ADM1 unit (name as in src/data/adm1-units.ts
 * ADM1_BY_ISO3.MEX; slug = slugifyState(name)). Verified by the test file.
 */
export const MEX_ENTIDADES: ReadonlyArray<{ cve: string; name: string; slug: string }> = [
  { cve: "01", name: "Aguascalientes", slug: "aguascalientes" },
  { cve: "02", name: "Baja California", slug: "baja-california" },
  { cve: "03", name: "Baja California Sur", slug: "baja-california-sur" },
  { cve: "04", name: "Campeche", slug: "campeche" },
  { cve: "05", name: "Coahuila", slug: "coahuila" },
  { cve: "06", name: "Colima", slug: "colima" },
  { cve: "07", name: "Chiapas", slug: "chiapas" },
  { cve: "08", name: "Chihuahua", slug: "chihuahua" },
  { cve: "09", name: "Ciudad de México", slug: "ciudad-de-mexico" },
  { cve: "10", name: "Durango", slug: "durango" },
  { cve: "11", name: "Guanajuato", slug: "guanajuato" },
  { cve: "12", name: "Guerrero", slug: "guerrero" },
  { cve: "13", name: "Hidalgo", slug: "hidalgo" },
  { cve: "14", name: "Jalisco", slug: "jalisco" },
  { cve: "15", name: "México", slug: "mexico" },
  { cve: "16", name: "Michoacán", slug: "michoacan" },
  { cve: "17", name: "Morelos", slug: "morelos" },
  { cve: "18", name: "Nayarit", slug: "nayarit" },
  { cve: "19", name: "Nuevo León", slug: "nuevo-leon" },
  { cve: "20", name: "Oaxaca", slug: "oaxaca" },
  { cve: "21", name: "Puebla", slug: "puebla" },
  { cve: "22", name: "Querétaro", slug: "queretaro" },
  { cve: "23", name: "Quintana Roo", slug: "quintana-roo" },
  { cve: "24", name: "San Luis Potosí", slug: "san-luis-potosi" },
  { cve: "25", name: "Sinaloa", slug: "sinaloa" },
  { cve: "26", name: "Sonora", slug: "sonora" },
  { cve: "27", name: "Tabasco", slug: "tabasco" },
  { cve: "28", name: "Tamaulipas", slug: "tamaulipas" },
  { cve: "29", name: "Tlaxcala", slug: "tlaxcala" },
  { cve: "30", name: "Veracruz", slug: "veracruz" },
  { cve: "31", name: "Yucatán", slug: "yucatan" },
  { cve: "32", name: "Zacatecas", slug: "zacatecas" },
];
export const NATIONAL_CVE = "00";

// ── URLs ────────────────────────────────────────────────────────────────────

/** File stem INEGI used for a quarter: ENOE Nueva (`enoen`) ran 2020 T3 to 2022 T4. */
export function enoeStem(year: number, quarter: number): "enoe" | "enoen" {
  if (year === 2020 && quarter >= 3) return "enoen";
  if (year === 2021 || year === 2022) return "enoen";
  return "enoe";
}

/** Exact keyless GET for one quarter's open-data zip (also the citation deep link). */
export function enoeZipUrl(year: number, quarter: number): string {
  if (!Number.isInteger(year) || year < 2005) throw new Error(`enoeZipUrl: bad year ${year}`);
  if (![1, 2, 3, 4].includes(quarter)) throw new Error(`enoeZipUrl: bad quarter ${quarter}`);
  const stem = enoeStem(year, quarter);
  return `${ENOE_MD_BASE}/${year}/conjunto_de_datos_${stem}_${year}_${quarter}t_csv.zip`;
}

/** Zip member holding the SDEM person table, e.g. `.../conjunto_de_datos/conjunto_de_datos_sdem_enoe_2026_2t.csv`. */
export function isSdemDataMember(name: string): boolean {
  const n = name.toLowerCase();
  return n.endsWith(".csv") && /conjunto_de_datos\/conjunto_de_datos_sdem_enoen?_\d{4}_\dt\.csv$/.test(n);
}

// ── Parser (pure) ───────────────────────────────────────────────────────────

export class EnoeSchemaError extends Error {
  constructor(msg: string) {
    super(`ENOE microdata schema guard: ${msg}`);
    this.name = "EnoeSchemaError";
  }
}

export interface EnoeAgg {
  ocupada: number;
  informal: number;
  subocupada: number;
  desocupada: number;
  /** Unweighted respondent count behind `ocupada`, for the small-sample guard. */
  n_ocupada: number;
}

/** Column aliases across survey generations: first match wins. */
const COLS = {
  r_def: ["r_def"],
  c_res: ["c_res"],
  eda: ["eda"],
  weight: ["fac_tri", "fac"],
  ent: ["cve_ent", "ent"],
  clase2: ["clase2"],
  emp_ppal: ["emp_ppal"],
  sub_o: ["sub_o"],
} as const;

/** Guard floor on the national employed total (ENOE 2005..2026 sits at 40M..61M). */
export const NATIONAL_OCUPADA_FLOOR = 35_000_000;
export const NATIONAL_OCUPADA_CEIL = 80_000_000;
/** A state estimate backed by fewer respondents than this is dropped, not shown. */
export const MIN_STATE_RESPONDENTS = 300;

function emptyAgg(): EnoeAgg {
  return { ocupada: 0, informal: 0, subocupada: 0, desocupada: 0, n_ocupada: 0 };
}

/**
 * Sum the SDEM person table into per-entidad aggregates (+ "00" national).
 * Throws EnoeSchemaError on any structural surprise. Pure: no I/O.
 */
export function aggregateSdem(csv: string, opts: { checkNationalTotal?: boolean } = {}): Map<string, EnoeAgg> {
  const { checkNationalTotal = true } = opts;
  const lines = csv.split("\n");
  // BOM: U+FEFF when decoded as UTF-8, the 3 chars "ï»¿" when decoded as latin1 (2021-2022 files carry one).
  const header = (lines[0] ?? "").replace(/^(﻿|ï»¿)/, "").replace(/\r$/, "").split(",").map((h) => h.trim().toLowerCase());
  const idx: Record<keyof typeof COLS, number> = {} as Record<keyof typeof COLS, number>;
  for (const [key, aliases] of Object.entries(COLS) as Array<[keyof typeof COLS, readonly string[]]>) {
    const i = aliases.map((a) => header.indexOf(a)).find((j) => j >= 0);
    if (i === undefined) throw new EnoeSchemaError(`missing column ${aliases.join("|")} (header has ${header.length} columns)`);
    idx[key] = i;
  }
  const out = new Map<string, EnoeAgg>();
  out.set(NATIONAL_CVE, emptyAgg());
  let rows = 0;
  let malformed = 0;
  for (let li = 1; li < lines.length; li++) {
    const line = lines[li]!.replace(/\r$/, "");
    if (!line) continue;
    rows++;
    const f = line.split(",");
    if (f.length !== header.length) {
      malformed++;
      continue;
    }
    const rdef = f[idx.r_def]!.trim();
    if (rdef !== "0" && rdef !== "00") continue;
    const cres = f[idx.c_res]!.trim();
    if (cres !== "1" && cres !== "3") continue;
    const eda = Number(f[idx.eda]!.trim());
    if (!Number.isFinite(eda) || eda < 15 || eda > 98) continue;
    const w = Number(f[idx.weight]!.trim());
    if (!Number.isFinite(w) || w <= 0) continue;
    const entRaw = f[idx.ent]!.trim();
    const ent = entRaw.padStart(2, "0");
    const entN = Number(ent);
    if (!/^\d{2}$/.test(ent) || entN < 1 || entN > 32) throw new EnoeSchemaError(`entidad code "${entRaw}" outside 01..32 at line ${li + 1}`);
    const c2 = f[idx.clase2]!.trim();
    for (const k of [ent, NATIONAL_CVE]) {
      let a = out.get(k);
      if (!a) {
        a = emptyAgg();
        out.set(k, a);
      }
      if (c2 === "1") {
        a.ocupada += w;
        a.n_ocupada += 1;
        if (f[idx.emp_ppal]!.trim() === "1") a.informal += w;
        if (f[idx.sub_o]!.trim() === "1") a.subocupada += w;
      } else if (c2 === "2") {
        a.desocupada += w;
      }
    }
  }
  if (rows === 0) throw new EnoeSchemaError("no data rows");
  if (malformed / rows > 0.001) throw new EnoeSchemaError(`${malformed}/${rows} rows have a field count != header (${header.length})`);
  const nat = out.get(NATIONAL_CVE)!;
  if (checkNationalTotal && (nat.ocupada < NATIONAL_OCUPADA_FLOOR || nat.ocupada > NATIONAL_OCUPADA_CEIL)) {
    throw new EnoeSchemaError(`implausible national ocupada ${Math.round(nat.ocupada)} (expected ${NATIONAL_OCUPADA_FLOOR}..${NATIONAL_OCUPADA_CEIL})`);
  }
  if (nat.ocupada > 0 && nat.informal === 0) throw new EnoeSchemaError("emp_ppal never equals 1: classification codes changed");
  return out;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Rate for one aggregate, or null when the base is empty or too thin. */
export function rateFor(a: EnoeAgg | undefined, metric: EnoeMetric, minRespondents = MIN_STATE_RESPONDENTS): number | null {
  if (!a || a.ocupada <= 0 || a.n_ocupada < minRespondents) return null;
  const num = metric === "til1" ? a.informal : a.subocupada;
  return round1((num / a.ocupada) * 100);
}

/** Internal cross-check only (not emitted: owned by the wave-H BISE stream). */
export function unemploymentRate(a: EnoeAgg | undefined): number | null {
  if (!a || a.ocupada + a.desocupada <= 0) return null;
  return Math.round((a.desocupada / (a.ocupada + a.desocupada)) * 10000) / 100;
}

// ── Fetch (network) ─────────────────────────────────────────────────────────

export interface EnoeQuarter {
  year: number;
  quarter: number;
  url: string;
  agg: Map<string, EnoeAgg>;
}

/** True when the bytes start with the local-file-header magic "PK\x03\x04". */
export function isZip(buf: Buffer): boolean {
  return buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50;
}

/** Zip bytes → SDEM CSV text. Throws EnoeSchemaError if the member is not found. */
export function sdemCsvFromZip(buf: Buffer): string {
  const csv = unzipFindCsv(buf, isSdemDataMember);
  if (!csv) throw new EnoeSchemaError("zip has no conjunto_de_datos_sdem_*.csv member (or unsupported compression)");
  return csv.toString("latin1");
}

/**
 * Download + aggregate one quarter. Network failure → null + warn (quarter is
 * absent). Schema surprise → EnoeSchemaError propagates (fail loudly).
 * `readLocal` lets the bake reuse an already-downloaded zip.
 */
export async function fetchEnoeQuarter(
  year: number,
  quarter: number,
  opts: {
    timeoutMs?: number;
    readLocal?: (url: string) => Buffer | null;
    saveLocal?: (url: string, buf: Buffer) => void;
  } = {},
): Promise<EnoeQuarter | null> {
  const url = enoeZipUrl(year, quarter);
  let buf = opts.readLocal?.(url) ?? null;
  if (!buf) {
    const ab = await fetchBuffer(url, { retries: 1, timeoutMs: opts.timeoutMs ?? 600_000 });
    if (!ab) {
      console.warn(`  inegi-enoe-microdatos: ${year} T${quarter} not fetched (${url}); quarter left absent`);
      return null;
    }
    buf = Buffer.from(ab);
    if (!isZip(buf)) {
      // INEGI answers an unpublished quarter with HTTP 200 + a ~2 KB HTML page (soft 404).
      console.warn(`  inegi-enoe-microdatos: ${year} T${quarter} is not a zip (${buf.length} bytes, soft 404 at ${url}); quarter left absent`);
      return null;
    }
    opts.saveLocal?.(url, buf);
  }
  const agg = aggregateSdem(sdemCsvFromZip(buf));
  return { year, quarter, url, agg };
}

// ── Cell builder (pure) ─────────────────────────────────────────────────────

export interface Pt {
  year: number;
  value: number;
}

export interface EnoeSeriesCell {
  parameter: string;
  geography_iso: "MEX";
  state_slug: string;
  state_name: string;
  metric_label_es: string;
  unit: string;
  source: string;
  source_url: string;
  citation_id: string;
  coverage: "official";
  confidence: "high";
  first_year: number;
  last_year: number;
  state_first: number;
  state_last: number;
  state_cagr_pct: number;
  national_first: number | null;
  national_last: number | null;
  national_series: Pt[];
  state_series: Pt[];
  delta_series: Pt[];
  detail: Array<{ year: number; quarter: string; state_value: number; national_value: number | null; source_url: string }>;
  notes_es: string;
  provenance: "cited";
  vintage_year: number;
}

export interface EnoeCitation {
  id: string;
  source: string;
  title: string;
  url: string;
  retrieved_at: string;
  year: number;
  note: string;
}

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}

export function citationIdFor(metric: EnoeMetric, latest: { year: number; quarter: number }): string {
  return `${ENOE_MD_PREFIX[metric]}-${latest.year}t${latest.quarter}`;
}

/**
 * Build one adm1-series cell per entidad with >= 2 real points. Quarters are
 * sorted ascending; a year with no fetched quarter simply has no point.
 */
export function buildEnoeCells(
  quarters: EnoeQuarter[],
  metric: EnoeMetric,
  eje: string,
  opts: { minRespondents?: number } = {},
): { cells: EnoeSeriesCell[]; citation: EnoeCitation | null; national: Pt[] } {
  const qs = [...quarters].sort((a, b) => a.year - b.year || a.quarter - b.quarter);
  if (!qs.length) return { cells: [], citation: null, national: [] };
  const latest = qs[qs.length - 1]!;
  const meta = ENOE_METRIC_META[metric];
  const citation_id = citationIdFor(metric, latest);
  const national: Pt[] = [];
  for (const q of qs) {
    const v = rateFor(q.agg.get(NATIONAL_CVE), metric, 0);
    if (v != null) national.push({ year: q.year, value: v });
  }
  const natByYear = new Map(national.map((p) => [p.year, p.value]));
  const qLabel = qs.map((q) => `${q.year} T${q.quarter}`).join(", ");
  const cells: EnoeSeriesCell[] = [];
  for (const ent of MEX_ENTIDADES) {
    const state: Pt[] = [];
    const detail: EnoeSeriesCell["detail"] = [];
    for (const q of qs) {
      const v = rateFor(q.agg.get(ent.cve), metric, opts.minRespondents ?? MIN_STATE_RESPONDENTS);
      if (v == null) continue;
      state.push({ year: q.year, value: v });
      detail.push({ year: q.year, quarter: `T${q.quarter}`, state_value: v, national_value: natByYear.get(q.year) ?? null, source_url: q.url });
    }
    if (state.length < 2) continue;
    const nat: Pt[] = [];
    const delta: Pt[] = [];
    for (const p of state) {
      const nv = natByYear.get(p.year);
      if (nv == null || nv <= 0) continue;
      nat.push({ year: p.year, value: nv });
      delta.push({ year: p.year, value: round1(((p.value - nv) / nv) * 100) });
    }
    const first = state[0]!;
    const last = state[state.length - 1]!;
    cells.push({
      parameter: eje,
      geography_iso: "MEX",
      state_slug: ent.slug,
      state_name: ent.name,
      metric_label_es: meta.label_es,
      unit: meta.unit,
      source: ENOE_MD_SOURCE_NAME,
      source_url: latest.url,
      citation_id,
      coverage: "official",
      confidence: "high",
      first_year: first.year,
      last_year: last.year,
      state_first: first.value,
      state_last: last.value,
      state_cagr_pct: cagr(first.value, last.value, last.year - first.year),
      national_first: nat[0]?.value ?? null,
      national_last: nat[nat.length - 1]?.value ?? null,
      national_series: nat,
      state_series: state,
      delta_series: delta,
      detail,
      notes_es:
        `${meta.label_es}, ${ent.name} (MEX), un trimestre por año (${qLabel}), sin promedios anuales. ` +
        `Cálculo propio a partir de los microdatos abiertos de la ENOE (tabla SDEM): ${meta.definition_es} ` +
        `Filtros INEGI: r_def = 00, c_res 1 o 3, edad 15 a 98. Clave de entidad INEGI: ${ent.cve}. Fuente: INEGI, ENOE.`,
      provenance: "cited",
      vintage_year: last.year,
    });
  }
  const citation: EnoeCitation = {
    id: citation_id,
    source: ENOE_MD_SOURCE_NAME,
    title: `${meta.label_es} (${meta.label_en}) · México, 32 entidades, ${latest.year} T${latest.quarter}`,
    url: latest.url,
    retrieved_at: new Date().toISOString(),
    year: latest.year,
    note:
      `Cálculo propio sobre microdatos abiertos ENOE (SDEM), ponderado con fac_tri; trimestres ${qLabel}. ` +
      `Licencia: Términos de Libre Uso de la Información del INEGI (${INEGI_TERMS_URL}). Fuente: INEGI, ENOE.`,
  };
  return { cells, citation, national };
}
