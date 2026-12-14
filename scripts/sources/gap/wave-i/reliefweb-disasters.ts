/**
 * ReliefWeb disasters list (UN OCHA) · humanitarian-disaster count per country and year.
 *
 * KEYLESS MIRROR of a gated source. The ReliefWeb API needs a pre-approved
 * `appname` since 2025-11-01 (v1 returns 410; v2 without an appname returns 400,
 * see RELIEFWEB_APPNAME). ReliefWeb itself publishes the full disasters list on
 * HDX as a daily-refreshed CSV under CC BY 4.0, which covers everything this
 * adapter needs (id, GLIDE, affected countries with ISO3, hazard types, event
 * date). Verified live 2026-09-30:
 *   https://data.humdata.org/api/3/action/package_show?id=reliefweb-disasters-list
 *   -> resource 7303ffbd-c0a9-47f7-9664-2d728a25288b, 7.5 MB, 3,735 disasters
 *      (1981-11 to 2026-09), license_id "cc-by", organization "reliefweb".
 *
 * What a row is: one disaster ReliefWeb opened a page for, meaning humanitarian
 * actors reported on it. It is a response-relevance register, not a hazard
 * census (EM-DAT-style thresholds do not apply), which is why both indicators
 * are "neutral" and stay out of the composite.
 *
 * Two indicators, each counting UNIQUE disasters (ReliefWeb id) per country per
 * calendar year of `date-event`:
 *   reliefweb_disasters_all      · any hazard type
 *   reliefweb_disasters_climate  · at least one hydro-meteorological or
 *                                  climatological type (RW_CLIMATE_TYPES)
 * A multi-country disaster (a hurricane over HTI + DOM + CUB) counts once for
 * each affected country, from the `country-iso3` list, not only the primary.
 *
 * Honesty choices:
 *   - Years 2000..(current year - 1). The running year is partial and never
 *     shipped; pre-2000 ReliefWeb coverage is backfilled and uneven.
 *   - Inside the window a zero is a measurement (the list is ReliefWeb's full
 *     register), but a country with no disaster in the whole window gets no
 *     series rather than a column of structural zeros.
 *   - The CSV layout is not a versioned contract, so `parseReliefwebCsv` fails
 *     loudly (throws, then the adapter logs console.error and returns []) when a
 *     required column disappears or the row count collapses.
 *   - Aggregates only: names and free-text descriptions are never emitted.
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  BROWSER_UA, ISO3_COUNTRIES, fetchText, parseCsv,
} from "../../lib";

export const RELIEFWEB_APPNAME_ENV = "RELIEFWEB_APPNAME";
export const RW_CSV_URL =
  "https://data.humdata.org/dataset/7117aece-abc5-47b8-b5a1-6308db53e7f8/resource/" +
  "7303ffbd-c0a9-47f7-9664-2d728a25288b/download/reliefweb-disasters-list.csv";
export const RW_FIRST_YEAR = 2000;
/** The full register held 3,735 rows on 2026-09-30; far fewer means a broken export. */
export const RW_MIN_ROWS = 2000;
export const RW_REQUIRED_COLUMNS = ["id", "status", "country-iso3", "type-code", "date-event"] as const;

/** ReliefWeb hazard codes counted as climate-related (hydro-meteorological + climatological). */
export const RW_CLIMATE_TYPES = new Set(["FL", "FF", "TC", "DR", "CW", "HT", "ST", "SS", "EC", "WF"]);

/**
 * ReliefWeb country term ids for the 25 Futuros countries, read from the CSV's
 * aligned `country-id` / `country-iso3` columns on 2026-09-30. Used for the
 * per-country filtered disasters listing (verified: C113 renders "Haiti Disasters").
 */
export const RW_COUNTRY_ID: Record<string, number> = {
  ARG: 22, BLZ: 35, BOL: 39, BRA: 42, CHL: 57, COL: 64, CRI: 68, CUB: 71, DOM: 79,
  ECU: 81, GTM: 109, GUY: 112, HND: 116, HTI: 113, JAM: 127, MEX: 156, NIC: 173,
  PAN: 184, PER: 187, PRY: 186, SLV: 83, SUR: 221, TTO: 234, URY: 247, VEN: 250,
};

/** Per-country deep link: ReliefWeb's disasters listing filtered to that country. */
export function reliefwebUrl(iso3: string): string {
  const id = RW_COUNTRY_ID[iso3.toUpperCase()];
  return id
    ? `https://reliefweb.int/disasters?advanced-search=%28C${id}%29`
    : "https://reliefweb.int/disasters";
}

export const lastFullYear = (now: Date = new Date()): number => now.getUTCFullYear() - 1;

const SHARED = {
  unit: "desastres/año",
  good_direction: "neutral" as const,
  pillars: ["medio-ambiente-clima"],
  source_key: "RELIEFWEB",
  source_name: "ReliefWeb · UN OCHA (lista de desastres, HDX)",
  source_url: reliefwebUrl,
};

export const RW_SPECS: Record<"all" | "climate", IndicatorSpec> = {
  all: {
    ...SHARED,
    id: "reliefweb_disasters_all",
    label_es: "Desastres con respuesta humanitaria registrados (ReliefWeb)",
    label_en: "Disasters with humanitarian response on record (ReliefWeb)",
    citation_prefix: "reliefweb-disasters-all",
  },
  climate: {
    ...SHARED,
    id: "reliefweb_disasters_climate",
    label_es: "Desastres climáticos con respuesta humanitaria (ReliefWeb)",
    label_en: "Climate-related disasters with humanitarian response (ReliefWeb)",
    citation_prefix: "reliefweb-disasters-climate",
  },
};

export interface RwDisaster { id: string; year: number; iso3: string[]; types: string[] }

const splitList = (s: string): string[] =>
  s.split(",").map((x) => x.trim()).filter(Boolean);

/**
 * Parse the HDX CSV into disasters restricted to Futuros countries. Throws on a
 * layout change (missing column) or a collapsed export (fewer than minRows).
 * Rows with an unparseable id or event date are dropped, never guessed.
 */
export function parseReliefwebCsv(text: string, minRows = RW_MIN_ROWS): RwDisaster[] {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error("reliefweb-disasters: empty CSV");
  const header = Object.keys(rows[0]);
  const missing = RW_REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) throw new Error(`reliefweb-disasters: CSV layout changed, missing ${missing.join(", ")}`);
  if (rows.length < minRows) {
    throw new Error(`reliefweb-disasters: only ${rows.length} rows (< ${minRows}), export looks truncated`);
  }
  const lac = new Set<string>(ISO3_COUNTRIES);
  const out: RwDisaster[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const id = (r["id"] ?? "").trim();
    if (!/^\d+$/.test(id) || seen.has(id)) continue;
    const m = /^(\d{4})-\d{2}-\d{2}/.exec((r["date-event"] ?? "").trim());
    if (!m) continue;
    const iso3 = [...new Set(splitList(r["country-iso3"] ?? "").map((x) => x.toUpperCase()))]
      .filter((x) => lac.has(x));
    if (!iso3.length) continue;
    seen.add(id);
    out.push({ id, year: Number(m[1]), iso3, types: splitList(r["type-code"] ?? "").map((x) => x.toUpperCase()) });
  }
  return out;
}

/**
 * Count unique disasters per country-year inside [firstYear, lastYear]. Countries
 * with zero disasters over the whole window get no series; inside a country's
 * series every year is present (a zero is ReliefWeb's own register saying none).
 */
export function seriesFromDisasters(
  disasters: RwDisaster[],
  filter: (d: RwDisaster) => boolean,
  firstYear: number,
  lastYear: number,
): Map<string, SeriesPoint[]> {
  const counts = new Map<string, Map<number, number>>();
  for (const d of disasters) {
    if (d.year < firstYear || d.year > lastYear || !filter(d)) continue;
    for (const iso of d.iso3) {
      const m = counts.get(iso) ?? new Map<number, number>();
      m.set(d.year, (m.get(d.year) ?? 0) + 1);
      counts.set(iso, m);
    }
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const iso of ISO3_COUNTRIES) {
    const m = counts.get(iso);
    if (!m) continue;
    const series: SeriesPoint[] = [];
    for (let y = firstYear; y <= lastYear; y++) series.push({ year: y, value: m.get(y) ?? 0 });
    out.set(iso, series);
  }
  return out;
}

export const isClimate = (d: RwDisaster): boolean => d.types.some((t) => RW_CLIMATE_TYPES.has(t));

export function indicatorsFromDisasters(disasters: RwDisaster[], lastYear: number): IndicatorData[] {
  const out: IndicatorData[] = [];
  const plan: Array<[IndicatorSpec, (d: RwDisaster) => boolean]> = [
    [RW_SPECS.all, () => true],
    [RW_SPECS.climate, isClimate],
  ];
  for (const [spec, filter] of plan) {
    const byCountry = seriesFromDisasters(disasters, filter, RW_FIRST_YEAR, lastYear);
    if (byCountry.size < 8) {
      console.warn(`[reliefweb-disasters] ${spec.id}: ${byCountry.size} countries (< 8), skipped`);
      continue;
    }
    out.push({ spec, byCountry });
  }
  return out;
}

export const adapterReliefwebDisasters: Adapter = {
  name: "ReliefWeb disasters list (HDX mirror)",
  run: async () => {
    const text = await fetchText(RW_CSV_URL, { timeoutMs: 120_000, ua: BROWSER_UA });
    if (!text) {
      console.warn("[reliefweb-disasters] HDX CSV fetch failed, no data");
      return [];
    }
    let disasters: RwDisaster[];
    try {
      disasters = parseReliefwebCsv(text);
    } catch (e) {
      console.error(`[reliefweb-disasters] PARSER GUARD: ${(e as Error).message}`);
      return [];
    }
    return indicatorsFromDisasters(disasters, lastFullYear());
  },
};
