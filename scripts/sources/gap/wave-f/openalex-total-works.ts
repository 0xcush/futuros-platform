/**
 * OpenAlex depth — total scholarly works by publication year.
 *
 * The wired `adapterOpenAlex` (adapters.ts) already counts AI-tagged works
 * (concept C154945302) but not overall scientific output. Same REST API,
 * same `OPENALEX` source key — no new registry module.
 *
 * Live 2026-08-24: BRA ~259k works (2024); MEX comparable scale via
 * `group_by=publication_year`. Current calendar year excluded (YTD incomplete).
 */
import {
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  fetchJson,
  mapLimit,
  toSeries,
} from "../../lib";

const THIS_YEAR = new Date().getFullYear();
const MAILTO = "hola@futuros.xyz";

export const adapterOpenAlexTotalWorks: Adapter = {
  name: "openalex-total-works",
  run: async () => {
    const byCountry = new Map<string, SeriesPoint[]>();
    await mapLimit([...ISO3_COUNTRIES], 5, async (iso3) => {
      const iso2 = ISO3_TO_ISO2[iso3]?.toLowerCase();
      if (!iso2) return;
      const url =
        `https://api.openalex.org/works?filter=` +
        `authorships.institutions.country_code:${iso2}` +
        `&group_by=publication_year&per_page=200&mailto=${MAILTO}`;
      const json = await fetchJson<{ group_by: Array<{ key: string; count: number }> }>(url);
      if (!json?.group_by?.length) return;
      const pts = json.group_by
        .map((g) => ({ year: parseInt(g.key, 10), value: g.count }))
        .filter((p) => Number.isFinite(p.year) && p.year >= 2000 && p.year < THIS_YEAR);
      const series = toSeries(pts);
      if (series.length >= 2) byCountry.set(iso3, series);
    });
    if (byCountry.size < 8) {
      console.warn(`  [openalex-total] only ${byCountry.size} countries — skipped`);
      return [];
    }

    const out: IndicatorData[] = [
      {
        spec: {
          id: "openalex_total_works",
          label_es: "Producción científica total",
          label_en: "Total scholarly output",
          unit: "art./año",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica"],
          source_key: "OPENALEX",
          source_name: "OpenAlex · índice de investigación abierta",
          citation_prefix: "openalex-total-works",
          source_url: (iso3) =>
            `https://openalex.org/works?filter=` +
            `authorships.institutions.country_code:${ISO3_TO_ISO2[iso3]?.toLowerCase() ?? ""}`,
        },
        byCountry,
      },
    ];
    return out;
  },
};
