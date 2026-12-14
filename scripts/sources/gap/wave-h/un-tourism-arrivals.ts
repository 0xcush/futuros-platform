/**
 * UN Tourism (ex-UNWTO) Statistics Database · inbound tourism, wave H.
 *
 * Keyless xlsx files on S3, linked from the inbound-tourism landing page.
 * Verified live 2026-09-30:
 *   landing   https://www.untourism.int/tourism-statistics/tourism-data-inbound-tourism
 *   arrivals  .../s3fs-public/2026-09/UN_Tourism_inbound_arrivals_09_2026.xlsx
 *   spending  .../s3fs-public/2025-12/UN_Tourism_inbound_expenditure_12_2025.xlsx
 * The S3 path is dated and rotates each release, so the adapter resolves the
 * current href from the landing page and only falls back to the last-known
 * file when the landing page itself is unreachable. If both fail: [] (no throw).
 *
 * Contract (measured 2026-09-30): sheet "Data", long format with columns
 * indicator_code, reporter_area_code (UN M49), partner_area_code (999 = World),
 * year, value, flag (P provisional, D definition differs), unit. Values are
 * thousands of trips and millions of current USD; stored as published, no
 * rescaling.
 *
 * Why the WB mirror is not used: WDI ST.INT.ARVL / ST.INT.RCPT.CD stop at
 * 2019-2020 for every LATAM geo (frozen), VEN/SUR at 2016-2017.
 *
 * Vintage floor: a country whose newest point is older than
 * `currentYear - STALE_AFTER_YEARS` (src/lib/vintage.ts, the rule check-vintage
 * enforces) is dropped, not back-filled. Measured 2026-09-30 after the floor:
 *   travel receipts BoP   21/25 (GUY/HTI 2023, CUB 2022, VEN 2016 dropped)
 *   total receipts BoP    21/25
 *   visitor arrivals      12/25
 *   tourist arrivals       9/25 (many reporters end 2022; SUR/VEN 2017; URY 2019)
 * Each indicator still needs >= 8 geos (floor) or it is skipped with a warning.
 *
 * good_direction is "neutral" for all four: these are absolute levels that
 * scale with country size, and tourism dependence is ambiguous for resilience,
 * so they must not enter the composite.
 *
 * License posture: no explicit open license (site footer "all rights
 * reserved"); the xlsx carries a suggested citation. Values are republished as
 * cited statistics with that attribution, the same practice as WB WDI / OWID.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  BROWSER_UA, fetchText, ISO3_TO_M49, M49_TO_ISO3,
} from "../../lib";
import { downloadTemp, xlsxSheet } from "../../xlsx";
import { STALE_AFTER_YEARS } from "../../../../src/lib/vintage";

export const UNTOURISM_LANDING =
  "https://www.untourism.int/tourism-statistics/tourism-data-inbound-tourism";

/** Last-known files (2026-09-30). Used only when the landing page is unreachable. */
export const UNTOURISM_FALLBACK = {
  arrivals:
    "https://pre-webunwto.s3.eu-west-1.amazonaws.com/s3fs-public/2026-09/UN_Tourism_inbound_arrivals_09_2026.xlsx",
  expenditure:
    "https://pre-webunwto.s3.amazonaws.com/s3fs-public/2025-12/UN_Tourism_inbound_expenditure_12_2025.xlsx",
} as const;

type FileKind = keyof typeof UNTOURISM_FALLBACK;

/** Exact-file patterns: excludes the _by_region / _by_purpose / _by_transport siblings. */
const FILE_PATTERNS: Record<FileKind, RegExp> = {
  arrivals: /\/UN_Tourism_inbound_arrivals_\d{2}_\d{4}\.xlsx$/i,
  expenditure: /\/UN_Tourism_inbound_expenditure_\d{2}_\d{4}\.xlsx$/i,
};

/** Series window: the platform's history target starts at 2000. */
export const SERIES_START = 2000;

const WORLD_PARTNER = "999";

/** Pull the current xlsx hrefs out of the landing-page HTML. Pure. */
export function untourismHrefsFromHtml(html: string): Partial<Record<FileKind, string>> {
  const out: Partial<Record<FileKind, string>> = {};
  for (const m of html.matchAll(/href="([^"]+\.xlsx)"/gi)) {
    const href = m[1];
    if (!/^https?:\/\//i.test(href)) continue;
    for (const k of Object.keys(FILE_PATTERNS) as FileKind[]) {
      if (!out[k] && FILE_PATTERNS[k].test(href)) out[k] = href;
    }
  }
  return out;
}

/**
 * Per-record deep link: the exact release file, addressed to the indicator code
 * and M49 reporter row. Strictly more specific than the landing (`url_root`).
 */
export function untourismRecordUrl(fileUrl: string, iso3: string, indicatorCode: string): string {
  const m49 = ISO3_TO_M49[iso3] ?? "";
  return `${fileUrl}#sheet=Data&indicator_code=${indicatorCode}&reporter_area_code=${m49}&partner_area_code=${WORLD_PARTNER}`;
}

/** Newest acceptable vintage year for `now` (same rule as check-vintage). */
export function freshFloor(now: Date = new Date()): number {
  return now.getUTCFullYear() - STALE_AFTER_YEARS;
}

/**
 * Grid ("Data" sheet, header row first) → per-ISO3 series for one indicator.
 * Pure. Keeps only LATAM/Caribbean reporters (M49), partner World, finite
 * values, years >= SERIES_START. A year reported twice with different values is
 * ambiguous and dropped (never averaged). Countries whose newest year is below
 * `minLatestYear`, or with fewer than `minPoints` points, are dropped.
 */
export function seriesFromUntourismGrid(
  grid: string[][],
  indicatorCode: string,
  opts: { minLatestYear?: number; minPoints?: number; startYear?: number } = {},
): Map<string, SeriesPoint[]> {
  const { minLatestYear = -Infinity, minPoints = 2, startYear = SERIES_START } = opts;
  const out = new Map<string, SeriesPoint[]>();
  const hdr = grid[0];
  if (!hdr) return out;
  const col = (k: string) => hdr.indexOf(k);
  const cI = col("indicator_code"), cR = col("reporter_area_code"), cP = col("partner_area_code");
  const cY = col("year"), cV = col("value");
  if ([cI, cR, cP, cY, cV].some((i) => i < 0)) return out;

  const byIso = new Map<string, Map<number, number | null>>();
  for (const row of grid.slice(1)) {
    if (!row || row[cI] !== indicatorCode) continue;
    if (String(row[cP] ?? "").trim() !== WORLD_PARTNER) continue;
    const m49 = String(Number(row[cR]));
    const iso3 = M49_TO_ISO3[m49];
    if (!iso3) continue;
    const year = Number(row[cY]);
    const rawV = String(row[cV] ?? "").trim();
    const value = rawV === "" ? NaN : Number(rawV);
    if (!Number.isInteger(year) || year < startYear || !Number.isFinite(value)) continue;
    const ym = byIso.get(iso3) ?? new Map<number, number | null>();
    byIso.set(iso3, ym);
    if (ym.has(year)) {
      const prev = ym.get(year);
      if (prev !== value) ym.set(year, null); // conflicting duplicate: drop the year
    } else {
      ym.set(year, value);
    }
  }

  for (const [iso3, ym] of byIso) {
    const series: SeriesPoint[] = [...ym]
      .filter((e): e is [number, number] => e[1] !== null)
      .map(([year, value]) => ({ year, value }))
      .sort((a, b) => a.year - b.year);
    if (series.length < minPoints) continue;
    if (series[series.length - 1].year < minLatestYear) continue;
    out.set(iso3, series);
  }
  return out;
}

interface Pick {
  file: FileKind;
  code: string;
  spec: Omit<IndicatorSpec, "source_url">;
}

const SOURCE_NAME = "UN Tourism Statistics Database (turismo receptor)";

export const UNTOURISM_PICKS: Pick[] = [
  {
    file: "expenditure",
    code: "INBD_EXPD_BPAY_TRVL_VSTR",
    spec: {
      id: "untourism_inbound_travel_receipts_usd",
      label_es: "Ingresos por turismo receptor (viajes, balanza de pagos)",
      label_en: "Inbound tourism receipts (travel, balance of payments)",
      unit: "millones USD corrientes",
      good_direction: "neutral",
      pillars: ["trabajo-economia"],
      source_key: "UNTOURISM",
      source_name: SOURCE_NAME,
      citation_prefix: "untourism-rcpt",
    },
  },
  {
    file: "expenditure",
    code: "INBD_EXPD_BPAY_TOTL_VSTR",
    spec: {
      id: "untourism_inbound_total_receipts_usd",
      label_es: "Gasto turístico receptor total (viajes + transporte de pasajeros, BdP)",
      label_en: "Total inbound tourism expenditure (travel + passenger transport, BoP)",
      unit: "millones USD corrientes",
      good_direction: "neutral",
      pillars: ["trabajo-economia"],
      source_key: "UNTOURISM",
      source_name: SOURCE_NAME,
      citation_prefix: "untourism-bop",
    },
  },
  {
    file: "arrivals",
    code: "INBD_TRIP_TOTL_TOTL_VSTR",
    spec: {
      id: "untourism_inbound_visitors",
      label_es: "Llegadas de visitantes internacionales (turistas + excursionistas)",
      label_en: "International visitor arrivals (tourists + same-day visitors)",
      unit: "miles de viajes",
      good_direction: "neutral",
      pillars: ["trabajo-economia"],
      source_key: "UNTOURISM",
      source_name: SOURCE_NAME,
      citation_prefix: "untourism-vstr",
    },
  },
  {
    file: "arrivals",
    code: "INBD_TRIP_TOTL_TOTL_TOUR",
    spec: {
      id: "untourism_inbound_tourists",
      label_es: "Llegadas de turistas internacionales (con pernoctación)",
      label_en: "International tourist arrivals (overnight visitors)",
      unit: "miles de viajes",
      good_direction: "neutral",
      pillars: ["trabajo-economia"],
      source_key: "UNTOURISM",
      source_name: SOURCE_NAME,
      citation_prefix: "untourism-tour",
    },
  },
];

const MIN_COUNTRIES = 8;

async function resolveFiles(): Promise<Record<FileKind, string>> {
  const html = await fetchText(UNTOURISM_LANDING, { ua: BROWSER_UA, timeoutMs: 60_000, retries: 2 });
  const found = html ? untourismHrefsFromHtml(html) : {};
  const files = { ...UNTOURISM_FALLBACK } as Record<FileKind, string>;
  for (const k of Object.keys(files) as FileKind[]) {
    if (found[k]) files[k] = found[k]!;
    else console.warn(`  [untourism] landing gave no ${k} href · using last-known file`);
  }
  return files;
}

export const adapterUnTourismInbound: Adapter = {
  name: "UN Tourism inbound arrivals and receipts",
  async run(): Promise<IndicatorData[]> {
    const files = await resolveFiles();
    const grids: Partial<Record<FileKind, string[][]>> = {};
    for (const k of Object.keys(files) as FileKind[]) {
      const tmp = await downloadTemp(files[k], "xlsx", 120_000);
      if (!tmp) { console.warn(`  [untourism] download failed: ${files[k]}`); continue; }
      const grid = xlsxSheet(tmp, "Data");
      if (grid.length < 2) { console.warn(`  [untourism] no Data sheet rows in ${files[k]}`); continue; }
      grids[k] = grid;
    }

    const minLatestYear = freshFloor();
    const out: IndicatorData[] = [];
    for (const p of UNTOURISM_PICKS) {
      const grid = grids[p.file];
      if (!grid) continue;
      const byCountry = seriesFromUntourismGrid(grid, p.code, { minLatestYear });
      if (byCountry.size < MIN_COUNTRIES) {
        console.warn(`  [untourism] ${p.spec.id}: ${byCountry.size} geos at >= ${minLatestYear}, under floor ${MIN_COUNTRIES} · skipped`);
        continue;
      }
      const fileUrl = files[p.file];
      out.push({
        spec: { ...p.spec, source_url: (iso3) => untourismRecordUrl(fileUrl, iso3, p.code) },
        byCountry,
      });
    }
    return out;
  },
};
