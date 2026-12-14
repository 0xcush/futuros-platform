/**
 * PSMSL · Permanent Service for Mean Sea Level (NOC / IOC GLOSS).
 * Revised Local Reference (RLR) annual mean sea level at one pinned reference
 * tide gauge per country.
 *
 * Keyless, open with attribution (cite Holgate et al. 2013, J. Coastal Res.
 * doi:10.2112/JCOASTRES-D-12-00175.1, and "PSMSL, <year>"). Verified 2026-09-30.
 *
 * Contract (measured 2026-09-30):
 *   GET https://psmsl.org/data/obtaining/rlr.annual.data/<id>.rlrdata
 *   → "year; mm; missing-days flag (Y/N); attention flag (000 = none)".
 *   -99999 = missing year. RLR mm are relative to an arbitrary per-station datum
 *   (~7000 mm), so absolute levels are NOT comparable across stations.
 *
 * What Futuros derives (never imputes):
 *   1. psmsl_rlr_msl_anomaly · annual RLR MSL minus the station's own 2015-2024
 *      mean (mm). Removing the station datum makes gauges comparable and the
 *      LATAM mean meaningful. Requires >= 7 valid baseline years; series is
 *      emitted from 2000 on, missing years stay missing.
 *   2. psmsl_rlr_msl_trend_1995 · OLS slope (mm/yr) over valid years 1995-latest,
 *      only when >= 20 valid years (short records such as Limón / Punta Cana, 13
 *      points, give ~9 mm/yr and are refused). Single value at the latest year,
 *      minPoints 1. On 2026-09-30 only 5 countries clear the 20-year guard, so
 *      the adapter drops it under the 8-country floor; it activates by itself
 *      once PSMSL publishes more years.
 *
 * Both are good_direction "neutral": PSMSL warns its RLR trends are not
 * corrected for vertical land motion (Callao's negative trend is uplift + ENSO)
 * and are not publication quality for planning.
 *
 * Vintage guard: a station whose latest valid year is older than
 * currentYear - 2 is dropped (check-vintage). BRA (Ilha Fiscal, ends 2022) and
 * PAN (Balboa, ends 2020) are pinned but dormant for that reason. MEX, VEN, JAM,
 * HTI, SUR, TTO, GTM, HND and SLV have no recent RLR record and are absent.
 *
 * Station -> ISO3 comes from the ISO column of https://psmsl.org/data/obtaining/
 * (slow ~380KB page), pinned here on 2026-09-30.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchText, mapLimit,
} from "../../lib";

export const PSMSL_URL_ROOT = "https://psmsl.org/data/obtaining/";
export const PSMSL_STATION_INDEX =
  "https://psmsl.org/data/obtaining/rlr.annual.data/filelist.txt";

export interface PsmslStation { id: number; name: string }

/**
 * One reference gauge per ISO3: the longest RLR record with 2024+ data
 * (Valparaíso preferred over Talcahuano, 67 vs 68 points, because the latter
 * sits on the 2010 Maule rupture). Pinned from the PSMSL station table.
 */
export const PSMSL_REFERENCE_STATIONS: Record<string, PsmslStation> = {
  ARG: { id: 185, name: "Puerto Deseado" },
  BRA: { id: 1032, name: "Ilha Fiscal" }, // RLR ends 2022 · dormant
  CHL: { id: 499, name: "Valparaíso" },
  COL: { id: 2116, name: "San Andrés" },
  CRI: { id: 2191, name: "Limón B" },
  CUB: { id: 563, name: "Gibara" },
  DOM: { id: 2342, name: "Punta Cana B" },
  ECU: { id: 2348, name: "La Libertad III" },
  PAN: { id: 163, name: "Balboa" }, // RLR ends 2020 · dormant
  PER: { id: 1274, name: "Callao 2" },
  URY: { id: 431, name: "Montevideo (Punta Lobos)" },
};

export const BASELINE_FROM = 2015;
export const BASELINE_TO = 2024;
export const MIN_BASELINE_YEARS = 7;
export const SERIES_FROM = 2000;
export const TREND_FROM = 1995;
export const MIN_TREND_YEARS = 20;
const FLOOR = 8;

export function psmslAnnualUrl(id: number): string {
  return `https://psmsl.org/data/obtaining/rlr.annual.data/${id}.rlrdata`;
}

export function psmslStationUrl(iso3: string): string {
  const st = PSMSL_REFERENCE_STATIONS[iso3];
  return st ? `https://psmsl.org/data/obtaining/stations/${st.id}.php` : PSMSL_STATION_INDEX;
}

/** Parse an .rlrdata body into valid points (drops -99999 and attention-flagged rows). */
export function parseRlrAnnual(body: string): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  for (const line of body.split(/\r?\n/)) {
    const parts = line.split(";").map((s) => s.trim());
    if (parts.length < 2) continue;
    const year = Number(parts[0]);
    const value = Number(parts[1]);
    if (!Number.isInteger(year) || !Number.isFinite(value)) continue;
    if (value === -99999) continue;
    const attention = parts[3] ?? "000";
    if (attention !== "" && Number(attention) !== 0) continue;
    out.push({ year, value });
  }
  return out.sort((a, b) => a.year - b.year);
}

/** Annual anomaly vs the station's own baseline mean; null when the baseline is too thin. */
export function anomalySeries(points: SeriesPoint[]): SeriesPoint[] | null {
  const base = points.filter((p) => p.year >= BASELINE_FROM && p.year <= BASELINE_TO);
  if (base.length < MIN_BASELINE_YEARS) return null;
  const mean = base.reduce((a, p) => a + p.value, 0) / base.length;
  return points
    .filter((p) => p.year >= SERIES_FROM)
    .map((p) => ({ year: p.year, value: Math.round((p.value - mean) * 10) / 10 }));
}

/** OLS slope (mm/yr) over valid years >= TREND_FROM; null under MIN_TREND_YEARS. */
export function trendMmPerYear(points: SeriesPoint[]): SeriesPoint | null {
  const pts = points.filter((p) => p.year >= TREND_FROM);
  if (pts.length < MIN_TREND_YEARS) return null;
  const n = pts.length;
  const mx = pts.reduce((a, p) => a + p.year, 0) / n;
  const my = pts.reduce((a, p) => a + p.value, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (const p of pts) {
    sxy += (p.year - mx) * (p.value - my);
    sxx += (p.year - mx) ** 2;
  }
  if (!sxx) return null;
  return { year: pts[n - 1].year, value: Math.round((sxy / sxx) * 100) / 100 };
}

/** Station is current enough for check-vintage (latest valid year >= minYear). */
export function isCurrent(points: SeriesPoint[], minYear: number): boolean {
  return points.length > 0 && points[points.length - 1].year >= minYear;
}

const COMMON = {
  good_direction: "neutral" as const,
  pillars: ["medio-ambiente-clima"],
  source_key: "PSMSL",
  source_name: "PSMSL · Permanent Service for Mean Sea Level (RLR anual)",
  source_url: psmslStationUrl,
};

export const ANOMALY_SPEC: IndicatorSpec = {
  ...COMMON,
  id: "psmsl_rlr_msl_anomaly",
  label_es: "Anomalía del nivel medio del mar relativo vs media 2015-2024 (mareógrafo de referencia)",
  label_en: "Relative mean sea level anomaly vs 2015-2024 mean (reference tide gauge)",
  unit: "mm",
  citation_prefix: "psmsl-rlr-anom",
};

export const TREND_SPEC: IndicatorSpec = {
  ...COMMON,
  id: "psmsl_rlr_msl_trend_1995",
  label_es: "Tendencia del nivel medio del mar relativo, 1995-último año (mareógrafo de referencia)",
  label_en: "Relative mean sea level trend, 1995-latest (reference tide gauge)",
  unit: "mm/año",
  citation_prefix: "psmsl-rlr-trend",
  minPoints: 1,
};

/** Pure: station points by ISO3 → indicator payloads (floor + vintage applied). */
export function buildIndicators(
  pointsByIso: Map<string, SeriesPoint[]>,
  minYear: number,
): IndicatorData[] {
  const anom = new Map<string, SeriesPoint[]>();
  const trend = new Map<string, SeriesPoint[]>();
  for (const [iso, pts] of pointsByIso) {
    if (!PSMSL_REFERENCE_STATIONS[iso]) continue;
    if (!isCurrent(pts, minYear)) continue;
    const a = anomalySeries(pts);
    if (a && a.length >= 2) anom.set(iso, a);
    const t = trendMmPerYear(pts);
    if (t) trend.set(iso, [t]);
  }
  const out: IndicatorData[] = [];
  for (const [spec, byCountry] of [[ANOMALY_SPEC, anom], [TREND_SPEC, trend]] as const) {
    if (byCountry.size < FLOOR) {
      console.warn(`[psmsl] ${spec.id}: ${byCountry.size} countries < ${FLOOR} floor · skipped`);
      continue;
    }
    out.push({ spec, byCountry });
  }
  return out;
}

export const adapterPsmslSeaLevel: Adapter = {
  name: "PSMSL sea level (RLR annual)",
  run: async () => {
    const minYear = new Date().getUTCFullYear() - 2;
    const entries = Object.entries(PSMSL_REFERENCE_STATIONS);
    const fetched = await mapLimit(entries, 4, async ([iso, st]) => {
      const body = await fetchText(psmslAnnualUrl(st.id), { retries: 2, timeoutMs: 45_000 });
      if (!body) {
        console.warn(`[psmsl] ${iso} station ${st.id} fetch failed · skipped`);
        return null;
      }
      return [iso, parseRlrAnnual(body)] as const;
    });
    const byIso = new Map<string, SeriesPoint[]>();
    for (const r of fetched) if (r && r[1].length) byIso.set(r[0], r[1]);
    return buildIndicators(byIso, minYear);
  },
};
