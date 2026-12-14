/**
 * FAO GIEWS ASIS — Agricultural Stress Index, annual national summary.
 *
 * Keyless CSV (~23 KB/ISO3). ISO3 lives in the URL path. HTTP 403 to a Python
 * default UA; 200 with a browser UA. Validate the payload (header + numeric
 * DATA), never the status alone. Keep PROVINCE=ALL only — ADM1 rows are dropped.
 * Season 1 is the national ASI series (1984–present).
 *
 * https://www.fao.org/giews/earthobservation/
 */
import { BROWSER_UA, fetchText, ISO3_COUNTRIES, parseCsv } from "../lib";
import { type HfAdapter, type HfAdapterResult, type HfObservation, periodToTs } from "./types";

const ATLAS = [...ISO3_COUNTRIES];
const VERSION = "asis-annual-s1";

export function asisAnnualUrl(iso3: string): string {
  return `https://www.fao.org/giews/earthobservation/asis/data/country/${iso3}/MAP_ASI/DATA/ASI_AnnualSummary_Season1_data.csv`;
}

/** True when the body is the ASIS annual CSV, not an HTML/WAF error page. */
export function isAsisAnnualCsv(text: string): boolean {
  if (!text) return false;
  const head = text.slice(0, 400).toLowerCase();
  if (head.includes("<html") || head.includes("error code") || head.includes("<!doctype")) return false;
  return (
    /crop_mask/i.test(text.slice(0, 200)) &&
    /year/i.test(text.slice(0, 200)) &&
    /data/i.test(text.slice(0, 200))
  );
}

/**
 * National (PROVINCE=ALL) annual ASI % of cropland with VHI below 35.
 * ADM1 rows and non-numeric DATA are dropped. Dead/HTML → [].
 */
export function parseAsisAnnualCsv(
  text: string,
  iso3: string,
  sourceUrl: string,
  availableTs: string,
): HfObservation[] {
  if (!isAsisAnnualCsv(text)) return [];
  const rows = parseCsv(text);
  const out: HfObservation[] = [];
  for (const r of rows) {
    if ((r.PROVINCE || "").trim().toUpperCase() !== "ALL") continue;
    const year = (r.YEAR || "").trim();
    if (!/^\d{4}$/.test(year)) continue;
    const v = Number(r.DATA);
    if (!Number.isFinite(v)) continue;
    out.push({
      iso3,
      period: year,
      observation_ts: periodToTs(year),
      available_ts: availableTs,
      source: "FAO_ASIS",
      version: VERSION,
      source_url: sourceUrl,
      asi_pct: v,
    });
  }
  return out;
}

export const adapterFaoAsis: HfAdapter = {
  name: "FAO ASIS",
  source: "FAO_ASIS",
  run: async (): Promise<HfAdapterResult> => {
    const availableTs = new Date().toISOString();
    const observations: HfObservation[] = [];
    for (const iso3 of ATLAS) {
      const url = asisAnnualUrl(iso3);
      const text = await fetchText(url, { ua: BROWSER_UA, timeoutMs: 60_000 });
      if (text == null) {
        console.warn(`  [asis] ${iso3}: dead endpoint — skipped`);
        continue;
      }
      if (!isAsisAnnualCsv(text)) {
        console.warn(`  [asis] ${iso3}: payload is not the annual CSV — skipped`);
        continue;
      }
      observations.push(...parseAsisAnnualCsv(text, iso3, url, availableTs));
    }
    const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
    console.log(`  [asis] ${observations.length} year-cells across ${coverage.length} ISO3 (ADM1 discarded)`);
    return { source: "FAO_ASIS", observations, coverage_iso3: coverage };
  },
};
