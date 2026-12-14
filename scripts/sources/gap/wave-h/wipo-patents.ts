/**
 * WIPO IP Statistics Data Center · patent and trademark filings by applicant origin.
 *
 * Endpoint (keyless, found in the IP Statistics Data Center Angular bundle,
 * apiBaseUrl https://api.ipstatsdc.deda.prd.web1.wipo.int):
 *   GET /api/v1/public/ips-search/downloadCsv
 *       ?selectedTab=patent|trademark&indicator=<id>&reportType=13
 *       &fromYear=2000&toYear=2024&ipsOriSelValues=<ISO2>...&ipsTechSelValues=<type>...
 * GOTCHA: every call except /to-year answers HTTP 400 unless the request sends
 * `Accept-Language: en`. lib.ts fetchText cannot set that header, so this
 * module carries its own bounded fetch (timeout + retries, never throws).
 *
 * Indicators pulled (verified live 2026-09-30, DB "Last updated: May 2026",
 * /to-year = 2024):
 *   patent    10  "Total patent applications (direct and PCT national phase entries)"
 *                 report 13 (by origin), types 910 Total / 911 Resident / 912 Abroad
 *   patent   101  "Resident applications per million population (by origin)"
 *   trademark 30  "Total trademark applications (direct and via the Madrid system)"
 *                 report 13, type 910 Total (application count, NOT class count)
 *   trademark 104 "Resident class count per million population (by origin)"
 *
 * Honesty:
 *   - Blank CSV cells are missing values: dropped, never imputed.
 *   - Only the 25 Futuros ISO3 (ISO2 origin codes mapped via ISO2_TO_ISO3).
 *   - LATEST_YEAR_FLOOR: a country whose newest observation is older than 2024
 *     is omitted for that indicator (BOL stops at 2022, GUY is patchy). This
 *     keeps check-vintage's ratchet honest instead of shipping stale cells.
 *   - Coverage floor: fewer than 8 countries after the filters, skip.
 *   - Raw counts scale with country size, so they are `neutral` (excluded from
 *     the composite). Only the per-million-population series carry a direction.
 *
 * Overlap: the WB WDI mirror IP.PAT.RESD (`wb-ip-pat-*`) stops at 2021 and
 * covers residents only. These ids and the `wipo-pat-*` / `wipo-tm-*`
 * prefixes are distinct and do not prune it.
 *
 * License: WIPO Open Access Policy, new online content CC BY 4.0, reuse with
 * acknowledgement of WIPO as the source.
 */
import {
  ISO2_TO_ISO3, ISO3_COUNTRIES, ISO3_TO_ISO2, BROWSER_UA,
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  parseCsv, sleep, toSeries,
} from "../../lib";

export const WIPO_API =
  "https://api.ipstatsdc.deda.prd.web1.wipo.int/api/v1/public/ips-search";
export const WIPO_SPA = "https://www3.wipo.int/ipstats/ips-search/search-result";
export const WIPO_FROM_YEAR = 2000;
export const WIPO_TO_YEAR = 2024;
/** Newest observation must be at least this year for a country to ship. */
export const LATEST_YEAR_FLOOR = 2024;
const MIN_COUNTRIES = 8;

type Tab = "patent" | "trademark";

/** WIPO "Type" column values keyed by the ipsTechSelValues code. */
export const WIPO_TYPE_LABEL: Record<string, string> = {
  "910": "Total",
  "911": "Resident",
  "912": "Abroad",
};

interface WipoQuery {
  tab: Tab;
  indicator: number;
  /** ipsTechSelValues codes; empty for indicators without a Type split. */
  types: string[];
}

interface WipoPick {
  query: WipoQuery;
  /** Type label to read from the CSV; null when the CSV has no Type column. */
  type: string | null;
  /** Type code for the deep link (null = none). */
  typeCode: string | null;
  spec: Omit<IndicatorSpec, "source_url">;
}

const SOURCE_KEY = "WIPO_IPSTATS";
const SOURCE_NAME = "OMPI · WIPO IP Statistics Data Center";

const Q_PAT: WipoQuery = { tab: "patent", indicator: 10, types: ["910", "911", "912"] };
const Q_PAT_PC: WipoQuery = { tab: "patent", indicator: 101, types: [] };
const Q_TM: WipoQuery = { tab: "trademark", indicator: 30, types: ["910"] };
const Q_TM_PC: WipoQuery = { tab: "trademark", indicator: 104, types: [] };

export const PICKS: WipoPick[] = [
  {
    query: Q_PAT,
    type: "Total",
    typeCode: "910",
    spec: {
      id: "wipo_patent_apps_origin_total",
      label_es: "Solicitudes de patente por origen del solicitante (total, directas + fase nacional PCT)",
      label_en: "Patent applications by applicant origin (total, direct + PCT national phase)",
      unit: "solicitudes",
      good_direction: "neutral",
      pillars: ["innovacion-soberania-tecnologica"],
      source_key: SOURCE_KEY,
      source_name: SOURCE_NAME,
      citation_prefix: "wipo-pat-tot",
    },
  },
  {
    query: Q_PAT,
    type: "Resident",
    typeCode: "911",
    spec: {
      id: "wipo_patent_apps_resident",
      label_es: "Solicitudes de patente de residentes (en la oficina nacional)",
      label_en: "Resident patent applications (at the national office)",
      unit: "solicitudes",
      good_direction: "neutral",
      pillars: ["innovacion-soberania-tecnologica"],
      source_key: SOURCE_KEY,
      source_name: SOURCE_NAME,
      citation_prefix: "wipo-pat-res",
    },
  },
  {
    query: Q_PAT,
    type: "Abroad",
    typeCode: "912",
    spec: {
      id: "wipo_patent_apps_abroad",
      label_es: "Solicitudes de patente de residentes presentadas en el extranjero",
      label_en: "Patent applications filed abroad by residents",
      unit: "solicitudes",
      good_direction: "neutral",
      pillars: ["innovacion-soberania-tecnologica"],
      source_key: SOURCE_KEY,
      source_name: SOURCE_NAME,
      citation_prefix: "wipo-pat-abr",
    },
  },
  {
    query: Q_PAT_PC,
    type: null,
    typeCode: null,
    spec: {
      id: "wipo_patent_resident_per_million",
      label_es: "Solicitudes de patente de residentes por millón de habitantes",
      label_en: "Resident patent applications per million population",
      unit: "solicitudes por millón hab.",
      good_direction: "up",
      pillars: ["innovacion-soberania-tecnologica"],
      source_key: SOURCE_KEY,
      source_name: SOURCE_NAME,
      citation_prefix: "wipo-pat-rpm",
    },
  },
  {
    query: Q_TM,
    type: "Total",
    typeCode: "910",
    spec: {
      id: "wipo_trademark_apps_origin_total",
      label_es: "Solicitudes de marca por origen del solicitante (total, directas + sistema de Madrid)",
      label_en: "Trademark applications by applicant origin (total, direct + Madrid system)",
      unit: "solicitudes",
      good_direction: "neutral",
      pillars: ["innovacion-soberania-tecnologica", "trabajo-economia"],
      source_key: SOURCE_KEY,
      source_name: SOURCE_NAME,
      citation_prefix: "wipo-tm-tot",
    },
  },
  {
    query: Q_TM_PC,
    type: null,
    typeCode: null,
    spec: {
      id: "wipo_trademark_resident_class_per_million",
      label_es: "Clases de marca solicitadas por residentes por millón de habitantes",
      label_en: "Resident trademark class count per million population",
      unit: "clases por millón hab.",
      good_direction: "up",
      pillars: ["innovacion-soberania-tecnologica", "trabajo-economia"],
      source_key: SOURCE_KEY,
      source_name: SOURCE_NAME,
      citation_prefix: "wipo-tm-rpm",
    },
  },
];

function isoParams(): string {
  return ISO3_COUNTRIES.map((iso) => ISO3_TO_ISO2[iso])
    .filter(Boolean)
    .map((iso2) => `&ipsOriSelValues=${iso2}`)
    .join("");
}

/** API CSV URL for one query block (all 25 origins in one request). */
export function wipoCsvUrl(q: WipoQuery): string {
  const types = q.types.map((t) => `&ipsTechSelValues=${t}`).join("");
  return (
    `${WIPO_API}/downloadCsv?selectedTab=${q.tab}&indicator=${q.indicator}` +
    `&reportType=13&fromYear=${WIPO_FROM_YEAR}&toYear=${WIPO_TO_YEAR}` +
    isoParams() + types
  );
}

/**
 * Per-country deep link into the WIPO IP Statistics Data Center result view
 * (one origin, one indicator, one type). Strictly more specific than url_root.
 */
export function wipoCountryUrl(
  tab: Tab,
  indicator: number,
  iso3: string,
  typeCode: string | null = null,
): string {
  const iso2 = ISO3_TO_ISO2[iso3] ?? iso3;
  const t = typeCode ? `&ipsTechSelValues=${typeCode}` : "";
  return (
    `${WIPO_SPA}?selectedTab=${tab}&indicator=${indicator}&reportType=13` +
    `&fromYear=${WIPO_FROM_YEAR}&toYear=${WIPO_TO_YEAR}&ipsOriSelValues=${iso2}${t}`
  );
}

export interface WipoRow {
  iso3: string;
  type: string | null;
  points: Array<{ year: number; value: number | null }>;
}

/**
 * Parse a WIPO downloadCsv body. Skips the preamble (IP right, indicator,
 * "Source: WIPO statistics database. Last updated: ..."), finds the
 * `Origin,Origin (Code),...` header, and keeps only Futuros origins.
 * Blank cells become null (dropped later by toSeries).
 */
export function parseWipoCsv(text: string): WipoRow[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const hdrIdx = lines.findIndex((l) => l.startsWith("Origin,"));
  if (hdrIdx < 0) return [];
  const recs = parseCsv(lines.slice(hdrIdx).join("\n"));
  const allowed = new Set<string>(ISO3_COUNTRIES as readonly string[]);
  const out: WipoRow[] = [];
  for (const r of recs) {
    const iso2 = String(r["Origin (Code)"] ?? "").trim().toUpperCase();
    const iso3 = ISO2_TO_ISO3[iso2];
    if (!iso3 || !allowed.has(iso3)) continue;
    const points: WipoRow["points"] = [];
    for (const [k, raw] of Object.entries(r)) {
      if (!/^\d{4}$/.test(k)) continue;
      const s = String(raw ?? "").trim().replace(/,/g, "");
      const v = s === "" ? null : Number(s);
      points.push({ year: Number(k), value: v != null && Number.isFinite(v) ? v : null });
    }
    const type = "Type" in r ? String(r.Type).trim() : null;
    out.push({ iso3, type, points });
  }
  return out;
}

/**
 * Collapse parsed rows into a by-country series for one Type (or the whole
 * CSV when `type` is null). Applies minPoints and the latest-year floor.
 */
export function seriesFromWipoRows(
  rows: WipoRow[],
  type: string | null,
  opts: { minPoints?: number; latestYearFloor?: number } = {},
): Map<string, SeriesPoint[]> {
  const { minPoints = 2, latestYearFloor = LATEST_YEAR_FLOOR } = opts;
  const out = new Map<string, SeriesPoint[]>();
  for (const r of rows) {
    if (type != null && r.type !== type) continue;
    const series = toSeries(r.points);
    if (series.length < minPoints) continue;
    if (series[series.length - 1].year < latestYearFloor) continue;
    out.set(r.iso3, series);
  }
  return out;
}

/** Bounded GET with the mandatory Accept-Language header. Never throws. */
async function fetchWipoCsv(url: string, retries = 2, timeoutMs = 60_000): Promise<string | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "Accept-Language": "en", "User-Agent": BROWSER_UA, Accept: "text/csv,*/*" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return await res.text();
      if (attempt === retries) {
        console.warn(`  [wipo] HTTP ${res.status} ${url.slice(0, 110)}`);
        return null;
      }
    } catch (e) {
      if (attempt === retries) {
        console.warn(`  [wipo] fetch failed ${url.slice(0, 110)}: ${(e as Error).message}`);
        return null;
      }
    }
    await sleep(750 * (attempt + 1));
  }
  return null;
}

export const adapterWipoPatents: Adapter = {
  name: "WIPO IP statistics (patents + trademarks by origin)",
  run: async () => {
    const out: IndicatorData[] = [];
    const cache = new Map<string, WipoRow[] | null>();
    for (const pick of PICKS) {
      const url = wipoCsvUrl(pick.query);
      if (!cache.has(url)) {
        const text = await fetchWipoCsv(url);
        const rows = text ? parseWipoCsv(text) : null;
        cache.set(url, rows && rows.length ? rows : null);
      }
      const rows = cache.get(url);
      if (!rows) {
        console.warn(`  [wipo] ${pick.spec.id}: no rows · honest empty`);
        continue;
      }
      const byCountry = seriesFromWipoRows(rows, pick.type);
      if (byCountry.size < MIN_COUNTRIES) {
        console.warn(`  [wipo] ${pick.spec.id}: only ${byCountry.size} countries · skipped`);
        continue;
      }
      const { tab, indicator } = pick.query;
      const typeCode = pick.typeCode;
      out.push({
        spec: {
          ...pick.spec,
          source_url: (iso3: string) => wipoCountryUrl(tab, indicator, iso3, typeCode),
        },
        byCountry,
      });
    }
    return out;
  },
};
