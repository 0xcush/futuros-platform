/**
 * bcb-pix.ts · Banco Central do Brasil, Pix open-data statistics, by UF.
 *
 * Upstream: Olinda OData service `Pix_DadosAbertos` v1, entity set
 * `TransacoesPixPorMunicipio`. One row per (AnoMes, municipality) with payer and
 * receiver values (VL_*), transaction counts (QT_*) and DISTINCT persons
 * (QT_PES_*), split PF (persona física) / PJ (persona jurídica). Keyless.
 * License: ODbL (dadosabertos.bcb.gov.br CKAN package `pix`), redistribution
 * allowed with attribution + share-alike on the derived database.
 *
 * Why this is NOT a country_series adapter: Pix is Brazil-only (1 of 25 geos),
 * so it can never clear the 8-country floor. It lands in
 * `parameter-cache-adm1-series/` (27 UFs) via scripts/bake-adm1-bcb-pix.ts,
 * which reads the committed monthly UF aggregate in ./data/bcb-pix-uf-monthly.json.
 * This module holds the pure pieces (URL builders, row → UF aggregate, annual
 * rollup, metric) plus the live fetcher, so tests need no network.
 *
 * Honesty rules applied here:
 *  - rows with Estado_Ibge = null ("NAO INFORMADO") are excluded from every UF
 *    AND from the national anchor (national = sum of the 27 UFs, the same
 *    computation as each state). Their volume is reported in the snapshot as
 *    `unassigned` so the exclusion is auditable.
 *  - an annual value exists only for a UF-year with all 12 months present; a
 *    partial year (2020: Nov-Dec only; the current year) is dropped, never
 *    annualised or extrapolated.
 *  - a month whose fetch fails is simply absent, which in turn drops that year.
 *  - aggregates only: no municipality-level or personal data is stored.
 */
import { BROWSER_UA, mapLimit } from "../../lib";

export const BCB_PIX_KEY = "BCB_PIX";
export const BCB_PIX_CITATION_PREFIX = "bcb-pix-txpagador";
export const BCB_PIX_PARAMETER = "innovacion-soberania-tecnologica";
export const BCB_PIX_SOURCE_NAME = "Banco Central do Brasil · Estatísticas do Pix (dados abertos)";
export const BCB_PIX_ODATA_ROOT =
  "https://olinda.bcb.gov.br/olinda/servico/Pix_DadosAbertos/versao/v1/odata";
export const BCB_PIX_DATASET_URL = "https://dadosabertos.bcb.gov.br/dataset/pix";
/** First month Pix existed (launch 2020-11-16). */
export const BCB_PIX_FIRST_MONTH = 202011;

/** IBGE UF code → canonical ADM1 name (geoBoundaries names in src/data/adm1-units.ts). */
export const IBGE_UF: Record<number, { sigla: string; name: string }> = {
  11: { sigla: "RO", name: "Rondônia" },
  12: { sigla: "AC", name: "Acre" },
  13: { sigla: "AM", name: "Amazonas" },
  14: { sigla: "RR", name: "Roraima" },
  15: { sigla: "PA", name: "Pará" },
  16: { sigla: "AP", name: "Amapá" },
  17: { sigla: "TO", name: "Tocantins" },
  21: { sigla: "MA", name: "Maranhão" },
  22: { sigla: "PI", name: "Piauí" },
  23: { sigla: "CE", name: "Ceará" },
  24: { sigla: "RN", name: "Rio Grande do Norte" },
  25: { sigla: "PB", name: "Paraíba" },
  26: { sigla: "PE", name: "Pernambuco" },
  27: { sigla: "AL", name: "Alagoas" },
  28: { sigla: "SE", name: "Sergipe" },
  29: { sigla: "BA", name: "Bahia" },
  31: { sigla: "MG", name: "Minas Gerais" },
  32: { sigla: "ES", name: "Espírito Santo" },
  33: { sigla: "RJ", name: "Rio de Janeiro" },
  35: { sigla: "SP", name: "São Paulo" },
  41: { sigla: "PR", name: "Paraná" },
  42: { sigla: "SC", name: "Santa Catarina" },
  43: { sigla: "RS", name: "Rio Grande do Sul" },
  50: { sigla: "MS", name: "Mato Grosso do Sul" },
  51: { sigla: "MT", name: "Mato Grosso" },
  52: { sigla: "GO", name: "Goiás" },
  53: { sigla: "DF", name: "Distrito Federal" },
};

/** Same algorithm as slugifyState() in src/lib/state-adm1.ts (kept local so scripts do not pull React). */
export function ufSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const SELECT = [
  "AnoMes",
  "Estado_Ibge",
  "VL_PagadorPF",
  "QT_PagadorPF",
  "QT_PES_PagadorPF",
  "VL_RecebedorPJ",
  "QT_RecebedorPJ",
].join(",");

function odata(query: string): string {
  return `${BCB_PIX_ODATA_ROOT}/TransacoesPixPorMunicipio(DataBase=@DataBase)?${query}`;
}

/** Exact GET used to fetch one month for every municipality (the fetcher's source_url). */
export function bcbPixMonthUrl(yyyymm: number): string {
  return odata(
    `@DataBase='${yyyymm}'&$filter=${encodeURIComponent(`AnoMes eq ${yyyymm}`)}` +
      `&$select=${SELECT}&$format=json`,
  );
}

/**
 * Citation deep link: the OData query that returns exactly the municipality rows
 * behind one UF-year (DataBase = January of that year; the filter pins UF + year).
 */
export function bcbPixUfYearUrl(ufCode: number, year: number): string {
  const filter = `Estado_Ibge eq ${ufCode} and AnoMes ge ${year}01 and AnoMes le ${year}12`;
  return odata(`@DataBase='${year}01'&$filter=${encodeURIComponent(filter)}&$format=json`);
}

export interface PixRow {
  AnoMes: number;
  Estado_Ibge: number | null;
  VL_PagadorPF: number | null;
  QT_PagadorPF: number | null;
  QT_PES_PagadorPF: number | null;
  VL_RecebedorPJ: number | null;
  QT_RecebedorPJ: number | null;
}

/** Monthly UF aggregate (sum over the UF's municipalities). */
export interface UfMonth {
  vl_pf: number; // BRL paid by PF payers
  qt_pf: number; // transactions initiated by PF payers
  pes_pf: number; // distinct PF payers (sum of municipal distinct counts)
  vl_rpj: number; // BRL received by PJ receivers
  qt_rpj: number; // transactions received by PJ receivers
  n_mun: number; // municipalities contributing
}

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null;

/**
 * Aggregate one month's municipal rows to UF level. Rows for other months,
 * unknown UF codes and null UF ("NAO INFORMADO") go to `unassigned`, never into a UF.
 * A row missing any PF-payer field is skipped entirely (no partial sums).
 */
export function aggregateMonth(
  rows: PixRow[],
  yyyymm: number,
): { byUf: Record<string, UfMonth>; unassigned: { vl_pf: number; qt_pf: number; rows: number } } {
  const byUf: Record<string, UfMonth> = {};
  const unassigned = { vl_pf: 0, qt_pf: 0, rows: 0 };
  for (const r of rows) {
    if (Number(r.AnoMes) !== yyyymm) continue;
    const vl = num(r.VL_PagadorPF);
    const qt = num(r.QT_PagadorPF);
    const pes = num(r.QT_PES_PagadorPF);
    if (vl == null || qt == null || pes == null) continue;
    const uf = num(r.Estado_Ibge);
    if (uf == null || !IBGE_UF[uf]) {
      unassigned.vl_pf += vl;
      unassigned.qt_pf += qt;
      unassigned.rows++;
      continue;
    }
    const k = String(uf);
    const a = (byUf[k] ??= { vl_pf: 0, qt_pf: 0, pes_pf: 0, vl_rpj: 0, qt_rpj: 0, n_mun: 0 });
    a.vl_pf += vl;
    a.qt_pf += qt;
    a.pes_pf += pes;
    a.vl_rpj += num(r.VL_RecebedorPJ) ?? 0;
    a.qt_rpj += num(r.QT_RecebedorPJ) ?? 0;
    a.n_mun++;
  }
  for (const a of Object.values(byUf)) a.vl_pf = Math.round(a.vl_pf * 100) / 100;
  for (const a of Object.values(byUf)) a.vl_rpj = Math.round(a.vl_rpj * 100) / 100;
  return { byUf, unassigned };
}

/** Snapshot committed under ./data (monthly UF aggregates). */
export interface PixSnapshot {
  source: string;
  dataset_url: string;
  odata_root: string;
  license: string;
  retrieved_at: string; // YYYY-MM-DD
  note: string;
  /** "YYYYMM" → UF code → aggregate. */
  months: Record<string, Record<string, UfMonth>>;
  /** "YYYYMM" → volume on rows without a UF (excluded everywhere). */
  unassigned: Record<string, { vl_pf: number; qt_pf: number; rows: number }>;
}

export interface UfYear {
  vl_pf: number;
  qt_pf: number;
  pes_pf_months: number; // sum of 12 monthly distinct-payer counts = payer-months
  vl_rpj: number;
  qt_rpj: number;
}

/**
 * Roll monthly UF aggregates up to calendar years. Only UF-years with all 12
 * months present survive. Returns ufCode → year → totals.
 */
export function rollupAnnual(months: PixSnapshot["months"]): Record<string, Record<number, UfYear>> {
  const acc: Record<string, Record<number, UfYear & { n: number }>> = {};
  for (const [ym, byUf] of Object.entries(months)) {
    const year = Math.floor(Number(ym) / 100);
    const m = Number(ym) % 100;
    if (!Number.isInteger(year) || m < 1 || m > 12) continue;
    for (const [uf, a] of Object.entries(byUf)) {
      const u = (acc[uf] ??= {});
      const y = (u[year] ??= { vl_pf: 0, qt_pf: 0, pes_pf_months: 0, vl_rpj: 0, qt_rpj: 0, n: 0 });
      y.vl_pf += a.vl_pf;
      y.qt_pf += a.qt_pf;
      y.pes_pf_months += a.pes_pf;
      y.vl_rpj += a.vl_rpj;
      y.qt_rpj += a.qt_rpj;
      y.n++;
    }
  }
  const out: Record<string, Record<number, UfYear>> = {};
  for (const [uf, years] of Object.entries(acc)) {
    for (const [yr, y] of Object.entries(years)) {
      if (y.n !== 12) continue; // partial year: dropped, never annualised
      const { n: _n, ...rest } = y;
      (out[uf] ??= {})[Number(yr)] = rest;
    }
  }
  return out;
}

/**
 * Headline metric: Pix transactions initiated per PF payer per month
 * = sum of monthly PF transactions / sum of monthly distinct PF payers.
 */
export function txPerPayer(y: UfYear): number | null {
  if (!(y.pes_pf_months > 0) || !(y.qt_pf >= 0)) return null;
  return Math.round((y.qt_pf / y.pes_pf_months) * 10) / 10;
}

/** Secondary metric reported in notes: average PF ticket in BRL. */
export function avgTicket(y: UfYear): number | null {
  if (!(y.qt_pf > 0)) return null;
  return Math.round((y.vl_pf / y.qt_pf) * 100) / 100;
}

export interface SeriesPoint {
  year: number;
  value: number;
}

/**
 * Per-UF and national (sum of the same UFs, same computation) annual series.
 * The national anchor for a year exists only when all 27 UFs are complete that
 * year, so the anchor never mixes a smaller UF set.
 */
export function buildSeries(snapshot: Pick<PixSnapshot, "months">, metric: (y: UfYear) => number | null = txPerPayer): {
  byUf: Map<number, SeriesPoint[]>;
  national: SeriesPoint[];
} {
  const annual = rollupAnnual(snapshot.months);
  const byUf = new Map<number, SeriesPoint[]>();
  const years = new Set<number>();
  for (const [uf, ys] of Object.entries(annual)) {
    const pts: SeriesPoint[] = [];
    for (const [yr, y] of Object.entries(ys)) {
      const v = metric(y);
      if (v == null) continue;
      pts.push({ year: Number(yr), value: v });
      years.add(Number(yr));
    }
    pts.sort((a, b) => a.year - b.year);
    if (pts.length) byUf.set(Number(uf), pts);
  }
  const national: SeriesPoint[] = [];
  const ufCodes = Object.keys(IBGE_UF);
  for (const yr of [...years].sort((a, b) => a - b)) {
    if (!ufCodes.every((uf) => annual[uf]?.[yr])) continue;
    const tot: UfYear = { vl_pf: 0, qt_pf: 0, pes_pf_months: 0, vl_rpj: 0, qt_rpj: 0 };
    for (const uf of ufCodes) {
      const y = annual[uf]![yr]!;
      tot.vl_pf += y.vl_pf;
      tot.qt_pf += y.qt_pf;
      tot.pes_pf_months += y.pes_pf_months;
      tot.vl_rpj += y.vl_rpj;
      tot.qt_rpj += y.qt_rpj;
    }
    const v = metric(tot);
    if (v != null) national.push({ year: yr, value: v });
  }
  return { byUf, national };
}

/** Months from BCB_PIX_FIRST_MONTH through `last` (inclusive), as YYYYMM. */
export function monthRange(from: number, last: number): number[] {
  const out: number[] = [];
  let y = Math.floor(from / 100);
  let m = from % 100;
  while (y * 100 + m <= last) {
    out.push(y * 100 + m);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

async function fetchMonthRows(yyyymm: number, timeoutMs: number, retries: number): Promise<PixRow[] | null> {
  const url = bcbPixMonthUrl(yyyymm);
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": BROWSER_UA },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const j = (await res.json()) as { value?: PixRow[] };
        if (Array.isArray(j.value)) return j.value;
      }
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  return null;
}

/**
 * Live fetch: one OData GET per month (about 1 MB, 10-60 s each). Months that
 * fail or return zero UF rows are logged and left out. Never throws.
 */
export async function fetchPixSnapshot(opts: {
  from?: number;
  to: number;
  concurrency?: number;
  timeoutMs?: number;
  retries?: number;
  log?: (s: string) => void;
}): Promise<PixSnapshot> {
  const { from = BCB_PIX_FIRST_MONTH, to, concurrency = 4, timeoutMs = 180_000, retries = 2, log = console.log } = opts;
  const months: PixSnapshot["months"] = {};
  const unassigned: PixSnapshot["unassigned"] = {};
  await mapLimit(monthRange(from, to), concurrency, async (ym) => {
    const rows = await fetchMonthRows(ym, timeoutMs, retries);
    if (!rows) {
      console.warn(`[bcb-pix] ${ym}: fetch failed, month left out`);
      return;
    }
    const agg = aggregateMonth(rows, ym);
    const n = Object.keys(agg.byUf).length;
    if (n === 0) {
      console.warn(`[bcb-pix] ${ym}: 0 UF rows, month left out`);
      return;
    }
    months[String(ym)] = agg.byUf;
    unassigned[String(ym)] = agg.unassigned;
    log(`[bcb-pix] ${ym}: ${rows.length} rows · ${n} UFs`);
  });
  const sorted = Object.fromEntries(Object.entries(months).sort(([a], [b]) => Number(a) - Number(b)));
  const sortedU = Object.fromEntries(Object.entries(unassigned).sort(([a], [b]) => Number(a) - Number(b)));
  return {
    source: BCB_PIX_SOURCE_NAME,
    dataset_url: BCB_PIX_DATASET_URL,
    odata_root: `${BCB_PIX_ODATA_ROOT}/TransacoesPixPorMunicipio`,
    license: "ODbL 1.0 (Open Data Commons Open Database License)",
    retrieved_at: new Date().toISOString().slice(0, 10),
    note:
      "Agregado mensual por UF (suma de municipios) de TransacoesPixPorMunicipio. Filas sin UF (NAO INFORMADO) excluidas de toda UF y del ancla nacional; su volumen queda en `unassigned`. pes_pf = suma de conteos municipales de pagadores PF distintos.",
    months: sorted,
    unassigned: sortedU,
  };
}
