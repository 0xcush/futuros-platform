/**
 * WDPA protected-area coverage · keyless mirror of the gated Protected Planet API.
 *
 * The Protected Planet API (PROTECTED_PLANET_TOKEN) is an email-approved,
 * non-commercial key. The country aggregates it would give us are published
 * keyless and CC BY 4.0 by the World Bank WDI, computed from the same
 * UNEP-WCMC / IUCN World Database on Protected Areas (WDPA):
 *
 *   wdpa_terrestrial_protected_pct  ← ER.LND.PTLD.ZS (% of total land area)
 *   wdpa_marine_protected_pct       ← ER.MRN.PTMR.ZS (% of territorial waters)
 *
 * Live probe 2026-09-30 (WB lastupdated 2026-07-13): terrestrial 25/25 geos,
 * marine 23/25 (BOL and PRY are landlocked, rows are null upstream and are
 * dropped, never imputed as 0). Series 2013-2025, latest vintage 2025.
 *
 * NOT shipped: site-level WDPA rows from the Protected Planet CloudFront bulk
 * files. The WDPCA terms forbid redistributing raw rows (no downloads, no API
 * re-serving), so they must never reach parameter-cache, public/api/v1 or MCP.
 *
 * Parser guard: every row must carry `indicator.id === <code>`; a reshaped
 * payload raises WdpaShapeError, which run() logs loudly and skips.
 *
 * source_url: https://data.worldbank.org/indicator/${CODE}?locations=${ISO2}
 * (the exact per-country record, strictly more specific than url_root).
 */
import {
  ISO3_COUNTRIES, ISO3_TO_ISO2,
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, toSeries,
} from "../../lib";

const WB_API = "https://api.worldbank.org/v2";
const WB_START = 2000;
const WB_END = 2025;
const COVERAGE_FLOOR = 8;

export const WDPA_SOURCE_NAME = "UNEP-WCMC / IUCN · Protected Planet (WDPA), vía Banco Mundial WDI";

interface WdpaPick {
  code: string;
  spec: Omit<IndicatorSpec, "source_url">;
}

export const WDPA_PICKS: WdpaPick[] = [
  {
    code: "ER.LND.PTLD.ZS",
    spec: {
      id: "wdpa_terrestrial_protected_pct",
      label_es: "Áreas protegidas terrestres",
      label_en: "Terrestrial protected areas (% of total land area)",
      unit: "% superficie terrestre",
      good_direction: "up",
      pillars: ["medio-ambiente-clima"],
      source_key: "WDPA",
      source_name: WDPA_SOURCE_NAME,
      citation_prefix: "wdpa-terr",
    },
  },
  {
    code: "ER.MRN.PTMR.ZS",
    spec: {
      id: "wdpa_marine_protected_pct",
      label_es: "Áreas marinas protegidas",
      label_en: "Marine protected areas (% of territorial waters)",
      unit: "% aguas territoriales",
      good_direction: "up",
      pillars: ["medio-ambiente-clima"],
      source_key: "WDPA",
      source_name: WDPA_SOURCE_NAME,
      citation_prefix: "wdpa-marine",
    },
  },
];

export interface WdpaWbRow {
  indicator?: { id?: string };
  countryiso3code?: string;
  date?: string;
  value?: number | null;
}

export class WdpaShapeError extends Error {}

export function wdpaIndicatorUrl(code: string, iso3: string): string {
  const iso2 = ISO3_TO_ISO2[iso3];
  return iso2
    ? `https://data.worldbank.org/indicator/${code}?locations=${iso2}`
    : `https://data.worldbank.org/indicator/${code}`;
}

export function wdpaApiUrl(code: string): string {
  return (
    `${WB_API}/country/${[...ISO3_COUNTRIES].join(";")}/indicator/${code}` +
    `?format=json&per_page=2000&date=${WB_START}:${WB_END}`
  );
}

/**
 * Validate the WB v2 envelope `[meta, rows[]]` and that every row belongs to
 * the requested indicator. Throws WdpaShapeError on drift (fail loudly).
 */
export function wdpaRowsFromPayload(payload: unknown, code: string): WdpaWbRow[] {
  if (!Array.isArray(payload) || payload.length < 2) {
    throw new WdpaShapeError(`${code}: payload is not a [meta, rows] pair`);
  }
  const rows = payload[1];
  if (!Array.isArray(rows)) {
    throw new WdpaShapeError(`${code}: rows element is not an array`);
  }
  for (const r of rows as WdpaWbRow[]) {
    if (!r || typeof r !== "object" || r.indicator?.id !== code || typeof r.countryiso3code !== "string" || typeof r.date !== "string") {
      throw new WdpaShapeError(`${code}: row shape drift ${JSON.stringify(r).slice(0, 160)}`);
    }
  }
  return rows as WdpaWbRow[];
}

/** Pure collapse of API rows → by-country series; nulls and non-LAC codes dropped. */
export function wdpaSeriesFromRows(rows: WdpaWbRow[], minPoints = 2): Map<string, SeriesPoint[]> {
  const byIso = new Map<string, Array<{ year: number; value: number }>>();
  for (const r of rows) {
    const iso = String(r.countryiso3code ?? "").trim().toUpperCase();
    if (!(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
    const year = parseInt(String(r.date), 10);
    const value = r.value;
    if (!Number.isFinite(year) || value == null || !Number.isFinite(value)) continue;
    if (value < 0 || value > 100) continue; // a share outside [0,100] is corrupt, not data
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

export const adapterWdpaProtectedArea: Adapter = {
  name: "WDPA protected areas (UNEP-WCMC via WDI)",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const pick of WDPA_PICKS) {
      const json = await fetchJson<unknown>(wdpaApiUrl(pick.code), { retries: 2, timeoutMs: 30_000 });
      if (json == null) {
        console.warn(`  [wdpa] ${pick.code}: fetch failed · honest empty`);
        continue;
      }
      let rows: WdpaWbRow[];
      try {
        rows = wdpaRowsFromPayload(json, pick.code);
      } catch (e) {
        console.error(`  [wdpa] PARSER GUARD ${(e as Error).message} · indicator skipped`);
        continue;
      }
      const byCountry = wdpaSeriesFromRows(rows);
      if (byCountry.size < COVERAGE_FLOOR) {
        console.warn(`  [wdpa] ${pick.code}: only ${byCountry.size} countries · skipped`);
        continue;
      }
      out.push({
        spec: { ...pick.spec, source_url: (iso3: string) => wdpaIndicatorUrl(pick.code, iso3) },
        byCountry,
      });
    }
    return out;
  },
};
