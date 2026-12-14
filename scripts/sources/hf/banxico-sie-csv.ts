/**
 * Banco de México SIE · daily monetary + FX series via the keyless CSV export
 * (wave I; MEX only). Keyless mirror of the gated BANXICO_SIE_TOKEN API.
 *
 * Series (same ids as the token API SieAPIRest):
 *   SF43718  FIX pesos por dólar (tipo de cambio para solventar obligaciones)
 *   SF61745  Tasa objetivo de política monetaria (%)
 *   SF60648  TIIE a 28 días, fecha de determinación (%)
 *   SF43707  Reserva internacional (millones de US$, published weekly)
 *
 * Remittances (SE27803…) and SPEI (SF336085…) are owned by the wave-H
 * branch cc/src-banxico-spei-remit (scripts/sources/hf/banxico-sie.ts,
 * HF source BANXICO_SIE) and are deliberately NOT fetched here.
 *
 * Endpoint (verified live 30 Sep 2026): the SIE web UI "Exportar CSV" action
 *   GET https://www.banxico.org.mx/SieInternet/consultarDirectorioInternetAction.do
 *       ?accion=consultarSeries&idCuadro=CF102&sector=6&locale=es&version=3
 *       &series=<ID>&anoInicial=<Y0>&anoFinal=<Y1>&tipoInformacion=
 *       &formatoHorizontal=false&metadatosWeb=true&formatoCSV.x=10&formatoCSV.y=10
 * returns text/csv in ISO-8859-1: a metadata block, then a `"Fecha","<ID>"`
 * header, then `dd/mm/yyyy,value` rows. `N/E` (no existe) marks non-business
 * days and weeks without a reserves print: those rows are dropped, never
 * filled. idCuadro need not match the series. Very large year ranges get
 * refused ("Reduzca el rango de fechas"), so we only request the years that
 * cover the 90-day daily window. This is an UNDOCUMENTED web-UI endpoint:
 * `parseSieCsv` is a parser guard that throws `SieCsvShapeError` on any shape
 * drift, and the adapter reports that loudly (console.error, 0 rows) instead
 * of emitting guessed values.
 *
 * Single-country source (1 of 25 geos) → HF layer, never country_series.
 * Stays unpublished behind the HF publish gate until the operator opens it.
 *
 * License: Banxico "Salvedad de uso / políticas de uso"
 * (https://www.banxico.org.mx/footer-es/salvedad-politicas-uso-banco-.html):
 * general authorization to reproduce with attribution "Fuente: Banco de
 * México". Aggregate macro series only; no microdata or PII.
 */
import {
  type HfAdapter,
  type HfAdapterResult,
  type HfObservation,
  type HfSource,
  periodToTs,
} from "./types";

/** Integrator adds "BANXICO_SIE_CSV" to HF_SOURCES; the double cast keeps this file compiling before that. */
export const BANXICO_SIE_CSV_SOURCE = "BANXICO_SIE_CSV" as string as HfSource;

export const SIE_CSV_ENDPOINT = "https://www.banxico.org.mx/SieInternet/consultarDirectorioInternetAction.do";

export const BANXICO_LICENSE_URL = "https://www.banxico.org.mx/footer-es/salvedad-politicas-uso-banco-.html";

/** Daily rows older than this are not emitted (the store prunes daily rows at 90 days anyway). */
export const SIE_CSV_DAILY_WINDOW_DAYS = 90;

/** Metric fields this adapter writes. Integrator adds them to HfObservation as optional numbers. */
export type SieCsvMetric = "fx_fix_mxn_usd" | "tasa_objetivo_pct" | "tiie28_pct" | "reservas_musd";

export type SieCsvObservation = HfObservation & Partial<Record<SieCsvMetric, number>>;

export interface SieCsvSeriesSpec {
  serie: string;
  metric: SieCsvMetric;
  label_es: string;
  label_en: string;
  unit: string;
  /** Plausibility band. A value outside it means the column/unit drifted: guard throws. */
  min: number;
  max: number;
}

export const SIE_CSV_SERIES: readonly SieCsvSeriesSpec[] = [
  { serie: "SF43718", metric: "fx_fix_mxn_usd", label_es: "Tipo de cambio FIX (pesos por dólar)", label_en: "FIX exchange rate (MXN per USD)", unit: "MXN/USD", min: 5, max: 60 },
  { serie: "SF61745", metric: "tasa_objetivo_pct", label_es: "Tasa objetivo de Banxico", label_en: "Banxico target policy rate", unit: "%", min: 0, max: 30 },
  { serie: "SF60648", metric: "tiie28_pct", label_es: "TIIE a 28 días", label_en: "28-day TIIE interbank rate", unit: "%", min: 0, max: 40 },
  { serie: "SF43707", metric: "reservas_musd", label_es: "Reserva internacional", label_en: "International reserves", unit: "millones de US$", min: 50_000, max: 600_000 },
];

export class SieCsvShapeError extends Error {
  constructor(msg: string) {
    super(`[banxico-sie-csv] PARSER GUARD: ${msg}`);
    this.name = "SieCsvShapeError";
  }
}

/** Exact keyless GET that returns the CSV for one series over [y0, y1]. This is what `source_url` cites. */
export function sieCsvUrl(serie: string, y0: number, y1: number): string {
  const q = new URLSearchParams([
    ["accion", "consultarSeries"],
    ["idCuadro", "CF102"],
    ["sector", "6"],
    ["locale", "es"],
    ["version", "3"],
    ["series", serie],
    ["anoInicial", String(y0)],
    ["anoFinal", String(y1)],
    ["tipoInformacion", ""],
    ["formatoHorizontal", "false"],
    ["metadatosWeb", "true"],
    ["formatoCSV.x", "10"],
    ["formatoCSV.y", "10"],
  ]);
  return `${SIE_CSV_ENDPOINT}?${q.toString()}`;
}

export function versionFor(spec: Pick<SieCsvSeriesSpec, "serie">): string {
  return `banxico-sie-csv-${spec.serie.toLowerCase()}`;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export interface SieCsvRow { date: string; value: number }

/**
 * Parser guard for the undocumented CSV export. Returns `{serie -> rows}` for
 * every column. Throws `SieCsvShapeError` when: the body is HTML or an error
 * message, the "Banco de México" banner or the `Fecha` header is missing, a
 * requested series column is absent, a data row has the wrong column count
 * or a non dd/mm/yyyy date, or a cell is neither a number nor `N/E`.
 * `N/E` and empty cells are dropped (no imputation).
 */
export function parseSieCsv(text: string, expectSeries: readonly string[]): Map<string, SieCsvRow[]> {
  if (!text || !text.trim()) throw new SieCsvShapeError("empty body");
  const head = text.slice(0, 400).toLowerCase();
  if (head.includes("<html") || head.includes("<!doctype")) throw new SieCsvShapeError("HTML body instead of CSV (endpoint moved or session wall)");
  if (/reduzca el rango/i.test(text)) throw new SieCsvShapeError("upstream refused the date range (Reduzca el rango de fechas)");
  const lines = text.split(/\r?\n/);
  if (!lines.some((l) => /Banco de M[eé]xico/.test(l))) throw new SieCsvShapeError("missing 'Banco de México' banner");
  const hIdx = lines.findIndex((l) => /^"?Fecha"?\s*,/.test(l));
  if (hIdx < 0) throw new SieCsvShapeError("missing Fecha header row");
  const header = splitCsvLine(lines[hIdx]);
  const cols = header.slice(1);
  for (const s of expectSeries) {
    if (!cols.includes(s)) throw new SieCsvShapeError(`series ${s} not in header [${cols.join(",")}]`);
  }
  const out = new Map<string, SieCsvRow[]>(cols.map((c) => [c, []]));
  for (let i = hIdx + 1; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    const cells = splitCsvLine(raw);
    if (cells.length !== header.length) throw new SieCsvShapeError(`row ${i + 1} has ${cells.length} cells, header has ${header.length}`);
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cells[0]);
    if (!m) throw new SieCsvShapeError(`row ${i + 1} date '${cells[0]}' is not dd/mm/yyyy`);
    const date = `${m[3]}-${m[2]}-${m[1]}`;
    for (let c = 0; c < cols.length; c++) {
      const cell = cells[c + 1];
      if (cell === "" || cell.toUpperCase() === "N/E") continue;
      const v = Number(cell.replace(/,/g, ""));
      if (!Number.isFinite(v)) throw new SieCsvShapeError(`row ${i + 1} ${cols[c]} cell '${cell}' is not numeric`);
      out.get(cols[c])!.push({ date, value: v });
    }
  }
  for (const rows of out.values()) rows.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

/** Rows → cited MEX observations. Drops rows before `from`; throws (guard) on out-of-band values. */
export function toObservations(
  rows: readonly SieCsvRow[],
  spec: SieCsvSeriesSpec,
  sourceUrl: string,
  availableTs: string,
  from?: string,
): SieCsvObservation[] {
  const out: SieCsvObservation[] = [];
  for (const r of rows) {
    if (from && r.date < from) continue;
    if (r.value < spec.min || r.value > spec.max) {
      throw new SieCsvShapeError(`${spec.serie} ${r.date} = ${r.value} outside plausible band [${spec.min}, ${spec.max}]`);
    }
    out.push({
      iso3: "MEX",
      period: r.date,
      observation_ts: periodToTs(r.date),
      available_ts: availableTs,
      source: BANXICO_SIE_CSV_SOURCE,
      version: versionFor(spec),
      source_url: sourceUrl,
      [spec.metric]: r.value,
    });
  }
  return out;
}

export function windowStart(now: Date, days = SIE_CSV_DAILY_WINDOW_DAYS): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
}

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36 FuturosIngest/1.0";

/** Returns the latin-1-decoded body, or null when dead. Never throws. */
async function fetchCsv(url: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, Accept: "text/csv,*/*" },
        signal: AbortSignal.timeout(45_000),
      });
      if (res.ok) return new TextDecoder("latin1").decode(await res.arrayBuffer());
      if (res.status < 500) {
        console.warn(`  [banxico-sie-csv] HTTP ${res.status}, skipped`);
        return null;
      }
    } catch (e) {
      if (attempt === 2) {
        console.warn(`  [banxico-sie-csv] dead: ${(e as Error).message}`);
        return null;
      }
    }
    await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
  }
  return null;
}

export async function runBanxicoSieCsv(now: Date = new Date()): Promise<HfAdapterResult> {
  const availableTs = now.toISOString();
  const from = windowStart(now);
  const y0 = Number(from.slice(0, 4));
  const y1 = now.getUTCFullYear();
  const observations: SieCsvObservation[] = [];
  let guardTripped = false;
  for (const spec of SIE_CSV_SERIES) {
    const url = sieCsvUrl(spec.serie, y0, y1);
    const text = await fetchCsv(url);
    if (text === null) continue;
    try {
      const rows = parseSieCsv(text, [spec.serie]).get(spec.serie) ?? [];
      const obs = toObservations(rows, spec, url, availableTs, from);
      if (obs.length === 0) {
        console.warn(`  [banxico-sie-csv] ${spec.serie} (${spec.metric}): 0 rows in window, omitted`);
        continue;
      }
      console.log(
        `  [banxico-sie-csv] ${spec.serie} ${spec.metric}: ${obs.length} rows ` +
          `${obs[0].period}..${obs[obs.length - 1].period} last=${obs[obs.length - 1][spec.metric]}`,
      );
      observations.push(...obs);
    } catch (e) {
      guardTripped = true;
      console.error((e as Error).message);
    }
  }
  if (guardTripped) console.error("  [banxico-sie-csv] parser guard tripped: endpoint shape changed, affected series omitted");
  return {
    source: BANXICO_SIE_CSV_SOURCE,
    observations,
    coverage_iso3: observations.length ? ["MEX"] : [],
  };
}

export const adapterBanxicoSieCsv: HfAdapter = {
  name: "Banxico SIE CSV (FIX, tasa objetivo, TIIE 28, reservas)",
  source: BANXICO_SIE_CSV_SOURCE,
  run: () => runBanxicoSieCsv(),
};
