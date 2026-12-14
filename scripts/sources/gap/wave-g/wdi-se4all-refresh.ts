/**
 * WDI refresh for Tracking SDG7 / ESMAP energy-access series.
 *
 * Replaces the stale Data360 SE4ALL 2022 vintage for rural electricity and
 * clean cooking with live World Bank API v2 WDI codes (verified 2026-09-11:
 * EG.ELC.ACCS.RU.ZS / EG.ELC.ACCS.UR.ZS through 2024; EG.CFT.ACCS.ZS through
 * 2023; all 25 Futuros geos with multi-year series).
 *
 * Indicator ids are KEPT so downstream consumers do not break:
 *   se4all_electricity_access_rural  ← EG.ELC.ACCS.RU.ZS
 *   se4all_clean_cooking_access      ← EG.CFT.ACCS.ZS
 * New optional urban cut:
 *   wdi_electricity_access_urban     ← EG.ELC.ACCS.UR.ZS
 *
 * Energy intensity (EG.EGY.PRIM.PP.KD) is NOT shipped: as of 2026-09-11 the
 * series is still frozen at max year 2022 for every LAC geo (honest
 * source_not_updated). Re-check on the next refresh; do not invent later years.
 *
 * source_key: WB (already registered). Citation prefixes are `wdi-*` so they
 * do not collide with the Data360 `se4all-*` → WB_SE4ALL rules.
 *
 * source_url: https://data.worldbank.org/indicator/${CODE}?locations=${ISO2}
 * (strictly more specific than WB url_root `…/indicator`).
 */
import {
  ISO3_COUNTRIES, ISO3_TO_ISO2,
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

const WB_API = "https://api.worldbank.org/v2";
const WB_START = 2000;
const WB_END = 2025;

interface WbPick {
  code: string;
  /** Minimum observations per country before emitting the series. */
  minPoints: number;
  spec: Omit<IndicatorSpec, "source_url">;
}

const PICKS: WbPick[] = [
  {
    code: "EG.ELC.ACCS.RU.ZS",
    minPoints: 2,
    spec: {
      id: "se4all_electricity_access_rural",
      label_es: "Acceso rural a la electricidad",
      label_en: "Access to electricity, rural (% of rural population)",
      unit: "% población rural",
      good_direction: "up",
      pillars: ["infraestructura", "cohesion-social-inclusion"],
      source_key: "WB",
      source_name: "Banco Mundial · WDI / Tracking SDG7 (ESMAP)",
      citation_prefix: "wdi-elecrur",
    },
  },
  {
    code: "EG.CFT.ACCS.ZS",
    minPoints: 2,
    spec: {
      id: "se4all_clean_cooking_access",
      label_es: "Acceso a combustibles y tecnologías limpias para cocinar",
      label_en: "Access to clean fuels and technologies for cooking (% of population)",
      unit: "% población",
      good_direction: "up",
      pillars: ["salud", "medio-ambiente-clima"],
      source_key: "WB",
      source_name: "Banco Mundial · WDI / Tracking SDG7 (ESMAP)",
      citation_prefix: "wdi-cleancook",
    },
  },
  {
    code: "EG.ELC.ACCS.UR.ZS",
    minPoints: 2,
    spec: {
      id: "wdi_electricity_access_urban",
      label_es: "Acceso urbano a la electricidad",
      label_en: "Access to electricity, urban (% of urban population)",
      unit: "% población urbana",
      good_direction: "up",
      pillars: ["infraestructura", "cohesion-social-inclusion"],
      source_key: "WB",
      source_name: "Banco Mundial · WDI / Tracking SDG7 (ESMAP)",
      citation_prefix: "wdi-elecurb",
    },
  },
  // SKIPPED — EG.EGY.PRIM.PP.KD (energy intensity): source_not_updated.
  // Live probe 2026-09-11: every Futuros geo still tops out at 2021 or 2022.
  // Do not ship a "refresh" that is still the frozen Data360 vintage.
];

interface WbRow {
  countryiso3code?: string;
  date?: string;
  value?: number | null;
}

export function wdiIndicatorUrl(code: string, iso3: string): string {
  const iso2 = ISO3_TO_ISO2[iso3];
  return iso2
    ? `https://data.worldbank.org/indicator/${code}?locations=${iso2}`
    : `https://data.worldbank.org/indicator/${code}`;
}

/** Pure collapse of API rows → by-country series (for contract tests). */
export function seriesFromWbRows(
  rows: WbRow[],
  minPoints = 2,
): Map<string, SeriesPoint[]> {
  const byIso = new Map<string, Array<{ year: number; value: number }>>();
  for (const r of rows) {
    const iso = String(r.countryiso3code ?? "").trim().toUpperCase();
    if (!(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
    const year = parseInt(String(r.date), 10);
    const value = r.value;
    if (!Number.isFinite(year) || value == null || !Number.isFinite(value)) continue;
    const arr = byIso.get(iso) ?? [];
    arr.push({ year, value: Number(value) });
    byIso.set(iso, arr);
  }
  const byCountry = new Map<string, SeriesPoint[]>();
  for (const [iso, pts] of byIso) {
    const series = toSeries(pts);
    if (series.length >= minPoints) byCountry.set(iso, series);
  }
  return byCountry;
}

export const adapterWdiSe4allRefresh: Adapter = {
  name: "WDI SE4ALL refresh (Tracking SDG7)",
  run: async () => {
    const out: IndicatorData[] = [];
    const isoList = [...ISO3_COUNTRIES].join(";");
    for (const pick of PICKS) {
      const url =
        `${WB_API}/country/${isoList}/indicator/${pick.code}` +
        `?format=json&per_page=2000&date=${WB_START}:${WB_END}`;
      const json = await fetchJson<[unknown, WbRow[] | null]>(url);
      const rows = Array.isArray(json) ? (json[1] ?? []) : null;
      if (!rows || !rows.length) {
        console.warn(`  [wdi-se4all] ${pick.code}: no rows — honest empty`);
        continue;
      }
      const byCountry = seriesFromWbRows(rows, pick.minPoints);
      if (byCountry.size < 8) {
        console.warn(
          `  [wdi-se4all] ${pick.code}: only ${byCountry.size} countries — skipped`,
        );
        continue;
      }
      out.push({
        spec: {
          ...pick.spec,
          source_url: (iso3: string) => wdiIndicatorUrl(pick.code, iso3),
        },
        byCountry,
      });
    }
    return out;
  },
};
