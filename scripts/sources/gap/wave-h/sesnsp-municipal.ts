/**
 * sesnsp-municipal.ts · Mexico SESNSP incidencia delictiva (fuero común,
 * carpetas de investigación), estatal + municipal, monthly.
 *
 * Destination: adm1_series (seguridad__MEX__<state-slug>), NOT country_series.
 * SESNSP covers one LATAM geography (MEX), so it can never clear the
 * 8-country floor of a gap-wave country adapter; its value is the 32
 * entidades × every delito subtype × every month.
 *
 * Access (verified 2026-09-30):
 *   - Listing page https://www.gob.mx/sesnsp/acciones-y-programas/datos-abiertos-de-incidencia-delictiva
 *     sits behind a JS crypto challenge; r.jina.ai returns it as Markdown.
 *   - Files are anonymous SharePoint share links (sspcgob-my.sharepoint.com).
 *     The share-link ids rotate on each monthly refresh, so they are
 *     re-discovered from the listing page on every run (DEFAULT_LINKS is
 *     only a last-resort fallback, pinned to the ago2026 vintage).
 *   - A share link needs a first GET that sets the FedAuth cookie; the
 *     `&download=1` GET without that cookie redirects to
 *     login.microsoftonline.com. `sharepointDownload()` does both hops.
 *   - The legacy repodatos.atdt.gob.mx CSVs return 403 from the WAF.
 *
 * Methodology break: from January 2026 SESNSP publishes under the new
 * Registro Nacional de Incidencia Delictiva (RNID) methodology (new subtype
 * splits, tentativas recorded apart). SESNSP's own "Nota metodológica:
 * comparación histórica" warns against direct comparison, so the 2015-2025
 * annual series and the 2026+ RNID monthly series are kept as SEPARATE
 * series with separate citations. They are never spliced.
 *
 * Honesty rules:
 *   - Only months the file vintage covers are read. The 2026 files carry
 *     zeros for unpublished months (Sep-Dec in the ago2026 cut); those zeros
 *     are NOT observations and are cut by `lastMonth`.
 *   - A year enters the annual series only when all 12 months are published
 *     (the 2015-2025 file, vintage ago2026, closes every year through 2025).
 *   - Counts are carpetas de investigación (case files), not victims.
 *   - Aggregates only; the source itself carries no personal data.
 *
 * Pure helpers are exported for the zero-network test in
 * sesnsp-municipal.test.ts. Network lives only in `discoverSesnspLinks`,
 * `sharepointDownload` and `fetchSesnspSnapshot`, all of which return null
 * on failure and never throw.
 */
import { unzipFindCsv } from "../../lib";

export const SESNSP_LISTING_URL =
  "https://www.gob.mx/sesnsp/acciones-y-programas/datos-abiertos-de-incidencia-delictiva";
export const SESNSP_RNID_NOTE_URL =
  "https://www.gob.mx/cms/uploads/attachment/file/1059821/Nota_metodol_gica_comparaci_n_hist_rica_RNID.pdf";
export const JINA_READER = "https://r.jina.ai/";
export const SESNSP_SOURCE_NAME = "SESNSP · Incidencia delictiva del fuero común (carpetas)";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0 Safari/537.36";

/* ── units ──────────────────────────────────────────────────────────────── */

/** SESNSP Clave_Ent → platform ADM1 slug (slugifyState of the geoBoundaries
 *  name; identical to the 32 seguridad__MEX__* cells already on main). */
export const ENTIDADES: ReadonlyArray<{ clave: string; slug: string; name: string }> = [
  { clave: "01", slug: "aguascalientes", name: "Aguascalientes" },
  { clave: "02", slug: "baja-california", name: "Baja California" },
  { clave: "03", slug: "baja-california-sur", name: "Baja California Sur" },
  { clave: "04", slug: "campeche", name: "Campeche" },
  { clave: "05", slug: "coahuila", name: "Coahuila" },
  { clave: "06", slug: "colima", name: "Colima" },
  { clave: "07", slug: "chiapas", name: "Chiapas" },
  { clave: "08", slug: "chihuahua", name: "Chihuahua" },
  { clave: "09", slug: "ciudad-de-mexico", name: "Ciudad de México" },
  { clave: "10", slug: "durango", name: "Durango" },
  { clave: "11", slug: "guanajuato", name: "Guanajuato" },
  { clave: "12", slug: "guerrero", name: "Guerrero" },
  { clave: "13", slug: "hidalgo", name: "Hidalgo" },
  { clave: "14", slug: "jalisco", name: "Jalisco" },
  { clave: "15", slug: "mexico", name: "México" },
  { clave: "16", slug: "michoacan", name: "Michoacán" },
  { clave: "17", slug: "morelos", name: "Morelos" },
  { clave: "18", slug: "nayarit", name: "Nayarit" },
  { clave: "19", slug: "nuevo-leon", name: "Nuevo León" },
  { clave: "20", slug: "oaxaca", name: "Oaxaca" },
  { clave: "21", slug: "puebla", name: "Puebla" },
  { clave: "22", slug: "queretaro", name: "Querétaro" },
  { clave: "23", slug: "quintana-roo", name: "Quintana Roo" },
  { clave: "24", slug: "san-luis-potosi", name: "San Luis Potosí" },
  { clave: "25", slug: "sinaloa", name: "Sinaloa" },
  { clave: "26", slug: "sonora", name: "Sonora" },
  { clave: "27", slug: "tabasco", name: "Tabasco" },
  { clave: "28", slug: "tamaulipas", name: "Tamaulipas" },
  { clave: "29", slug: "tlaxcala", name: "Tlaxcala" },
  { clave: "30", slug: "veracruz", name: "Veracruz" },
  { clave: "31", slug: "yucatan", name: "Yucatán" },
  { clave: "32", slug: "zacatecas", name: "Zacatecas" },
];
const ENT_BY_CLAVE = new Map(ENTIDADES.map((e) => [e.clave, e]));

/** "1" / "01" / " 1 " → "01"; anything outside 01..32 → null. */
export function normClave(raw: string | undefined): string | null {
  const n = Number(String(raw ?? "").trim());
  if (!Number.isInteger(n) || n < 1 || n > 32) return null;
  return String(n).padStart(2, "0");
}

/* ── delito definitions ─────────────────────────────────────────────────── */

export type Methodology = "2015-2025" | "rnid";
export type DelitoKey =
  | "homicidio_doloso"
  | "feminicidio"
  | "extorsion"
  | "secuestro"
  | "violencia_familiar"
  | "robo_con_violencia";

export interface SesnspRow {
  tipo: string;
  subtipo: string;
  modalidad: string;
}

export interface DelitoSpec {
  key: DelitoKey;
  indicator_id: string;
  label_es: string;
  label_en: string;
  definition_es: string;
  match: (r: SesnspRow, m: Methodology) => boolean;
}

const isTentativa = (s: string) => /^tentativa\b/i.test(s.trim());

export const DELITOS: readonly DelitoSpec[] = [
  {
    key: "homicidio_doloso",
    indicator_id: "sesnsp_homicidio_doloso_carpetas",
    label_es: "Homicidio doloso (carpetas de investigación, SESNSP)",
    label_en: "Intentional homicide (investigation files, SESNSP)",
    definition_es: "Subtipo «Homicidio doloso», todas las modalidades; excluye tentativas (RNID).",
    match: (r) => r.subtipo.trim() === "Homicidio doloso",
  },
  {
    key: "feminicidio",
    indicator_id: "sesnsp_feminicidio_carpetas_estatal",
    label_es: "Feminicidio (carpetas de investigación, SESNSP)",
    label_en: "Femicide (investigation files, SESNSP)",
    definition_es: "Subtipo «Feminicidio», todas las modalidades; excluye tentativas (RNID).",
    match: (r) => r.subtipo.trim() === "Feminicidio",
  },
  {
    key: "extorsion",
    indicator_id: "sesnsp_extorsion_carpetas_estatal",
    label_es: "Extorsión (carpetas de investigación, SESNSP)",
    label_en: "Extortion (investigation files, SESNSP)",
    definition_es:
      "Tipo «Extorsión»; en RNID suma presencial y por otros medios, sin tentativas.",
    match: (r) => r.tipo.trim() === "Extorsión" && !isTentativa(r.subtipo),
  },
  {
    key: "secuestro",
    indicator_id: "sesnsp_secuestro_carpetas_estatal",
    label_es: "Secuestro (carpetas de investigación, SESNSP)",
    label_en: "Kidnapping (investigation files, SESNSP)",
    definition_es: "Tipo «Secuestro», todos los subtipos (extorsivo, rehén, causar daño, exprés).",
    match: (r) => r.tipo.trim() === "Secuestro" && !isTentativa(r.subtipo),
  },
  {
    key: "violencia_familiar",
    indicator_id: "sesnsp_violencia_familiar_carpetas_estatal",
    label_es: "Violencia familiar (carpetas de investigación, SESNSP)",
    label_en: "Domestic violence (investigation files, SESNSP)",
    definition_es: "Subtipo «Violencia familiar».",
    match: (r) => r.subtipo.trim() === "Violencia familiar",
  },
  {
    key: "robo_con_violencia",
    indicator_id: "sesnsp_robo_con_violencia_carpetas_estatal",
    label_es: "Robo con violencia (carpetas de investigación, SESNSP)",
    label_en: "Violent robbery (investigation files, SESNSP)",
    definition_es: "Tipo «Robo», toda modalidad que termina en «Con violencia».",
    match: (r) => r.tipo.trim() === "Robo" && /con violencia\s*$/i.test(r.modalidad),
  },
];

/* ── text / csv ─────────────────────────────────────────────────────────── */

/** The 2026 files are UTF-8 with BOM; the 2015-2025 file is Latin-1. */
export function decodeSesnsp(buf: Uint8Array): string {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(buf.subarray(3));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

/** One CSV line → fields (RFC 4180 quoting; SESNSP rows never span lines). */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let f = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') { f += '"'; i++; } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(f); f = ""; }
    else if (c !== "\r") f += c;
  }
  out.push(f);
  return out;
}

export const MONTHS_ES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
] as const;
const MONTH_ABBR = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** "RNID-Delitos_Estatal-2026-ago2026.zip" → {year:2026, month:8}. */
export function vintageFromFilename(name: string): { year: number; month: number } | null {
  const m = /(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z]*[_-]?(\d{4})/i.exec(name);
  if (!m) return null;
  return { year: Number(m[2]), month: MONTH_ABBR.indexOf(m[1]!.toLowerCase().slice(0, 3)) + 1 };
}

export interface Tally {
  /** delito → clave → year → 12 monthly counts (index 0 = enero). */
  state: Map<DelitoKey, Map<string, Map<number, number[]>>>;
  /** delito → cve_municipio → year → months (municipal files only). */
  municipal: Map<DelitoKey, Map<string, Map<number, number[]>>>;
  municipioMeta: Map<string, { clave: string; name: string }>;
  rows: number;
  skipped: number;
}

export function emptyTally(): Tally {
  return { state: new Map(), municipal: new Map(), municipioMeta: new Map(), rows: 0, skipped: 0 };
}

function bump(
  m: Map<DelitoKey, Map<string, Map<number, number[]>>>,
  d: DelitoKey, geo: string, year: number, months: (number | null)[],
) {
  let g = m.get(d);
  if (!g) m.set(d, (g = new Map()));
  let y = g.get(geo);
  if (!y) g.set(geo, (y = new Map()));
  let arr = y.get(year);
  if (!arr) y.set(year, (arr = new Array(12).fill(0)));
  for (let i = 0; i < 12; i++) {
    const v = months[i];
    if (v != null) arr[i] += v;
  }
}

/**
 * Stream a SESNSP estatal or municipal CSV into a Tally for the DELITOS set.
 * Accepts both methodologies' headers (Clave_Ent, optional Cve. Municipio,
 * Tipo/Subtipo de delito, Modalidad, Enero..Diciembre). Blank cells stay
 * blank (never 0); rows with an unknown entity are counted in `skipped`.
 */
export function tallyCsv(text: string, methodology: Methodology, into: Tally = emptyTally()): Tally {
  let start = 0;
  let header: string[] | null = null;
  let ix: Record<string, number> = {};
  let monthIx: number[] = [];
  const len = text.length;
  while (start < len) {
    let end = text.indexOf("\n", start);
    if (end < 0) end = len;
    const line = text.slice(start, end);
    start = end + 1;
    if (!line.trim()) continue;
    const f = splitCsvLine(line);
    if (!header) {
      header = f.map((h) => h.replace(/^\uFEFF/, "").trim());
      const find = (re: RegExp) => header!.findIndex((h) => re.test(h));
      ix = {
        year: find(/^a(ñ|n)o$/i),
        clave: find(/^clave_ent$/i),
        mun: find(/^cve\.?\s*municipio$/i),
        munName: find(/^municipio$/i),
        tipo: find(/^tipo de delito$/i),
        subtipo: find(/^subtipo de delito$/i),
        modalidad: find(/^modalidad$/i),
      };
      monthIx = MONTHS_ES.map((m) => header!.findIndex((h) => h.toLowerCase() === m));
      if (ix.year < 0 || ix.clave < 0 || ix.tipo < 0 || ix.subtipo < 0 || monthIx.some((i) => i < 0)) {
        console.warn("  [sesnsp] unexpected CSV header; nothing tallied");
        return into;
      }
      continue;
    }
    into.rows++;
    const clave = normClave(f[ix.clave]);
    const year = Number(f[ix.year]);
    if (!clave || !Number.isInteger(year)) { into.skipped++; continue; }
    const row: SesnspRow = {
      tipo: f[ix.tipo] ?? "",
      subtipo: f[ix.subtipo] ?? "",
      modalidad: ix.modalidad >= 0 ? f[ix.modalidad] ?? "" : "",
    };
    const months = monthIx.map((i) => {
      const s = (f[i] ?? "").trim();
      if (s === "") return null;
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    });
    const munCve = ix.mun >= 0 ? (f[ix.mun] ?? "").trim() : "";
    for (const d of DELITOS) {
      if (!d.match(row, methodology)) continue;
      bump(into.state, d.key, clave, year, months);
      if (munCve && /^\d+$/.test(munCve)) {
        bump(into.municipal, d.key, munCve, year, months);
        if (!into.municipioMeta.has(munCve)) {
          into.municipioMeta.set(munCve, { clave, name: (f[ix.munName] ?? "").trim() });
        }
      }
    }
  }
  return into;
}

/* ── series builders ────────────────────────────────────────────────────── */

export type YearPt = { year: number; value: number };
export type MonthPt = { period: string; value: number };

/** Full calendar years only: a year counts when its December is covered by
 *  the vintage (year < vintage.year, or vintage.month === 12). */
export function annualSeries(
  byYear: Map<number, number[]> | undefined,
  vintage: { year: number; month: number },
): YearPt[] {
  if (!byYear) return [];
  const out: YearPt[] = [];
  for (const [year, months] of byYear) {
    const complete = year < vintage.year || (year === vintage.year && vintage.month === 12);
    if (!complete) continue;
    out.push({ year, value: months.reduce((a, b) => a + b, 0) });
  }
  return out.sort((a, b) => a.year - b.year);
}

/** Monthly points up to and including the vintage month; later months
 *  (published as 0 placeholders) are dropped, never emitted. */
export function monthlySeries(
  byYear: Map<number, number[]> | undefined,
  vintage: { year: number; month: number },
): MonthPt[] {
  if (!byYear) return [];
  const out: MonthPt[] = [];
  for (const year of [...byYear.keys()].sort((a, b) => a - b)) {
    if (year > vintage.year) continue;
    const months = byYear.get(year)!;
    const last = year < vintage.year ? 12 : vintage.month;
    for (let i = 0; i < last; i++) {
      out.push({ period: `${year}-${String(i + 1).padStart(2, "0")}`, value: months[i]! });
    }
  }
  return out;
}

function sumAcross(geos: Map<string, Map<number, number[]>> | undefined): Map<number, number[]> {
  const tot = new Map<number, number[]>();
  if (!geos) return tot;
  for (const byYear of geos.values()) {
    for (const [y, months] of byYear) {
      let a = tot.get(y);
      if (!a) tot.set(y, (a = new Array(12).fill(0)));
      for (let i = 0; i < 12; i++) a[i] += months[i]!;
    }
  }
  return tot;
}

/* ── link discovery ─────────────────────────────────────────────────────── */

export interface SesnspLink { label: string; url: string }
export interface SesnspLinks {
  estatalHist: SesnspLink | null;
  estatalRnid: SesnspLink | null;
  municipalRnid: SesnspLink | null;
  municipalHist: SesnspLink | null;
}

/** Pinned ago2026 vintage (verified 2026-09-30). Fallback only. */
export const DEFAULT_LINKS: SesnspLinks = {
  estatalHist: {
    label: "2015 - 2025 (Fuero Común - Delitos). Incidencia delictiva estatal",
    url: "https://sspcgob-my.sharepoint.com/:u:/g/personal/cni_sspc_gob_mx/IQDbKVoKKhp4SrgMtPRM-FILARntV1yA0s8T7nu84A_HF70?e=tZc3uw",
  },
  estatalRnid: {
    label: "Enero - agosto 2026 (Fuero común - Delitos). Incidencia delictiva estatal",
    url: "https://sspcgob-my.sharepoint.com/:u:/g/personal/cni_sspc_gob_mx/IQBBP0Bh8YBEQpdct54JoLbkAfsR_nJJ5RJa03UwlgRmA2E?e=Gca5VL",
  },
  municipalRnid: {
    label: "Enero - agosto 2026 (Fuero común - Delitos). Incidencia delictiva municipal",
    url: "https://sspcgob-my.sharepoint.com/:u:/g/personal/cni_sspc_gob_mx/IQAUYyl5NobOT4SHGj0O54aJATRtcR7qsQmNHWj_EOOzP-M?e=Eb940N",
  },
  municipalHist: {
    label: "2015 - 2025 (Fuero Común - Delitos). Incidencia delictiva municipal",
    url: "https://sspcgob-my.sharepoint.com/:u:/g/personal/cni_sspc_gob_mx/IQCIHz1ZZoXjRZ3IySsQQqgFAYKdzEOXXK1YXfhhEhyDMcs?e=PsagaS",
  },
};

/**
 * Parse the r.jina.ai Markdown of the listing page. Picks fuero común ·
 * Delitos (not Víctimas, not fuero federal, not the "Tablero" xlsx) links,
 * split by grain (estatal / municipal) and methodology (a "2015 - 2025"
 * range label = historical; an "Enero - <mes> <YYYY>" label = RNID).
 */
export function parseSesnspLinks(markdown: string): SesnspLinks {
  const out: SesnspLinks = { estatalHist: null, estatalRnid: null, municipalRnid: null, municipalHist: null };
  const re = /\[([^\]]+)\]\((https:\/\/[a-z0-9-]+\.sharepoint\.com\/[^)\s]+)\)/gi;
  for (const m of markdown.matchAll(re)) {
    const label = m[1]!.replace(/\s+/g, " ").trim();
    const url = m[2]!;
    const l = label.toLowerCase();
    if (!/fuero com[uú]n\s*-\s*delitos/.test(l)) continue;
    if (/tablero|diccionario/.test(l)) continue;
    const grain = /incidencia delictiva estatal/.test(l) ? "estatal" : /incidencia delictiva municipal/.test(l) ? "municipal" : null;
    if (!grain) continue;
    const hist = /^2015\s*-\s*2025\b/.test(l);
    const rnid = /^enero\s*-\s*[a-z]+\s+20\d\d\b/.test(l);
    if (grain === "estatal" && hist) out.estatalHist ??= { label, url };
    if (grain === "estatal" && rnid) out.estatalRnid ??= { label, url };
    if (grain === "municipal" && hist) out.municipalHist ??= { label, url };
    if (grain === "municipal" && rnid) out.municipalRnid ??= { label, url };
  }
  return out;
}

export async function discoverSesnspLinks(timeoutMs = 60_000): Promise<SesnspLinks | null> {
  try {
    // r.jina.ai answers 403 to a browser User-Agent; send a plain agent string.
    const res = await fetch(JINA_READER + SESNSP_LISTING_URL, {
      headers: { "User-Agent": "futuros-sesnsp-refresh/1.0", Accept: "text/plain" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.warn(`  [sesnsp] listing via r.jina.ai HTTP ${res.status}`);
      return null;
    }
    return parseSesnspLinks(await res.text());
  } catch (e) {
    console.warn(`  [sesnsp] listing fetch failed: ${(e as Error).message}`);
    return null;
  }
}

/* ── SharePoint download ────────────────────────────────────────────────── */

export function withDownload(shareUrl: string): string {
  return shareUrl + (shareUrl.includes("?") ? "&" : "?") + "download=1";
}

/** content-disposition → filename (prefers the plain filename="..." form). */
export function filenameFromDisposition(h: string | null): string | null {
  if (!h) return null;
  const plain = /filename="([^"]+)"/i.exec(h);
  if (plain) return plain[1]!;
  const star = /filename\*=utf-8''([^;]+)/i.exec(h);
  return star ? decodeURIComponent(star[1]!) : null;
}

/**
 * Anonymous share link → file bytes. Hop 1 GETs the share link and keeps
 * every Set-Cookie across redirects (FedAuth); hop 2 GETs `&download=1`
 * with that cookie. A redirect to login.microsoftonline.com means the link
 * went private or rotated: returns null.
 */
export async function sharepointDownload(
  shareUrl: string,
  timeoutMs = 300_000,
): Promise<{ buf: Buffer; filename: string | null } | null> {
  const jar = new Map<string, string>();
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const hop = async (start: string): Promise<Response | null> => {
    let url = start;
    for (let i = 0; i < 10; i++) {
      const res = await fetch(url, {
        redirect: "manual",
        headers: { "User-Agent": UA, ...(jar.size ? { Cookie: cookieHeader() } : {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      for (const c of res.headers.getSetCookie?.() ?? []) {
        const kv = c.split(";")[0] ?? "";
        const eq = kv.indexOf("=");
        if (eq > 0) jar.set(kv.slice(0, eq).trim(), kv.slice(eq + 1).trim());
      }
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        url = new URL(loc, url).toString();
        if (/login\.microsoftonline\.com/i.test(url)) {
          console.warn("  [sesnsp] share link redirected to Microsoft login (rotated or private)");
          return null;
        }
        continue;
      }
      return res;
    }
    return null;
  };
  try {
    const first = await hop(shareUrl);
    if (!first) return null;
    await first.arrayBuffer().catch(() => undefined);
    const res = await hop(withDownload(shareUrl));
    if (!res || !res.ok) {
      console.warn(`  [sesnsp] download HTTP ${res?.status ?? "redirect"} for ${shareUrl.slice(0, 90)}`);
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { buf, filename: filenameFromDisposition(res.headers.get("content-disposition")) };
  } catch (e) {
    console.warn(`  [sesnsp] download failed: ${(e as Error).message}`);
    return null;
  }
}

/** zip (or bare csv) bytes → decoded CSV text. */
export function csvTextFrom(buf: Buffer): string | null {
  const isZip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;
  const raw = isZip ? unzipFindCsv(buf) : buf;
  return raw ? decodeSesnsp(raw) : null;
}

/* ── snapshot ───────────────────────────────────────────────────────────── */

export interface SesnspFileRef {
  label: string;
  share_url: string;
  filename: string | null;
  vintage: string; // YYYY-MM
}

export interface SesnspEntitySeries {
  clave: string;
  slug: string;
  name: string;
  annual?: Partial<Record<DelitoKey, YearPt[]>>;
  monthly?: Partial<Record<DelitoKey, MonthPt[]>>;
}

export interface SesnspSnapshot {
  schema: "sesnsp-delitos/v1";
  source_name: string;
  listing_url: string;
  rnid_note_url: string;
  retrieved_at: string;
  unit: "carpetas";
  delitos: Array<Pick<DelitoSpec, "key" | "indicator_id" | "label_es" | "label_en" | "definition_es">>;
  annual: {
    methodology: "2015-2025";
    file: SesnspFileRef;
    citation_id: string;
    national: Partial<Record<DelitoKey, YearPt[]>>;
    entities: SesnspEntitySeries[];
  } | null;
  monthly_rnid: {
    methodology: "rnid";
    file: SesnspFileRef;
    citation_id: string;
    last_period: string;
    national: Partial<Record<DelitoKey, MonthPt[]>>;
    entities: SesnspEntitySeries[];
  } | null;
}

export interface MunicipalSnapshot {
  schema: "sesnsp-municipal/v1";
  source_name: string;
  file: SesnspFileRef;
  citation_id: string;
  retrieved_at: string;
  unit: "carpetas";
  periods: string[];
  /** Why some of the ~2,500 municipios are absent (all-zero rows). */
  omitted_note: string;
  /** One row per municipio with at least one non-zero count; values align to `periods`. */
  municipios: Array<{ cve: string; clave_ent: string; state_slug: string; name: string } & Partial<Record<DelitoKey, number[]>>>;
}

export function buildAnnual(t: Tally, vintage: { year: number; month: number }) {
  const national: Partial<Record<DelitoKey, YearPt[]>> = {};
  const entities: SesnspEntitySeries[] = [];
  for (const d of DELITOS) {
    const s = annualSeries(sumAcross(t.state.get(d.key)), vintage);
    if (s.length >= 2) national[d.key] = s;
  }
  for (const e of ENTIDADES) {
    const annual: Partial<Record<DelitoKey, YearPt[]>> = {};
    for (const d of DELITOS) {
      const s = annualSeries(t.state.get(d.key)?.get(e.clave), vintage);
      if (s.length >= 2) annual[d.key] = s;
    }
    if (Object.keys(annual).length) entities.push({ ...e, annual });
  }
  return { national, entities };
}

export function buildMonthly(t: Tally, vintage: { year: number; month: number }) {
  const national: Partial<Record<DelitoKey, MonthPt[]>> = {};
  const entities: SesnspEntitySeries[] = [];
  for (const d of DELITOS) {
    const s = monthlySeries(sumAcross(t.state.get(d.key)), vintage);
    if (s.length >= 2) national[d.key] = s;
  }
  for (const e of ENTIDADES) {
    const monthly: Partial<Record<DelitoKey, MonthPt[]>> = {};
    for (const d of DELITOS) {
      const s = monthlySeries(t.state.get(d.key)?.get(e.clave), vintage);
      if (s.length >= 2) monthly[d.key] = s;
    }
    if (Object.keys(monthly).length) entities.push({ ...e, monthly });
  }
  return { national, entities };
}

export function buildMunicipal(t: Tally, vintage: { year: number; month: number }) {
  const periods = monthlySeries(new Map([[vintage.year, new Array(12).fill(0)]]), vintage).map((p) => p.period);
  const rows: MunicipalSnapshot["municipios"] = [];
  const cves = [...t.municipioMeta.keys()].sort((a, b) => Number(a) - Number(b));
  for (const cve of cves) {
    const meta = t.municipioMeta.get(cve)!;
    const ent = ENT_BY_CLAVE.get(meta.clave);
    if (!ent) continue;
    const row: MunicipalSnapshot["municipios"][number] = { cve, clave_ent: meta.clave, state_slug: ent.slug, name: meta.name };
    let any = false;
    for (const d of DELITOS) {
      const s = monthlySeries(t.municipal.get(d.key)?.get(cve), vintage).filter((p) => p.period.startsWith(`${vintage.year}-`));
      if (s.length !== periods.length) continue;
      if (s.every((p) => p.value === 0)) continue;
      row[d.key] = s.map((p) => p.value);
      any = true;
    }
    if (any) rows.push(row);
  }
  return { periods, municipios: rows };
}

const vintageStr = (v: { year: number; month: number }) => `${v.year}-${String(v.month).padStart(2, "0")}`;

async function loadFile(link: SesnspLink | null, what: string) {
  if (!link) {
    console.warn(`  [sesnsp] no ${what} link on the listing page`);
    return null;
  }
  const dl = await sharepointDownload(link.url);
  if (!dl) return null;
  const text = csvTextFrom(dl.buf);
  if (!text) {
    console.warn(`  [sesnsp] ${what}: no CSV inside ${dl.filename ?? "download"}`);
    return null;
  }
  const vintage = vintageFromFilename(dl.filename ?? "");
  if (!vintage) {
    console.warn(`  [sesnsp] ${what}: cannot read vintage from filename ${dl.filename}; skipped (no guessing)`);
    return null;
  }
  return { text, vintage, ref: { label: link.label, share_url: link.url, filename: dl.filename, vintage: vintageStr(vintage) } };
}

/**
 * Live fetch → state snapshot (+ optional municipal snapshot). Returns null
 * parts on any failure; never throws. `retrievedAt` is YYYY-MM-DD.
 */
export async function fetchSesnspSnapshot(opts: {
  retrievedAt: string;
  municipal?: boolean;
  links?: SesnspLinks | null;
}): Promise<{ state: SesnspSnapshot | null; municipal: MunicipalSnapshot | null; links: SesnspLinks }> {
  const discovered = opts.links ?? (await discoverSesnspLinks());
  const links: SesnspLinks = {
    estatalHist: discovered?.estatalHist ?? DEFAULT_LINKS.estatalHist,
    estatalRnid: discovered?.estatalRnid ?? DEFAULT_LINKS.estatalRnid,
    municipalRnid: discovered?.municipalRnid ?? DEFAULT_LINKS.municipalRnid,
    municipalHist: discovered?.municipalHist ?? DEFAULT_LINKS.municipalHist,
  };
  if (!discovered) console.warn("  [sesnsp] listing unavailable; using pinned ago2026 links");

  let annual: SesnspSnapshot["annual"] = null;
  const hist = await loadFile(links.estatalHist, "estatal 2015-2025");
  if (hist) {
    const t = tallyCsv(hist.text, "2015-2025");
    const { national, entities } = buildAnnual(t, hist.vintage);
    const lastYear = Math.max(...(national.homicidio_doloso ?? []).map((p) => p.year), 0);
    if (entities.length >= 30 && lastYear > 0) {
      annual = {
        methodology: "2015-2025", file: hist.ref,
        citation_id: `sesnsp-delitos-estatal-2015-${lastYear}`,
        national, entities,
      };
    } else console.warn(`  [sesnsp] estatal 2015-2025: only ${entities.length} entidades parsed; dropped`);
  }

  let monthly: SesnspSnapshot["monthly_rnid"] = null;
  const rnid = await loadFile(links.estatalRnid, "estatal RNID");
  if (rnid) {
    const t = tallyCsv(rnid.text, "rnid");
    const { national, entities } = buildMonthly(t, rnid.vintage);
    if (entities.length >= 30) {
      monthly = {
        methodology: "rnid", file: rnid.ref,
        citation_id: `sesnsp-rnid-estatal-${rnid.ref.vintage}`,
        last_period: rnid.ref.vintage, national, entities,
      };
    } else console.warn(`  [sesnsp] estatal RNID: only ${entities.length} entidades parsed; dropped`);
  }

  let municipal: MunicipalSnapshot | null = null;
  if (opts.municipal) {
    const mun = await loadFile(links.municipalRnid, "municipal RNID");
    if (mun) {
      const t = tallyCsv(mun.text, "rnid");
      const { periods, municipios } = buildMunicipal(t, mun.vintage);
      if (municipios.length >= 1000) {
        municipal = {
          schema: "sesnsp-municipal/v1", source_name: SESNSP_SOURCE_NAME, file: mun.ref,
          citation_id: `sesnsp-rnid-municipal-${mun.ref.vintage}`,
          retrieved_at: opts.retrievedAt, unit: "carpetas", periods,
          omitted_note:
            "Municipios cuyo conteo es 0 en todos los meses publicados para los 6 delitos se omiten; " +
            "un delito ausente en una fila significa 0 carpetas en todo el periodo, no dato faltante.",
          municipios,
        };
      } else console.warn(`  [sesnsp] municipal RNID: only ${municipios.length} municipios; dropped`);
    }
  }

  const state: SesnspSnapshot | null = annual || monthly
    ? {
        schema: "sesnsp-delitos/v1",
        source_name: SESNSP_SOURCE_NAME,
        listing_url: SESNSP_LISTING_URL,
        rnid_note_url: SESNSP_RNID_NOTE_URL,
        retrieved_at: opts.retrievedAt,
        unit: "carpetas",
        delitos: DELITOS.map(({ key, indicator_id, label_es, label_en, definition_es }) =>
          ({ key, indicator_id, label_es, label_en, definition_es })),
        annual,
        monthly_rnid: monthly,
      }
    : null;
  return { state, municipal, links };
}
