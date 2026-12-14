/**
 * Lethal violence, disaggregated — Igarapé Institute Homicide Monitor.
 *
 * Futuros already carries the *headline* homicide rate several times over
 * (`unsdg_homicide` from the SDG database, `cepal_homicidios`, PAHO's homicide
 * mortality, a dozen national police series) and even the firearm homicide
 * *rate* per 100,000 from UNODC CTS (`unodc_homicide_firearm_rate`). What no
 * wired source carries is the **composition** of that violence: who is killed
 * and with what. The Homicide Monitor is the LatAm-native compilation that has
 * it — Igarapé collects the numbers directly from national police forces,
 * judicial-medicine institutes and statistics offices (never from UNODC, for
 * any of our 25 — see the `source_1` audit below), which is also why it runs a
 * year or two ahead of the multilateral series: 2024 is already complete for 13
 * of our geos while UNODC/SDG typically stop at 2022–23.
 *
 * So this adapter deliberately ingests **only the disaggregations**:
 *   - the female share of homicide victims (sex cut),
 *   - the firearm share and the sharp-weapon share of homicides (means cut),
 *   - the share of victims aged 15–29 (age cut).
 * The headline `homicide_rate` / `homicide_number` on layer `HM_Dados` are NOT
 * ingested: they are the same fact the corpus already holds three times.
 *
 * Access (keyless, verified live 2026-08-18):
 *   https://geo.igarape.org.br/server/rest/services/Hosted/HM_Dados_Sex/FeatureServer/0
 *   https://geo.igarape.org.br/server/rest/services/Hosted/HM_Dados_Weapons/FeatureServer/0
 *   https://geo.igarape.org.br/server/rest/services/Hosted/HM_Dados_Age/FeatureServer/0
 * These are ArcGIS Enterprise 11.5 *tables* (no geometry) behind the Experience
 * Builder app that homicide.igarape.org.br iframes. They were found by reading
 * that app's config (arcgis.com/sharing/rest/content/items/79c2f48…/data?f=json)
 * — there is no documented API and no bulk CSV.
 *
 * Shape gotchas, every one measured on the live service:
 *   - `id_country` is **ISO-3166 alpha-2**, not the alpha-3 that layer 0's
 *     `iso_3digit` carries. Different layers of the same service, different
 *     country keys. Matching is by ISO2 only; no name matching anywhere.
 *   - `proportion` is a FRACTION in 0–1 (0.0821, not 8.21). Per country-year the
 *     categories sum to 1.000 (median over our geos; 3 of 400 country-years are
 *     off by >5% and are still kept, since the individual share is what is
 *     published). We multiply by 100 and reject anything outside [0, 1].
 *   - `HM_Dados_Sex.year`, `.homicides` and `.flag` are typed
 *     `esriFieldTypeDouble` while the identical fields on the Weapons and Age
 *     tables are `esriFieldTypeInteger` — read them as numbers, never assume int.
 *   - `flag = 1` marks a UNODC-estimated row rather than a national one. In the
 *     whole service that flag is set **only on the `XX` world aggregate** (12
 *     rows), never on a Futuros country; the filter is kept anyway because the
 *     publisher can extend it.
 *   - `id_country = 'XX'` is the world aggregate and `'PR'` (Puerto Rico) is the
 *     one country with a duplicated (country, year, type) key. Neither is ours.
 *   - Age bands are NOT harmonized: `age_group` takes 121 distinct values across
 *     the table ('16-31', '49-60+', '39-58'…). Many countries do report the
 *     standard UNODC quintet 0-14 / 15-29 / 30-44 / 45-64 / 65+, so the youth
 *     indicator is emitted **only** for country-years where all five of those
 *     bands are present and sum (with 'Unknown') to 1 ± 0.06. Everything else is
 *     dropped rather than mapped onto a band it does not mean: BOL, JAM, NIC,
 *     PRY, SUR and URY publish only idiosyncratic bands and get no youth series
 *     at all, and MEX only ever splits 0-17 / 18+.
 *   - Coverage is per country, never a global latest year: HTI has 3 sex-cut
 *     years, SUR 3, and VEN exactly ONE (2024, Observatorio Venezolano de la
 *     Violencia) — VEN therefore falls below the two-observation floor on every
 *     indicator here and is dropped by the emitter, not silently by ingest.
 *   - `homicides` is null on some rows where `proportion` is present (UNODC-
 *     sourced world rows). We only ever read `proportion`.
 *
 * Paging: the service advertises `maxRecordCount` 5,000,000, and each of the
 * three tables is 2.6k–3.7k rows, so one request would do. We page at 2,000 with
 * `resultOffset` anyway and stop on `exceededTransferLimit=false`, because the
 * hosted layer's cap is a server setting that can change under us.
 *
 * Citations: each country's indicator deep-links to the exact FeatureServer
 * query that returns that country's rows for that cut — the record itself, not a
 * dashboard. Verified 200 with country-specific bytes (CO and JM responses
 * differ). The Experience Builder app has no per-country URL state, so there is
 * no HTML alternative.
 *
 * Licence: Igarapé publishes the Homicide Monitor openly but states **no**
 * machine-readable licence — the self-hosted ArcGIS item exposes no
 * `licenseInfo`, `copyrightText` is empty, and neither homicide.igarape.org.br
 * nor the institute's project page carries a Creative Commons mark. Recorded as
 * `cite-only`, the honest posture, with the per-row `source_1` national body
 * named in the methodology text so attribution flows to both.
 */
import {
  ISO3_COUNTRIES, ISO3_TO_ISO2, type Adapter, type IndicatorData,
  type IndicatorSpec, type SeriesPoint, fetchJson, toSeries,
} from "../../lib";

const BASE = "https://geo.igarape.org.br/server/rest/services/Hosted";

/** Only ISO2s we cover; `XX` (world) and everything else is discarded on sight. */
const ISO2_TO_ISO3_HM: Record<string, string> = Object.fromEntries(
  ISO3_COUNTRIES.map((iso3) => [ISO3_TO_ISO2[iso3], iso3]),
);

/** Row shape shared by the three cut tables (fields we actually read). */
interface CutRow {
  id_country: string | null;
  year: number | null;
  proportion: number | null;
  flag: number | null;
  /** The category column — named `sex`, `type` or `age_group` per table. */
  [k: string]: unknown;
}

interface EsriPage {
  features?: Array<{ attributes: CutRow }>;
  exceededTransferLimit?: boolean;
  error?: unknown;
}

const PAGE = 2000;
/** 3.7k rows is the biggest table; 12 pages is a wide safety margin. */
const MAX_PAGES = 12;

/**
 * Fetch one FeatureServer table in full, paging with `resultOffset`.
 * Returns null (never throws) if the very first page fails — the caller warns
 * and drops that cut rather than emitting a partial series.
 */
async function fetchTable(layer: string, outFields: string[]): Promise<CutRow[] | null> {
  const rows: CutRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const url =
      `${BASE}/${layer}/FeatureServer/0/query?where=1%3D1` +
      `&outFields=${encodeURIComponent(outFields.join(","))}` +
      `&returnGeometry=false&resultRecordCount=${PAGE}&resultOffset=${page * PAGE}` +
      `&orderByFields=objectid&f=json`;
    const j = await fetchJson<EsriPage>(url, { timeoutMs: 45_000 });
    if (!j || j.error || !Array.isArray(j.features)) {
      if (page === 0) {
        console.warn(`  [igarape] ${layer}: query failed, dropping this cut`);
        return null;
      }
      console.warn(`  [igarape] ${layer}: page ${page} failed, using ${rows.length} rows`);
      break;
    }
    rows.push(...j.features.map((f) => f.attributes));
    if (!j.exceededTransferLimit || j.features.length < PAGE) break;
  }
  return rows;
}

/** ArcGIS `where` clauses are single-quoted SQL; our literals are ASCII enums. */
function q(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

function cutUrl(layer: string, extra: string, fields: string): (iso3: string) => string {
  return (iso3: string) => {
    const iso2 = ISO3_TO_ISO2[iso3] ?? iso3;
    const where = `id_country=${q(iso2)} AND ${extra}`;
    return (
      `${BASE}/${layer}/FeatureServer/0/query` +
      `?where=${encodeURIComponent(where)}` +
      `&outFields=${encodeURIComponent(fields)}` +
      `&returnGeometry=false&orderByFields=year&f=json`
    );
  };
}

/** proportion (0–1 fraction) → percentage, or null if out of range / missing. */
function pct(raw: unknown): number | null {
  const v = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(v) || v < 0 || v > 1) return null;
  return Math.round(v * 1000) / 10;
}

/** Emit only countries with ≥2 observations; warn if the indicator is too thin. */
function pack(
  spec: IndicatorSpec,
  points: Map<string, Array<{ year: number; value: number | null }>>,
): IndicatorData | null {
  const byCountry = new Map<string, SeriesPoint[]>();
  for (const [iso3, pts] of points) {
    const series = toSeries(pts);
    if (series.length >= 2) byCountry.set(iso3, series);
  }
  if (byCountry.size < 8) {
    console.warn(
      `  [igarape] ${spec.id}: only ${byCountry.size} geos with ≥2 observations — dropped`,
    );
    return null;
  }
  return { spec, byCountry };
}

const SEX_FIELDS = "country_name,year,sex,homicides,proportion,source_1,hyperlink";
const WEAPON_FIELDS = "country_name,year,type,homicides,proportion,source_1,hyperlink";
const AGE_FIELDS = "country_name,year,age_group,homicides,proportion,source_1,hyperlink";

/** The five UNODC-standard bands. A country-year needs all of them or it is cut. */
const STD_BANDS = ["0-14", "15-29", "30-44", "45-64", "65+"] as const;

/**
 * A single-category share taken straight from one cut table.
 * `column` is the table's category column; `category` the value to keep.
 */
interface SharePick {
  layer: string;
  column: string;
  category: string;
  fields: string;
  spec: Omit<IndicatorSpec, "source_url">;
}

const SHARE_PICKS: SharePick[] = [
  {
    layer: "HM_Dados_Sex", column: "sex", category: "Female", fields: SEX_FIELDS,
    spec: {
      id: "igarape_homicide_female_share",
      label_es: "Mujeres entre las víctimas de homicidio (% del total de víctimas)",
      label_en: "Female share of homicide victims (% of all victims)",
      unit: "% de las víctimas",
      // Neither direction is unambiguously good: a rising female share usually
      // reflects a falling male-driven total rather than more femicide, so the
      // composite must not reward or punish it.
      good_direction: "neutral",
      pillars: ["seguridad", "cohesion-social-inclusion"],
      source_key: "IGARAPE_HM", source_name: "Igarapé · Monitor de Homicidios",
      citation_prefix: "igarape-hm-female-share",
    },
  },
  {
    layer: "HM_Dados_Weapons", column: "type", category: "Firearm", fields: WEAPON_FIELDS,
    spec: {
      id: "igarape_homicide_firearm_share",
      label_es: "Homicidios cometidos con arma de fuego (% del total de homicidios)",
      label_en: "Firearm homicides (% of all homicides)",
      unit: "% de los homicidios", good_direction: "down",
      pillars: ["seguridad", "justicia-estado-derecho"],
      source_key: "IGARAPE_HM", source_name: "Igarapé · Monitor de Homicidios",
      citation_prefix: "igarape-hm-firearm-share",
    },
  },
  {
    layer: "HM_Dados_Weapons", column: "type", category: "Sharp", fields: WEAPON_FIELDS,
    spec: {
      id: "igarape_homicide_sharp_share",
      label_es: "Homicidios cometidos con arma blanca (% del total de homicidios)",
      label_en: "Sharp-weapon homicides (% of all homicides)",
      // The complement that gives the firearm share its meaning: a country can
      // cut lethal violence and still see this rise. Not a quality signal.
      unit: "% de los homicidios", good_direction: "neutral",
      pillars: ["seguridad"],
      source_key: "IGARAPE_HM", source_name: "Igarapé · Monitor de Homicidios",
      citation_prefix: "igarape-hm-sharp-share",
    },
  },
];

const YOUTH_SPEC: Omit<IndicatorSpec, "source_url"> = {
  id: "igarape_homicide_youth_share",
  label_es: "Víctimas de homicidio de 15 a 29 años (% del total de víctimas)",
  label_en: "Homicide victims aged 15–29 (% of all victims)",
  unit: "% de las víctimas", good_direction: "down",
  pillars: ["seguridad", "cohesion-social-inclusion"],
  source_key: "IGARAPE_HM", source_name: "Igarapé · Monitor de Homicidios",
  citation_prefix: "igarape-hm-youth-share",
};

export const adapterIgarapeHomicide: Adapter = {
  name: "Igarapé Homicide Monitor (cuts)",
  run: async () => {
    const out: IndicatorData[] = [];

    // ── The two single-category tables (sex, weapons) ────────────────────────
    const tables = new Map<string, CutRow[] | null>();
    for (const layer of ["HM_Dados_Sex", "HM_Dados_Weapons"]) {
      const fields = layer === "HM_Dados_Sex" ? SEX_FIELDS : WEAPON_FIELDS;
      tables.set(layer, await fetchTable(layer, fields.split(",").concat("id_country", "flag")));
    }

    for (const pick of SHARE_PICKS) {
      const rows = tables.get(pick.layer);
      if (!rows) continue;
      const points = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const r of rows) {
        const iso3 = ISO2_TO_ISO3_HM[String(r.id_country ?? "")];
        if (!iso3) continue;                       // world aggregate + 180 other countries
        if (Number(r.flag) === 1) continue;        // UNODC-estimated row, not national
        if (String(r[pick.column] ?? "").trim() !== pick.category) continue;
        const year = Number(r.year);
        const value = pct(r.proportion);
        if (!Number.isFinite(year) || value == null) continue;
        // A female share above 50% is the male complement stored under the
        // female label. Drop it rather than invent 100 − x.
        if (pick.spec.id === "igarape_homicide_female_share" && value > 50) continue;
        if (!points.has(iso3)) points.set(iso3, []);
        points.get(iso3)!.push({ year, value });
      }
      const spec: IndicatorSpec = {
        ...pick.spec,
        source_url: cutUrl(pick.layer, `${pick.column}=${q(pick.category)}`, pick.fields),
      };
      const packed = pack(spec, points);
      if (packed) out.push(packed);
    }

    // ── The age table, harmonized to the UNODC quintet or not at all ─────────
    const ageRows = await fetchTable(
      "HM_Dados_Age", AGE_FIELDS.split(",").concat("id_country", "flag"),
    );
    if (ageRows) {
      // (iso3, year) → band → share. Built first so the completeness test can
      // look at the whole country-year before trusting its 15-29 cell.
      const grid = new Map<string, Map<string, number>>();
      for (const r of ageRows) {
        const iso3 = ISO2_TO_ISO3_HM[String(r.id_country ?? "")];
        if (!iso3 || Number(r.flag) === 1) continue;
        const year = Number(r.year);
        const value = pct(r.proportion);
        if (!Number.isFinite(year) || value == null) continue;
        const key = `${iso3}|${year}`;
        if (!grid.has(key)) grid.set(key, new Map());
        // Trailing spaces exist in the published band labels ('11-20 ', '25-29 ').
        grid.get(key)!.set(String(r.age_group ?? "").trim(), value);
      }
      const points = new Map<string, Array<{ year: number; value: number | null }>>();
      for (const [key, bands] of grid) {
        if (!STD_BANDS.every((b) => bands.has(b))) continue;
        const total =
          STD_BANDS.reduce((a, b) => a + bands.get(b)!, 0) + (bands.get("Unknown") ?? 0);
        if (Math.abs(total - 100) > 6) continue;   // a partial or overlapping split
        const [iso3, yearStr] = key.split("|");
        if (!points.has(iso3)) points.set(iso3, []);
        points.get(iso3)!.push({ year: Number(yearStr), value: bands.get("15-29")! });
      }
      const packed = pack(
        {
          ...YOUTH_SPEC,
          source_url: cutUrl("HM_Dados_Age", "age_group='15-29'", AGE_FIELDS),
        },
        points,
      );
      if (packed) out.push(packed);
    }

    return out;
  },
};
