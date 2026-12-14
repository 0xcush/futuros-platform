/**
 * PAHO Arbo Portal · dengue weekly surveillance (year-to-date cumulative
 * snapshot per country, at each country's own reported epidemiological week).
 *
 * Keyless, two-step Tableau Server session:
 *   1. GET the .asp wrapper page and pull the single-use trusted ticket from
 *      the iframe src `phip.paho.org/trusted/<ticket>/views/1008en/Summary`.
 *   2. GET that trusted URL with a cookie jar (302 sets the workgroup session),
 *      then GET `views/1008en/Summary.csv` with the same cookies. A reused
 *      ticket, or a CSV GET without the session cookie, returns 403.
 *
 * The CSV is long-format: Country or Subregion, ID, In / Out of Subregions,
 * Measure Names, Serotype, Year, Measure Values. Subregion rows ("In") and
 * non-atlas territories are dropped, numbers arrive with thousands commas,
 * and blank values (Haiti, Nicaragua in 2026) stay absent, never zero-filled.
 *
 * Period = the Saturday that closes the country's reported epi week (PAHO /
 * MMWR convention, Sunday to Saturday, week 1 contains 4 January), NOT the
 * fetch date. A country without a reported epi week is dropped (undatable).
 *
 * The workbook ids (1008en / Summary) and measure labels may change upstream
 * without notice: labels are matched loosely and any failure returns [].
 *
 * Licence: PAHO data, CC BY-NC 3.0 IGO (attribution, non-commercial). Do not
 * imply PAHO endorsement.
 *
 * https://www.paho.org/en/arbo-portal/dengue-data-and-analysis
 */
import { BROWSER_UA, ISO3_COUNTRIES, parseCsv } from "../lib";
import type { HfAdapter, HfAdapterResult, HfObservation, HfSource } from "./types";

export const PAHO_DENGUE_SOURCE: HfSource = "PAHO_DENGUE";
export const PAHO_DENGUE_VERSION = "paho-arbo-1008en-summary";
export const PAHO_DENGUE_WRAPPER_URL =
  "https://ais.paho.org/ArboPortal/DENG/1008en_NAC_Indicadores_reporte_semanal.asp";
export const PAHO_DENGUE_CSV_URL = "https://phip.paho.org/views/1008en/Summary.csv";
export const PAHO_DENGUE_PORTAL_URL = "https://www.paho.org/en/arbo-portal/dengue-data-and-analysis";
/** Adapter-enforced coverage floor (same convention as country_series). */
export const PAHO_DENGUE_MIN_COUNTRIES = 8;

/**
 * Metric fields this adapter emits. The integrator adds them as OPTIONAL
 * fields on HfObservation (scripts/sources/hf/types.ts).
 */
export interface PahoDengueMetrics {
  /** Reported epidemiological week the YTD snapshot is cumulative to. */
  dengue_epi_week?: number;
  /** Total dengue cases (suspected + confirmed), cumulative year to date. */
  dengue_cases_ytd?: number;
  /** Cumulative incidence per 100,000 population. */
  dengue_incidence_ytd?: number;
  /** Laboratory-confirmed cases, cumulative. */
  dengue_lab_confirmed_ytd?: number;
  /** Laboratory-confirmed cases as % of total cases. */
  dengue_lab_confirmed_pct?: number;
  /** Severe dengue cases, cumulative. */
  dengue_severe_ytd?: number;
  /** Dengue deaths, cumulative. */
  dengue_deaths_ytd?: number;
  /** Case fatality rate, % (deaths / cases x 100). */
  dengue_cfr_pct?: number;
  /** Circulating serotypes as reported (e.g. "DEN 1,2,3,4"). */
  dengue_serotypes?: string;
}

export type PahoDengueObservation = HfObservation & PahoDengueMetrics;

export type PahoDengueAdapterResult = HfAdapterResult;

function normName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** English (and common UN-style) names used by the PAHO workbook, normalized. */
const NAME_TO_ISO3: Record<string, string> = {
  argentina: "ARG",
  belize: "BLZ",
  bolivia: "BOL",
  "bolivia plurinational state of": "BOL",
  brazil: "BRA",
  chile: "CHL",
  colombia: "COL",
  "costa rica": "CRI",
  cuba: "CUB",
  "dominican republic": "DOM",
  ecuador: "ECU",
  guatemala: "GTM",
  guyana: "GUY",
  honduras: "HND",
  haiti: "HTI",
  jamaica: "JAM",
  mexico: "MEX",
  nicaragua: "NIC",
  panama: "PAN",
  peru: "PER",
  paraguay: "PRY",
  "el salvador": "SLV",
  suriname: "SUR",
  "trinidad and tobago": "TTO",
  uruguay: "URY",
  venezuela: "VEN",
};

const ATLAS = new Set<string>(ISO3_COUNTRIES);

/** Map a workbook country label to an atlas ISO3, or null (territory / subregion). */
export function pahoCountryToIso3(label: string): string | null {
  const iso = NAME_TO_ISO3[normName(label)] ?? null;
  return iso && ATLAS.has(iso) ? iso : null;
}

type MetricKey = keyof Omit<PahoDengueMetrics, "dengue_serotypes">;

/** Loose measure-label matcher. Unknown / derived labels (SD/D, population) → null. */
export function pahoMeasureKey(label: string): MetricKey | null {
  const l = label.trim().toLowerCase();
  if (/^epi\.?\s*week/.test(l)) return "dengue_epi_week";
  if (/total of dengue cases/.test(l)) return "dengue_cases_ytd";
  if (/^incidence rate/.test(l)) return "dengue_incidence_ytd";
  if (/^%\s*lab\.?\s*conf/.test(l)) return "dengue_lab_confirmed_pct";
  if (/^lab(oratory)?\.?\s*confirmed/.test(l)) return "dengue_lab_confirmed_ytd";
  if (/^severe dengue/.test(l)) return "dengue_severe_ytd";
  if (/^deaths?\b/.test(l)) return "dengue_deaths_ytd";
  if (/^cfr\b/.test(l)) return "dengue_cfr_pct";
  return null;
}

/** "1,294,963" → 1294963; blank / non-numeric → null (never 0). */
export function pahoNumber(raw: string | undefined): number | null {
  if (raw == null) return null;
  const s = raw.replace(/,/g, "").trim();
  if (s === "" || !/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Saturday that closes epi week `week` of `year` (PAHO / MMWR: weeks run
 * Sunday to Saturday; week 1 is the week containing 4 January). YYYY-MM-DD.
 */
export function epiWeekEndDate(year: number, week: number): string {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week1Start = new Date(jan4.getTime() - jan4.getUTCDay() * 86_400_000);
  const end = new Date(week1Start.getTime() + (week * 7 - 1) * 86_400_000);
  return end.toISOString().slice(0, 10);
}

/** True when the body is the Summary CSV, not an HTML / gateway error page. */
export function isPahoDengueCsv(text: string | null | undefined): boolean {
  if (!text) return false;
  const head = text.slice(0, 400).toLowerCase();
  if (head.includes("<html") || head.includes("<!doctype")) return false;
  return /country or subregion/.test(head) && /measure names/.test(head) && /measure values/.test(head);
}

/**
 * Parse the 1008en Summary CSV into one observation per atlas country.
 * Subregions, non-atlas territories and countries with no reported epi week
 * or no case total are dropped. Blank measures stay absent.
 */
export function parsePahoDengueSummaryCsv(
  text: string,
  sourceUrl: string,
  availableTs: string,
): PahoDengueObservation[] {
  if (!isPahoDengueCsv(text)) return [];
  const rows = parseCsv(text);
  type Acc = { year: number | null; serotypes: string; m: Partial<Record<MetricKey, number>> };
  const byIso = new Map<string, Acc>();
  for (const r of rows) {
    const inOut = (r["In / Out of Subregions"] ?? "").trim().toLowerCase();
    if (inOut === "in") continue; // subregion aggregate
    const iso3 = pahoCountryToIso3(r["Country or Subregion"] ?? "");
    if (!iso3) continue;
    const key = pahoMeasureKey(r["Measure Names"] ?? "");
    if (!key) continue;
    const acc = byIso.get(iso3) ?? { year: null, serotypes: "", m: {} };
    const y = Number((r.Year ?? "").trim());
    if (Number.isInteger(y) && y > 1900) acc.year = y;
    const sero = (r.Serotype ?? "").trim();
    if (sero) acc.serotypes = sero;
    const v = pahoNumber(r["Measure Values"]);
    if (v != null) acc.m[key] = v;
    byIso.set(iso3, acc);
  }
  const out: PahoDengueObservation[] = [];
  for (const [iso3, acc] of [...byIso.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const week = acc.m.dengue_epi_week;
    if (acc.year == null || week == null || !Number.isInteger(week) || week < 1 || week > 53) continue;
    if (acc.m.dengue_cases_ytd == null) continue;
    const period = epiWeekEndDate(acc.year, week);
    const obs: PahoDengueObservation = {
      iso3,
      period,
      observation_ts: `${period}T00:00:00.000Z`,
      available_ts: availableTs,
      source: PAHO_DENGUE_SOURCE,
      version: PAHO_DENGUE_VERSION,
      source_url: sourceUrl,
      geo_method: "national-surveillance",
      ...acc.m,
    };
    if (acc.serotypes) obs.dengue_serotypes = acc.serotypes;
    out.push(obs);
  }
  return out;
}

/** Pull the single-use Tableau trusted URL out of the .asp wrapper page. */
export function extractTrustedUrl(html: string | null | undefined): string | null {
  if (!html) return null;
  const m = html.match(/https?:\/\/phip\.paho\.org\/trusted\/([^/"'\s]+)\/views\/1008en\/Summary/i)
    ?? html.match(/\/\/phip\.paho\.org\/trusted\/([^/"'\s]+)\/views\/1008en\/Summary/i);
  if (!m) return null;
  return `https://phip.paho.org/trusted/${m[1]}/views/1008en/Summary?:embed=y`;
}

/* ------------------------------ network ------------------------------ */

type Jar = Map<string, string>;

function cookieHeader(jar: Jar): string {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function absorbCookies(jar: Jar, res: Response): void {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  const list = typeof h.getSetCookie === "function" ? h.getSetCookie() : [];
  for (const c of list) {
    const pair = c.split(";")[0];
    const i = pair.indexOf("=");
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}

/** GET with a cookie jar, following redirects manually (max 5). Null on failure. */
async function jarGet(url: string, jar: Jar, timeoutMs: number): Promise<{ status: number; text: string } | null> {
  let current = url;
  try {
    for (let hop = 0; hop < 6; hop++) {
      const res = await fetch(current, {
        redirect: "manual",
        headers: { "User-Agent": BROWSER_UA, ...(jar.size ? { Cookie: cookieHeader(jar) } : {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      absorbCookies(jar, res);
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current).toString();
        await res.arrayBuffer().catch(() => undefined);
        continue;
      }
      return { status: res.status, text: await res.text() };
    }
  } catch (e) {
    console.warn(`  [paho-dengue] GET failed ${url.slice(0, 90)}: ${(e as Error).message}`);
  }
  return null;
}

/** Open a fresh Tableau session and return the Summary CSV body, or null. */
export async function fetchPahoDengueSummaryCsv(timeoutMs = 60_000): Promise<string | null> {
  const jar: Jar = new Map();
  const wrapper = await jarGet(PAHO_DENGUE_WRAPPER_URL, jar, timeoutMs);
  const trusted = extractTrustedUrl(wrapper?.text);
  if (!trusted) {
    console.warn("  [paho-dengue] no trusted ticket in wrapper page (layout changed?)");
    return null;
  }
  const session = await jarGet(trusted, jar, timeoutMs);
  if (!session || session.status >= 400) {
    console.warn(`  [paho-dengue] trusted session refused (${session?.status ?? "network"})`);
    return null;
  }
  const csv = await jarGet(PAHO_DENGUE_CSV_URL, jar, timeoutMs);
  if (!csv || csv.status !== 200 || !isPahoDengueCsv(csv.text)) {
    console.warn(`  [paho-dengue] Summary.csv unavailable (${csv?.status ?? "network"})`);
    return null;
  }
  return csv.text;
}

/** Coverage floor: fewer than 8 distinct countries means a partial/broken pull · ship nothing. */
export function applyPahoDengueFloor(observations: PahoDengueObservation[]): PahoDengueObservation[] {
  const n = new Set(observations.map((o) => o.iso3)).size;
  if (n >= PAHO_DENGUE_MIN_COUNTRIES) return observations;
  if (n) console.warn(`  [paho-dengue] only ${n} countries (< ${PAHO_DENGUE_MIN_COUNTRIES} floor) · dropped`);
  return [];
}

export const adapterPahoDengue: HfAdapter = {
  name: "PAHO dengue weekly",
  source: PAHO_DENGUE_SOURCE,
  run: async (): Promise<PahoDengueAdapterResult> => {
    const availableTs = new Date().toISOString();
    let observations: PahoDengueObservation[] = [];
    try {
      const text = await fetchPahoDengueSummaryCsv();
      if (text) observations = parsePahoDengueSummaryCsv(text, PAHO_DENGUE_CSV_URL, availableTs);
    } catch (e) {
      console.warn(`  [paho-dengue] unexpected: ${(e as Error).message}`);
      observations = [];
    }
    observations = applyPahoDengueFloor(observations);
    const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
    console.log(`  [paho-dengue] ${observations.length} country YTD snapshots across ${coverage.length} ISO3`);
    return { source: PAHO_DENGUE_SOURCE, observations, coverage_iso3: coverage };
  },
};
