/**
 * cnj-justica-numeros.ts · CNJ "Justiça em Números" bulk base (keyless mirror
 * of the DATAJUD_API_KEY-gated DataJud API, for AGGREGATE court statistics).
 *
 * Upstream: https://www.cnj.jus.br/pesquisas-judiciarias/justica-em-numeros/
 * links a "Base de dados para download" ZIP (filename changes every release,
 * e.g. /wp-content/uploads/2026/09/17-set-2026.zip). The ZIP holds
 * `JN_<dd>-<Mon>-<yyyy>.csv`: one row per court x year (2009..latest), 1,314
 * variables, ISO-8859-1, `;` delimiter, `,` decimal mark, "nd" = not available.
 *
 * Scope here: the 27 state courts (justica = "Estadual", sigla TJ<UF> / TJDFT),
 * which map 1:1 onto Brazil's 27 ADM1 units, plus CNJ's own "TJ" row (the
 * all-state-courts aggregate) as the national anchor. Aggregates only: no
 * per-case (processo) data exists in this file.
 *
 * The CSV layout is not a versioned API, so `parseJnCsv` is a LOUD guard: any
 * missing column, missing aggregate row, too few mapped states or out-of-range
 * value throws `JnLayoutError`. Fetch helpers never throw (null on failure).
 *
 * License posture: official CNJ public data published for open download under
 * Lei 12.527/2011 (LAI). No explicit CC/ODbL licence, so cite-only: always
 * cite "CNJ, Justiça em Números (base <date>)" with the exact ZIP URL. The
 * DataJud API Termo de Uso (non-commercial) binds the API, not this file.
 */

import { fetchBuffer, fetchText, BROWSER_UA, unzipFindCsv } from "./lib";

export const JN_LANDING_URL = "https://www.cnj.jus.br/pesquisas-judiciarias/justica-em-numeros/";
export const JN_SOURCE_NAME = "CNJ · Justiça em Números (base de dados)";
export const JN_PARAMETER = "justicia-estado-derecho";
export const JN_ISO3 = "BRA";
/** CNJ's all-state-courts aggregate row (national anchor). */
export const JN_AGGREGATE_SIGLA = "TJ";
/** Loud-guard floor: of 27 state courts, at least this many must map in the latest year. */
export const JN_MIN_STATES = 25;

export class JnLayoutError extends Error {
  constructor(msg: string) {
    super(`[cnj-jn] layout guard: ${msg}`);
    this.name = "JnLayoutError";
  }
}

/** State-court sigla -> ISO 3166-2 subdivision code (ADM1_BY_ISO3.BRA[].code). */
export function tjSiglaToUf(sigla: string): string | null {
  const s = sigla.trim().toUpperCase();
  if (s === "TJDFT") return "DF";
  const m = /^TJ([A-Z]{2})$/.exec(s);
  return m ? m[1]! : null;
}

export interface JnMetric {
  /** CSV column (CNJ dictionary sigla). */
  col: string;
  label_es: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  /** Multiplier applied to the published value (ratios -> percent). */
  scale: number;
  decimals: number;
  /** Inclusive plausibility bounds on the SCALED value (guard). */
  min: number;
  max: number;
}

/**
 * Headline metric first (TC, CNJ's canonical efficiency indicator:
 * pendentes / (pendentes + baixados)); the rest travel in the cell's detail[].
 */
export const JN_METRICS: JnMetric[] = [
  { col: "tc", label_es: "Tasa de congestión judicial (tribunal de justicia estatal)", unit: "%", good_direction: "down", scale: 100, decimals: 1, min: 0, max: 100 },
  { col: "iad", label_es: "Índice de atención a la demanda (casos resueltos por caso nuevo)", unit: "%", good_direction: "up", scale: 100, decimals: 1, min: 0, max: 1000 },
  { col: "ch", label_es: "Casos nuevos por 100.000 habitantes", unit: "casos/100k hab.", good_direction: "neutral", scale: 1, decimals: 0, min: 0, max: 100_000 },
  { col: "f2", label_es: "Magistrados por 100.000 habitantes", unit: "magistrados/100k hab.", good_direction: "up", scale: 1, decimals: 2, min: 0, max: 100 },
];

export const JN_REQUIRED_COLUMNS = ["ano", "justica", "sigla", ...JN_METRICS.map((m) => m.col)];

export type Pt = { year: number; value: number };

export interface JnParsed {
  /** metric col -> UF code -> ascending, gap-free-of-nulls series */
  byState: Map<string, Map<string, Pt[]>>;
  /** metric col -> national (CNJ "TJ" aggregate) series */
  national: Map<string, Pt[]>;
  firstYear: number;
  latestYear: number;
}

/** Parse a JN numeric cell: "0,6846" / "20451533751,19" / "2909". "nd" / "" -> null. */
export function parseJnNumber(raw: string | undefined): number | null {
  if (raw == null) return null;
  const s = raw.trim();
  if (!s || s.toLowerCase() === "nd" || s === "-") return null;
  // JN never uses a thousands separator; the comma is the decimal mark.
  if (!/^-?\d+(,\d+)?(e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function round(n: number, d: number): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

/** Minimal `;`-delimited parser (JN fields are never quoted, but tolerate quotes). */
export function splitJnCsv(text: string): string[][] {
  const out: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    out.push(line.split(";").map((c) => c.replace(/^"(.*)"$/, "$1")));
  }
  return out;
}

/**
 * Rows -> per-state + national series for JN_METRICS. Throws JnLayoutError on
 * any layout drift. Values are the ones CNJ publishes (no recomputation, no
 * imputation); "nd" cells are dropped from the series.
 */
export function parseJnCsv(
  text: string,
  validUfs: ReadonlySet<string>,
  minStates: number = JN_MIN_STATES,
): JnParsed {
  const rows = splitJnCsv(text);
  if (rows.length < 2) throw new JnLayoutError("CSV has no data rows");
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const idx = new Map(header.map((h, i) => [h, i] as const));
  const missing = JN_REQUIRED_COLUMNS.filter((c) => !idx.has(c));
  if (missing.length) throw new JnLayoutError(`missing columns: ${missing.join(", ")}`);

  const byState = new Map<string, Map<string, Pt[]>>();
  const national = new Map<string, Pt[]>();
  for (const m of JN_METRICS) {
    byState.set(m.col, new Map());
    national.set(m.col, []);
  }
  let firstYear = Infinity;
  let latestYear = -Infinity;
  const statesByYear = new Map<number, Set<string>>();

  for (const r of rows.slice(1)) {
    if (r.length !== header.length) {
      throw new JnLayoutError(`row width ${r.length} != header width ${header.length}`);
    }
    const get = (c: string) => r[idx.get(c)!];
    if ((get("justica") ?? "").trim() !== "Estadual") continue;
    const year = Number(get("ano"));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new JnLayoutError(`bad year "${get("ano")}"`);
    }
    const sigla = (get("sigla") ?? "").trim().toUpperCase();
    const isAgg = sigla === JN_AGGREGATE_SIGLA;
    const uf = isAgg ? null : tjSiglaToUf(sigla);
    if (!isAgg && (!uf || !validUfs.has(uf))) {
      throw new JnLayoutError(`unmapped Estadual sigla "${sigla}"`);
    }
    firstYear = Math.min(firstYear, year);
    latestYear = Math.max(latestYear, year);
    if (uf) {
      if (!statesByYear.has(year)) statesByYear.set(year, new Set());
      statesByYear.get(year)!.add(uf);
    }
    for (const m of JN_METRICS) {
      const v = parseJnNumber(get(m.col));
      if (v == null) continue;
      const scaled = round(v * m.scale, m.decimals);
      if (scaled < m.min || scaled > m.max) {
        throw new JnLayoutError(`${sigla} ${year} ${m.col}=${v} outside [${m.min}, ${m.max}] after x${m.scale}`);
      }
      if (isAgg) national.get(m.col)!.push({ year, value: scaled });
      else {
        const s = byState.get(m.col)!;
        if (!s.has(uf!)) s.set(uf!, []);
        s.get(uf!)!.push({ year, value: scaled });
      }
    }
  }

  if (!Number.isFinite(latestYear)) throw new JnLayoutError("no Estadual rows");
  const latestStates = statesByYear.get(latestYear)?.size ?? 0;
  if (latestStates < minStates) {
    throw new JnLayoutError(`only ${latestStates} state courts in ${latestYear} (floor ${minStates})`);
  }
  const head = JN_METRICS[0]!.col;
  if (!national.get(head)!.some((p) => p.year === latestYear)) {
    throw new JnLayoutError(`aggregate row "${JN_AGGREGATE_SIGLA}" missing ${head} for ${latestYear}`);
  }
  const asc = (a: Pt, b: Pt) => a.year - b.year;
  for (const m of JN_METRICS) {
    national.get(m.col)!.sort(asc);
    for (const s of byState.get(m.col)!.values()) s.sort(asc);
  }
  return { byState, national, firstYear, latestYear };
}

export interface JnRelease {
  zipUrl: string;
  /** "YYYY-MM" from the WordPress upload path. */
  uploaded: string;
}

/**
 * Find the newest "Base de dados para download" ZIP on the landing page.
 * Excludes the IPC-Jus/DEA zips (different anchor text). Returns null when the
 * page shape changed (the caller must treat that as a loud failure).
 */
export function findLatestJnZip(html: string): JnRelease | null {
  const re = /<a\b[^>]*href="([^"]+\.zip)"[^>]*>([\s\S]{0,200}?)<\/a>/gi;
  const found: JnRelease[] = [];
  for (const m of html.matchAll(re)) {
    const href = m[1]!;
    const text = m[2]!.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (!/^Base de dados para download/i.test(text)) continue;
    const up = /\/wp-content\/uploads\/(\d{4})\/(\d{2})\//.exec(href);
    if (!up) continue;
    const abs = href.startsWith("http") ? href : `https://www.cnj.jus.br${href.startsWith("/") ? "" : "/"}${href}`;
    found.push({ zipUrl: abs, uploaded: `${up[1]}-${up[2]}` });
  }
  if (!found.length) return null;
  found.sort((a, b) => (a.uploaded < b.uploaded ? 1 : a.uploaded > b.uploaded ? -1 : 0));
  return found[0]!;
}

const MONTHS: Record<string, string> = {
  jan: "01", fev: "02", feb: "02", mar: "03", abr: "04", apr: "04", mai: "05", may: "05", jun: "06",
  jul: "07", ago: "08", aug: "08", set: "09", sep: "09", out: "10", oct: "10", nov: "11", dez: "12", dec: "12",
};

/** "JN_23-Jun-2026.csv" -> "2026-06-23" (the base's cut-off date), else null. */
export function jnBaseDate(csvName: string): string | null {
  const m = /JN_(\d{1,2})-([A-Za-z]{3})-(\d{4})\.csv$/i.exec(csvName);
  if (!m) return null;
  const mm = MONTHS[m[2]!.toLowerCase()];
  return mm ? `${m[3]}-${mm}-${m[1]!.padStart(2, "0")}` : null;
}

/** List member file names in a ZIP (central directory walk; no decompression). */
export function zipMemberNames(buf: Buffer): string[] {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return [];
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const names: string[] = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    names.push(buf.toString("latin1", p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

export const isJnMainCsv = (name: string) => /(^|\/)JN_[^/]*\.csv$/i.test(name);

export interface JnFetched {
  release: JnRelease;
  csvName: string;
  baseDate: string | null;
  text: string;
}

/** Network: landing page -> newest ZIP -> JN_*.csv text (latin-1). Null on failure, never throws. */
export async function fetchJnRelease(): Promise<JnFetched | null> {
  const html = await fetchText(JN_LANDING_URL, { retries: 2, timeoutMs: 60_000, ua: BROWSER_UA });
  if (!html) {
    console.warn("  [cnj-jn] landing page fetch failed");
    return null;
  }
  const release = findLatestJnZip(html);
  if (!release) {
    console.warn("  [cnj-jn] no 'Base de dados para download' ZIP found on landing page");
    return null;
  }
  const ab = await fetchBuffer(release.zipUrl, { retries: 2, timeoutMs: 180_000 });
  if (!ab) return null;
  const zip = Buffer.from(ab);
  const csvName = zipMemberNames(zip).find(isJnMainCsv);
  if (!csvName) {
    console.warn(`  [cnj-jn] no JN_*.csv member in ${release.zipUrl}`);
    return null;
  }
  const raw = unzipFindCsv(zip, (n) => n === csvName);
  if (!raw) return null;
  return { release, csvName, baseDate: jnBaseDate(csvName), text: raw.toString("latin1") };
}
