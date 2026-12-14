/**
 * UCDP GED 26.1 · organized-violence deaths split by violence type (wave G).
 *
 * Keyless mirror of the token-gated UCDP API (`UCDP_API_TOKEN`): the same GED
 * event rows ship as a bulk CSV zip on UCDP's own host, CC BY 4.0
 * (https://ucdp.uu.se/downloads/). The API token would only add server-side
 * filtering, not data, so this path covers what the key would.
 *
 * What is NEW versus main: `adapterUCDP` in scripts/sources/adapters.ts already
 * ships the TOTAL (Σ best over all violence types) deaths and event counts
 * (`ucdp_organized_violence_{deaths,events}`). This module ships the cuts that
 * total hides, which matter for LATAM because almost none of its lethal
 * organized violence is state-based war:
 *   - non-state conflict deaths (type_of_violence = 2: cartel vs cartel, gang vs gang)
 *   - one-sided violence deaths (type_of_violence = 3: organized actor vs civilians)
 *   - civilian deaths (Σ deaths_civilians over all types)
 * State-based conflict (type 1) is NOT shipped: since 2000 only 5 of the 25
 * geos (COL ECU HTI PER VEN) record any state-based death, under the 8-country
 * floor. The adapter re-checks the floor at run time rather than hardcoding it.
 *
 * Aggregates only (country-year sums). No event rows, coordinates or actor
 * names leave this module. A country-year with no GED event is a real zero in
 * UCDP's coding, so series are 0-filled from 2000 to the last complete year,
 * exactly like the existing UCDP adapter.
 *
 * Parser guard: the header must carry every column this module reads, and the
 * re-summed per-type deaths must equal the Σ best total; any mismatch logs a
 * loud console.error and the adapter returns [] (never throws, never ships a
 * half-parsed file).
 *
 * Probe: bun run scripts/sources/gap/wave-e/probe-file.ts ../wave-g/ucdp-ged-violence-type.ts
 */
import {
  fetchBuffer,
  unzipFindCsv,
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
} from "../../lib";

export const UCDP_GED_VT_ZIP = "https://ucdp.uu.se/downloads/ged/ged261-csv.zip";
export const UCDP_GED_VT_CSV_NAME = "GEDEvent_v26_1.csv";
export const UCDP_VT_START_YEAR = 2000;
const MIN_COUNTRIES = 8;

/** Gleditsch-Ward country code (GED `country_id`) → Futuros ISO3. */
export const UCDP_VT_GW_TO_ISO3: Record<number, string> = {
  100: "COL", 101: "VEN", 140: "BRA", 70: "MEX", 135: "PER", 90: "GTM",
  91: "HND", 41: "HTI", 130: "ECU", 92: "SLV", 160: "ARG", 145: "BOL",
  51: "JAM", 150: "PRY", 94: "CRI", 93: "NIC", 95: "PAN", 110: "GUY",
  52: "TTO", 155: "CHL", 40: "CUB", 42: "DOM", 80: "BLZ", 115: "SUR", 165: "URY",
};
const ISO3_TO_GW: Record<string, number> = Object.fromEntries(
  Object.entries(UCDP_VT_GW_TO_ISO3).map(([gw, iso]) => [iso, Number(gw)]),
);

/** Per-country deep link: the UCDP country page for that Gleditsch-Ward code. */
export function ucdpVtCountryUrl(iso3: string): string {
  const gw = ISO3_TO_GW[iso3];
  return gw != null ? `https://ucdp.uu.se/country/${gw}` : "https://ucdp.uu.se/downloads/";
}

export const REQUIRED_COLUMNS = [
  "year", "type_of_violence", "country_id", "best", "deaths_civilians",
] as const;

export type GedMetric = "nonstate" | "onesided" | "statebased" | "civilians" | "total";
export interface GedAggregate {
  /** metric → iso3 → year → value */
  sums: Record<GedMetric, Map<string, Map<number, number>>>;
  rows: number;
  maxYear: number;
}

/**
 * Quote- and newline-aware single-pass CSV scan that keeps only the wanted
 * column indices. GED text fields (source_headline, where_description) carry
 * commas and embedded newlines, so a naive split would misalign columns.
 */
export function scanCsvColumns(
  text: string,
  wanted: number[],
  onRow: (cols: Record<number, string>) => void,
): void {
  const want = new Set(wanted);
  let field = "", inQ = false, idx = 0, rowNum = 0;
  let cols: Record<number, string> = {};
  const endField = () => { if (want.has(idx)) cols[idx] = field; field = ""; idx++; };
  const endRow = () => {
    endField();
    if (rowNum > 0) onRow(cols);
    cols = {}; idx = 0; rowNum++;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") endField();
    else if (c === "\n") endRow();
    else if (c === "\r") { /* skip */ }
    else field += c;
  }
  if (field.length || idx > 0) endRow();
}

/**
 * Parse the GED CSV text into country-year sums per violence type.
 * Returns null (and logs) when the header lacks a required column or the
 * per-type deaths fail to re-sum to the total: the parser guard.
 */
export function aggregateGedByType(text: string): GedAggregate | null {
  const nl = text.indexOf("\n");
  if (nl < 0) {
    console.error("[ucdp-ged-violence-type] parser guard: CSV has no header line");
    return null;
  }
  const header = text.slice(0, nl).replace(/\r$/, "").split(",").map((h) => h.replace(/^"|"$/g, ""));
  const ix: Record<string, number> = {};
  for (const c of REQUIRED_COLUMNS) {
    ix[c] = header.indexOf(c);
    if (ix[c] < 0) {
      console.error(`[ucdp-ged-violence-type] parser guard: GED header lost column "${c}" (schema changed upstream)`);
      return null;
    }
  }
  const mk = () => new Map<string, Map<number, number>>();
  const sums: GedAggregate["sums"] = {
    nonstate: mk(), onesided: mk(), statebased: mk(), civilians: mk(), total: mk(),
  };
  const add = (m: GedMetric, iso: string, year: number, v: number) => {
    const byYear = sums[m].get(iso) ?? new Map<number, number>();
    byYear.set(year, (byYear.get(year) ?? 0) + v);
    sums[m].set(iso, byYear);
  };
  let rows = 0, maxYear = 0, badType = 0;
  scanCsvColumns(text, Object.values(ix), (c) => {
    const year = parseInt(c[ix.year], 10);
    if (Number.isFinite(year) && year > maxYear) maxYear = year;
    const iso = UCDP_VT_GW_TO_ISO3[parseInt(c[ix.country_id], 10)];
    if (!iso || !Number.isFinite(year)) return;
    rows++;
    const best = Number(c[ix.best]);
    const civ = Number(c[ix.deaths_civilians]);
    const type = c[ix.type_of_violence];
    const metric: GedMetric | null =
      type === "1" ? "statebased" : type === "2" ? "nonstate" : type === "3" ? "onesided" : null;
    if (!metric) { badType++; return; }
    if (Number.isFinite(best)) { add(metric, iso, year, best); add("total", iso, year, best); }
    if (Number.isFinite(civ)) add("civilians", iso, year, civ);
  });
  if (badType > 0) {
    console.error(`[ucdp-ged-violence-type] parser guard: ${badType} LAC rows with type_of_violence outside {1,2,3}`);
    return null;
  }
  // Re-sum check: Σ over the three types must equal the total per country-year.
  for (const [iso, byYear] of sums.total) {
    for (const [year, tot] of byYear) {
      const parts = (["statebased", "nonstate", "onesided"] as const).reduce(
        (s, m) => s + (sums[m].get(iso)?.get(year) ?? 0), 0,
      );
      if (Math.abs(parts - tot) > 1e-6) {
        console.error(`[ucdp-ged-violence-type] parser guard: ${iso} ${year} types sum ${parts} != total ${tot}`);
        return null;
      }
    }
  }
  return { sums, rows, maxYear };
}

/**
 * 0-filled series for all 25 geos, startYear..lastYear. Returns null when fewer
 * than `minCountries` geos have ANY non-zero value (a 25-geo all-zero panel
 * would pass a naive size check while carrying no information).
 */
export function seriesFromAggregate(
  byIso: Map<string, Map<number, number>>,
  startYear: number,
  lastYear: number,
  minCountries = MIN_COUNTRIES,
): Map<string, SeriesPoint[]> | null {
  const out = new Map<string, SeriesPoint[]>();
  let informative = 0;
  for (const iso of Object.values(UCDP_VT_GW_TO_ISO3)) {
    const m = byIso.get(iso);
    const pts: SeriesPoint[] = [];
    let any = false;
    for (let y = startYear; y <= lastYear; y++) {
      const v = m?.get(y) ?? 0;
      if (v !== 0) any = true;
      pts.push({ year: y, value: v });
    }
    if (any) informative++;
    out.set(iso, pts);
  }
  return informative >= minCountries ? out : null;
}

const SPECS: Array<{ metric: GedMetric; spec: IndicatorData["spec"] }> = [
  {
    metric: "nonstate",
    spec: {
      id: "ucdp_nonstate_conflict_deaths",
      label_es: "Muertes en conflicto no estatal (UCDP)",
      label_en: "Non-state conflict deaths (UCDP)",
      unit: "muertes/año", good_direction: "down", pillars: ["seguridad"],
      source_key: "UCDP", source_name: "UCDP · Georeferenced Event Dataset",
      citation_prefix: "ucdp-ns-deaths", source_url: ucdpVtCountryUrl,
    },
  },
  {
    metric: "onesided",
    spec: {
      id: "ucdp_onesided_violence_deaths",
      label_es: "Muertes por violencia unilateral contra civiles (UCDP)",
      label_en: "One-sided violence deaths (UCDP)",
      unit: "muertes/año", good_direction: "down", pillars: ["seguridad"],
      source_key: "UCDP", source_name: "UCDP · Georeferenced Event Dataset",
      citation_prefix: "ucdp-os-deaths", source_url: ucdpVtCountryUrl,
    },
  },
  {
    metric: "civilians",
    spec: {
      id: "ucdp_civilian_deaths",
      label_es: "Muertes de civiles en violencia organizada (UCDP)",
      label_en: "Civilian deaths in organized violence (UCDP)",
      unit: "muertes/año", good_direction: "down", pillars: ["seguridad"],
      source_key: "UCDP", source_name: "UCDP · Georeferenced Event Dataset",
      citation_prefix: "ucdp-civ-deaths", source_url: ucdpVtCountryUrl,
    },
  },
  {
    // Kept in the spec list so the floor is re-checked every run; today it
    // fails the floor (5 geos) and is dropped.
    metric: "statebased",
    spec: {
      id: "ucdp_statebased_conflict_deaths",
      label_es: "Muertes en conflicto con participación estatal (UCDP)",
      label_en: "State-based conflict deaths (UCDP)",
      unit: "muertes/año", good_direction: "down", pillars: ["seguridad"],
      source_key: "UCDP", source_name: "UCDP · Georeferenced Event Dataset",
      citation_prefix: "ucdp-sb-deaths", source_url: ucdpVtCountryUrl,
    },
  },
];

/** Pure: aggregate → IndicatorData[] (floor-checked). */
export function indicatorsFromAggregate(
  agg: GedAggregate,
  currentYear = new Date().getUTCFullYear(),
): IndicatorData[] {
  // Last complete year: the file's own max year, never the running year.
  const lastYear = Math.min(agg.maxYear, currentYear - 1);
  const out: IndicatorData[] = [];
  for (const { metric, spec } of SPECS) {
    const byCountry = seriesFromAggregate(agg.sums[metric], UCDP_VT_START_YEAR, lastYear);
    if (!byCountry) {
      console.warn(`[ucdp-ged-violence-type] ${spec.id}: under the ${MIN_COUNTRIES}-country floor, skipped`);
      continue;
    }
    out.push({ spec, byCountry });
  }
  return out;
}

export const adapterUcdpGedViolenceType: Adapter = {
  name: "UCDP GED by violence type",
  run: async () => {
    const raw = await fetchBuffer(UCDP_GED_VT_ZIP, { timeoutMs: 180_000 });
    if (!raw) {
      console.warn("[ucdp-ged-violence-type] zip fetch failed");
      return [];
    }
    let csv: Buffer | null = null;
    try {
      csv = unzipFindCsv(Buffer.from(raw), (n) => n.endsWith(UCDP_GED_VT_CSV_NAME));
    } catch (e) {
      console.error(`[ucdp-ged-violence-type] unzip failed: ${(e as Error).message}`);
      return [];
    }
    if (!csv) {
      console.error(`[ucdp-ged-violence-type] parser guard: ${UCDP_GED_VT_CSV_NAME} not found in zip (version bumped?)`);
      return [];
    }
    const agg = aggregateGedByType(csv.toString("utf8"));
    if (!agg || agg.rows === 0) {
      if (agg) console.error("[ucdp-ged-violence-type] parser guard: zero LAC rows parsed");
      return [];
    }
    return indicatorsFromAggregate(agg);
  },
};
