/**
 * Banco de México SIE · monthly remittance inflows + daily SPEI volumes (MEX only).
 *
 * Keyless path (verified live 30 Sep 2026): the SIE chart widget calls
 *   https://www.banxico.org.mx/SieInternet/consultaSerieGrafica.do?s={serie},{cuadro},{nodo}&versionSerie=LA-MAS-RECIENTE&l=es
 * and returns JSON {titulo, serie, unidades, decimales, valores:[["YYYY-MM-DD", n]]}
 * with the FULL history (remittances since Jan 1995, SPEI since Jan 2009).
 * The bare series id without the `,cuadro,nodo` suffix returns an empty body,
 * so each spec pins the triplet exactly as the cuadro page links it.
 * -989898 is Banxico's "N/E" (no existe) sentinel: those days are dropped,
 * never filled. The token API (SieAPIRest, BANXICO token) is not needed.
 *
 * Single-country source (1 of 25 geos) → HF layer, never country_series.
 * Stays unpublished behind the HF publish gate (PUBLISHED_HF_SOURCES,
 * store.ts keep-test, check-hf-publish ALLOWED) until the operator opens it.
 *
 * License: Banco de México public statistics, reuse with attribution
 * ("Fuente: Banco de México, SIE"). [ASSUMPTION] terms page not loadable
 * on 30 Sep 2026; confirm before publishing.
 */
import {
  type HfAdapter,
  type HfAdapterResult,
  type HfObservation,
  type HfSource,
  periodToTs,
} from "./types";

/** Integrator adds "BANXICO_SIE" to HF_SOURCES; the double cast keeps this file compiling before that. */
export const BANXICO_SIE_SOURCE = "BANXICO_SIE" as string as HfSource;

export const BANXICO_NE_SENTINEL = -989898;

/** Daily SPEI rows older than this are not emitted (store prunes daily rows at 90 days anyway). */
export const BANXICO_DAILY_WINDOW_DAYS = 90;

/** Monthly remittance history kept from the platform series window (2000+). */
export const BANXICO_MONTHLY_FROM = "2000-01";

/** Metric fields this adapter writes. Integrator adds them to HfObservation as optional numbers. */
export type BanxicoMetric =
  | "remesas_musd"
  | "remesas_electronicas_musd"
  | "remesas_miles_ops"
  | "remesa_promedio_usd"
  | "spei_ops_total"
  | "spei_ops_bajo_valor"
  | "spei_monto_mxn";

export type BanxicoObservation = HfObservation & Partial<Record<BanxicoMetric, number>>;

export interface BanxicoSeriesSpec {
  serie: string;
  cuadro: string;
  /** Node index inside the cuadro, as the cuadro page's generaSerieGrafica link gives it. */
  nodo: number;
  /** Directory sector for the human-facing cuadro page. */
  sector: number;
  grain: "monthly" | "daily";
  metric: BanxicoMetric;
  label_es: string;
  unit: string;
}

export const BANXICO_SERIES: readonly BanxicoSeriesSpec[] = [
  { serie: "SE27803", cuadro: "CE81", nodo: 2, sector: 1, grain: "monthly", metric: "remesas_musd", label_es: "Ingresos por remesas totales", unit: "millones de US$" },
  { serie: "SE27806", cuadro: "CE81", nodo: 5, sector: 1, grain: "monthly", metric: "remesas_electronicas_musd", label_es: "Remesas por transferencias electrónicas", unit: "millones de US$" },
  { serie: "SE27808", cuadro: "CE81", nodo: 7, sector: 1, grain: "monthly", metric: "remesas_miles_ops", label_es: "Número de remesas recibidas", unit: "miles de operaciones" },
  { serie: "SE28647", cuadro: "CE81", nodo: 12, sector: 1, grain: "monthly", metric: "remesa_promedio_usd", label_es: "Remesa promedio total", unit: "US$" },
  { serie: "SF336085", cuadro: "CF891", nodo: 1, sector: 21, grain: "daily", metric: "spei_ops_total", label_es: "Operaciones SPEI tercero a tercero", unit: "operaciones" },
  { serie: "SF355689", cuadro: "CF891", nodo: 5, sector: 21, grain: "daily", metric: "spei_ops_bajo_valor", label_es: "Operaciones SPEI tercero a tercero de bajo valor", unit: "operaciones" },
  { serie: "SF336081", cuadro: "CF890", nodo: 1, sector: 21, grain: "daily", metric: "spei_monto_mxn", label_es: "Monto operado SPEI tercero a tercero", unit: "pesos" },
];

/** Exact keyless GET that returns the series JSON. This is what `source_url` cites. */
export function banxicoSeriesUrl(spec: Pick<BanxicoSeriesSpec, "serie" | "cuadro" | "nodo">): string {
  return (
    "https://www.banxico.org.mx/SieInternet/consultaSerieGrafica.do" +
    `?s=${spec.serie},${spec.cuadro},${spec.nodo}&versionSerie=LA-MAS-RECIENTE&l=es`
  );
}

/** Human-facing cuadro page (table view) for the same series. */
export function banxicoCuadroUrl(spec: Pick<BanxicoSeriesSpec, "cuadro" | "sector">): string {
  return (
    "https://www.banxico.org.mx/SieInternet/consultarDirectorioInternetAction.do" +
    `?sector=${spec.sector}&accion=consultarCuadro&idCuadro=${spec.cuadro}&locale=es`
  );
}

export function versionFor(spec: Pick<BanxicoSeriesSpec, "serie">): string {
  return `banxico-sie-${spec.serie.toLowerCase()}`;
}

interface SieChartBody {
  serie?: unknown;
  valores?: unknown;
}

/**
 * Parse one consultaSerieGrafica body. Drops the N/E sentinel, non-finite
 * values, malformed dates, rows before `from` (period string compare), and a
 * body whose `serie` does not match the requested id. Never imputes.
 */
export function parseBanxicoSeries(
  body: unknown,
  spec: BanxicoSeriesSpec,
  availableTs: string,
  from?: string,
): BanxicoObservation[] {
  if (!body || typeof body !== "object") return [];
  const b = body as SieChartBody;
  if (typeof b.serie === "string" && b.serie !== spec.serie) return [];
  if (!Array.isArray(b.valores)) return [];
  const url = banxicoSeriesUrl(spec);
  const out: BanxicoObservation[] = [];
  for (const row of b.valores) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const date = String(row[0] ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const v = typeof row[1] === "number" ? row[1] : Number(row[1]);
    if (row[1] === null || !Number.isFinite(v) || v === BANXICO_NE_SENTINEL) continue;
    const period = spec.grain === "monthly" ? date.slice(0, 7) : date;
    if (from && period < from) continue;
    out.push({
      iso3: "MEX",
      period,
      observation_ts: periodToTs(period),
      available_ts: availableTs,
      source: BANXICO_SIE_SOURCE,
      version: versionFor(spec),
      source_url: url,
      [spec.metric]: v,
    });
  }
  return out;
}

export function dailyCutoff(now: Date, days = BANXICO_DAILY_WINDOW_DAYS): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
}

async function fetchSeries(spec: BanxicoSeriesSpec): Promise<unknown | null> {
  const url = banxicoSeriesUrl(spec);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "FuturosIngest/1.0 (https://futuros.xyz)" },
        signal: AbortSignal.timeout(45_000),
      });
      if (res.ok) {
        const text = await res.text();
        if (!text.trim()) return null; // empty body = unknown series triplet
        return JSON.parse(text) as unknown;
      }
      if (res.status < 500) {
        console.warn(`  [banxico-sie] ${spec.serie} HTTP ${res.status}, skipped`);
        return null;
      }
    } catch (e) {
      if (attempt === 2) {
        console.warn(`  [banxico-sie] ${spec.serie} dead: ${(e as Error).message}`);
        return null;
      }
    }
    await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
  }
  return null;
}

export async function runBanxicoSie(now: Date = new Date()): Promise<HfAdapterResult> {
  const availableTs = now.toISOString();
  const cutoff = dailyCutoff(now);
  const observations: BanxicoObservation[] = [];
  for (const spec of BANXICO_SERIES) {
    const body = await fetchSeries(spec);
    const from = spec.grain === "monthly" ? BANXICO_MONTHLY_FROM : cutoff;
    const rows = parseBanxicoSeries(body, spec, availableTs, from);
    if (rows.length === 0) {
      console.warn(`  [banxico-sie] ${spec.serie} (${spec.metric}): 0 rows, omitted`);
      continue;
    }
    console.log(
      `  [banxico-sie] ${spec.serie} ${spec.metric}: ${rows.length} rows ` +
        `${rows[0].period}..${rows[rows.length - 1].period}`,
    );
    observations.push(...rows);
  }
  return {
    source: BANXICO_SIE_SOURCE,
    observations,
    coverage_iso3: observations.length ? ["MEX"] : [],
  };
}

export const adapterBanxicoSie: HfAdapter = {
  name: "Banxico SIE remesas + SPEI",
  source: BANXICO_SIE_SOURCE,
  run: () => runBanxicoSie(),
};
