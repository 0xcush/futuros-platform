/**
 * BIS property prices + credit to the private sector (stats.bis.org SDMX, keyless).
 *
 * Four quarterly BIS dataflows, annualized to the LAST AVAILABLE QUARTER of
 * each year (same end-of-period convention as bis-cbpol.ts):
 *
 *   WS_SPP         Q.{ISO2}.R.628        real residential property price index, 2010=100
 *   WS_TC          Q.{ISO2}.P.A.M.770.A  credit to private non-financial sector, % GDP
 *   WS_TC          Q.{ISO2}.H.A.M.770.A  credit to households and NPISHs, % GDP
 *   WS_CREDIT_GAP  Q.{ISO2}.P.A.C        credit-to-GDP gap vs HP trend, pp
 *
 * Verified live 2026-09-30 (one multi-country `+`-joined key per flow, all 25
 * Futuros ISO2 codes):
 *   SPP  → BRA CHL COL MEX PER   (ARG is NOT in WS_SPP)  · CHL 2026-Q1 204.52
 *   TC P → ARG BRA CHL COL MEX   (PER is NOT in WS_TC)   · CHL 2026-Q1 130.3
 *   TC H → ARG BRA CHL COL MEX                           · CHL 2026-Q1 43.4
 *   GAP  → ARG BRA CHL COL MEX                           · CHL 2026-Q1 -21.64
 *   DSR  → BRA MEX only. NOT SHIPPED: two countries is not a regional series.
 *
 * Coverage floor: 5, deliberately below the usual 8, for the same reason
 * bis-cbpol ships at 6. The BIS panel only covers the region's largest
 * economies; the other 20 geos are an honest gap (omitted, never imputed).
 * If a flow ever returns fewer than 5 countries it is skipped with a warning.
 *
 * Column fit: WS_SPP keys the country in REF_AREA; WS_TC and WS_CREDIT_GAP key
 * it in BORROWERS_CTY. `makeSdmxAdapter` only filters on REF_AREA, so this
 * module parses the SDMX-CSV itself (`seriesFromBisCsv`) and takes the
 * country column per flow.
 *
 * The current year's observation is its latest published quarter (e.g. 2026 =
 * 2026-Q1 or Q2). All four are stock or level measures, so that is the latest
 * reading, not a partial-year sum.
 *
 * Every indicator is good_direction "neutral": higher house prices or more
 * credit are not unambiguously good or bad, so none enters the composite.
 *
 * Licence: BIS statistics, free use and redistribution with attribution
 * (bis.org/terms_conditions.htm → "About BIS statistics"). Redistribute: true.
 */
import {
  ISO2_TO_ISO3,
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  fetchText,
  parseCsv,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
} from "../../lib";

export const BIS_V1_BASE = "https://stats.bis.org/api/v1/data";
export const BIS_V2_BASE = "https://stats.bis.org/api/v2/data/dataflow/BIS";
export const BIS_MIN_COUNTRIES = 5;
const START_YEAR = 2000;

export interface BisFlow {
  spec: Omit<IndicatorSpec, "source_url">;
  flow: string;             // "WS_SPP"
  version: string;          // dataflow version, used by the v2 deep link
  countryCol: "REF_AREA" | "BORROWERS_CTY";
  /** series key with `{C}` where the ISO2 (or `+`-joined ISO2 list) goes */
  keyTemplate: string;
}

const SOURCE_KEY = "BISSTATS";
const SOURCE_NAME = "Banco de Pagos Internacionales · estadísticas de precios de vivienda y crédito";

export const BIS_FLOWS: BisFlow[] = [
  {
    flow: "WS_SPP",
    version: "1.0",
    countryCol: "REF_AREA",
    keyTemplate: "Q.{C}.R.628",
    spec: {
      id: "bis_rppi_real",
      label_es: "Precios reales de vivienda residencial (índice 2010=100)",
      label_en: "Real residential property prices (index 2010=100)",
      unit: "índice 2010=100",
      good_direction: "neutral",
      pillars: ["cohesion-social-inclusion"],
      source_key: SOURCE_KEY,
      source_name: SOURCE_NAME,
      citation_prefix: "bis-spp",
    },
  },
  {
    flow: "WS_TC",
    version: "2.0",
    countryCol: "BORROWERS_CTY",
    keyTemplate: "Q.{C}.P.A.M.770.A",
    spec: {
      id: "bis_credit_private_gdp",
      label_es: "Crédito total al sector privado no financiero (% del PIB)",
      label_en: "Total credit to the private non-financial sector (% of GDP)",
      unit: "% del PIB",
      good_direction: "neutral",
      pillars: ["trabajo-economia"],
      source_key: SOURCE_KEY,
      source_name: SOURCE_NAME,
      citation_prefix: "bis-tc",
    },
  },
  {
    flow: "WS_TC",
    version: "2.0",
    countryCol: "BORROWERS_CTY",
    keyTemplate: "Q.{C}.H.A.M.770.A",
    spec: {
      id: "bis_credit_households_gdp",
      label_es: "Crédito a hogares (% del PIB)",
      label_en: "Credit to households (% of GDP)",
      unit: "% del PIB",
      good_direction: "neutral",
      pillars: ["trabajo-economia"],
      source_key: SOURCE_KEY,
      source_name: SOURCE_NAME,
      citation_prefix: "bis-tchh",
    },
  },
  {
    flow: "WS_CREDIT_GAP",
    version: "1.0",
    countryCol: "BORROWERS_CTY",
    keyTemplate: "Q.{C}.P.A.C",
    spec: {
      id: "bis_credit_gap",
      label_es: "Brecha crédito/PIB respecto de su tendencia (pp)",
      label_en: "Credit-to-GDP gap vs long-run trend (pp)",
      unit: "pp",
      good_direction: "neutral",
      pillars: ["trabajo-economia"],
      source_key: SOURCE_KEY,
      source_name: SOURCE_NAME,
      citation_prefix: "bis-cgap",
    },
  },
];

/** Multi-country fetch URL (SDMX REST v1, one request per flow). */
export function bisFetchUrl(f: BisFlow, iso3s: readonly string[] = ISO3_COUNTRIES): string {
  const codes = iso3s.map((i) => ISO3_TO_ISO2[i]).filter(Boolean).join("+");
  return `${BIS_V1_BASE}/${f.flow}/${f.keyTemplate.replace("{C}", codes)}?format=csv&startPeriod=${START_YEAR}`;
}

/** Per-country citation deep link: the exact SDMX v2 series CSV. */
export function bisSeriesUrl(f: BisFlow, iso3: string): string {
  const iso2 = ISO3_TO_ISO2[iso3] ?? iso3;
  return `${BIS_V2_BASE}/${f.flow}/${f.version}/${f.keyTemplate.replace("{C}", iso2)}?format=csv&startPeriod=${START_YEAR}`;
}

/** "2026-Q1" → {year: 2026, q: 1}; anything else → null. */
export function parseQuarter(p: string | undefined): { year: number; q: number } | null {
  const m = /^(\d{4})-Q([1-4])$/.exec((p ?? "").trim());
  return m ? { year: Number(m[1]), q: Number(m[2]) } : null;
}

/**
 * SDMX-CSV rows → annual series per Futuros ISO3, keeping the LAST quarter
 * observed in each year. Drops: empty/non-numeric OBS_VALUE, non-quarterly
 * periods, country codes outside the 25 Futuros geos (US, aggregates like
 * "XM"/"5R"), and countries with fewer than `minPoints` years. Never fills.
 */
export function seriesFromBisRows(
  rows: Record<string, string>[],
  countryCol: BisFlow["countryCol"],
  minPoints = 2,
): Map<string, SeriesPoint[]> {
  const lac = new Set<string>(ISO3_COUNTRIES);
  const best = new Map<string, Map<number, { q: number; value: number }>>();
  for (const r of rows) {
    const iso3 = ISO2_TO_ISO3[(r[countryCol] ?? "").trim()];
    if (!iso3 || !lac.has(iso3)) continue;
    const per = parseQuarter(r.TIME_PERIOD);
    if (!per) continue;
    const raw = (r.OBS_VALUE ?? "").trim();
    if (raw === "" || raw.toUpperCase() === "NAN") continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    let years = best.get(iso3);
    if (!years) best.set(iso3, (years = new Map()));
    const prev = years.get(per.year);
    if (!prev || per.q > prev.q) years.set(per.year, { q: per.q, value });
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso3, years] of best) {
    const series = [...years.entries()]
      .map(([year, v]) => ({ year, value: v.value }))
      .sort((a, b) => a.year - b.year);
    if (series.length >= minPoints) out.set(iso3, series);
  }
  return out;
}

export function seriesFromBisCsv(csv: string, countryCol: BisFlow["countryCol"], minPoints = 2) {
  return seriesFromBisRows(parseCsv(csv), countryCol, minPoints);
}

export const adapterBisPropertyCredit: Adapter = {
  name: "BIS property prices and credit",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const f of BIS_FLOWS) {
      const csv = await fetchText(bisFetchUrl(f), { timeoutMs: 90_000 });
      if (!csv) {
        console.warn(`  [bis-property-credit] ${f.flow} ${f.spec.id}: fetch failed, skipped`);
        continue;
      }
      const byCountry = seriesFromBisCsv(csv, f.countryCol);
      if (byCountry.size < BIS_MIN_COUNTRIES) {
        console.warn(
          `  [bis-property-credit] ${f.spec.id}: only ${byCountry.size} countries (<${BIS_MIN_COUNTRIES}), skipped`,
        );
        continue;
      }
      out.push({ spec: { ...f.spec, source_url: (iso3) => bisSeriesUrl(f, iso3) }, byCountry });
    }
    return out;
  },
};
