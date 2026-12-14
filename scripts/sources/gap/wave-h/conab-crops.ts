/**
 * conab-crops.ts · Conab (Companhia Nacional de Abastecimento, Brasil) grain
 * crop series by Unidade da Federação: planted area, yield and production,
 * crop years 1976/77 onward.
 *
 * Source file (keyless, no auth, verified 2026-09-30, HTTP 200, BIFF .xls):
 *   https://www.gov.br/conab/pt-br/atuacao/informacoes-agropecuarias/safras/
 *     series-historicas/graos/graos-por-unidades-da-federacao/
 *     brasilufseriehist.xls/@@download/file
 * Three sheets: "Área" (mil ha), "Produtividade" (kg/ha), "Produção" (mil t).
 * Header row = "UF/REGIÃO" + crop-year labels ("2024/25"). The LAST column is
 * a forecast ("2025/26 Previsão (¹)", legend "Estimativa em setembro/2026");
 * it is DROPPED here: only closed crop years are published by Futuros.
 *
 * Destination: adm1_series (Brazil only, 27 UFs). A single-country source
 * cannot enter the country_series layer (8-country floor), so this module
 * exports pure parsers + a cell builder, and `scripts/bake-adm1-conab.ts`
 * writes `parameter-cache-adm1-series/<CONAB_EJE>__BRA__<slug>.json`.
 *
 * Year convention: a crop year "YYYY/yy" maps to its ENDING calendar year
 * ("2024/25" -> 2025), because the Brazilian grain harvest closes in the
 * second calendar year of the crop cycle. This is stated in every cell's
 * notes_es.
 *
 * Eje choice: `trabajo-economia__BRA__*` series files are already owned by
 * the GDL income index (ingest-adm1-series-gdl.ts) and the layer holds ONE
 * metric per (eje, state). Writing there would overwrite GDL. Conab therefore
 * lands on `medio-ambiente-clima` (land use / food system), which needs a
 * one-line append to ADM1_SERIES_SLUGS in src/lib/state-adm1.ts to render.
 *
 * Headline metric = yield (kg/ha): an intensive quantity, so the state vs
 * national delta is meaningful and the national anchor (row BRASIL of the
 * same sheet) is the same computation. Production and area ride along as
 * `detail[]` series (extensive totals, no delta computed against Brazil).
 *
 * License: gov.br portal footer CC BY-ND 3.0 BR. Values are republished
 * unmodified (float noise from the spreadsheet trimmed: area/production to 3
 * decimals, yield to whole kg/ha as Conab displays it) with attribution. No
 * ratio is derived by Futuros.
 *
 * Honesty contract: fetch failure -> null (never throws); non-numeric or
 * empty cells are dropped, never imputed; values <= 0 (unit not yet created,
 * e.g. Tocantins before 1988, or nothing planted) are dropped; a UF with fewer than 2 closed-year points is skipped.
 */
import * as XLSX from "xlsx";
import { ADM1_BY_ISO3 } from "../../../../src/data/adm1-units";
import { BROWSER_UA, type SeriesPoint } from "../../lib";

export const CONAB_UF_XLS_URL =
  "https://www.gov.br/conab/pt-br/atuacao/informacoes-agropecuarias/safras/series-historicas/graos/graos-por-unidades-da-federacao/brasilufseriehist.xls/@@download/file";
/** Human page that lists the file (for notes; the citation uses the xls). */
export const CONAB_UF_PAGE_URL =
  "https://www.gov.br/conab/pt-br/atuacao/informacoes-agropecuarias/safras/series-historicas/graos/graos-por-unidades-da-federacao";

export const CONAB_SOURCE_KEY = "CONAB";
export const CONAB_SOURCE_NAME = "Conab · Série histórica de grãos por UF";
/** Citation id = `${CONAB_CITATION_PREFIX}${slug}-${year}`. */
export const CONAB_CITATION_PREFIX = "conab-graos-bra-";
export const CONAB_EJE = "medio-ambiente-clima";

export type ConabMetric = "area" | "yield" | "production";

export const CONAB_SHEETS: Record<
  ConabMetric,
  { sheet: string; id: string; col: string; label_es: string; label_en: string; unit: string; decimals: number }
> = {
  yield: {
    sheet: "Produtividade",
    id: "conab_graos_produtividade_uf",
    col: "produtividade",
    label_es: "Rendimiento medio de granos (Conab)",
    label_en: "Average grain yield (Conab)",
    unit: "kg/ha",
    decimals: 0,
  },
  production: {
    sheet: "Produção",
    id: "conab_graos_producao_uf",
    col: "producao",
    label_es: "Producción total de granos (Conab)",
    label_en: "Total grain production (Conab)",
    unit: "mil t",
    decimals: 3,
  },
  area: {
    sheet: "Área",
    id: "conab_graos_area_uf",
    col: "area",
    label_es: "Área sembrada de granos (Conab)",
    label_en: "Planted grain area (Conab)",
    unit: "mil ha",
    decimals: 3,
  },
};

/** Aggregate rows in the Conab sheets that are NOT a UF. */
export const CONAB_AGGREGATE_ROWS = new Set([
  "NORTE", "NORDESTE", "CENTRO-OESTE", "SUDESTE", "SUL",
  "NORTE/NORDESTE", "CENTRO-SUL", "BRASIL",
]);
export const CONAB_NATIONAL_ROW = "BRASIL";

/** "2024/25" -> 2025; "1999/00" -> 2000. Anything else (forecast labels) -> null. */
export function cropYearToEndYear(label: unknown): number | null {
  if (typeof label !== "string") return null;
  const m = label.trim().match(/^(\d{4})\/(\d{2})$/);
  if (!m) return null;
  const start = Number(m[1]);
  const end2 = Number(m[2]);
  const end = Math.floor((start + 1) / 100) * 100 + end2;
  if (end !== start + 1) return null; // malformed pair, e.g. "2024/27"
  return end;
}

/** Same slug rule as `slugifyState` in src/lib/state-adm1.ts (kept in sync by test). */
export function slugifyUf(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** 2-letter UF code -> canonical ADM1 unit (name + slug). null if unknown. */
export function ufUnit(code: string): { code: string; name: string; slug: string } | null {
  const u = (ADM1_BY_ISO3.BRA ?? []).find((x) => x.code === code.trim().toUpperCase());
  return u ? { code: u.code, name: u.name, slug: slugifyUf(u.name) } : null;
}

export interface ParsedConabSheet {
  /** Closed crop-year columns kept, in sheet order. */
  columns: Array<{ index: number; crop_year: string; year: number }>;
  /** Header label of any dropped non-closed column (the forecast). */
  dropped: string[];
  /** Row label (UF code or aggregate) -> ascending, null-free series. */
  rows: Map<string, SeriesPoint[]>;
}

function roundTo(n: number, d: number): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

/**
 * Parse one Conab sheet given as an array of rows (SheetJS `header: 1`).
 * Returns null when no "UF/REGIÃO" header row is present (layout changed).
 */
export function parseConabSheet(
  rows: unknown[][],
  opts: { decimals: number },
): ParsedConabSheet | null {
  const norm = (v: unknown) =>
    typeof v === "string" ? v.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toUpperCase() : "";
  const h = rows.findIndex((r) => Array.isArray(r) && norm(r[0]) === "UF/REGIAO");
  if (h < 0) return null;
  const header = rows[h]!;
  const columns: ParsedConabSheet["columns"] = [];
  const dropped: string[] = [];
  for (let i = 1; i < header.length; i++) {
    const lab = header[i];
    if (lab == null || (typeof lab === "string" && lab.trim() === "")) continue;
    const year = cropYearToEndYear(lab);
    if (year == null) dropped.push(String(lab).trim());
    else columns.push({ index: i, crop_year: String(lab).trim(), year });
  }
  const out = new Map<string, SeriesPoint[]>();
  for (let r = h + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const label = typeof row[0] === "string" ? row[0].trim().toUpperCase() : "";
    if (!label) continue;
    if (/^(LEGENDA|FONTE|NOTA)/.test(label)) break;
    const pts: SeriesPoint[] = [];
    for (const c of columns) {
      const v = row[c.index];
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      // Zero = the unit did not exist / planted nothing (e.g. TO before 1988):
      // not an observation, so it is dropped rather than published as 0.
      if (v <= 0) continue;
      pts.push({ year: c.year, value: roundTo(v, opts.decimals) });
    }
    pts.sort((a, b) => a.year - b.year);
    if (!out.has(label)) out.set(label, pts);
  }
  return { columns, dropped, rows: out };
}

/** Read the three sheets of the Conab workbook. null when a sheet is missing. */
export function readConabWorkbook(buf: Uint8Array): Record<ConabMetric, unknown[][]> | null {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buf, { type: "buffer" });
  } catch {
    return null;
  }
  const out: Partial<Record<ConabMetric, unknown[][]>> = {};
  for (const [metric, spec] of Object.entries(CONAB_SHEETS) as Array<[ConabMetric, (typeof CONAB_SHEETS)[ConabMetric]]>) {
    const name = wb.SheetNames.find((n) => n.normalize("NFC").trim() === spec.sheet.normalize("NFC"));
    if (!name) return null;
    out[metric] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name]!, { header: 1, raw: true, defval: null });
  }
  return out as Record<ConabMetric, unknown[][]>;
}

export interface ConabPanel {
  latest_year: number;
  latest_crop_year: string;
  first_year: number;
  dropped_columns: string[];
  national: Record<ConabMetric, SeriesPoint[]>;
  states: Array<{ code: string; name: string; slug: string } & Record<ConabMetric, SeriesPoint[]>>;
  unmatched_rows: string[];
}

/** Combine the three parsed sheets into one panel keyed on canonical UFs. */
export function buildConabPanel(sheets: Record<ConabMetric, unknown[][]>): ConabPanel | null {
  const parsed = {} as Record<ConabMetric, ParsedConabSheet>;
  for (const metric of Object.keys(CONAB_SHEETS) as ConabMetric[]) {
    const p = parseConabSheet(sheets[metric], {
      decimals: CONAB_SHEETS[metric].decimals,
    });
    if (!p || p.columns.length === 0) return null;
    parsed[metric] = p;
  }
  const cols = parsed.production.columns;
  const latest = cols.reduce((a, b) => (b.year > a.year ? b : a));
  const first = cols.reduce((a, b) => (b.year < a.year ? b : a));
  const national = {} as Record<ConabMetric, SeriesPoint[]>;
  for (const m of Object.keys(parsed) as ConabMetric[]) national[m] = parsed[m].rows.get(CONAB_NATIONAL_ROW) ?? [];

  const states: ConabPanel["states"] = [];
  const unmatched: string[] = [];
  for (const label of parsed.production.rows.keys()) {
    if (CONAB_AGGREGATE_ROWS.has(label)) continue;
    const u = ufUnit(label);
    if (!u) {
      unmatched.push(label);
      continue;
    }
    states.push({
      ...u,
      area: parsed.area.rows.get(label) ?? [],
      yield: parsed.yield.rows.get(label) ?? [],
      production: parsed.production.rows.get(label) ?? [],
    });
  }
  const dropped = [...new Set(Object.values(parsed).flatMap((p) => p.dropped))];
  return {
    latest_year: latest.year,
    latest_crop_year: latest.crop_year,
    first_year: first.year,
    dropped_columns: dropped,
    national,
    states,
    unmatched_rows: unmatched,
  };
}

/** Keyless download of the Conab workbook. null on any failure; never throws. */
export async function fetchConabWorkbook(timeoutMs = 60_000): Promise<Uint8Array | null> {
  try {
    const r = await fetch(CONAB_UF_XLS_URL, {
      headers: { "User-Agent": BROWSER_UA },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) {
      console.warn(`[conab-crops] HTTP ${r.status} for ${CONAB_UF_XLS_URL}`);
      return null;
    }
    const buf = new Uint8Array(await r.arrayBuffer());
    return buf.byteLength > 1000 ? buf : null;
  } catch (e) {
    console.warn(`[conab-crops] fetch failed: ${(e as Error).message}`);
    return null;
  }
}

export function conabCitationId(slug: string, year: number): string {
  return `${CONAB_CITATION_PREFIX}${slug}-${year}`;
}

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}

export interface ConabCitation {
  id: string;
  source: string;
  title: string;
  url: string;
  retrieved_at: string;
  year: number;
  note: string;
}

/**
 * Build the adm1-series cells + citations for every UF with >= 2 closed-year
 * yield points. Pure: no fs, no network.
 */
export function buildConabCells(
  panel: ConabPanel,
  opts: { generatedAt: string },
): { cells: Array<{ file: string; cell: Record<string, unknown> }>; citations: ConabCitation[] } {
  const cells: Array<{ file: string; cell: Record<string, unknown> }> = [];
  const citations: ConabCitation[] = [];
  const natYield = new Map(panel.national.yield.map((p) => [p.year, p.value]));
  const y = CONAB_SHEETS.yield;
  const forecastNote = panel.dropped_columns.length
    ? ` Se descarta la columna de previsión (${panel.dropped_columns.join("; ")}); solo se publican zafras cerradas.`
    : "";
  for (const st of panel.states) {
    const stateSeries = st.yield;
    if (stateSeries.length < 2) continue;
    const nationalSeries: SeriesPoint[] = [];
    const deltaSeries: SeriesPoint[] = [];
    for (const p of stateSeries) {
      const nv = natYield.get(p.year);
      if (nv == null || nv <= 0) continue;
      nationalSeries.push({ year: p.year, value: nv });
      deltaSeries.push({ year: p.year, value: Math.round(((p.value - nv) / nv) * 1000) / 10 });
    }
    const sFirst = stateSeries[0]!;
    const sLast = stateSeries[stateSeries.length - 1]!;
    const citation_id = conabCitationId(st.slug, sLast.year);
    const detail = (["production", "area"] as const)
      .filter((m) => st[m].length >= 2)
      .map((m) => ({
        col: CONAB_SHEETS[m].col,
        label_es: CONAB_SHEETS[m].label_es,
        unit: CONAB_SHEETS[m].unit,
        series: st[m],
      }));
    const cell = {
      parameter: CONAB_EJE,
      geography_iso: "BRA",
      state_slug: st.slug,
      state_name: st.name,
      metric_label_es: y.label_es,
      unit: y.unit,
      source: CONAB_SOURCE_NAME,
      source_url: CONAB_UF_XLS_URL,
      citation_id,
      coverage: "official" as const,
      confidence: "high" as const,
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
      detail,
      notes_es:
        `${y.label_es}, ${st.name} (UF ${st.code}), zafras ${sFirst.year - 1}/${String(sFirst.year).slice(2)} a ` +
        `${sLast.year - 1}/${String(sLast.year).slice(2)}. Cada zafra "AAAA/aa" se fecha en su año de cierre ` +
        `(2024/25 = 2025). Referencia nacional = fila BRASIL de la misma hoja de Conab. Producción (mil t) y ` +
        `área sembrada (mil ha) en detail, tal como las publica Conab; Futuros no deriva cocientes.${forecastNote}`,
      provenance: "cited" as const,
      generated_at: opts.generatedAt,
      vintage_year: sLast.year,
    };
    cells.push({ file: `${CONAB_EJE}__BRA__${st.slug}.json`, cell });
    citations.push({
      id: citation_id,
      source: CONAB_SOURCE_NAME,
      title:
        `Grãos por UF · área, produtividade e produção, ${st.name} (${st.code}), safras ` +
        `${sFirst.year - 1}/${String(sFirst.year).slice(2)} a ${sLast.year - 1}/${String(sLast.year).slice(2)} (Conab)`,
      url: CONAB_UF_XLS_URL,
      retrieved_at: opts.generatedAt,
      year: sLast.year,
      note:
        "Conab, brasilufseriehist.xls (hojas Área, Produtividade, Produção). Zafra fechada en su año de cierre; " +
        "columna de previsión descartada. Licencia del portal gov.br: CC BY-ND 3.0 BR (cifras sin modificar, con atribución).",
    });
  }
  return { cells, citations };
}
