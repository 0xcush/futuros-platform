/**
 * sidra-pnadc · IBGE SIDRA, PNAD Contínua quarterly by UF (Brazil, 27 UFs + Brasil).
 *
 * Pure parsers + URL builders + a never-throwing fetch, consumed by
 * scripts/bake-adm1-pnadc.ts. Tests live next to this file and use the verbatim
 * SIDRA recordings in ./fixtures (zero network).
 *
 * Tables (apisidra.ibge.gov.br, keyless, IBGE open data, credit IBGE):
 *   4099 v4099  Taxa de desocupação, 14+ (%)                       2012Q1+
 *   8529 v12466 Taxa de informalidade dos ocupados, 14+ (%)        2015Q4+
 *   5436 v5932  Rendimento médio mensal real habitual, trabalho
 *               principal (R$ a preços do último trimestre)       2012Q1+ (gap 2020Q2..2022Q1 upstream)
 *
 * Honesty contract:
 *  - Only rows whose variable code equals the requested variable are read, so a
 *    coefficient-of-variation row (5436 v5940 etc.) can never enter a series.
 *  - Non-numeric SIDRA markers ("-", "..", "...", "X") are dropped, never zeroed.
 *  - Annual points are the 4th-quarter value of each year, exactly as IBGE
 *    published it. No averaging, no interpolation; a year without a published
 *    Q4 value has no annual point.
 *  - The national anchor (n1) comes from the same table + variable call as the
 *    UF values, so state-vs-country deltas are like-for-like.
 */

export type Quarter = { code: string; period: string; year: number; q: number; value: number };
export type YearPt = { year: number; value: number };

export interface PnadcSpec {
  key: "desocup" | "informal" | "rendreal";
  table: number;
  variable: number;
  /** extra SIDRA classification path, e.g. "c2/6794" (Sexo = Total) */
  classification?: string;
  parameter: "trabajo-economia" | "cohesion-social-inclusion";
  id: string;
  label_es: string;
  label_en: string;
  label_pt: string;
  unit: string;
  good_direction: "up" | "down";
  decimals: number;
  note_es: string;
}

export const PNADC_SPECS: PnadcSpec[] = [
  {
    key: "desocup",
    table: 4099,
    variable: 4099,
    parameter: "trabajo-economia",
    id: "ibge_pnadc_desocupacao_uf",
    label_es: "Tasa de desocupación (PNAD Contínua, 14+ años)",
    label_en: "Unemployment rate (PNAD Contínua, age 14+)",
    label_pt: "Taxa de desocupação (PNAD Contínua, 14 anos ou mais)",
    unit: "%",
    good_direction: "down",
    decimals: 1,
    note_es: "Tasa de desocupación en la semana de referencia, personas de 14 años o más.",
  },
  {
    key: "informal",
    table: 8529,
    variable: 12466,
    parameter: "trabajo-economia",
    id: "ibge_pnadc_informalidade_uf",
    label_es: "Tasa de informalidad de los ocupados (PNAD Contínua)",
    label_en: "Informality rate of the employed (PNAD Contínua)",
    label_pt: "Taxa de informalidade dos ocupados (PNAD Contínua)",
    unit: "%",
    good_direction: "down",
    decimals: 1,
    note_es:
      "Proporción de ocupados de 14 años o más en trabajo informal (sin registro, sin CNPJ o auxiliar familiar), definición IBGE.",
  },
  {
    key: "rendreal",
    table: 5436,
    variable: 5932,
    classification: "c2/6794",
    parameter: "cohesion-social-inclusion",
    id: "ibge_pnadc_rendimento_real_uf",
    label_es: "Ingreso medio real habitual del trabajo principal (PNAD Contínua)",
    label_en: "Average real usual earnings, main job (PNAD Contínua)",
    label_pt: "Rendimento médio real habitual do trabalho principal (PNAD Contínua)",
    unit: "R$ constantes/mes",
    good_direction: "up",
    decimals: 0,
    note_es:
      "Rendimiento medio mensual real habitual del trabajo principal, ocupados de 14 años o más con ingreso. " +
      "IBGE deflacta toda la serie a precios del último trimestre publicado, por lo que cada edición reexpresa los valores anteriores.",
  },
];

export const APISIDRA = "https://apisidra.ibge.gov.br/values";
export const IBGE_AGREGADOS = "https://servicodados.ibge.gov.br/api/v3/agregados";

/** apisidra GET: Brasil (n1) + all UFs (n3), one variable, every quarter. */
export function sidraValuesUrl(spec: PnadcSpec, period = "all"): string {
  const cls = spec.classification ? `/${spec.classification}` : "";
  return `${APISIDRA}/t/${spec.table}/n1/all/n3/all/v/${spec.variable}/p/${period}${cls}`;
}

/** SIDRA table view pre-filtered to one UF (or Brasil when ufCode is "1"/n1). */
export function sidraDeepLink(spec: PnadcSpec, ufCode: string): string {
  const geo = ufCode === "1" ? "n1/all" : `n3/${ufCode}`;
  const cls = spec.classification ? `/${spec.classification}` : "";
  return `https://sidra.ibge.gov.br/tabela/${spec.table}#/${geo}/v/${spec.variable}/p/all${cls}`;
}

export function metadataUrl(table: number): string {
  return `${IBGE_AGREGADOS}/${table}/metadados`;
}

/** "202602" → {year 2026, q 2, period "2026-Q2"}; null when malformed. */
export function parseQuarterCode(code: string): { year: number; q: number; period: string } | null {
  if (!/^\d{6}$/.test(code)) return null;
  const year = Number(code.slice(0, 4));
  const q = Number(code.slice(4));
  if (q < 1 || q > 4 || year < 2000) return null;
  return { year, q, period: `${year}-Q${q}` };
}

export function slugifyState(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export interface GeoSeries {
  code: string; // SIDRA geo code: "1" = Brasil, 11..53 = UF
  name: string;
  level: "n1" | "n3";
  quarters: Quarter[]; // ascending, numeric only
}

type SidraRow = Record<string, string>;

/**
 * SIDRA "values" JSON → per-geo quarterly series. Row 0 is the header and is
 * skipped. Rows for other variables (CVs), non-numeric markers and non-N1/N3
 * levels are dropped. Duplicate (geo, quarter) keys keep the first value.
 */
export function parseSidraValues(rows: unknown, variable: number): Map<string, GeoSeries> {
  const out = new Map<string, GeoSeries>();
  if (!Array.isArray(rows)) return out;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] as SidraRow;
    if (!r || typeof r !== "object") continue;
    if (String(r.D2C) !== String(variable)) continue;
    const level = r.NC === "1" ? "n1" : r.NC === "3" ? "n3" : null;
    if (!level) continue;
    const qc = parseQuarterCode(String(r.D3C ?? ""));
    if (!qc) continue;
    const raw = String(r.V ?? "").trim();
    if (!/^-?\d+(\.\d+)?$/.test(raw)) continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    const code = String(r.D1C ?? "");
    const name = String(r.D1N ?? "");
    if (!code || !name) continue;
    let g = out.get(code);
    if (!g) {
      g = { code, name, level, quarters: [] };
      out.set(code, g);
    }
    if (g.quarters.some((x) => x.code === r.D3C)) continue;
    g.quarters.push({ code: String(r.D3C), period: qc.period, year: qc.year, q: qc.q, value });
  }
  for (const g of out.values()) g.quarters.sort((a, b) => a.code.localeCompare(b.code));
  return out;
}

/** Annual points = the published Q4 value of each year. No averaging, no fill. */
export function q4Annual(quarters: Quarter[]): YearPt[] {
  return quarters.filter((x) => x.q === 4).map((x) => ({ year: x.year, value: x.value }));
}

export function newestCode(series: Map<string, GeoSeries>): string | null {
  let best: string | null = null;
  for (const g of series.values()) {
    const last = g.quarters[g.quarters.length - 1];
    if (last && (best == null || last.code > best)) best = last.code;
  }
  return best;
}

/** metadados JSON → periodicidade.fim as a 6-digit quarter code string. */
export function metadataNewest(meta: unknown): string | null {
  const fim = (meta as { periodicidade?: { fim?: unknown } })?.periodicidade?.fim;
  const s = String(fim ?? "");
  return parseQuarterCode(s) ? s : null;
}

function round(n: number, d: number): number {
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
}

export function cagrPct(a: number, b: number, yrs: number): number | null {
  if (yrs <= 0 || a <= 0 || b <= 0) return null;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}

export function citationId(spec: PnadcSpec, slug: string, year: number): string {
  return `ibge-pnadcuf-${spec.key}-bra-${slug}-${year}`;
}

export interface IndicatorBlock {
  id: string;
  parameter: string;
  metric_label_es: string;
  metric_label_en: string;
  metric_label_pt: string;
  unit: string;
  good_direction: "up" | "down";
  source: string;
  source_url: string;
  sidra_table: number;
  sidra_variable: number;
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
  national_series: YearPt[];
  state_series: YearPt[];
  delta_series: YearPt[];
  annualization: "q4";
  latest_quarter: { period: string; code: string; value: number; national_value: number | null };
  quarterly_state: Array<{ period: string; value: number }>;
  quarterly_national: Array<{ period: string; value: number }>;
  notes_es: string;
  provenance: "cited";
}

export const SOURCE_NAME = "IBGE · Pesquisa Nacional por Amostra de Domicílios Contínua (PNAD Contínua)";

/**
 * Build one UF's indicator block. Returns null when the UF has fewer than two
 * Q4 points (no series to show; never padded).
 */
export function buildIndicatorBlock(
  spec: PnadcSpec,
  uf: GeoSeries,
  national: GeoSeries | undefined,
  slug: string,
): IndicatorBlock | null {
  const stateSeries = q4Annual(uf.quarters);
  if (stateSeries.length < 2 || uf.quarters.length === 0) return null;
  const natQ4 = new Map(q4Annual(national?.quarters ?? []).map((p) => [p.year, p.value]));
  const natByCode = new Map((national?.quarters ?? []).map((x) => [x.code, x.value]));
  const nationalSeries: YearPt[] = [];
  const deltaSeries: YearPt[] = [];
  for (const p of stateSeries) {
    const nv = natQ4.get(p.year);
    if (nv == null) continue;
    nationalSeries.push({ year: p.year, value: nv });
    if (nv !== 0) deltaSeries.push({ year: p.year, value: round(((p.value - nv) / nv) * 100, 1) });
  }
  const first = stateSeries[0]!;
  const last = stateSeries[stateSeries.length - 1]!;
  const lq = uf.quarters[uf.quarters.length - 1]!;
  const cit = citationId(spec, slug, lq.year);
  return {
    id: spec.id,
    parameter: spec.parameter,
    metric_label_es: spec.label_es,
    metric_label_en: spec.label_en,
    metric_label_pt: spec.label_pt,
    unit: spec.unit,
    good_direction: spec.good_direction,
    source: SOURCE_NAME,
    source_url: sidraDeepLink(spec, uf.code),
    sidra_table: spec.table,
    sidra_variable: spec.variable,
    citation_id: cit,
    coverage: "official",
    confidence: "high",
    first_year: first.year,
    last_year: last.year,
    vintage_year: last.year,
    state_first: first.value,
    state_last: last.value,
    state_cagr_pct: spec.unit === "%" ? null : cagrPct(first.value, last.value, last.year - first.year),
    national_first: nationalSeries[0]?.value ?? null,
    national_last: nationalSeries[nationalSeries.length - 1]?.value ?? null,
    national_series: nationalSeries,
    state_series: stateSeries,
    delta_series: deltaSeries,
    annualization: "q4",
    latest_quarter: { period: lq.period, code: lq.code, value: lq.value, national_value: natByCode.get(lq.code) ?? null },
    quarterly_state: uf.quarters.map((x) => ({ period: x.period, value: x.value })),
    quarterly_national: (national?.quarters ?? []).map((x) => ({ period: x.period, value: x.value })),
    notes_es:
      `${spec.label_es}, ${uf.name} (BRA). Serie anual = valor del 4º trimestre publicado por IBGE ` +
      `(${first.year}–${last.year}); último trimestre ${lq.period}. ${spec.note_es} ` +
      `SIDRA tabla ${spec.table}, variable ${spec.variable}.`,
    provenance: "cited",
  };
}

/** Never throws. null on HTTP error, timeout or non-JSON. */
export async function fetchSidraJson(url: string, timeoutMs = 90_000): Promise<unknown | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" } });
      if (r.ok) return await r.json();
      console.warn(`  ! ${url} → HTTP ${r.status}`);
    } catch (e) {
      console.warn(`  ! ${url} → ${(e as Error).message}`);
    }
    await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
  }
  return null;
}
