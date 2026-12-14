/**
 * FRED keyless mirror · IMF International Financial Statistics via DBnomics.
 *
 * Why this exists: FRED (St. Louis Fed) needs FRED_API_KEY and its hosts
 * (fred.stlouisfed.org, api.stlouisfed.org) return HTTP/2 INTERNAL_ERROR or
 * time out from our runners (probed 2026-09-30). FRED holds almost no LATAM
 * data of its own: its LATAM series are re-hosted copies of IMF IFS, Fed H.10,
 * OECD MEI/STES, BIS and WDI. This module reads the SAME upstream series from
 * DBnomics, keyless, and cites the upstream record (never a FRED series id).
 *
 * What ships (annual, 25-geo scope, >= 8-geo floor):
 *   1. fred_mirror_fx_depreciation_pct: annual % change of the IFS official
 *      exchange rate, national currency per USD, period average
 *      (IMF/IFS A.{ISO2}.ENDA_XDC_USD_RATE; FRED equivalents are the
 *      "National Currency to US Dollar Exchange Rate: Average of Daily Rates"
 *      series). Positive = the currency lost value against the USD. Shipped as
 *      a % change, not as the raw rate, because the raw rates are in 25
 *      different currencies and ingest's LATAM cell is a plain mean: a mean of
 *      pesos, reais and guaraníes per dollar would be meaningless. Each point
 *      needs the observed rate in year t AND t-1; no year is bridged.
 *   2. fred_mirror_reserves_ex_gold_usd: total reserves excluding gold,
 *      USD millions (IMF/IFS A.{ISO2}.RAXG_USD), as reported.
 *
 * Verified live 2026-09-30:
 *   GET https://api.db.nomics.world/v22/series/IMF/IFS/A.AR+BR+...+VE.ENDA_XDC_USD_RATE?observations=1
 *   -> 25 docs; ARG 2024 = 914.69 ARS/USD, BRA 2024 = 5.389, MEX 2024 = 18.30.
 *   RAXG_USD -> BRA 2024 = 318,856.5 USD mn; MEX 2024 = 221,944.2.
 *
 * Honesty rules applied here:
 *   - Freshness floor: a country whose latest observation is older than
 *     (current year - 2) is dropped, not shipped stale. That removes CUB (last
 *     IFS value 1974) and VEN (2017) from both indicators, and JAM/PRY from
 *     reserves (last value 2023 as of the 2025-08 DBnomics snapshot).
 *   - The DBnomics IFS dataset was last re-indexed 2025-08-26, after the IMF
 *     moved IFS to its new data portal. Latest annual point is 2024. When the
 *     mirror stops advancing past 2024, check-vintage will flag it; retarget
 *     to the IMF portal then rather than re-stamping the old values.
 *   - "NA" and non-numeric values are dropped; nothing is imputed.
 *   - The Fed H.10 daily FX (FED/H10 RXI_N.B.BZ / .MX) covers only BRA and MEX
 *     (VEN discontinued) so it is below the 8-geo floor and is NOT shipped here.
 *
 * Licence: IMF data is free to reuse with attribution (IMF copyright and usage
 * terms); DBnomics republishes under upstream terms. Aggregates only; cite-only.
 *
 * Probe (no writes):
 *   bun run scripts/sources/gap/wave-e/probe-file.ts ../wave-g/fred-mirror.ts
 */
import {
  ISO2_TO_ISO3,
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  fetchJson,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
} from "../../lib";

export const DBNOMICS_API = "https://api.db.nomics.world/v22";
export const IFS_FX_CODE = "ENDA_XDC_USD_RATE";
export const IFS_RESERVES_CODE = "RAXG_USD";
/** Series window start (house convention: 2000 to present). */
export const FRED_MIRROR_START_YEAR = 2000;
/** Minimum number of Futuros geos for an indicator to ship. */
export const FRED_MIRROR_MIN_COUNTRIES = 8;

/** A single DBnomics /series doc (only the fields we read). */
export interface DbnomicsDoc {
  series_code?: string;
  period?: Array<string | number>;
  value?: Array<number | string | null>;
}

/** Latest year a country must reach to ship (mirrors check-vintage's 2-year rule). */
export function defaultMinLatestYear(now: Date = new Date()): number {
  return now.getUTCFullYear() - 2;
}

/** Futuros ISO3 from an IFS series code "A.{ISO2}.{INDICATOR}"; "" when out of scope. */
export function isoFromIfsCode(code: string): string {
  const parts = code.split(".");
  if (parts.length < 3 || parts[0] !== "A") return "";
  const iso3 = ISO2_TO_ISO3[(parts[1] ?? "").toUpperCase()] ?? "";
  return (ISO3_COUNTRIES as readonly string[]).includes(iso3) ? iso3 : "";
}

/** The mask for one IFS indicator across all 25 Futuros geos. */
export function ifsMask(indicator: string): string {
  const iso2s = (ISO3_COUNTRIES as readonly string[])
    .map((iso3) => ISO3_TO_ISO2[iso3])
    .filter(Boolean);
  return `A.${iso2s.join("+")}.${indicator}`;
}

export function ifsApiUrl(indicator: string): string {
  return `${DBNOMICS_API}/series/IMF/IFS/${encodeURIComponent(ifsMask(indicator))}?observations=1&format=json`;
}

/** Per-country citation: the literal DBnomics series page for that geo. */
export function ifsSeriesUrl(indicator: string, iso3: string): string {
  const iso2 = ISO3_TO_ISO2[iso3] ?? iso3;
  return `https://db.nomics.world/IMF/IFS/A.${iso2}.${indicator}`;
}

/**
 * docs -> ISO3 -> ascending annual series. Drops "NA"/non-finite values, years
 * before `startYear`, out-of-scope codes, and any country whose newest point is
 * older than `minLatestYear`. Never imputes.
 */
export function levelsFromIfsDocs(
  docs: DbnomicsDoc[],
  opts: { startYear?: number; minLatestYear: number },
): Map<string, SeriesPoint[]> {
  const startYear = opts.startYear ?? FRED_MIRROR_START_YEAR;
  const out = new Map<string, SeriesPoint[]>();
  for (const doc of docs) {
    const iso3 = isoFromIfsCode(String(doc.series_code ?? ""));
    if (!iso3) continue;
    const periods = doc.period ?? [];
    const values = doc.value ?? [];
    const byYear = new Map<number, number>();
    for (let i = 0; i < periods.length; i++) {
      const p = String(periods[i]);
      if (!/^\d{4}$/.test(p)) continue; // annual only
      const year = Number(p);
      if (year < startYear) continue;
      const raw = values[i];
      if (raw == null || raw === "NA" || raw === "") continue;
      const v = Number(raw);
      if (!Number.isFinite(v)) continue;
      byYear.set(year, v);
    }
    const series = [...byYear.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([year, value]) => ({ year, value }));
    if (!series.length) continue;
    if (series[series.length - 1].year < opts.minLatestYear) continue;
    out.set(iso3, series);
  }
  return out;
}

/**
 * Period-average rate (national currency per USD) -> annual % change.
 * A point exists only where BOTH year t and t-1 were observed; a rate <= 0 in
 * t-1 yields no point. Positive = depreciation against the USD.
 */
export function depreciationFromRates(rates: SeriesPoint[]): SeriesPoint[] {
  const byYear = new Map(rates.map((p) => [p.year, p.value]));
  const out: SeriesPoint[] = [];
  for (const p of rates) {
    const prev = byYear.get(p.year - 1);
    if (prev == null || !(prev > 0)) continue;
    const pct = (p.value / prev - 1) * 100;
    out.push({ year: p.year, value: Math.round(pct * 1000) / 1000 });
  }
  return out;
}

const FX_SPEC: IndicatorSpec = {
  id: "fred_mirror_fx_depreciation_pct",
  label_es: "Depreciación anual de la moneda frente al USD (tipo de cambio promedio, FMI IFS)",
  label_en: "Annual currency depreciation against the USD (period-average rate, IMF IFS)",
  unit: "% anual",
  good_direction: "neutral",
  pillars: ["trabajo-economia"],
  source_key: "IMF_IFS",
  source_name: "FMI · International Financial Statistics (espejo keyless de FRED vía DBnomics)",
  citation_prefix: "imf-ifs-fxdep",
  source_url: (iso3) => ifsSeriesUrl(IFS_FX_CODE, iso3),
};

const RESERVES_SPEC: IndicatorSpec = {
  id: "fred_mirror_reserves_ex_gold_usd",
  label_es: "Reservas internacionales totales sin oro (millones de USD, FMI IFS)",
  label_en: "Total international reserves excluding gold (USD millions, IMF IFS)",
  unit: "millones de USD",
  good_direction: "neutral",
  pillars: ["trabajo-economia"],
  source_key: "IMF_IFS",
  source_name: "FMI · International Financial Statistics (espejo keyless de FRED vía DBnomics)",
  citation_prefix: "imf-ifs-reserves",
  source_url: (iso3) => ifsSeriesUrl(IFS_RESERVES_CODE, iso3),
};

/**
 * Pure assembly from already-fetched docs (tests call this with the fixture).
 * Returns only indicators that clear the 8-geo floor.
 */
export function buildFredMirrorIndicators(
  fxDocs: DbnomicsDoc[] | null,
  reservesDocs: DbnomicsDoc[] | null,
  opts: { minLatestYear: number; minCountries?: number },
): IndicatorData[] {
  const minCountries = opts.minCountries ?? FRED_MIRROR_MIN_COUNTRIES;
  const out: IndicatorData[] = [];

  if (fxDocs?.length) {
    const levels = levelsFromIfsDocs(fxDocs, { minLatestYear: opts.minLatestYear });
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, rates] of levels) {
      const dep = depreciationFromRates(rates);
      if (dep.length < 2) continue;
      if (dep[dep.length - 1].year < opts.minLatestYear) continue;
      byCountry.set(iso3, dep);
    }
    if (byCountry.size >= minCountries) out.push({ spec: FX_SPEC, byCountry });
    else console.warn(`  [fred-mirror] FX depreciation: only ${byCountry.size} countries, skipped`);
  }

  if (reservesDocs?.length) {
    const levels = levelsFromIfsDocs(reservesDocs, { minLatestYear: opts.minLatestYear });
    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso3, s] of levels) if (s.length >= 2) byCountry.set(iso3, s);
    if (byCountry.size >= minCountries) out.push({ spec: RESERVES_SPEC, byCountry });
    else console.warn(`  [fred-mirror] reserves: only ${byCountry.size} countries, skipped`);
  }

  return out;
}

async function fetchIfsDocs(indicator: string): Promise<DbnomicsDoc[] | null> {
  const json = await fetchJson<{ series?: { docs?: DbnomicsDoc[] } }>(ifsApiUrl(indicator), {
    retries: 2,
    timeoutMs: 45_000,
  });
  const docs = json?.series?.docs;
  if (!docs?.length) {
    console.warn(`  [fred-mirror] IMF/IFS ${indicator}: no docs, skipped`);
    return null;
  }
  return docs;
}

export const adapterFredMirror: Adapter = {
  name: "FRED mirror (IMF IFS via DBnomics)",
  run: async () => {
    try {
      const [fx, reserves] = await Promise.all([
        fetchIfsDocs(IFS_FX_CODE),
        fetchIfsDocs(IFS_RESERVES_CODE),
      ]);
      return buildFredMirrorIndicators(fx, reserves, { minLatestYear: defaultMinLatestYear() });
    } catch (err) {
      console.warn(`  [fred-mirror] failed: ${(err as Error).message}`);
      return [];
    }
  },
};
