/**
 * Wikimedia pageviews top-by-country — keyless CC0.
 *
 * GET /metrics/pageviews/top-by-country/all-projects/all-access/YYYY/MM
 * Map ISO2→ISO3. Store views_ceil + bucket + rank.
 * 2026-07 pull missing CU HN NI VE — those ISO3 are omitted, never invented.
 * Do not adapter Advan/Veraset/Spectus/Unacast/Placer. Black Marble stays out.
 */
import { ISO2_TO_ISO3, ISO3_COUNTRIES } from "../lib";
import { type HfAdapter, type HfAdapterResult, type HfObservation, periodToTs } from "./types";

const UA = "FuturosIngest/1.0 (https://futuros.xyz; hola@futuros.xyz)";
const VERSION = "aqs-top-by-country";
const ATLAS = new Set<string>(ISO3_COUNTRIES as readonly string[]);

export function topByCountryUrl(year: number, month: number): string {
  const mm = String(month).padStart(2, "0");
  return `https://wikimedia.org/api/rest_v1/metrics/pageviews/top-by-country/all-projects/all-access/${year}/${mm}`;
}

export interface WikiCountryRow {
  country?: string;
  views?: string;
  rank?: number;
  views_ceil?: number;
}

export function parseTopByCountry(
  body: { items?: Array<{ year?: string; month?: string; countries?: WikiCountryRow[] }> } | null,
  sourceUrl: string,
  availableTs: string,
): HfObservation[] {
  const item = body?.items?.[0];
  const countries = item?.countries;
  if (!Array.isArray(countries)) return [];
  const year = String(item?.year ?? "");
  const month = String(item?.month ?? "").padStart(2, "0");
  const period = `${year}-${month}`;
  if (!/^\d{4}-\d{2}$/.test(period)) return [];
  const out: HfObservation[] = [];
  for (const c of countries) {
    const iso2 = String(c.country ?? "").toUpperCase();
    const iso3 = ISO2_TO_ISO3[iso2];
    if (!iso3 || !ATLAS.has(iso3)) continue;
    const viewsCeil = Number(c.views_ceil);
    const rank = Number(c.rank);
    if (!Number.isFinite(viewsCeil) || !Number.isFinite(rank)) continue;
    out.push({
      iso3,
      period,
      observation_ts: periodToTs(period),
      available_ts: availableTs,
      source: "WIKIMEDIA_TOP",
      version: VERSION,
      source_url: sourceUrl,
      views_ceil: viewsCeil,
      bucket: String(c.views ?? ""),
      rank,
    });
  }
  return out;
}

/** Previous complete UTC month (Wikimedia monthly lands around day 3–5). */
export function previousMonth(at: Date = new Date()): { year: number; month: number } {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - 1, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

export const adapterWikimediaTop: HfAdapter = {
  name: "Wikimedia pageviews top-by-country",
  source: "WIKIMEDIA_TOP",
  run: async (): Promise<HfAdapterResult> => {
    const { year, month } = previousMonth();
    const url = topByCountryUrl(year, month);
    let body: { items?: Array<{ year?: string; month?: string; countries?: WikiCountryRow[] }> } | null = null;
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, "Api-User-Agent": UA, Accept: "application/json" },
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        console.warn(`  [wiki-top] ${res.status} ${url}`);
        return { source: "WIKIMEDIA_TOP", observations: [], coverage_iso3: [] };
      }
      body = (await res.json()) as typeof body;
    } catch (e) {
      console.warn(`  [wiki-top] dead: ${(e as Error).message}`);
      return { source: "WIKIMEDIA_TOP", observations: [], coverage_iso3: [] };
    }
    const availableTs = new Date().toISOString();
    const observations = parseTopByCountry(body, url, availableTs);
    const coverage = [...new Set(observations.map((o) => o.iso3))].sort();
    console.log(`  [wiki-top] ${coverage.length} Atlas ISO3 for ${year}-${String(month).padStart(2, "0")}`);
    return { source: "WIKIMEDIA_TOP", observations, coverage_iso3: coverage };
  },
};

