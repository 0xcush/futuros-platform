/**
 * Glottolog · languages per country + Agglomerated Endangerment Status (AES).
 *
 * Keyless open CLDF dataset (CC BY 4.0), pinned to release v5.3 (2026-03-02,
 * still the latest release when verified on 2026-09-30):
 *   https://raw.githubusercontent.com/glottolog/glottolog-cldf/v5.3/cldf/languages.csv
 *   https://raw.githubusercontent.com/glottolog/glottolog-cldf/v5.3/cldf/values.csv
 * The tag is pinned, not `master`, so a re-ingest reproduces the same snapshot
 * until someone deliberately bumps GLOTTOLOG_RELEASE.
 *
 * Contract (measured on v5.3):
 *   - languages.csv: 27,177 languoids. Only `Level == "language"` rows count
 *     (families and dialects are not languages). `Countries` is a `;`-separated
 *     ISO 3166-1 alpha-2 list; a language spoken in several countries counts once
 *     in each of them (Spanish counts in every Spanish-speaking country).
 *   - Bookkeeping languoids (`Family_ID == "book1242"`) are catalogue artefacts
 *     (spurious or retired entries), not languages, and are dropped. In GTM they
 *     are 26 of the 27 rows without an AES code.
 *   - values.csv: 8,672 rows with `Parameter_ID == "aes"`. `Value` is the AES
 *     ordinal: 1 not endangered, 2 threatened, 3 shifting, 4 moribund,
 *     5 nearly extinct, 6 extinct. Comments contain quoted newlines, so the file
 *     must go through a real CSV parser (never a line grep).
 *   - A language with no AES code is not counted in any indicator. It is never
 *     guessed into a category.
 *
 * Indicators (single edition, so `minPoints: 1` and year = release year 2026):
 *   living      = AES 1..5
 *   endangered  = AES 2..5
 *   extinct     = AES 6
 *   share       = endangered / living * 100 (only where living > 0)
 * Counts are cultural-diversity context (`neutral`, outside the composite). The
 * share is `down` (a higher share of endangered languages is worse).
 *
 * Deep link: https://glottolog.org/glottolog/language.map.html?country=<ISO2>
 * lists exactly the languoids Glottolog assigns to that country. Note that
 * `/glottolog/language?country=<ISO2>` ignores the filter (verified 2026-09-30),
 * so it must not be used as a citation link.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  ISO3_COUNTRIES, ISO3_TO_ISO2, fetchText, parseCsv, toSeries,
} from "../../lib";

export const GLOTTOLOG_RELEASE = "v5.3";
/** Release year of the pinned edition (published 2026-03-02). */
export const GLOTTOLOG_VINTAGE_YEAR = 2026;

const CLDF_ROOT = `https://raw.githubusercontent.com/glottolog/glottolog-cldf/${GLOTTOLOG_RELEASE}/cldf`;
export const GLOTTOLOG_LANGUAGES_CSV = `${CLDF_ROOT}/languages.csv`;
export const GLOTTOLOG_VALUES_CSV = `${CLDF_ROOT}/values.csv`;

const BOOKKEEPING_FAMILY = "book1242";
const MIN_COUNTRIES = 8;

const ISO2_TO_LAC_ISO3: Map<string, string> = new Map(
  ISO3_COUNTRIES.map((iso3) => [ISO3_TO_ISO2[iso3], iso3] as [string, string]).filter(
    ([iso2]) => !!iso2,
  ),
);

/** Per-country deep link that Glottolog filters server-side by country. */
export function glottologCountryUrl(iso3: string): string {
  const iso2 = ISO3_TO_ISO2[iso3];
  if (!iso2) return "https://glottolog.org/glottolog/language";
  return `https://glottolog.org/glottolog/language.map.html?country=${iso2}`;
}

export interface GlottologCountryCounts {
  /** Level=language rows assigned to the country, bookkeeping excluded. */
  languoids: number;
  /** Of those, rows with an AES code (1..6). */
  assessed: number;
  /** AES histogram, index 1..6 used. */
  aes: [number, number, number, number, number, number, number];
}

/** Map glottocode → AES ordinal (1..6) from parsed values.csv rows. */
export function aesByLanguage(valueRows: Array<Record<string, string>>): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of valueRows) {
    if ((r.Parameter_ID || "").trim() !== "aes") continue;
    const id = (r.Language_ID || "").trim();
    const v = Number((r.Value || "").trim());
    if (!id || !Number.isInteger(v) || v < 1 || v > 6) continue;
    out.set(id, v);
  }
  return out;
}

/** Pure aggregation: languoid rows + AES map → per-ISO3 counts (LAC only). */
export function countsByCountry(
  languageRows: Array<Record<string, string>>,
  aes: Map<string, number>,
): Map<string, GlottologCountryCounts> {
  const out = new Map<string, GlottologCountryCounts>();
  for (const r of languageRows) {
    if ((r.Level || "").trim() !== "language") continue;
    if ((r.Family_ID || "").trim() === BOOKKEEPING_FAMILY) continue;
    const id = (r.ID || r.Glottocode || "").trim();
    if (!id) continue;
    const code = aes.get(id);
    const seen = new Set<string>();
    for (const raw of (r.Countries || "").split(";")) {
      const iso3 = ISO2_TO_LAC_ISO3.get(raw.trim().toUpperCase());
      if (!iso3 || seen.has(iso3)) continue;
      seen.add(iso3);
      let c = out.get(iso3);
      if (!c) {
        c = { languoids: 0, assessed: 0, aes: [0, 0, 0, 0, 0, 0, 0] };
        out.set(iso3, c);
      }
      c.languoids++;
      if (code != null) {
        c.assessed++;
        c.aes[code]++;
      }
    }
  }
  return out;
}

export type GlottologMetric = "living" | "endangered" | "extinct" | "endangered_share";

/** Metric value from counts; null when undefined (share with zero living). */
export function metricValue(c: GlottologCountryCounts, metric: GlottologMetric): number | null {
  const living = c.aes[1] + c.aes[2] + c.aes[3] + c.aes[4] + c.aes[5];
  const endangered = c.aes[2] + c.aes[3] + c.aes[4] + c.aes[5];
  switch (metric) {
    case "living":
      return c.assessed > 0 ? living : null;
    case "endangered":
      return c.assessed > 0 ? endangered : null;
    case "extinct":
      return c.assessed > 0 ? c.aes[6] : null;
    case "endangered_share":
      return living > 0 ? Math.round((endangered / living) * 1000) / 10 : null;
  }
}

const SOURCE_NAME = `Glottolog ${GLOTTOLOG_RELEASE} (Max Planck Institute for Evolutionary Anthropology)`;

const PICKS: Array<{ metric: GlottologMetric; spec: Omit<IndicatorSpec, "source_url"> }> = [
  {
    metric: "living",
    spec: {
      id: "glottolog_languages_living",
      label_es: "Lenguas vivas documentadas (Glottolog, AES 1 a 5)",
      label_en: "Documented living languages (Glottolog, AES 1 to 5)",
      unit: "lenguas",
      good_direction: "neutral",
      pillars: ["cohesion-social-inclusion"],
      source_key: "GLOTTOLOG",
      source_name: SOURCE_NAME,
      citation_prefix: "glottolog-lang-living",
      minPoints: 1,
    },
  },
  {
    metric: "endangered",
    spec: {
      id: "glottolog_languages_endangered",
      label_es: "Lenguas en peligro (amenazadas, en desplazamiento, moribundas o casi extintas; AES Glottolog)",
      label_en: "Endangered languages (threatened, shifting, moribund or nearly extinct; Glottolog AES)",
      unit: "lenguas",
      good_direction: "neutral",
      pillars: ["cohesion-social-inclusion"],
      source_key: "GLOTTOLOG",
      source_name: SOURCE_NAME,
      citation_prefix: "glottolog-lang-endangered",
      minPoints: 1,
    },
  },
  {
    metric: "endangered_share",
    spec: {
      id: "glottolog_languages_endangered_share",
      label_es: "Porcentaje de lenguas vivas en peligro (AES Glottolog)",
      label_en: "Share of living languages that are endangered (Glottolog AES)",
      unit: "%",
      good_direction: "down",
      pillars: ["cohesion-social-inclusion"],
      source_key: "GLOTTOLOG",
      source_name: SOURCE_NAME,
      citation_prefix: "glottolog-lang-endshare",
      minPoints: 1,
    },
  },
  {
    metric: "extinct",
    spec: {
      id: "glottolog_languages_extinct",
      label_es: "Lenguas extintas documentadas (AES Glottolog)",
      label_en: "Documented extinct languages (Glottolog AES)",
      unit: "lenguas",
      good_direction: "neutral",
      pillars: ["cohesion-social-inclusion"],
      source_key: "GLOTTOLOG",
      source_name: SOURCE_NAME,
      citation_prefix: "glottolog-lang-extinct",
      minPoints: 1,
    },
  },
];

/** Pure: parsed CSV rows → IndicatorData[] (floor enforced, no imputation). */
export function indicatorsFromGlottolog(
  languageRows: Array<Record<string, string>>,
  valueRows: Array<Record<string, string>>,
  minCountries = MIN_COUNTRIES,
): IndicatorData[] {
  const counts = countsByCountry(languageRows, aesByLanguage(valueRows));
  const out: IndicatorData[] = [];
  for (const pick of PICKS) {
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, c] of counts) {
      const series = toSeries([{ year: GLOTTOLOG_VINTAGE_YEAR, value: metricValue(c, pick.metric) }]);
      if (series.length >= 1) byCountry.set(iso3, series);
    }
    if (byCountry.size < minCountries) {
      console.warn(`  [glottolog] ${pick.spec.id}: only ${byCountry.size} countries · skipped`);
      continue;
    }
    out.push({ spec: { ...pick.spec, source_url: glottologCountryUrl }, byCountry });
  }
  return out;
}

export const adapterGlottologLanguages: Adapter = {
  name: "Glottolog languages + AES endangerment",
  run: async () => {
    const [langText, valText] = await Promise.all([
      fetchText(GLOTTOLOG_LANGUAGES_CSV, { timeoutMs: 120_000 }),
      fetchText(GLOTTOLOG_VALUES_CSV, { timeoutMs: 180_000 }),
    ]);
    if (!langText || !valText) {
      console.warn("  [glottolog] CLDF languages.csv or values.csv unreachable · honest empty");
      return [];
    }
    return indicatorsFromGlottolog(parseCsv(langText), parseCsv(valText));
  },
};
