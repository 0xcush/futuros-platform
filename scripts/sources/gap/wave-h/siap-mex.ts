#!/usr/bin/env bun
/**
 * siap-mex.ts · Mexico SIAP (DGSIAP/SADER) "Cierre de la producción agrícola"
 * aggregated from municipio x cultivo x ciclo x modalidad rows up to the 32
 * entidades federativas, one row set per year.
 *
 * Destination: ADM1 series (single-country source, so never country_series).
 * This module fetches and aggregates; `scripts/bake-adm1-siap.ts` bakes the
 * committed aggregate offline (SESNSP pattern) so no build downloads
 * 23 x 6 MB of CSV.
 *
 * Upstream (verified live 2026-09-30):
 *   https://nube.agricultura.gob.mx/index.php?view=10AE434F-A2158368-A120BC5A-EDF4AFAA&ANIO={YYYY}
 *   keyless, 200, Content-Disposition "Cierre_agricola_mun_{YYYY}.csv",
 *   windows-1252, ~5.8 MB/yr, 2003..2025 on this view id. The old
 *   nube.siap.gob.mx / infosiap.siap.gob.mx hosts no longer resolve.
 *   Landing: https://nube.agricultura.gob.mx/datosAbiertos/Agricola.php
 *   License: SADER open data on datos.gob.mx, CC-BY-4.0 (attribution).
 *
 * Aggregation rules (no imputation, ever):
 *   - Hectares (Sembrada, Siniestrada) and Valorproduccion (MXN corrientes)
 *     sum safely across crops.
 *   - Volume is only summed inside ONE crop and ONE unit: "Maiz grano" with
 *     Idunidadmedida 200201 (Tonelada). "Semilla de maiz grano", forage and
 *     popcorn maize are different products and are excluded.
 *   - A year where fewer than 32 entidades come back is dropped whole, so the
 *     national anchor (sum of the 32) is always the same computation as the
 *     state values.
 *   - Values stay nominal: "MXN corrientes", never silently deflated.
 *
 * CLI (live probe, writes nothing unless --write):
 *   bun run scripts/sources/gap/wave-h/siap-mex.ts [--from=2003] [--to=2025] [--write]
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { parseCsv } from "../../lib";
import { ADM1_BY_ISO3 } from "../../../../src/data/adm1-units";
import { slugifyState } from "../../../../src/lib/state-adm1";

export const SIAP_VIEW_ID = "10AE434F-A2158368-A120BC5A-EDF4AFAA";
export const SIAP_LANDING = "https://nube.agricultura.gob.mx/datosAbiertos/Agricola.php";
export const SIAP_FIRST_YEAR = 2003;
export const SIAP_TONNE_UNIT_ID = "200201";
export const SIAP_SOURCE_NAME =
  "SIAP (DGSIAP/SADER) · Cierre de la producción agrícola municipal";
export const SIAP_SNAPSHOT_REL = "scripts/sources/gap/wave-h/data/siap-mex-agricola.json";

/** Per-year keyless CSV download: the exact record every figure is cited to. */
export function siapCsvUrl(year: number): string {
  return `https://nube.agricultura.gob.mx/index.php?view=${SIAP_VIEW_ID}&ANIO=${year}`;
}

/**
 * INEGI clave de entidad (SIAP `Idestado`) to ISO 3166-2:MX subdivision code,
 * the `code` field of ADM1_BY_ISO3.MEX. Keyed by clave, not by name, because
 * SIAP spells some names differently across vintages (Coahuila / Coahuila de
 * Zaragoza, Veracruz / Veracruz de Ignacio de la Llave, Distrito Federal).
 */
export const SIAP_CLAVE_TO_CODE: Record<number, string> = {
  1: "AGU", 2: "BCN", 3: "BCS", 4: "CAM", 5: "COA", 6: "COL", 7: "CHP", 8: "CHH",
  9: "CMX", 10: "DUR", 11: "GUA", 12: "GRO", 13: "HID", 14: "JAL", 15: "MEX", 16: "MIC",
  17: "MOR", 18: "NAY", 19: "NLE", 20: "OAX", 21: "PUE", 22: "QUE", 23: "ROO", 24: "SLP",
  25: "SIN", 26: "SON", 27: "TAB", 28: "TAM", 29: "TLA", 30: "VER", 31: "YUC", 32: "ZAC",
};

/** Resolve a SIAP clave to the canonical platform unit (name + file slug). */
export function siapStateUnit(clave: number): { code: string; name: string; slug: string } | null {
  const code = SIAP_CLAVE_TO_CODE[clave];
  if (!code) return null;
  const unit = (ADM1_BY_ISO3.MEX ?? []).find((u) => u.code === code);
  if (!unit) return null;
  return { code, name: unit.name, slug: slugifyState(unit.name) };
}

/** SIAP CSVs are windows-1252 (Latin-1 superset), not UTF-8. */
export function decodeSiapCsv(buf: ArrayBuffer | Uint8Array): string {
  return new TextDecoder("windows-1252").decode(buf);
}

export interface SiapTotals {
  sembrada_ha: number;
  siniestrada_ha: number;
  valor_mxn: number;
  maiz_grano_t: number;
}

export interface SiapYearAggregate {
  year: number;
  rows: number;
  skipped: number;
  byClave: Map<number, SiapTotals>;
}

function num(v: string | undefined): number | null {
  if (v == null) return null;
  const t = v.trim().replace(/,/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Column aliases: headers drift across vintages ("Nomcultivo Sin Um", "Precio"). */
function col(row: Record<string, string>, ...names: string[]): string | undefined {
  for (const n of names) if (n in row) return row[n];
  return undefined;
}

function normCrop(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

/**
 * Sum municipio rows up to the entidad. Rows whose `Anio` is not `year`, whose
 * clave is not 1..32, or whose area/value fields are non-numeric are counted as
 * skipped, never patched. A blank Siniestrada is read as "not reported" and
 * skipped for the siniestrada sum only when Sembrada is also blank.
 */
export function aggregateSiapRows(rows: Record<string, string>[], year: number): SiapYearAggregate {
  const byClave = new Map<number, SiapTotals>();
  let skipped = 0;
  for (const r of rows) {
    const anio = num(col(r, "Anio"));
    const clave = num(col(r, "Idestado"));
    if (anio !== year || clave == null || !SIAP_CLAVE_TO_CODE[clave]) { skipped++; continue; }
    const sembrada = num(col(r, "Sembrada"));
    const siniestrada = num(col(r, "Siniestrada"));
    const valor = num(col(r, "Valorproduccion"));
    if (sembrada == null || valor == null) { skipped++; continue; }
    const t = byClave.get(clave) ?? { sembrada_ha: 0, siniestrada_ha: 0, valor_mxn: 0, maiz_grano_t: 0 };
    t.sembrada_ha += sembrada;
    t.siniestrada_ha += siniestrada ?? 0;
    t.valor_mxn += valor;
    const crop = normCrop(col(r, "Nomcultivo", "Nomcultivo Sin Um") ?? "");
    const unit = (col(r, "Idunidadmedida") ?? "").trim();
    if (crop === "maiz grano" && unit === SIAP_TONNE_UNIT_ID) {
      const vol = num(col(r, "Volumenproduccion"));
      if (vol != null) t.maiz_grano_t += vol;
    }
    byClave.set(clave, t);
  }
  return { year, rows: rows.length, skipped, byClave };
}

export interface SiapMetrics {
  valor_mmdp: number; // miles de millones MXN corrientes
  sembrada_ha: number;
  maiz_grano_t: number;
  siniestrada_pct: number | null; // null when sembrada is 0 (no denominator)
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function metricsFromTotals(t: SiapTotals): SiapMetrics {
  return {
    valor_mmdp: Math.round(t.valor_mxn / 1e6) / 1e3,
    sembrada_ha: Math.round(t.sembrada_ha),
    maiz_grano_t: Math.round(t.maiz_grano_t),
    siniestrada_pct: t.sembrada_ha > 0 ? r2((t.siniestrada_ha / t.sembrada_ha) * 100) : null,
  };
}

/** Sum of the 32 entidades: the national anchor, same computation as states. */
export function nationalTotals(agg: SiapYearAggregate): SiapTotals {
  const n: SiapTotals = { sembrada_ha: 0, siniestrada_ha: 0, valor_mxn: 0, maiz_grano_t: 0 };
  for (const t of agg.byClave.values()) {
    n.sembrada_ha += t.sembrada_ha;
    n.siniestrada_ha += t.siniestrada_ha;
    n.valor_mxn += t.valor_mxn;
    n.maiz_grano_t += t.maiz_grano_t;
  }
  return n;
}

/** Fetch + aggregate one year. null on any failure (never throws). */
export async function fetchSiapYear(year: number, timeoutMs = 180_000): Promise<SiapYearAggregate | null> {
  try {
    const res = await fetch(siapCsvUrl(year), { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) { console.warn(`[siap-mex] ${year}: HTTP ${res.status}`); return null; }
    const cd = res.headers.get("content-disposition") ?? "";
    if (!cd.includes(`_${year}.csv`)) {
      console.warn(`[siap-mex] ${year}: unexpected Content-Disposition "${cd}" (no file for this year?)`);
      return null;
    }
    const text = decodeSiapCsv(await res.arrayBuffer());
    const rows = parseCsv(text);
    if (!rows.length || !("Idestado" in rows[0]!)) { console.warn(`[siap-mex] ${year}: no Idestado column`); return null; }
    return aggregateSiapRows(rows, year);
  } catch (e) {
    console.warn(`[siap-mex] ${year}: ${(e as Error).message}`);
    return null;
  }
}

export interface SiapSnapshotEntity {
  clave_ent: string;
  code: string;
  slug: string;
  name: string;
  series: Array<{ year: number } & SiapMetrics>;
}

export interface SiapSnapshot {
  source_name: string;
  source_landing: string;
  url_pattern: string;
  license: string;
  retrieved_at: string;
  years: number[];
  dropped_years: number[];
  vintage_note: string;
  national_series: Array<{ year: number } & SiapMetrics>;
  entities: SiapSnapshotEntity[];
}

/** Build the committed aggregate from per-year aggregates (pure). */
export function buildSiapSnapshot(aggs: SiapYearAggregate[], retrievedAt: string, droppedExtra: number[] = []): SiapSnapshot {
  const kept: SiapYearAggregate[] = [];
  const dropped = [...droppedExtra];
  for (const a of [...aggs].sort((x, y) => x.year - y.year)) {
    if (a.byClave.size === 32) kept.push(a);
    else { console.warn(`[siap-mex] ${a.year}: ${a.byClave.size}/32 entidades, year dropped`); dropped.push(a.year); }
  }
  const entities: SiapSnapshotEntity[] = [];
  for (const claveStr of Object.keys(SIAP_CLAVE_TO_CODE)) {
    const clave = Number(claveStr);
    const unit = siapStateUnit(clave);
    if (!unit) continue;
    const series = kept.map((a) => ({ year: a.year, ...metricsFromTotals(a.byClave.get(clave)!) }));
    entities.push({ clave_ent: String(clave).padStart(2, "0"), ...unit, series });
  }
  return {
    source_name: SIAP_SOURCE_NAME,
    source_landing: SIAP_LANDING,
    url_pattern: siapCsvUrl(9999).replace("9999", "{YYYY}"),
    license: "CC-BY-4.0 (datos abiertos SADER/DGSIAP, datos.gob.mx)",
    retrieved_at: retrievedAt,
    years: kept.map((a) => a.year),
    dropped_years: dropped.sort((a, b) => a - b),
    vintage_note:
      "Agregado por Futuros desde los archivos Cierre_agricola_mun_{YYYY}.csv (SIAP, cierre definitivo), " +
      "sumando filas municipio x cultivo x ciclo x modalidad por clave de entidad. Valor en pesos corrientes (sin deflactar). " +
      "Maiz grano = cultivo 'Maiz grano' en toneladas (unidad 200201). Siniestrada % = superficie siniestrada / sembrada. " +
      "Nacional = suma de las 32 entidades. Advertencia: los archivos 2020 y 2021 traen ~28,7 mil filas " +
      "frente a ~36 mil en otros años y ~18,1 M ha sembradas frente a ~20-22 M ha; no se corrige ni se interpola.",
    national_series: kept.map((a) => ({ year: a.year, ...metricsFromTotals(nationalTotals(a)) })),
    entities,
  };
}

if (import.meta.main) {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
  const from = Number(arg("from") ?? SIAP_FIRST_YEAR);
  const to = Number(arg("to") ?? 2025);
  const write = process.argv.includes("--write");
  const aggs: SiapYearAggregate[] = [];
  const failed: number[] = [];
  for (let y = from; y <= to; y++) {
    const a = await fetchSiapYear(y);
    if (a) {
      aggs.push(a);
      const n = metricsFromTotals(nationalTotals(a));
      console.log(`[siap-mex] ${y}: rows=${a.rows} skipped=${a.skipped} entidades=${a.byClave.size} · MEX valor=${n.valor_mmdp} mmdp sembrada=${n.sembrada_ha} ha maiz=${n.maiz_grano_t} t siniestrada=${n.siniestrada_pct}%`);
    } else failed.push(y);
  }
  // Newest-vintage assertion: the year after `to` must not already be published.
  const next = await fetchSiapYear(to + 1, 60_000);
  if (next && next.byClave.size > 0) console.warn(`[siap-mex] WARNING: ${to + 1} is already published (${next.byClave.size} entidades); raise --to`);
  const snap = buildSiapSnapshot(aggs, new Date().toISOString().slice(0, 10), failed);
  const last = snap.years[snap.years.length - 1];
  for (const slug of ["michoacan", "jalisco", "sinaloa", "chiapas", "oaxaca", "sonora"]) {
    const e = snap.entities.find((x) => x.slug === slug);
    const p = e?.series.find((s) => s.year === last);
    if (p) console.log(`  ${e!.name} ${last}: valor=${p.valor_mmdp} mmdp sembrada=${p.sembrada_ha} ha maiz=${p.maiz_grano_t} t siniestrada=${p.siniestrada_pct}%`);
  }
  console.log(`[siap-mex] years kept ${snap.years[0]}..${last} (${snap.years.length}), dropped [${snap.dropped_years.join(",")}], entidades ${snap.entities.length}`);
  if (write) {
    const out = resolve(import.meta.dir, "../../../..", SIAP_SNAPSHOT_REL);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(snap, null, 1) + "\n");
    console.log(`[siap-mex] wrote ${SIAP_SNAPSHOT_REL}`);
  }
}
