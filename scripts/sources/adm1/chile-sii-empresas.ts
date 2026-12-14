/**
 * chile-sii-empresas.ts · Chile SII "Estadísticas de Empresas" → ADM1 time series.
 *
 * Source: Servicio de Impuestos Internos (SII), Estadísticas de Empresas,
 * table PUB_TRAM5_REG.xlsb ("por tramo de ventas (5 tramos) y región del
 * domicilio o casa matriz"), años comerciales 2005-latest. Index page:
 * https://www.sii.cl/sobre_el_sii/estadisticas_de_empresas.html
 *
 * Why adm1-series and not country_series: the source covers ONE country (CHL),
 * far below the 8-country floor of a gap adapter. It does cover all 16 regions,
 * annually since 2005, so its natural home is
 * public/data/parameter-cache-adm1-series/<eje>__CHL__<slug>.json.
 *
 * This module is PURE: parsing, region mapping and cell building. Network and
 * file writes live in scripts/bake-adm1-sii-empresas.ts.
 *
 * Honesty rules applied here:
 *   - The "Sin Información" region (firms with no registered domicile region)
 *     is dropped from the regional cells. The national anchor is the SUM OF THE
 *     16 REGIONS for the same year (same computation as every state value), so
 *     it is slightly below SII's PUB_TOTAL (2024: 415 firms unassigned).
 *   - A region-year is kept only when all 5 size bands (tramos) are present and
 *     every summed field is a finite number. Otherwise the year is dropped for
 *     that region, never filled.
 *   - The national anchor exists for a year only when all 16 regions are
 *     complete for that year.
 *   - An unrecognised SII region label is reported and dropped, never guessed.
 *   - Aggregates only. SII publishes counts, never microdata.
 *
 * Caveat carried into every cell: SII assigns a firm (and every dependent
 * worker it reports) to the region of the firm's domicile or head office
 * ("casa matriz"), not to where the work happens. Region Metropolitana is
 * therefore over-represented for multi-region employers.
 */

import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";

export const SII_EMPRESAS_INDEX_URL = "https://www.sii.cl/sobre_el_sii/estadisticas_de_empresas.html";
export const SII_TRAM5_REG_URL = "https://www.sii.cl/sobre_el_sii/empresas/PUB_TRAM5_REG.xlsb";
export const SII_SOURCE_NAME = "Servicio de Impuestos Internos (SII) · Estadísticas de Empresas";
/** The newest año comercial seen on 2026-09-30 (published October 2025). A parse
 *  that returns an OLDER latest year is a regression and aborts the bake. */
export const SII_EXPECTED_LATEST_YEAR = 2024;

export const SII_CITATION_PREFIX = "sii-empresas-";

/** Column headers of sheet "Datos" in PUB_TRAM5_REG.xlsb, matched verbatim. */
export const COL = {
  year: "Año Comercial",
  tramo: "Tramo según ventas (5 tramos)",
  region: "Región del domicilio o casa matriz",
  firms: "Número de empresas",
  workers: "Número de trabajadores dependientes informados",
  workersFem: "Número de trabajadores dependientes de género femenino informados",
} as const;

export const SII_TRAMOS = ["Sin Ventas/Sin Información", "Micro", "Pequeña", "Mediana", "Grande"] as const;
export type SiiTramo = (typeof SII_TRAMOS)[number];

/** Mirror of `slugifyState` in src/lib/state-adm1.ts (kept local so scripts do
 *  not import a React module). The test asserts parity on every CHL unit. */
export function slugifyState(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Normalise an SII region label for table lookup: strip diacritics and
 *  apostrophes (straight or curly), lowercase, collapse punctuation. */
export function normRegion(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’‘`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** SII region label (normalised) → geoBoundaries ADM1 name in ADM1_BY_ISO3.CHL. */
export const SII_REGION_TO_ADM1: Record<string, string> = {
  "region de arica y parinacota": "Arica y Parinacota",
  "region de tarapaca": "Tarapacá",
  "region de antofagasta": "Antofagasta",
  "region de atacama": "Atacama",
  "region de coquimbo": "Coquimbo",
  "region de valparaiso": "Valparaíso",
  "region metropolitana de santiago": "Metropolitana",
  "region del libertador gral bernardo ohiggins": "O'Higgins",
  "region del maule": "Maule",
  "region de nuble": "Ñuble",
  "region del biobio": "Biobío",
  "region de la araucania": "La Araucanía",
  "region de los rios": "Los Ríos",
  "region de los lagos": "Los Lagos",
  "region aisen del gral carlos ibanez del campo": "Aysén",
  "region de magallanes y de la antartica chilena": "Magallanes",
};

export const SII_UNASSIGNED_REGION = "sin informacion";

export interface ChlUnit { name: string; slug: string; code: string }

/** The 16 canonical CHL units, keyed by slug. */
export function chlUnits(): ChlUnit[] {
  return (ADM1_BY_ISO3.CHL ?? []).map((u) => ({ name: u.name, slug: slugifyState(u.name), code: u.code }));
}

export interface RegionYear {
  firms: number;
  workers: number;
  workersFem: number;
  byTramo: Partial<Record<SiiTramo, number>>;
  tramos: Set<string>;
  bad: boolean;
}

export interface ParsedTram5Reg {
  /** slug → year → aggregate */
  regions: Map<string, Map<number, RegionYear>>;
  /** year → firms in the "Sin Información" region (dropped from cells) */
  unassignedFirms: Map<number, number>;
  unknownRegions: string[];
  warnings: string[];
}

function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(/\s/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Parse the "Datos" sheet rows (sheet_to_json header:1 output: first row is the
 * header). Never throws; a missing header column yields an empty result with a
 * warning.
 */
export function parseTram5RegRows(rows: unknown[][]): ParsedTram5Reg {
  const out: ParsedTram5Reg = { regions: new Map(), unassignedFirms: new Map(), unknownRegions: [], warnings: [] };
  const header = (rows[0] ?? []).map((h) => String(h ?? "").trim());
  const idx = Object.fromEntries(Object.entries(COL).map(([k, h]) => [k, header.indexOf(h)])) as Record<keyof typeof COL, number>;
  const missing = Object.entries(idx).filter(([, i]) => i < 0).map(([k]) => COL[k as keyof typeof COL]);
  if (missing.length) {
    out.warnings.push(`header missing column(s): ${missing.join(" | ")}`);
    return out;
  }
  const unknown = new Set<string>();
  const slugByName = new Map(chlUnits().map((u) => [u.name, u.slug]));

  for (const r of rows.slice(1)) {
    if (!Array.isArray(r) || r.length === 0) continue;
    const year = num(r[idx.year]);
    if (year == null || !Number.isInteger(year)) continue;
    const regionRaw = String(r[idx.region] ?? "").trim();
    const nr = normRegion(regionRaw);
    const firms = num(r[idx.firms]);
    if (nr === SII_UNASSIGNED_REGION) {
      if (firms != null) out.unassignedFirms.set(year, (out.unassignedFirms.get(year) ?? 0) + firms);
      continue;
    }
    const adm1 = SII_REGION_TO_ADM1[nr];
    const slug = adm1 ? slugByName.get(adm1) : undefined;
    if (!slug) {
      unknown.add(regionRaw);
      continue;
    }
    const tramo = String(r[idx.tramo] ?? "").trim();
    const workers = num(r[idx.workers]);
    const workersFem = num(r[idx.workersFem]);
    let byYear = out.regions.get(slug);
    if (!byYear) out.regions.set(slug, (byYear = new Map()));
    let agg = byYear.get(year);
    if (!agg) byYear.set(year, (agg = { firms: 0, workers: 0, workersFem: 0, byTramo: {}, tramos: new Set(), bad: false }));
    if (!(SII_TRAMOS as readonly string[]).includes(tramo)) {
      agg.bad = true;
      out.warnings.push(`${regionRaw} ${year}: unknown tramo "${tramo}"`);
      continue;
    }
    if (agg.tramos.has(tramo)) {
      agg.bad = true;
      out.warnings.push(`${regionRaw} ${year}: duplicate tramo "${tramo}"`);
      continue;
    }
    agg.tramos.add(tramo);
    if (firms == null || workers == null || workersFem == null) {
      agg.bad = true;
      out.warnings.push(`${regionRaw} ${year} ${tramo}: non-numeric value`);
      continue;
    }
    agg.firms += firms;
    agg.workers += workers;
    agg.workersFem += workersFem;
    agg.byTramo[tramo as SiiTramo] = firms;
  }
  out.unknownRegions = [...unknown].sort();
  for (const u of out.unknownRegions) out.warnings.push(`unrecognised SII region label dropped: "${u}"`);
  return out;
}

/** A region-year counts only when complete: all 5 tramos, no bad row. */
export function isComplete(a: RegionYear | undefined): a is RegionYear {
  return !!a && !a.bad && SII_TRAMOS.every((t) => a.tramos.has(t));
}

export type Pt = { year: number; value: number };

export type SiiMetricKey = "total" | "trabfem";

export interface SiiMetric {
  key: SiiMetricKey;
  parameter: "trabajo-economia" | "cohesion-social-inclusion";
  indicator_id: string;
  label_es: string;
  label_en: string;
  unit: string;
  /** Can the regional value be read against the national value? A count cannot
   *  (a region is always a fraction of the country); a share can. */
  comparable_to_national: boolean;
  value: (a: RegionYear) => number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export const SII_METRICS: SiiMetric[] = [
  {
    key: "total",
    parameter: "trabajo-economia",
    indicator_id: "sii_empresas_total",
    label_es: "Número de empresas (contribuyentes empresa, por región de casa matriz)",
    label_en: "Number of firms (business taxpayers, by head-office region)",
    unit: "empresas",
    comparable_to_national: false,
    value: (a) => a.firms,
  },
  {
    key: "trabfem",
    parameter: "cohesion-social-inclusion",
    indicator_id: "sii_trabajadoras_share",
    label_es: "Participación femenina en trabajadores dependientes informados por empresas (%)",
    label_en: "Women's share of dependent workers reported by firms (%)",
    unit: "%",
    comparable_to_national: true,
    value: (a) => (a.workers > 0 ? round1((a.workersFem / a.workers) * 100) : null),
  },
];

/** National aggregate = sum of the 16 regions, only for years where ALL 16 are
 *  complete. Same computation as the regional values. */
export function nationalAggregate(p: ParsedTram5Reg, slugs: string[]): Map<number, RegionYear> {
  const years = new Set<number>();
  for (const s of slugs) for (const y of p.regions.get(s)?.keys() ?? []) years.add(y);
  const out = new Map<number, RegionYear>();
  for (const y of [...years].sort((a, b) => a - b)) {
    const parts = slugs.map((s) => p.regions.get(s)?.get(y));
    if (!parts.every(isComplete)) continue;
    const agg: RegionYear = { firms: 0, workers: 0, workersFem: 0, byTramo: {}, tramos: new Set(SII_TRAMOS), bad: false };
    for (const a of parts as RegionYear[]) {
      agg.firms += a.firms;
      agg.workers += a.workers;
      agg.workersFem += a.workersFem;
      for (const t of SII_TRAMOS) agg.byTramo[t] = (agg.byTramo[t] ?? 0) + (a.byTramo[t] ?? 0);
    }
    out.set(y, agg);
  }
  return out;
}

export function seriesFor(byYear: Map<number, RegionYear> | undefined, m: SiiMetric): Pt[] {
  const pts: Pt[] = [];
  for (const [year, a] of byYear ?? []) {
    if (!isComplete(a)) continue;
    const v = m.value(a);
    if (v == null || !Number.isFinite(v)) continue;
    pts.push({ year, value: v });
  }
  return pts.sort((a, b) => a.year - b.year);
}

export function latestYear(p: ParsedTram5Reg): number | null {
  let max: number | null = null;
  for (const byYear of p.regions.values()) for (const y of byYear.keys()) if (max == null || y > max) max = y;
  return max;
}

export function citationIdFor(m: SiiMetric, year: number): string {
  return `${SII_CITATION_PREFIX}${m.key}-chl-${year}`;
}

function cagr(a: number, b: number, yrs: number): number | null {
  if (yrs <= 0 || a <= 0 || b <= 0) return null;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}

export interface SiiSeriesCell {
  parameter: string;
  geography_iso: "CHL";
  state_slug: string;
  state_name: string;
  metric_id: string;
  metric_label_es: string;
  metric_label_en: string;
  unit: string;
  source: string;
  source_url: string;
  citation_id: string;
  coverage: "official";
  confidence: "high";
  first_year: number;
  last_year: number;
  vintage_year: number;
  state_first: number;
  state_last: number;
  state_cagr_pct: number | null;
  national_first: number | null;
  national_last: number | null;
  national_comparable: boolean;
  national_series: Pt[];
  state_series: Pt[];
  delta_series: Pt[];
  detail: Array<{ label_es: string; value: number; unit: string; year: number }>;
  notes_es: string;
  provenance: "cited";
}

const TRAMO_LABEL_ES: Record<SiiTramo, string> = {
  "Sin Ventas/Sin Información": "Empresas sin ventas o sin información de ventas",
  Micro: "Microempresas (tramo de ventas SII)",
  "Pequeña": "Pequeñas empresas (tramo de ventas SII)",
  Mediana: "Medianas empresas (tramo de ventas SII)",
  Grande: "Grandes empresas (tramo de ventas SII)",
};

/**
 * Build one series cell. Returns null when the region has fewer than 2 points
 * (no imputation, no single-point trend).
 */
export function buildSeriesCell(
  m: SiiMetric,
  unit: ChlUnit,
  regionByYear: Map<number, RegionYear> | undefined,
  national: Map<number, RegionYear>,
): SiiSeriesCell | null {
  const stateSeries = seriesFor(regionByYear, m);
  if (stateSeries.length < 2) return null;
  const nationalSeries = seriesFor(national, m).filter((p) => stateSeries.some((s) => s.year === p.year));
  const natBy = new Map(nationalSeries.map((p) => [p.year, p.value]));
  const deltaSeries: Pt[] = [];
  if (m.comparable_to_national) {
    for (const p of stateSeries) {
      const nv = natBy.get(p.year);
      if (nv == null || nv === 0) continue;
      deltaSeries.push({ year: p.year, value: round1(((p.value - nv) / Math.abs(nv)) * 100) });
    }
  }
  const first = stateSeries[0]!;
  const last = stateSeries[stateSeries.length - 1]!;
  const lastAgg = regionByYear?.get(last.year);
  const detail: SiiSeriesCell["detail"] = [];
  if (m.key === "total" && lastAgg) {
    for (const t of SII_TRAMOS) {
      const v = lastAgg.byTramo[t];
      if (v != null) detail.push({ label_es: TRAMO_LABEL_ES[t], value: v, unit: "empresas", year: last.year });
    }
    const mipyme = (lastAgg.byTramo.Micro ?? 0) + (lastAgg.byTramo["Pequeña"] ?? 0) + (lastAgg.byTramo.Mediana ?? 0);
    detail.push({ label_es: "Empresas MIPYME (micro + pequeña + mediana)", value: mipyme, unit: "empresas", year: last.year });
    detail.push({ label_es: "Trabajadores dependientes informados", value: lastAgg.workers, unit: "trabajadores", year: last.year });
  }
  if (m.key === "trabfem" && lastAgg) {
    detail.push({ label_es: "Trabajadoras dependientes informadas", value: lastAgg.workersFem, unit: "trabajadoras", year: last.year });
    detail.push({ label_es: "Trabajadores dependientes informados (total)", value: lastAgg.workers, unit: "trabajadores", year: last.year });
  }
  const natNote = m.comparable_to_national
    ? "El valor nacional es la misma razón calculada sobre la suma de las 16 regiones."
    : `Total nacional (suma de las 16 regiones) ${natBy.get(last.year)?.toLocaleString("es-CL") ?? "s/d"} en ${last.year}; un recuento regional no se compara con el nacional, por eso no se muestra brecha.`;
  return {
    parameter: m.parameter,
    geography_iso: "CHL",
    state_slug: unit.slug,
    state_name: unit.name,
    metric_id: m.indicator_id,
    metric_label_es: m.label_es,
    metric_label_en: m.label_en,
    unit: m.unit,
    source: SII_SOURCE_NAME,
    source_url: SII_TRAM5_REG_URL,
    citation_id: citationIdFor(m, last.year),
    coverage: "official",
    confidence: "high",
    first_year: first.year,
    last_year: last.year,
    vintage_year: last.year,
    state_first: first.value,
    state_last: last.value,
    state_cagr_pct: m.comparable_to_national ? null : cagr(first.value, last.value, last.year - first.year),
    national_first: m.comparable_to_national ? (nationalSeries[0]?.value ?? null) : null,
    national_last: m.comparable_to_national ? (nationalSeries[nationalSeries.length - 1]?.value ?? null) : null,
    national_comparable: m.comparable_to_national,
    national_series: nationalSeries,
    state_series: stateSeries,
    delta_series: deltaSeries,
    detail,
    notes_es:
      `${m.label_es}, ${unit.name} (CHL), años comerciales ${first.year}-${last.year}. ` +
      "Fuente: SII, Estadísticas de Empresas, tabla por tramo de ventas y región (PUB_TRAM5_REG). " +
      "El SII asigna cada empresa, y los trabajadores que informa, a la región de su domicilio o casa matriz, no al lugar de trabajo; " +
      "la Región Metropolitana queda sobrerrepresentada en empleadores multirregionales. " +
      `Se excluye la fila "Sin Información" de región. ${natNote}`,
    provenance: "cited",
  };
}

export interface SiiCitation {
  id: string;
  source: string;
  title: string;
  url: string;
  retrieved_at: string;
  year: number;
  note: string;
}

export function citationFor(m: SiiMetric, year: number, firstYear: number, retrievedAt: string): SiiCitation {
  return {
    id: citationIdFor(m, year),
    source: SII_SOURCE_NAME,
    title: `${m.label_es} (${m.label_en}) · Chile, 16 regiones, ${firstYear}-${year}`,
    url: SII_TRAM5_REG_URL,
    retrieved_at: retrievedAt,
    year,
    note:
      "Tabla PUB_TRAM5_REG.xlsb (hoja Datos): número de empresas y trabajadores dependientes informados por año comercial, " +
      "tramo de ventas (5 tramos) y región del domicilio o casa matriz. Excluye la región Sin Información. Índice: " +
      SII_EMPRESAS_INDEX_URL,
  };
}

/** Everything the baker needs, from parsed rows. Pure. */
export function buildAllCells(p: ParsedTram5Reg): { cells: SiiSeriesCell[]; national: Map<number, RegionYear>; skipped: string[] } {
  const units = chlUnits();
  const national = nationalAggregate(p, units.map((u) => u.slug));
  const cells: SiiSeriesCell[] = [];
  const skipped: string[] = [];
  for (const m of SII_METRICS) {
    for (const u of units) {
      const c = buildSeriesCell(m, u, p.regions.get(u.slug), national);
      if (c) cells.push(c);
      else skipped.push(`${m.parameter}__CHL__${u.slug}: <2 complete years`);
    }
  }
  return { cells, national, skipped };
}
