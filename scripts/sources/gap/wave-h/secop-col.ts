/**
 * secop-col.ts · Colombia SECOP II public procurement by department and year
 * (ADM1 series, wave H).
 *
 * Source: datos.gov.co Socrata dataset `jbjy-vk9h` ("SECOP II · Contratos
 * Electrónicos"), published by the Agencia Nacional de Contratación Pública
 * (Colombia Compra Eficiente) under CC BY-SA 4.0. Keyless SoQL.
 *
 * Scope: this is the DEPARTMENT level only. The national COL aggregate from the
 * same dataset is already wired in wave-e/ocds-procurement.ts (country_series);
 * nothing here writes a country_series indicator.
 *
 * One grouped query (department × year × modality) returns every aggregate the
 * layer needs; no contract rows (microdata) are ever stored. The headline series
 * per department is the direct-award share of contracted value; contract count,
 * contracted value and direct-award value ride along in `detail[]`.
 *
 * Honesty caveats encoded below:
 *   1. `departamento` is where the CONTRACTING ENTITY sits, not where the work
 *      happens. Bogotá absorbs national-agency spending. Stated in notes_es.
 *   2. SECOP II adoption rose steeply over 2020-2022, so raw counts track
 *      platform adoption before 2022. Series therefore start at 2022.
 *   3. `valor_del_contrato` has data-entry outliers; the 1e12 COP per-contract
 *      ceiling from ocds-procurement.ts is reused so both layers agree.
 *   4. The publisher's "No Definido" department bucket is dropped from the
 *      department cells (it is not a unit) but stays in the national anchor,
 *      because the national figure is the whole platform under the same filter.
 *   5. The current calendar year is partial and never emitted.
 *   6. Gaps are dropped, never filled: a department-year with no rows is absent.
 */
import { fetchJson } from "../../lib";

export const SECOP_DATASET = "jbjy-vk9h";
export const SECOP_SOURCE_KEY = "SECOP_COL";
export const SECOP_SOURCE_NAME =
  "Colombia Compra Eficiente · SECOP II Contratos Electrónicos (datos.gov.co)";
/** Citation-id prefix. Unique: never a leading segment of `ocds-*` ids. */
export const SECOP_CITATION_PREFIX = "secop-dept-";
/** Full calendar years emitted. 2020-2021 are adoption years (caveat 2). */
export const SECOP_YEARS = [2022, 2023, 2024, 2025] as const;
/** Same per-contract ceiling as wave-e/ocds-procurement.ts (CO_VALUE_CEILING). */
export const SECOP_VALUE_CEILING = 1_000_000_000_000;
/** The publisher's sentinel for an unassigned department. */
export const SECOP_UNDEFINED_DEPT = "No Definido";
/** Grouped SoQL takes ~60s upstream; budget generously. */
export const SECOP_TIMEOUT_MS = 180_000;

/**
 * Modalities counted as direct award: only the plain "Contratación directa"
 * (Ley 1150 de 2007 art. 2 num. 4). "Contratación Directa (con ofertas)" is
 * EXCLUDED on purpose: the entity solicits competing offers through the
 * platform, and it is dominated by special-regime entities (utilities) whose
 * large contracts would swing the share (Antioquia 2025: 2,718 contracts,
 * 7.68 tn COP, measured 2026-09-30). "Régimen especial" is not direct award.
 */
export const SECOP_DIRECT_MODALITIES = new Set(["contratación directa"]);

/**
 * SECOP `departamento` string → canonical ADM1 unit (name + slugifyState slug
 * from src/data/adm1-units.ts, geoBoundaries 2024). Every unit of COL is here.
 */
export const SECOP_DEPT_TO_UNIT: Record<string, { name: string; slug: string }> = {
  "Amazonas": { name: "Amazonas", slug: "amazonas" },
  "Antioquia": { name: "Antioquia", slug: "antioquia" },
  "Arauca": { name: "Arauca", slug: "arauca" },
  "Atlántico": { name: "Atlántico", slug: "atlantico" },
  "Distrito Capital de Bogotá": { name: "Bogotá D.C.", slug: "bogota-d-c" },
  "Bolívar": { name: "Bolívar", slug: "bolivar" },
  "Boyacá": { name: "Boyacá", slug: "boyaca" },
  "Caldas": { name: "Caldas", slug: "caldas" },
  "Caquetá": { name: "Caquetá", slug: "caqueta" },
  "Casanare": { name: "Casanare", slug: "casanare" },
  "Cauca": { name: "Cauca", slug: "cauca" },
  "Cesar": { name: "Cesar", slug: "cesar" },
  "Chocó": { name: "Chocó", slug: "choco" },
  "Córdoba": { name: "Córdoba", slug: "cordoba" },
  "Cundinamarca": { name: "Cundinamarca", slug: "cundinamarca" },
  "Guainía": { name: "Guainía", slug: "guainia" },
  "Guaviare": { name: "Guaviare", slug: "guaviare" },
  "Huila": { name: "Huila", slug: "huila" },
  "La Guajira": { name: "La Guajira", slug: "la-guajira" },
  "Magdalena": { name: "Magdalena", slug: "magdalena" },
  "Meta": { name: "Meta", slug: "meta" },
  "Nariño": { name: "Nariño", slug: "narino" },
  "Norte de Santander": { name: "Norte de Santander", slug: "norte-de-santander" },
  "Putumayo": { name: "Putumayo", slug: "putumayo" },
  "Quindío": { name: "Quindío", slug: "quindio" },
  "Risaralda": { name: "Risaralda", slug: "risaralda" },
  "San Andrés, Providencia y Santa Catalina": {
    name: "San Andrés y Providencia",
    slug: "san-andres-y-providencia",
  },
  "Santander": { name: "Santander", slug: "santander" },
  "Sucre": { name: "Sucre", slug: "sucre" },
  "Tolima": { name: "Tolima", slug: "tolima" },
  "Valle del Cauca": { name: "Valle del Cauca", slug: "valle-del-cauca" },
  "Vaupés": { name: "Vaupés", slug: "vaupes" },
  "Vichada": { name: "Vichada", slug: "vichada" },
};

export interface SecopRawRow {
  departamento?: string;
  y?: string;
  m?: string;
  n?: string;
  v?: string;
}

export interface SecopYearAgg {
  year: number;
  contracts: number;
  value_cop: number;
  direct_contracts: number;
  direct_value_cop: number;
}

export interface SecopDeptAgg {
  departamento: string; // publisher's string, verbatim
  slug: string;
  name: string;
  years: SecopYearAgg[]; // ascending, only years with rows
}

export interface SecopSnapshot {
  dataset: string;
  source_name: string;
  query_url: string;
  retrieved_at: string; // YYYY-MM-DD
  years: number[];
  value_ceiling_cop: number;
  direct_modalities: string[];
  national: SecopYearAgg[];
  departments: SecopDeptAgg[];
  unmapped_departments: string[];
}

function soql(params: Record<string, string>): string {
  const qs = Object.entries(params).map(
    ([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`,
  );
  return `https://www.datos.gov.co/resource/${SECOP_DATASET}.json?${qs.join("&")}`;
}

function whereFor(years: readonly number[], dept?: string): string {
  const lo = Math.min(...years);
  const hi = Math.max(...years) + 1;
  let w =
    `fecha_de_firma >= '${lo}-01-01' AND fecha_de_firma < '${hi}-01-01' ` +
    `AND valor_del_contrato < ${SECOP_VALUE_CEILING}`;
  if (dept) w += ` AND departamento = '${dept.replace(/'/g, "''")}'`;
  return w;
}

/** The one grouped query that feeds the whole layer (all departments). */
export function secopDeptQueryUrl(years: readonly number[] = SECOP_YEARS): string {
  return soql({
    $select:
      "departamento, date_extract_y(fecha_de_firma) AS y, modalidad_de_contratacion AS m, " +
      "count(1) AS n, sum(valor_del_contrato) AS v",
    $where: whereFor(years),
    $group: "departamento, y, m",
    $limit: "50000",
  });
}

/**
 * Per-department deep link: the exact reproducible SoQL aggregate for that
 * department, so a reader can re-derive every number in its cell.
 */
export function secopDeptRecordUrl(
  departamento: string,
  years: readonly number[] = SECOP_YEARS,
): string {
  return soql({
    $select:
      "date_extract_y(fecha_de_firma) AS y, modalidad_de_contratacion AS m, " +
      "count(1) AS n, sum(valor_del_contrato) AS v",
    $where: whereFor(years, departamento),
    $group: "y, m",
    $order: "y, m",
  });
}

/** Dataset page on datos.gov.co (the SourceMeta url_root). */
export const SECOP_URL_ROOT = `https://www.datos.gov.co/Gastos-Gubernamentales/SECOP-II-Contratos-Electr-nicos/${SECOP_DATASET}`;

export function secopCitationId(slug: string, year: number): string {
  return `${SECOP_CITATION_PREFIX}col-${slug}-${year}`;
}

export function isDirectAward(modality: string | undefined): boolean {
  return !!modality && SECOP_DIRECT_MODALITIES.has(modality.trim().toLowerCase());
}

function emptyYear(year: number): SecopYearAgg {
  return { year, contracts: 0, value_cop: 0, direct_contracts: 0, direct_value_cop: 0 };
}

/**
 * Pure fold: grouped rows → per-department and national yearly aggregates.
 * Drops rows with non-numeric fields, years outside `years`, and the publisher's
 * "No Definido" bucket from departments (kept in the national total). Unknown
 * department strings are reported, never guessed.
 */
export function aggregateSecopRows(
  rows: SecopRawRow[],
  years: readonly number[] = SECOP_YEARS,
): Omit<SecopSnapshot, "dataset" | "source_name" | "query_url" | "retrieved_at"> {
  const wanted = new Set(years);
  const national = new Map<number, SecopYearAgg>();
  const depts = new Map<string, Map<number, SecopYearAgg>>();
  const unmapped = new Set<string>();

  for (const r of rows) {
    const year = Number(r.y);
    const n = Number(r.n);
    const v = Number(r.v);
    if (!Number.isInteger(year) || !wanted.has(year)) continue;
    if (!Number.isFinite(n) || n <= 0) continue;
    const value = Number.isFinite(v) ? v : 0;
    const direct = isDirectAward(r.m);

    const nat = national.get(year) ?? emptyYear(year);
    nat.contracts += n;
    nat.value_cop += value;
    if (direct) { nat.direct_contracts += n; nat.direct_value_cop += value; }
    national.set(year, nat);

    const dept = (r.departamento ?? "").trim();
    if (!dept || dept === SECOP_UNDEFINED_DEPT) continue;
    if (!SECOP_DEPT_TO_UNIT[dept]) { unmapped.add(dept); continue; }
    const byYear = depts.get(dept) ?? new Map<number, SecopYearAgg>();
    const agg = byYear.get(year) ?? emptyYear(year);
    agg.contracts += n;
    agg.value_cop += value;
    if (direct) { agg.direct_contracts += n; agg.direct_value_cop += value; }
    byYear.set(year, agg);
    depts.set(dept, byYear);
  }

  const departments: SecopDeptAgg[] = [...depts.entries()]
    .map(([dept, byYear]) => ({
      departamento: dept,
      slug: SECOP_DEPT_TO_UNIT[dept]!.slug,
      name: SECOP_DEPT_TO_UNIT[dept]!.name,
      years: [...byYear.values()].sort((a, b) => a.year - b.year),
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug));

  return {
    years: [...years],
    value_ceiling_cop: SECOP_VALUE_CEILING,
    direct_modalities: [...SECOP_DIRECT_MODALITIES],
    national: [...national.values()].sort((a, b) => a.year - b.year),
    departments,
    unmapped_departments: [...unmapped].sort(),
  };
}

/** Direct-award share of contracted value, %, 1 decimal. null when value is 0. */
export function directShare(a: SecopYearAgg): number | null {
  if (!(a.value_cop > 0)) return null;
  return Math.round((a.direct_value_cop / a.value_cop) * 1000) / 10;
}

/** Live fetch. Never throws; returns null when upstream is dead. */
export async function fetchSecopSnapshot(
  years: readonly number[] = SECOP_YEARS,
  now: Date = new Date(),
): Promise<SecopSnapshot | null> {
  const currentYear = now.getUTCFullYear();
  const complete = years.filter((y) => y < currentYear); // caveat 5
  if (!complete.length) return null;
  const url = secopDeptQueryUrl(complete);
  const rows = await fetchJson<SecopRawRow[]>(url, { retries: 1, timeoutMs: SECOP_TIMEOUT_MS });
  if (!Array.isArray(rows) || !rows.length) {
    console.warn("  [secop-col] grouped query failed or returned no rows");
    return null;
  }
  if (rows.length >= 50000) {
    console.warn("  [secop-col] grouped query hit the 50k row limit; refusing a truncated fold");
    return null;
  }
  const agg = aggregateSecopRows(rows, complete);
  if (agg.unmapped_departments.length) {
    console.warn(`  [secop-col] unmapped departamento values: ${agg.unmapped_departments.join(", ")}`);
  }
  return {
    dataset: SECOP_DATASET,
    source_name: SECOP_SOURCE_NAME,
    query_url: url,
    retrieved_at: now.toISOString().slice(0, 10),
    ...agg,
  };
}

// --- Cell builder (adm1 series shape, as in bake-adm1-sesnsp.ts) ------------

type Pt = { year: number; value: number };

export const SECOP_PARAMETER = "gobernanza-democratica";
export const SECOP_METRIC_LABEL_ES =
  "Participación de la contratación directa en el valor contratado (SECOP II)";
export const SECOP_METRIC_LABEL_EN =
  "Direct-award share of contracted value (SECOP II)";

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export interface SecopCitation {
  id: string;
  source: string;
  title: string;
  url: string;
  retrieved_at: string;
  year: number;
  note: string;
}

export interface SecopSeriesCell {
  parameter: string;
  geography_iso: "COL";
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
  detail: Array<{ col: string; label_es: string; unit: string; series: Pt[] }>;
  notes_es: string;
  provenance: "cited";
}

/**
 * Snapshot → one series cell + one citation per department. A department with
 * fewer than 2 years carrying a computable share is skipped (no imputation).
 */
export function buildSecopSeriesCells(
  snap: SecopSnapshot,
): { cells: SecopSeriesCell[]; citations: SecopCitation[] } {
  const natShare = new Map<number, number>();
  for (const a of snap.national) {
    const s = directShare(a);
    if (s != null) natShare.set(a.year, s);
  }
  const cells: SecopSeriesCell[] = [];
  const citations: SecopCitation[] = [];

  for (const d of snap.departments) {
    const stateSeries: Pt[] = [];
    for (const a of d.years) {
      const s = directShare(a);
      if (s != null) stateSeries.push({ year: a.year, value: s });
    }
    if (stateSeries.length < 2) continue;
    const nationalSeries: Pt[] = [];
    const deltaSeries: Pt[] = [];
    for (const p of stateSeries) {
      const nv = natShare.get(p.year);
      if (nv == null || nv <= 0) continue;
      nationalSeries.push({ year: p.year, value: nv });
      deltaSeries.push({ year: p.year, value: round1(((p.value - nv) / nv) * 100) });
    }
    const sFirst = stateSeries[0]!;
    const sLast = stateSeries[stateSeries.length - 1]!;
    const lastAgg = d.years.find((a) => a.year === sLast.year)!;
    const citationId = secopCitationId(d.slug, sLast.year);
    const url = secopDeptRecordUrl(d.departamento, snap.years);

    const bogota = d.slug === "bogota-d-c"
      ? " Bogotá concentra la contratación de las entidades nacionales con sede en la capital, por lo que su valor no es gasto ejecutado en el Distrito."
      : "";
    const notes =
      `${SECOP_METRIC_LABEL_ES}, ${d.name} (COL), ${sFirst.year}-${sLast.year}. ` +
      `Numerador: modalidad "Contratación directa" (excluye "Contratación Directa (con ofertas)" y régimen especial); ` +
      `denominador: todo el valor firmado en SECOP II (fecha_de_firma) con tope de ` +
      `1 billón COP por contrato para excluir errores de digitación. "Departamento" es la ` +
      `sede de la entidad contratante, no el lugar de ejecución.${bogota} ` +
      `Cubre solo SECOP II (no SECOP I ni TVEC). Series desde 2022 porque 2020-2021 reflejan ` +
      `la adopción de la plataforma. En ${sLast.year}: ${lastAgg.contracts.toLocaleString("es-CO")} ` +
      `contratos por ${round1(lastAgg.value_cop / 1e9).toLocaleString("es-CO")} mil millones COP.`;

    cells.push({
      parameter: SECOP_PARAMETER,
      geography_iso: "COL",
      state_slug: d.slug,
      state_name: d.name,
      metric_label_es: SECOP_METRIC_LABEL_ES,
      unit: "% del valor contratado",
      source: snap.source_name,
      source_url: url,
      citation_id: citationId,
      coverage: "official",
      confidence: "high",
      first_year: sFirst.year,
      last_year: sLast.year,
      state_first: sFirst.value,
      state_last: sLast.value,
      state_cagr_pct: cagr(sFirst.value, sLast.value, sLast.year - sFirst.year),
      national_first: nationalSeries[0]?.value ?? null,
      national_last: nationalSeries[nationalSeries.length - 1]?.value ?? null,
      national_series: nationalSeries,
      state_series: stateSeries,
      delta_series: deltaSeries,
      detail: [
        {
          col: "secop_col_contracts_count_dept",
          label_es: "Contratos públicos firmados en SECOP II",
          unit: "contratos/año",
          series: d.years.map((a) => ({ year: a.year, value: a.contracts })),
        },
        {
          col: "secop_col_contract_value_dept",
          label_es: "Valor de contratos públicos firmados en SECOP II",
          unit: "miles de millones COP corrientes/año",
          series: d.years.map((a) => ({ year: a.year, value: round1(a.value_cop / 1e9) })),
        },
        {
          col: "secop_col_direct_award_value_dept",
          label_es: "Valor adjudicado por contratación directa en SECOP II",
          unit: "miles de millones COP corrientes/año",
          series: d.years.map((a) => ({ year: a.year, value: round1(a.direct_value_cop / 1e9) })),
        },
      ],
      notes_es: notes,
      provenance: "cited",
    });

    citations.push({
      id: citationId,
      source: snap.source_name,
      title:
        `Contratación directa y valor contratado en SECOP II (Direct award and contracted value in SECOP II) · ${d.name}, Colombia, ${sFirst.year}-${sLast.year}`,
      url,
      retrieved_at: `${snap.retrieved_at}T12:00:00.000Z`,
      year: sLast.year,
      note:
        "Agregado SoQL sobre datos.gov.co jbjy-vk9h (CC BY-SA 4.0, Agencia Nacional de Contratación Pública · Colombia Compra Eficiente). Departamento = sede de la entidad contratante.",
    });
  }
  return { cells, citations };
}

// --- Optional ADM1 point cells (latest year, direct-award share) ------------

export interface SecopPointCell {
  parameter: string;
  geography_iso: "COL";
  state_id: string;
  state_name: string;
  state_slug: string;
  national_value: number;
  national_unit: string;
  state_value: number;
  state_value_display: string;
  delta_vs_country_pct: number | null;
  good_direction: "down";
  coverage: "official";
  confidence: "high";
  generated_at: string;
  citation_id: string;
  notes_es: string;
  vintage_year: number;
}

/**
 * Series cell → point cell for its last year. `stateId` must come from the
 * existing canonical cell (geoBoundaries id); the national anchor is the same
 * computation (whole-platform direct-award share) for the same year.
 */
export function pointCellFromSeries(
  cell: SecopSeriesCell,
  stateId: string,
  generatedAt: string,
): SecopPointCell | null {
  const nat = cell.national_series.find((p) => p.year === cell.last_year);
  if (!nat) return null;
  return {
    parameter: cell.parameter,
    geography_iso: "COL",
    state_id: stateId,
    state_name: cell.state_name,
    state_slug: cell.state_slug,
    national_value: nat.value,
    national_unit: cell.unit,
    state_value: cell.state_last,
    state_value_display: `${cell.state_last.toLocaleString("es-CO")} %`,
    delta_vs_country_pct:
      nat.value > 0 ? round1(((cell.state_last - nat.value) / nat.value) * 100) : null,
    good_direction: "down",
    coverage: "official",
    confidence: "high",
    generated_at: generatedAt,
    citation_id: cell.citation_id,
    notes_es: cell.notes_es,
    vintage_year: cell.last_year,
  };
}
