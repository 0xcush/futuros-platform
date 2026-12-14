/**
 * IUCN Red List Index (SDG 15.5.1) · keyless mirror of the gated IUCN API.
 *
 * The IUCN Red List API needs IUCN_API_TOKEN (account + ToS). The per-country
 * Red List Index, however, is republished by the UN SDG Global Database under
 * series ER_RSK_LST (custodians: IUCN + BirdLife International), keyless.
 * Live probe 2026-09-30: all 25 Futuros geos return 46 annual points,
 * 1980-2025, one record per year (dimension "Reporting Type" = G only).
 * Samples: BRA 2025 = 0.7834, COL 2025 = 0.76904, MEX 2025 = 0.72696.
 *
 * Scale: 0 (all species extinct) to 1 (all species Least Concern). Higher is
 * better → good_direction "up".
 *
 * License: UN SDG Global Database is open with attribution; the underlying
 * IUCN Red List Terms of Use forbid commercial use and require citing IUCN.
 * Futuros ships only this national aggregate (no species-level rows), and the
 * source meta is marked `non-commercial` (aggregates only).
 *
 * SKIPPED · World Bank WDI threatened-species counts (EN.MAM.THRD.NO,
 * EN.BIR.THRD.NO, EN.FSH.THRD.NO, EN.HPT.THRD.NO): latest year is 2022 for
 * every geo as of 2026-09-30, which is stale under check-vintage (< 2024).
 * Do not ship them until WDI publishes a 2024+ edition.
 *
 * SKIPPED · GBIF-republished IUCN checklist: species-level, not a country
 * aggregate; out of scope for country_series.
 *
 * source_url: the exact SDG API GET for the country (seriesCode + M49), which
 * is strictly more specific than the url_root (SDG indicator 15.5.1 metadata).
 */
import {
  ISO3_COUNTRIES, ISO3_TO_M49, M49_TO_ISO3,
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchJson, mapLimit, toSeries,
} from "../../lib";

export const RLI_SERIES_CODE = "ER_RSK_LST";
/** Series window convention: 2000 to present. */
export const RLI_FIRST_YEAR = 2000;
const MIN_COUNTRIES = 8;

export const RLI_SPEC: Omit<IndicatorSpec, "source_url"> = {
  id: "iucn_red_list_index",
  label_es: "Índice de la Lista Roja (riesgo de extinción de especies)",
  label_en: "Red List Index (species extinction risk)",
  unit: "índice 0-1",
  good_direction: "up",
  pillars: ["medio-ambiente-clima"],
  source_key: "IUCNRLI",
  source_name: "UICN y BirdLife vía ONU · Índice de la Lista Roja (ODS 15.5.1)",
  citation_prefix: "iucn-rli",
};

/** Exact, per-country SDG API record (the specific upstream GET). */
export function rliUrl(iso3: string): string {
  const m49 = ISO3_TO_M49[iso3];
  const base =
    `https://unstats.un.org/SDGAPI/v1/sdg/Series/Data?seriesCode=${RLI_SERIES_CODE}`;
  return m49 ? `${base}&areaCode=${m49}&pageSize=4000` : base;
}

export interface RliRow {
  series?: string;
  geoAreaCode?: string | number;
  timePeriodStart?: number | string;
  value?: string | number | null;
  dimensions?: Record<string, unknown>;
}

/**
 * Parser guard: the SDG API payload must be `{ data: RliRow[] }` with every
 * row carrying series ER_RSK_LST. Anything else means the upstream contract
 * moved; throw so the caller logs it loudly instead of emitting garbage.
 */
export function assertRliShape(json: unknown): RliRow[] {
  if (!json || typeof json !== "object" || !Array.isArray((json as any).data)) {
    throw new Error("[iucn-rli] SDG API payload has no data[] array · contract changed");
  }
  const rows = (json as { data: RliRow[] }).data;
  for (const r of rows) {
    if (r.series !== RLI_SERIES_CODE) {
      throw new Error(`[iucn-rli] unexpected series ${String(r.series)} in ER_RSK_LST payload`);
    }
    if (r.timePeriodStart == null || r.geoAreaCode == null || !("value" in r)) {
      throw new Error("[iucn-rli] row missing geoAreaCode/timePeriodStart/value · contract changed");
    }
  }
  return rows;
}

/**
 * Pure rows → series for ONE country. Drops nulls, rows of other geos, years
 * before RLI_FIRST_YEAR, out-of-range values (index must be in [0,1]), and
 * any year with conflicting duplicate records (ambiguous, never averaged).
 */
export function rliSeriesFromRows(rows: RliRow[], iso3: string): SeriesPoint[] {
  const byYear = new Map<number, number[]>();
  for (const r of rows) {
    if (M49_TO_ISO3[String(r.geoAreaCode)] !== iso3) continue;
    const year = Math.trunc(Number(r.timePeriodStart));
    if (!Number.isFinite(year) || year < RLI_FIRST_YEAR) continue;
    if (r.value == null || r.value === "") continue;
    const v = Number(r.value);
    if (!Number.isFinite(v) || v < 0 || v > 1) continue;
    byYear.set(year, [...(byYear.get(year) ?? []), v]);
  }
  const pts: SeriesPoint[] = [];
  for (const [year, vals] of byYear) {
    if (new Set(vals).size !== 1) continue; // conflicting duplicates: skip year
    pts.push({ year, value: vals[0] });
  }
  return toSeries(pts);
}

/** Collapse per-country results, enforcing minPoints (no imputation). */
export function rliByCountry(
  perCountry: Array<[string, RliRow[]]>,
  minPoints = 2,
): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso3, rows] of perCountry) {
    if (!(ISO3_COUNTRIES as readonly string[]).includes(iso3)) continue;
    const s = rliSeriesFromRows(rows, iso3);
    if (s.length >= minPoints) out.set(iso3, s);
  }
  return out;
}

export const adapterIucnRedListIndex: Adapter = {
  name: "IUCN Red List Index (UN SDG 15.5.1)",
  run: async () => {
    const perCountry: Array<[string, RliRow[]]> = [];
    let contractError: string | null = null;
    await mapLimit([...ISO3_COUNTRIES], 4, async (iso3) => {
      const json = await fetchJson<unknown>(rliUrl(iso3), { timeoutMs: 45_000 });
      if (json == null) {
        console.warn(`  [iucn-rli] ${iso3}: fetch failed · skipped`);
        return;
      }
      try {
        perCountry.push([iso3, assertRliShape(json)]);
      } catch (e) {
        contractError = (e as Error).message;
        console.error(`  ${contractError} (${iso3})`);
      }
    });
    if (contractError) return [];
    const byCountry = rliByCountry(perCountry);
    if (byCountry.size < MIN_COUNTRIES) {
      console.warn(`  [iucn-rli] only ${byCountry.size} countries · skipped`);
      return [];
    }
    const data: IndicatorData = {
      spec: { ...RLI_SPEC, source_url: rliUrl },
      byCountry,
    };
    return [data];
  },
};
