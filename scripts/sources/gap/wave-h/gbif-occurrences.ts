/**
 * GBIF occurrence counts by country and year of observation (wave H).
 *
 * Keyless JSON API, verified live 2026-09-30:
 *   https://api.gbif.org/v1/occurrence/search?limit=0&country={ISO2}&year=2000,{Y}&facet=year&facetLimit=100
 *   (+ &publishingCountry={ISO2} for records published by institutions of that same country)
 * One call returns the whole 2000..Y yearly series as a `year` facet, so the
 * adapter makes exactly two calls per country (total + domestic-published).
 * The API rejects several `country=` params in one call: query one country at a time.
 *
 * License: each occurrence dataset is CC0 1.0, CC BY 4.0 or CC BY-NC 4.0. Futuros
 * publishes ONLY aggregate record counts computed by the GBIF API (no records,
 * no species names, no coordinates), attributed to GBIF.org per the GBIF data
 * user agreement. No microdata is stored.
 *
 * Honesty rules applied here:
 *   - Publishing lag: records for the current and the previous year are still
 *     loading (BRA 2024 = 5.08M vs 2025 = 0.41M on 2026-09-16). Showing them
 *     would fake a collapse, so the series stops at currentYear - 2.
 *   - Raw counts measure data-mobilization effort (plus the eBird / iNaturalist
 *     citizen-science effect), not biodiversity. Counts are `neutral` and stay
 *     out of the composite. Only the domestic-publishing share is directional.
 *   - The share is only computed for country-years with at least
 *     SHARE_MIN_RECORDS total records; below that it is noise, so it is dropped.
 *   - A failed fetch drops that country; no value is ever imputed. Indicators
 *     under the 8-country floor are not emitted.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  ISO3_COUNTRIES, ISO3_TO_ISO2, fetchJson, mapLimit, toSeries,
} from "../../lib";

export const GBIF_API = "https://api.gbif.org/v1/occurrence/search";
export const GBIF_WEB = "https://www.gbif.org/occurrence/search";
export const GBIF_FIRST_YEAR = 2000;
/** Minimum total records in a country-year before a share is meaningful. */
export const SHARE_MIN_RECORDS = 100;
const COUNTRY_FLOOR = 8;

/** Last complete year: drop the current and previous (still-loading) years. */
export function gbifLastCompleteYear(now: Date = new Date()): number {
  return now.getUTCFullYear() - 2;
}

/** API call for one country's yearly facet. `domestic` adds publishingCountry = country. */
export function gbifApiUrl(iso3: string, lastYear: number, domestic = false): string | null {
  const iso2 = ISO3_TO_ISO2[iso3];
  if (!iso2) return null;
  const pub = domestic ? `&publishingCountry=${iso2}` : "";
  return `${GBIF_API}?limit=0&country=${iso2}${pub}&year=${GBIF_FIRST_YEAR},${lastYear}&facet=year&facetLimit=100`;
}

/** Human-facing deep link to the exact filtered record set on gbif.org. */
export function gbifOccurrenceUrl(iso3: string, domestic = false, lastYear = gbifLastCompleteYear()): string {
  const iso2 = ISO3_TO_ISO2[iso3] ?? iso3;
  const pub = domestic ? `&publishing_country=${iso2}` : "";
  return `${GBIF_WEB}?country=${iso2}${pub}&year=${GBIF_FIRST_YEAR},${lastYear}`;
}

interface GbifFacetBody {
  count?: number;
  facets?: Array<{ field?: string; counts?: Array<{ name?: string; count?: number }> }>;
}

/**
 * Parse the `year` facet of one GBIF search response into an ascending series.
 * Keeps only integer years in [firstYear, lastYear] with a finite count >= 0.
 * Years GBIF does not return are absent (a missing facet bucket is not a zero we
 * can vouch for, so it is never filled).
 */
export function yearSeriesFromFacet(
  body: GbifFacetBody | null | undefined,
  lastYear: number,
  firstYear = GBIF_FIRST_YEAR,
): SeriesPoint[] {
  const facet = body?.facets?.find((f) => (f.field ?? "").toUpperCase() === "YEAR");
  if (!facet?.counts) return [];
  return toSeries(
    facet.counts.map((c) => {
      const year = Number(c.name);
      const ok = Number.isInteger(year) && year >= firstYear && year <= lastYear &&
        typeof c.count === "number" && Number.isFinite(c.count) && c.count >= 0;
      return { year, value: ok ? (c.count as number) : null };
    }),
  );
}

/** Domestic share (%) for years present in BOTH series with total >= minTotal. */
export function domesticShareSeries(
  total: SeriesPoint[],
  domestic: SeriesPoint[],
  minTotal = SHARE_MIN_RECORDS,
): SeriesPoint[] {
  const dom = new Map(domestic.map((p) => [p.year, p.value]));
  return toSeries(
    total.map((t) => {
      const d = dom.get(t.year);
      if (d == null || t.value < minTotal || d > t.value) return { year: t.year, value: null };
      return { year: t.year, value: Math.round((d / t.value) * 10000) / 100 };
    }),
  );
}

const BASE = {
  source_key: "GBIF",
  source_name: "GBIF · Global Biodiversity Information Facility (API de ocurrencias)",
} as const;

export const GBIF_SPECS = {
  total: {
    ...BASE,
    id: "gbif_occurrences_year",
    label_es: "Registros de ocurrencia de especies en GBIF (por año de observación)",
    label_en: "GBIF species occurrence records (by year of observation)",
    unit: "registros",
    good_direction: "neutral",
    pillars: ["medio-ambiente-clima"],
    citation_prefix: "gbif-occ",
    source_url: (iso3: string) => gbifOccurrenceUrl(iso3, false),
  },
  domestic: {
    ...BASE,
    id: "gbif_occurrences_domestic_published",
    label_es: "Registros de biodiversidad publicados por instituciones del propio país (GBIF)",
    label_en: "Biodiversity records published by the country's own institutions (GBIF)",
    unit: "registros",
    good_direction: "neutral",
    pillars: ["innovacion-soberania-tecnologica"],
    citation_prefix: "gbif-pub",
    source_url: (iso3: string) => gbifOccurrenceUrl(iso3, true),
  },
  share: {
    ...BASE,
    id: "gbif_domestic_publishing_share",
    label_es: "Proporción de registros de biodiversidad del país publicados por instituciones nacionales",
    label_en: "Share of the country's biodiversity records published by national institutions",
    unit: "%",
    good_direction: "up",
    pillars: ["innovacion-soberania-tecnologica"],
    citation_prefix: "gbif-pubshare",
    source_url: (iso3: string) => gbifOccurrenceUrl(iso3, true),
  },
} satisfies Record<string, IndicatorSpec>;

export const adapterGbifOccurrences: Adapter = {
  name: "GBIF occurrences",
  run: async (): Promise<IndicatorData[]> => {
    const lastYear = gbifLastCompleteYear();
    const total = new Map<string, SeriesPoint[]>();
    const domestic = new Map<string, SeriesPoint[]>();
    const share = new Map<string, SeriesPoint[]>();

    await mapLimit([...ISO3_COUNTRIES], 4, async (iso3) => {
      const tUrl = gbifApiUrl(iso3, lastYear, false);
      const dUrl = gbifApiUrl(iso3, lastYear, true);
      if (!tUrl || !dUrl) return;
      const [tBody, dBody] = await Promise.all([
        fetchJson<GbifFacetBody>(tUrl, { retries: 2, timeoutMs: 30_000 }),
        fetchJson<GbifFacetBody>(dUrl, { retries: 2, timeoutMs: 30_000 }),
      ]);
      if (!tBody) {
        console.warn(`[gbif] ${iso3}: total fetch failed, country skipped`);
        return;
      }
      const t = yearSeriesFromFacet(tBody, lastYear);
      if (t.length) total.set(iso3, t);
      if (!dBody) {
        console.warn(`[gbif] ${iso3}: domestic fetch failed, domestic + share skipped`);
        return;
      }
      const d = yearSeriesFromFacet(dBody, lastYear);
      if (d.length) domestic.set(iso3, d);
      const s = domesticShareSeries(t, d);
      if (s.length) share.set(iso3, s);
    });

    const out: IndicatorData[] = [];
    for (const [spec, byCountry] of [
      [GBIF_SPECS.total, total],
      [GBIF_SPECS.domestic, domestic],
      [GBIF_SPECS.share, share],
    ] as Array<[IndicatorSpec, Map<string, SeriesPoint[]>]>) {
      if (byCountry.size < COUNTRY_FLOOR) {
        console.warn(`[gbif] ${spec.id}: ${byCountry.size} countries < ${COUNTRY_FLOOR}, skipped`);
        continue;
      }
      out.push({ spec, byCountry });
    }
    return out;
  },
};
