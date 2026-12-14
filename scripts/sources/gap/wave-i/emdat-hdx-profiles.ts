/**
 * EM-DAT (CRED / UCLouvain) · natural-disaster events, deaths and people affected
 * per country and year, read through its KEYLESS HDX mirror.
 *
 * KEYLESS MIRROR of a gated source. The EM-DAT GraphQL API (api.emdat.be) needs
 * an account-bound key (EMDAT_API_KEY, see EMDAT_KEY_ENV). CRED itself publishes
 * "EM-DAT Country Profiles" on HDX, refreshed daily: one global xlsx aggregated
 * by country x year x disaster subtype, 2000 onward. Verified live 2026-09-30:
 *   https://data.humdata.org/api/3/action/package_show?id=emdat-country-profiles
 *   -> organization "cred", license_id "hdx-other" (EM-DAT Conditions of Use),
 *      one XLSX resource whose file name is DATED and changes every day
 *      (EMDAT-country-profiles_2026_09_30.xlsx), 6,609 data rows, 219 ISO3,
 *      all 25 Futuros countries present.
 * The resource URL is therefore resolved through package_show on every run,
 * never hard-coded.
 *
 * LICENCE. EM-DAT Conditions of Use: free for non-commercial research, teaching
 * and information use by academic, non-profit, international public and media
 * organisations, with attribution to "EM-DAT, CRED / UCLouvain". Futuros is a
 * non-commercial public-interest platform and ships country-year AGGREGATES only
 * (no event records, no DisNo, no locations), cited to CRED on every figure.
 *
 * Four indicators, all over complete calendar years 2000..(current year - 1):
 *   emdat_natural_disaster_events   · Total Events, every Natural subgroup
 *   emdat_climate_disaster_events   · Total Events, Climatological +
 *                                     Hydrological + Meteorological subgroups
 *   emdat_natural_disaster_deaths   · Total Deaths, every Natural subgroup
 *   emdat_natural_disaster_affected · Total Affected, every Natural subgroup
 *
 * Honesty choices:
 *   - The running year is partial (and EM-DAT backfills for months), so it is
 *     never shipped. Pre-2000 years are not in this mirror at all.
 *   - A year with no EM-DAT row for a country is a measured zero: EM-DAT is a
 *     census of every event meeting its entry criteria (10+ deaths, 100+
 *     affected, an emergency declaration or an international appeal). A country
 *     with no event over the whole window gets no series, not a column of zeros.
 *   - A year WITH events whose deaths (or affected) cell is blank in every row is
 *     "not reported", not zero: that year is dropped from that indicator.
 *   - Damage (USD) is not shipped: it is blank for most events, so a yearly sum
 *     would present unknowns as small losses.
 *   - The xlsx layout is not a versioned contract, so `parseEmdatRows` throws on
 *     a renamed column, a missing HXL row or a collapsed row count; the adapter
 *     logs a PARSER GUARD error and returns [].
 *   - Every indicator is "neutral": disaster counts measure hazard exposure, not
 *     policy performance, and raw national totals would penalise large countries
 *     in the composite.
 */
import * as XLSX from "xlsx";
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  ISO3_COUNTRIES, fetchBuffer, fetchJson,
} from "../../lib";

export const EMDAT_KEY_ENV = "EMDAT_API_KEY";
export const EMDAT_HDX_PACKAGE = "emdat-country-profiles";
export const EMDAT_PACKAGE_URL =
  `https://data.humdata.org/api/3/action/package_show?id=${EMDAT_HDX_PACKAGE}`;
export const EMDAT_DATASET_PAGE = `https://data.humdata.org/dataset/${EMDAT_HDX_PACKAGE}`;
export const EMDAT_FIRST_YEAR = 2000;
/** The global file held 6,609 data rows on 2026-09-30; far fewer means a broken export. */
export const EMDAT_MIN_ROWS = 3000;

/** Column header -> field. Exact header strings of the 2026-09-30 file (incl. the "Subroup" typo). */
export const EMDAT_COLUMNS = {
  year: "Year",
  iso3: "ISO",
  group: "Disaster Group",
  subgroup: "Disaster Subroup",
  events: "Total Events",
  affected: "Total Affected",
  deaths: "Total Deaths",
} as const;

/** EM-DAT natural subgroups counted as climate-related. */
export const EMDAT_CLIMATE_SUBGROUPS = new Set(["Climatological", "Hydrological", "Meteorological"]);

/**
 * CRED publishes a per-country HDX dataset for 22 of the 25 Futuros countries.
 * GUY, SUR and TTO return 403 on package_show and 404 on the dataset page
 * (checked 2026-09-30), so those three cite the global country-profiles
 * dataset, which still carries their rows and is more specific than emdat.be.
 */
export const EMDAT_NO_COUNTRY_DATASET = new Set(["GUY", "SUR", "TTO"]);

export function emdatUrl(iso3: string): string {
  const iso = iso3.toUpperCase();
  if (!(ISO3_COUNTRIES as readonly string[]).includes(iso) || EMDAT_NO_COUNTRY_DATASET.has(iso)) {
    return EMDAT_DATASET_PAGE;
  }
  return `${EMDAT_DATASET_PAGE}-${iso.toLowerCase()}`;
}

export const lastFullYear = (now: Date = new Date()): number => now.getUTCFullYear() - 1;

const SHARED = {
  good_direction: "neutral" as const,
  pillars: ["medio-ambiente-clima"],
  source_key: "EMDAT",
  source_name: "EM-DAT · CRED / UCLouvain (perfiles de país, HDX)",
  source_url: emdatUrl,
};

export type EmdatMetric = "events" | "climate" | "deaths" | "affected";

export const EMDAT_SPECS: Record<EmdatMetric, IndicatorSpec> = {
  events: {
    ...SHARED,
    id: "emdat_natural_disaster_events",
    label_es: "Desastres naturales registrados (EM-DAT)",
    label_en: "Natural disasters on record (EM-DAT)",
    unit: "desastres/año",
    citation_prefix: "emdat-hdx-events",
  },
  climate: {
    ...SHARED,
    id: "emdat_climate_disaster_events",
    label_es: "Desastres climáticos e hidrometeorológicos registrados (EM-DAT)",
    label_en: "Climate-related and hydro-meteorological disasters on record (EM-DAT)",
    unit: "desastres/año",
    citation_prefix: "emdat-hdx-climate",
  },
  deaths: {
    ...SHARED,
    id: "emdat_natural_disaster_deaths",
    label_es: "Muertes por desastres naturales (EM-DAT)",
    label_en: "Deaths from natural disasters (EM-DAT)",
    unit: "muertes/año",
    citation_prefix: "emdat-hdx-deaths",
  },
  affected: {
    ...SHARED,
    id: "emdat_natural_disaster_affected",
    label_es: "Personas afectadas por desastres naturales (EM-DAT)",
    label_en: "People affected by natural disasters (EM-DAT)",
    unit: "personas/año",
    citation_prefix: "emdat-hdx-affected",
  },
};

export interface EmdatRow {
  year: number;
  iso3: string;
  subgroup: string;
  events: number;
  /** null = blank upstream (not reported), never coerced to 0. */
  deaths: number | null;
  affected: number | null;
}

function num(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim().replace(/,/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse the sheet grid (header row, HXL tag row, data rows) into Futuros-country
 * rows of the Natural group. Throws on a layout change or a collapsed export.
 * Rows with an unparseable year or event count are dropped, never guessed.
 */
export function parseEmdatRows(grid: unknown[][], minRows = EMDAT_MIN_ROWS): EmdatRow[] {
  if (grid.length < 2) throw new Error("emdat-hdx: sheet is empty");
  const header = (grid[0] ?? []).map((h) => String(h ?? "").trim());
  const idx: Record<keyof typeof EMDAT_COLUMNS, number> = {} as never;
  const missing: string[] = [];
  for (const [k, col] of Object.entries(EMDAT_COLUMNS) as Array<[keyof typeof EMDAT_COLUMNS, string]>) {
    const i = header.indexOf(col);
    if (i < 0) missing.push(col);
    idx[k] = i;
  }
  if (missing.length) throw new Error(`emdat-hdx: xlsx layout changed, missing ${missing.join(", ")}`);
  const hxl = (grid[1] ?? []).map((h) => String(h ?? "").trim());
  if (!hxl[idx.year]?.startsWith("#")) throw new Error("emdat-hdx: HXL tag row not found in row 2");
  const data = grid.slice(2).filter((r) => Array.isArray(r) && r.some((c) => c != null && c !== ""));
  if (data.length < minRows) {
    throw new Error(`emdat-hdx: only ${data.length} data rows (< ${minRows}), export looks truncated`);
  }
  const lac = new Set<string>(ISO3_COUNTRIES);
  const out: EmdatRow[] = [];
  for (const r of data) {
    const iso3 = String(r[idx.iso3] ?? "").trim().toUpperCase();
    if (!lac.has(iso3)) continue;
    if (String(r[idx.group] ?? "").trim() !== "Natural") continue;
    const year = num(r[idx.year]);
    const events = num(r[idx.events]);
    if (year == null || !Number.isInteger(year) || events == null || events < 0) continue;
    out.push({
      year,
      iso3,
      subgroup: String(r[idx.subgroup] ?? "").trim(),
      events,
      deaths: num(r[idx.deaths]),
      affected: num(r[idx.affected]),
    });
  }
  return out;
}

/** Read the first sheet of the xlsx as a raw grid (blank cells -> null). */
export function gridFromXlsx(buf: ArrayBuffer | Uint8Array): unknown[][] {
  const wb = XLSX.read(buf instanceof Uint8Array ? buf : new Uint8Array(buf), { type: "array" });
  const name = wb.SheetNames[0];
  if (!name) throw new Error("emdat-hdx: workbook has no sheet");
  return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null, raw: true });
}

export const isClimate = (r: EmdatRow): boolean => EMDAT_CLIMATE_SUBGROUPS.has(r.subgroup);

/**
 * Per-country yearly series inside [firstYear, lastYear] for one metric.
 * Countries with no qualifying event in the window get no series. A year with no
 * qualifying row is 0 (EM-DAT census); a year with rows whose metric is blank in
 * every row is dropped (not reported).
 */
export function seriesFromRows(
  rows: EmdatRow[],
  metric: EmdatMetric,
  firstYear: number,
  lastYear: number,
): Map<string, SeriesPoint[]> {
  const filter = metric === "climate" ? isClimate : () => true;
  const field: "events" | "deaths" | "affected" =
    metric === "climate" ? "events" : metric;
  const agg = new Map<string, Map<number, { sum: number; reported: number }>>();
  for (const r of rows) {
    if (r.year < firstYear || r.year > lastYear || !filter(r)) continue;
    const byYear = agg.get(r.iso3) ?? new Map<number, { sum: number; reported: number }>();
    const cell = byYear.get(r.year) ?? { sum: 0, reported: 0 };
    const v = r[field];
    if (v != null) { cell.sum += v; cell.reported += 1; }
    byYear.set(r.year, cell);
    agg.set(r.iso3, byYear);
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const iso of ISO3_COUNTRIES) {
    const byYear = agg.get(iso);
    if (!byYear) continue;
    const series: SeriesPoint[] = [];
    for (let y = firstYear; y <= lastYear; y++) {
      const cell = byYear.get(y);
      if (!cell) { series.push({ year: y, value: 0 }); continue; }
      if (cell.reported === 0) continue; // events that year, metric blank everywhere
      series.push({ year: y, value: cell.sum });
    }
    if (series.length) out.set(iso, series);
  }
  return out;
}

export function indicatorsFromRows(rows: EmdatRow[], lastYear: number): IndicatorData[] {
  const out: IndicatorData[] = [];
  for (const metric of Object.keys(EMDAT_SPECS) as EmdatMetric[]) {
    const spec = EMDAT_SPECS[metric];
    const byCountry = seriesFromRows(rows, metric, EMDAT_FIRST_YEAR, lastYear);
    if (byCountry.size < 8) {
      console.warn(`[emdat-hdx] ${spec.id}: ${byCountry.size} countries (< 8), skipped`);
      continue;
    }
    out.push({ spec, byCountry });
  }
  return out;
}

/** Pick the dated xlsx resource out of a CKAN package_show result. null when absent. */
export function xlsxResourceUrl(pkg: unknown): string | null {
  const res = (pkg as { result?: { resources?: Array<{ url?: string; format?: string; name?: string }> } })
    ?.result?.resources;
  if (!Array.isArray(res)) return null;
  const hit = res.find((r) =>
    (r.format ?? "").toUpperCase() === "XLSX" && /country[-_]profiles/i.test(`${r.name ?? ""} ${r.url ?? ""}`));
  return hit?.url ?? null;
}

export const adapterEmdatHdxProfiles: Adapter = {
  name: "EM-DAT country profiles (HDX mirror)",
  run: async () => {
    const pkg = await fetchJson(EMDAT_PACKAGE_URL, { timeoutMs: 30_000 });
    const url = xlsxResourceUrl(pkg);
    if (!url) {
      console.warn("[emdat-hdx] package_show failed or no XLSX resource, no data");
      return [];
    }
    const buf = await fetchBuffer(url, { timeoutMs: 120_000 });
    if (!buf) {
      console.warn(`[emdat-hdx] xlsx fetch failed (${url}), no data`);
      return [];
    }
    let rows: EmdatRow[];
    try {
      rows = parseEmdatRows(gridFromXlsx(buf));
    } catch (e) {
      console.error(`[emdat-hdx] PARSER GUARD: ${(e as Error).message}`);
      return [];
    }
    return indicatorsFromRows(rows, lastFullYear());
  },
};
