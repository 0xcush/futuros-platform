/**
 * ITU DataHub v3 · wave I, keyless mirror of the key-gated ITU DataHub path
 * (ITU_DATAHUB_KEY). No key exists or is needed: ITU's own backend
 * https://api.datahub.itu.int/v3 answers anonymous GETs (probed 2026-09-30).
 *
 * Endpoint (UNDOCUMENTED, moved v2 → v3 once already):
 *   GET /v3/data/bycode/{codeID}          all economies, all years
 *   GET /v3/data/bycode/{codeID}/byiso/{ISO3}  one economy (citation deep link)
 * Row shape: {dataYear, isoCode, code, codeID, dataSource, dataNote,
 * lastModifiedOn, answer:[{value}]}. `value` is a string; "" means no data.
 *
 * Overlap check (2026-09-30, origin/main 99acab523):
 *   - internet users %, mobile-cellular and fixed-broadband subscriptions per
 *     100 come from WDI IT.* (fetch-and-bake / refresh-from-live-apis);
 *   - 3G/4G/5G coverage, price baskets, international bandwidth per user,
 *     households with a computer and the sex/urban/rural internet-use cuts come
 *     from ITU_DH via Data360 (scripts/sources/gap/data360-specs.ts);
 *   - households with internet comes from CEPALSTAT (observatory.ts).
 * This module adds only series the corpus does not have:
 *   itu3_mobile_phone_ownership     codeID 28027 xHH18_IDI     (25 geos)
 *   itu3_imt_spectrum_licensed      codeID 33436 i271_spec_li  (18 fresh geos)
 *   itu3_mobile_broadband_per100    codeID 11632 i271mw / codeID 260 i61 x100
 * Mobile broadband is only in curated NSO files for MEX/PRY/PAN, not regionally.
 *
 * Rejected 2026-09-30: QoS throughput (34239 i146mwdl) mixes units across
 * countries (BRA reports ~3.9e12 "bits"), not comparable; ICT skills (37971)
 * and smartphone ownership (28318) have <8 LAC geos.
 *
 * Parser guard: `parseItuRows` throws if the body is not an array of rows in
 * the v3 shape or if the rows are for another code; `run()` logs loudly and
 * returns [] (the ingest contract forbids throwing out of run()).
 *
 * Vintage floor: a country whose newest point is older than
 * `currentYear - STALE_AFTER_YEARS` is dropped, never back-filled.
 * License: CC BY-NC-SA 3.0 IGO, attribution ITU (see src/lib/gap-sources-i).
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  BROWSER_UA, fetchText, ISO3_COUNTRIES, toSeries,
} from "../../lib";
import { STALE_AFTER_YEARS } from "../../../../src/lib/vintage";
import {
  ITU_V3_API, ITU_V3_CODES, ITU_V3_KEY, ituRecordUrl,
} from "./itu-datahub-v3.meta";

export const ITU_SOURCE_NAME = "UIT · World Telecommunication/ICT Indicators Database";
export const ITU_FIRST_YEAR = 2000;
const COUNTRY_FLOOR = 8;
const OURS = new Set<string>(ISO3_COUNTRIES);

/** codeID → the `code` string every row for it must carry. */
export const ITU_EXPECTED_CODE: Record<number, string> = {
  28027: "xHH18_IDI",
  33436: "i271_spec_li",
  11632: "i271mw",
  260: "i61",
};
export const POPULATION_CODE_ID = 260;

export function ituAllUrl(codeID: number): string {
  return `${ITU_V3_API}/data/bycode/${codeID}`;
}

/** iso3 → year → value */
export type ItuTable = Map<string, Map<number, number>>;

/**
 * Parse one /v3/data/bycode/{codeID} body into LAC-only year maps. Empty
 * strings, non-finite values, non-LAC ISO codes, disaggregated rows and years
 * before ITU_FIRST_YEAR are dropped. Throws when the body is not v3-shaped.
 */
export function parseItuRows(body: unknown, codeID: number): ItuTable {
  const expected = ITU_EXPECTED_CODE[codeID];
  if (!Array.isArray(body)) {
    throw new Error(`[itu-v3] parser guard: codeID ${codeID} body is not an array; API shape changed`);
  }
  if (body.length === 0) {
    throw new Error(`[itu-v3] parser guard: codeID ${codeID} returned 0 rows`);
  }
  const out: ItuTable = new Map();
  let shaped = 0;
  for (const r of body as any[]) {
    if (!r || typeof r !== "object" || !("dataYear" in r) || !("isoCode" in r) || !Array.isArray(r.answer)) continue;
    shaped++;
    if (expected && r.code !== expected) {
      throw new Error(`[itu-v3] parser guard: codeID ${codeID} row code "${r.code}" != "${expected}"`);
    }
    if (r.disaggregationGroup) continue;
    const iso = String(r.isoCode ?? "").toUpperCase();
    if (!OURS.has(iso)) continue;
    const year = Number(r.dataYear);
    if (!Number.isInteger(year) || year < ITU_FIRST_YEAR) continue;
    const raw = r.answer[0]?.value;
    if (raw == null || String(raw).trim() === "") continue;
    const v = Number(raw);
    if (!Number.isFinite(v)) continue;
    const years = out.get(iso) ?? new Map<number, number>();
    years.set(year, v);
    out.set(iso, years);
  }
  if (shaped === 0) {
    throw new Error(`[itu-v3] parser guard: codeID ${codeID} rows lack dataYear/isoCode/answer; API shape changed`);
  }
  return out;
}

/** Drop a country whose newest point is older than the vintage floor. */
export function freshOnly(s: SeriesPoint[], nowYear: number): SeriesPoint[] {
  if (s.length === 0) return s;
  return s[s.length - 1].year >= nowYear - STALE_AFTER_YEARS ? s : [];
}

export function seriesFromTable(t: ItuTable, nowYear: number, round = 2): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  const f = 10 ** round;
  for (const [iso, years] of t) {
    const s = freshOnly(
      toSeries([...years].map(([year, value]) => ({ year, value: Math.round(value * f) / f }))),
      nowYear,
    );
    if (s.length >= 2) out.set(iso, s);
  }
  return out;
}

/**
 * Active mobile-broadband subscriptions per 100 inhabitants: ITU subscriptions
 * / ITU population x 100, only for years where both published values exist.
 * A non-positive population or a ratio outside [0, 400] is dropped.
 */
export function perHundred(subs: ItuTable, pop: ItuTable, nowYear: number): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, years] of subs) {
    const p = pop.get(iso);
    if (!p) continue;
    const pts: SeriesPoint[] = [];
    for (const [year, n] of years) {
      const den = p.get(year);
      if (den == null || !(den > 0)) continue;
      const v = (n / den) * 100;
      if (v >= 0 && v <= 400) pts.push({ year, value: Math.round(v * 100) / 100 });
    }
    const s = freshOnly(toSeries(pts), nowYear);
    if (s.length >= 2) out.set(iso, s);
  }
  return out;
}

const urlFor = (codeID: number) => (iso3: string) => ituRecordUrl(codeID, iso3);

export const ITU_V3_SPECS: Record<"ownership" | "spectrum" | "mbb", IndicatorSpec> = {
  ownership: {
    id: "itu3_mobile_phone_ownership",
    label_es: "Personas que poseen un teléfono móvil",
    label_en: "Individuals who own a mobile phone",
    unit: "% de individuos",
    good_direction: "up",
    pillars: ["infraestructura", "cohesion-social-inclusion"],
    source_key: ITU_V3_KEY,
    source_name: ITU_SOURCE_NAME,
    citation_prefix: "itu3-mobown",
    source_url: urlFor(ITU_V3_CODES["itu3-mobown"]),
  },
  spectrum: {
    id: "itu3_imt_spectrum_licensed",
    label_es: "Espectro licenciado para sistemas IMT (móvil)",
    label_en: "Spectrum licensed for IMT (mobile) systems",
    unit: "MHz",
    good_direction: "up",
    pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
    source_key: ITU_V3_KEY,
    source_name: ITU_SOURCE_NAME,
    citation_prefix: "itu3-imtspec",
    source_url: urlFor(ITU_V3_CODES["itu3-imtspec"]),
  },
  mbb: {
    id: "itu3_mobile_broadband_per100",
    label_es: "Suscripciones activas de banda ancha móvil por cada 100 habitantes",
    label_en: "Active mobile-broadband subscriptions per 100 inhabitants",
    unit: "por 100 habitantes",
    good_direction: "up",
    pillars: ["infraestructura"],
    source_key: ITU_V3_KEY,
    source_name: ITU_SOURCE_NAME,
    citation_prefix: "itu3-mbb100",
    source_url: urlFor(ITU_V3_CODES["itu3-mbb100"]),
  },
};

/** Pure: parsed tables → indicators, enforcing the 8-country floor. */
export function buildItuV3Indicators(
  tables: Map<number, ItuTable>,
  nowYear: number,
  floor = COUNTRY_FLOOR,
): IndicatorData[] {
  const out: IndicatorData[] = [];
  const push = (spec: IndicatorSpec, byCountry: Map<string, SeriesPoint[]>) => {
    if (byCountry.size < floor) {
      console.warn(`  [itu-v3] ${spec.id}: ${byCountry.size} geos < ${floor}, skipped`);
      return;
    }
    out.push({ spec, byCountry });
  };
  const own = tables.get(ITU_V3_CODES["itu3-mobown"]);
  if (own) push(ITU_V3_SPECS.ownership, seriesFromTable(own, nowYear));
  const spec = tables.get(ITU_V3_CODES["itu3-imtspec"]);
  if (spec) push(ITU_V3_SPECS.spectrum, seriesFromTable(spec, nowYear, 0));
  const subs = tables.get(ITU_V3_CODES["itu3-mbb100"]);
  const pop = tables.get(POPULATION_CODE_ID);
  if (subs && pop) push(ITU_V3_SPECS.mbb, perHundred(subs, pop, nowYear));
  return out;
}

export const ITU_V3_FETCH_CODES = [
  ITU_V3_CODES["itu3-mobown"],
  ITU_V3_CODES["itu3-imtspec"],
  ITU_V3_CODES["itu3-mbb100"],
  POPULATION_CODE_ID,
] as const;

export const adapterItuDatahubV3: Adapter = {
  name: "ITU DataHub v3 (mobile ownership, IMT spectrum, mobile broadband)",
  run: async () => {
    const tables = new Map<number, ItuTable>();
    for (const code of ITU_V3_FETCH_CODES) {
      const text = await fetchText(ituAllUrl(code), { retries: 2, timeoutMs: 90_000, ua: BROWSER_UA });
      if (text == null) {
        console.warn(`  [itu-v3] fetch failed for codeID ${code}; indicator skipped`);
        continue;
      }
      try {
        tables.set(code, parseItuRows(JSON.parse(text), code));
      } catch (e) {
        console.error(`  [itu-v3] ${(e as Error).message}`);
      }
    }
    return buildItuV3Indicators(tables, new Date().getUTCFullYear());
  },
};
