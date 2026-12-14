/**
 * CAMMESA monthly electricity demand (Argentina, national MEM), via the
 * official Ministerio de Economía / SSPM mirror on datos.gob.ar.
 *
 * Why the mirror: api.cammesa.com/demanda-svc/* and cammesaweb.cammesa.com
 * resolve but TCP-timeout from outside Argentina (probe 2026-09-30, also via
 * r.jina.ai). The SSPM catalog republishes the CAMMESA series as dataset 367
 * "Demanda de electricidad", distribution 367.3 (monthly), CC BY 4.0, declared
 * source "Compañía Administradora del Mercado Mayorista Eléctrico S.A. (CAMMESA)".
 *
 * Grain: one ARG row per month (YYYY-MM), 2001-01 onward. Single-country, so
 * this is an HF feed, never a country_series cell (8-country floor).
 * Daily granularity is NOT reachable keylessly; do not claim it.
 *
 * Honesty: a metric absent for a month is omitted from that row, never filled.
 * A month with no metric at all is dropped. Series ids are matched by the id
 * the API echoes back in `meta`, not by column position, so a reordered
 * response cannot mislabel residential demand as total demand.
 *
 * Primary path = Series API (one GET, per-series ids, deep-linkable).
 * Fallback = the distribution CSV (same numbers, same publisher).
 */
import { parseCsv } from "../lib";
import type { HfObservation } from "./types";
import { periodToTs } from "./types";

export const CAMMESA_DEMAND_SOURCE = "CAMMESA_DEMAND" as const;
export const CAMMESA_DEMAND_VERSION = "sspm-367.3-monthly";

/** Series API ids (SSPM dataset 367, distribution 367.3), verified live 2026-09-30. */
export const CAMMESA_SERIES = {
  demand_gwh: { id: "367.3_DEMANDA_TOTAL__13", csv: "demanda_total", unit: "GWh" },
  demand_residential_gwh: { id: "367.3_DEMANDA_REIAL__19", csv: "demanda_residencial", unit: "GWh" },
  demand_commerce_industry_gwh: { id: "367.3_COMERCIO_ERIA__20", csv: "comercio_e_industria", unit: "GWh" },
  demand_large_users_gwh: { id: "367.3_GRANDES_USIOS__16", csv: "grandes_usuarios", unit: "GWh" },
  peak_mw: { id: "367.3_POTENCIA_MIMA__15", csv: "potencia_maxima", unit: "MW" },
} as const;

export type CammesaMetric = keyof typeof CAMMESA_SERIES;
export const CAMMESA_METRICS = Object.keys(CAMMESA_SERIES) as CammesaMetric[];

export const CAMMESA_CSV_URL =
  "https://infra.datos.gob.ar/catalog/sspm/dataset/367/distribution/367.3/download/demanda-de-electricidad-datos-mensuales.csv";

/** The exact GET for all five series (JSON). Also the per-row `source_url`. */
export function cammesaSeriesUrl(metrics: readonly CammesaMetric[] = CAMMESA_METRICS): string {
  const ids = metrics.map((m) => CAMMESA_SERIES[m].id).join(",");
  return `https://apis.datos.gob.ar/series/api/series/?ids=${ids}&format=json&limit=1000&metadata=simple`;
}

/** Per-metric deep link (CSV of that single series), for citations. */
export function cammesaMetricUrl(metric: CammesaMetric): string {
  return `https://apis.datos.gob.ar/series/api/series/?ids=${CAMMESA_SERIES[metric].id}&format=csv&limit=1000`;
}

/**
 * Observation shape. Structurally an HfObservation once the integrator adds
 * "CAMMESA_DEMAND" to HF_SOURCES and these optional fields to HfObservation.
 */
export type CammesaObservation = Omit<HfObservation, "source"> & {
  source: typeof CAMMESA_DEMAND_SOURCE;
} & Partial<Record<CammesaMetric, number>>;

export interface CammesaAdapterResult {
  source: typeof CAMMESA_DEMAND_SOURCE;
  observations: CammesaObservation[];
  skipped?: boolean;
  skip_reason?: string;
  coverage_iso3: string[];
}

function toPeriod(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?/.exec(s);
  return m ? `${m[1]}-${m[2]}` : null;
}

function toNum(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).trim());
  return Number.isFinite(n) ? n : null;
}

function round(n: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function build(
  period: string,
  values: Partial<Record<CammesaMetric, number>>,
  sourceUrl: string,
  availableTs: string,
): CammesaObservation | null {
  const present = CAMMESA_METRICS.filter((m) => values[m] !== undefined);
  if (!present.length) return null;
  const o: CammesaObservation = {
    iso3: "ARG",
    period,
    observation_ts: periodToTs(period),
    available_ts: availableTs,
    source: CAMMESA_DEMAND_SOURCE,
    version: CAMMESA_DEMAND_VERSION,
    source_url: sourceUrl,
    geo_method: "national-mem",
  };
  for (const m of present) o[m] = values[m];
  return o;
}

interface SeriesApiBody {
  data?: unknown[][];
  meta?: Array<{ field?: { id?: string } }>;
  errors?: unknown[];
}

/** Parse a Series API JSON body. Columns are matched by echoed id. */
export function parseCammesaSeriesJson(
  body: SeriesApiBody | null | undefined,
  sourceUrl: string,
  availableTs: string,
): CammesaObservation[] {
  if (!body || !Array.isArray(body.data) || !Array.isArray(body.meta)) return [];
  if (Array.isArray(body.errors) && body.errors.length) return [];
  // meta[0] is the time index; meta[1..] are the fields in column order.
  const idToMetric = new Map<string, CammesaMetric>(
    CAMMESA_METRICS.map((m) => [CAMMESA_SERIES[m].id, m]),
  );
  const colMetric: Array<CammesaMetric | null> = body.meta
    .slice(1)
    .map((f) => idToMetric.get(String(f?.field?.id ?? "")) ?? null);
  if (!colMetric.some(Boolean)) return [];
  const out: CammesaObservation[] = [];
  for (const row of body.data) {
    if (!Array.isArray(row)) continue;
    const period = toPeriod(row[0]);
    if (!period) continue;
    const values: Partial<Record<CammesaMetric, number>> = {};
    colMetric.forEach((m, i) => {
      if (!m) return;
      const v = toNum(row[i + 1]);
      if (v === null || v < 0) return;
      values[m] = m === "peak_mw" ? round(v, 0) : round(v, 3);
    });
    const o = build(period, values, sourceUrl, availableTs);
    if (o) out.push(o);
  }
  return out.sort((a, b) => a.period.localeCompare(b.period));
}

/** Parse the distribution CSV (fallback path). */
export function parseCammesaCsv(text: string, sourceUrl: string, availableTs: string): CammesaObservation[] {
  if (!text) return [];
  const rows = parseCsv(text);
  const out: CammesaObservation[] = [];
  for (const r of rows) {
    const period = toPeriod(r.indice_tiempo);
    if (!period) continue;
    const values: Partial<Record<CammesaMetric, number>> = {};
    for (const m of CAMMESA_METRICS) {
      const v = toNum(r[CAMMESA_SERIES[m].csv]);
      if (v === null || v < 0) continue;
      values[m] = m === "peak_mw" ? round(v, 0) : round(v, 3);
    }
    const o = build(period, values, sourceUrl, availableTs);
    if (o) out.push(o);
  }
  return out.sort((a, b) => a.period.localeCompare(b.period));
}

const UA = { "User-Agent": "FuturosIngest/1.0 (https://futuros.xyz)" };

async function getText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) {
      console.warn(`  [cammesa-demand] ${res.status} ${url}`);
      return null;
    }
    return await res.text();
  } catch (e) {
    console.warn(`  [cammesa-demand] dead ${url}: ${(e as Error).message}`);
    return null;
  }
}

export const adapterCammesaDemand = {
  name: "CAMMESA monthly electricity demand (SSPM datos.gob.ar)",
  source: CAMMESA_DEMAND_SOURCE,
  run: async (): Promise<CammesaAdapterResult> => {
    const availableTs = new Date().toISOString();
    const apiUrl = cammesaSeriesUrl();
    let observations: CammesaObservation[] = [];
    const body = await getText(apiUrl);
    if (body) {
      try {
        observations = parseCammesaSeriesJson(JSON.parse(body) as SeriesApiBody, apiUrl, availableTs);
      } catch (e) {
        console.warn(`  [cammesa-demand] series API body not JSON: ${(e as Error).message}`);
      }
    }
    if (!observations.length) {
      const csv = await getText(CAMMESA_CSV_URL);
      if (csv) observations = parseCammesaCsv(csv, CAMMESA_CSV_URL, availableTs);
    }
    if (!observations.length) {
      console.warn("  [cammesa-demand] no observations from API or CSV, nothing written");
      return { source: CAMMESA_DEMAND_SOURCE, observations: [], coverage_iso3: [] };
    }
    const first = observations[0].period;
    const last = observations[observations.length - 1].period;
    console.log(`  [cammesa-demand] ${observations.length} ARG month-cells ${first}..${last}`);
    return { source: CAMMESA_DEMAND_SOURCE, observations, coverage_iso3: ["ARG"] };
  },
};
