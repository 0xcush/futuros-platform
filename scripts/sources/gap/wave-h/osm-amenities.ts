/**
 * OpenStreetMap amenity density · Geofabrik taginfo (country_series, wave H).
 *
 * What it measures: how many hospitals, clinics, schools and bank branches are
 * MAPPED in OpenStreetMap per 100,000 inhabitants, per country, at each
 * year-end. This is a mapping-coverage lens as much as a facilities count
 * (PER has ~712 hospitals but ~47k schools mapped; GTM only ~1.3k schools), so
 * every indicator ships `good_direction: "neutral"` and stays out of the
 * composite. It must be labelled as "mapeados en OSM", never as a census of
 * facilities.
 *
 * Upstream (keyless, verified live 2026-09-30):
 *   GET https://taginfo.geofabrik.de/<region>/api/4/tag/chronology?key=amenity&value=<v>
 *     → daily NET deltas (nodes/ways/relations added minus removed) since the
 *       first edit in that Geofabrik extract. Cumulative sum through Dec 31 of
 *       year Y = objects carrying the tag at the end of Y.
 *   GET https://taginfo.geofabrik.de/<region>/api/4/tag/stats?key=amenity&value=<v>
 *     → current total; used ONLY as a reconciliation guard (chronology sum must
 *       match within RECONCILE_TOLERANCE (or RECONCILE_ABS_SLACK objects) or the country is dropped, never patched).
 *   Denominator: World Bank WDI SP.POP.TOTL (same year). A year without a WDI
 *   population is dropped, never extrapolated; the running year (partial) is
 *   never emitted.
 *
 * Coverage: 22 of 25 Futuros geos. NOT covered, honestly:
 *   - HTI + DOM: Geofabrik publishes one combined `haiti-and-domrep` extract,
 *     which cannot be split per country here.
 *   - TTO: no Geofabrik taginfo extract (Overpass would be needed).
 *
 * License: ODbL 1.0, © OpenStreetMap contributors. Per-country count tables are
 * a derived database under ODbL share-alike, so the SourceMeta carries
 * license "share-alike" and the methodology states the attribution.
 *
 * Citation prefixes `osm-amenity-<tag>` (never a bare `osm-`) so ingest's
 * prefix pruning cannot touch any other OSM-derived source later.
 */
import {
  ISO3_COUNTRIES,
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  mapLimit, toSeries,
} from "../../lib";

/** Descriptive UA: OSM-family services reject bare browser UAs (Overpass 406). */
export const OSM_UA =
  "FuturosIngest/1.0 (+https://futuros.xyz; open-data research, ODbL attribution kept)";

export const TAGINFO_ROOT = "https://taginfo.geofabrik.de";

/** First year emitted. LAC OSM amenity mapping before 2010 is near-empty. */
export const OSM_START_YEAR = 2010;

/** Max relative gap between chronology cumulative sum and the stats total. */
export const RECONCILE_TOLERANCE = 0.02;
/** Absolute slack for tiny counts (JAM hospitals 49 vs 46 is 3 objects, not drift). */
export const RECONCILE_ABS_SLACK = 3;

/** Futuros ISO3 → Geofabrik taginfo region id (one extract == one country). */
export const OSM_TAGINFO_REGION: Readonly<Record<string, string>> = {
  ARG: "south-america:argentina",
  BLZ: "central-america:belize",
  BOL: "south-america:bolivia",
  BRA: "south-america:brazil",
  CHL: "south-america:chile",
  COL: "south-america:colombia",
  CRI: "central-america:costa-rica",
  CUB: "central-america:cuba",
  ECU: "south-america:ecuador",
  GTM: "central-america:guatemala",
  GUY: "south-america:guyana",
  HND: "central-america:honduras",
  JAM: "central-america:jamaica",
  MEX: "north-america:mexico",
  NIC: "central-america:nicaragua",
  PAN: "central-america:panama",
  PER: "south-america:peru",
  PRY: "south-america:paraguay",
  SLV: "central-america:el-salvador",
  SUR: "south-america:suriname",
  URY: "south-america:uruguay",
  VEN: "south-america:venezuela",
  // HTI, DOM: combined `central-america:haiti-and-domrep` extract, not splittable.
  // TTO: no Geofabrik taginfo extract.
};

export type OsmAmenity = "hospital" | "clinic" | "school" | "bank";

interface AmenityPick {
  value: OsmAmenity;
  spec: Omit<IndicatorSpec, "source_url">;
}

const SOURCE_NAME = "OpenStreetMap (© colaboradores de OSM, ODbL) · Geofabrik taginfo";

export const OSM_AMENITY_PICKS: AmenityPick[] = [
  {
    value: "hospital",
    spec: {
      id: "osm_hospitals_per100k",
      label_es: "Hospitales mapeados en OSM por 100.000 hab.",
      label_en: "Hospitals mapped in OpenStreetMap per 100,000 people",
      unit: "por 100.000 hab.",
      good_direction: "neutral",
      pillars: ["salud"],
      source_key: "OSM_GEOFABRIK",
      source_name: SOURCE_NAME,
      citation_prefix: "osm-amenity-hospital",
    },
  },
  {
    value: "clinic",
    spec: {
      id: "osm_clinics_per100k",
      label_es: "Clínicas y centros de salud mapeados en OSM por 100.000 hab.",
      label_en: "Clinics and health centres mapped in OpenStreetMap per 100,000 people",
      unit: "por 100.000 hab.",
      good_direction: "neutral",
      pillars: ["salud"],
      source_key: "OSM_GEOFABRIK",
      source_name: SOURCE_NAME,
      citation_prefix: "osm-amenity-clinic",
    },
  },
  {
    value: "school",
    spec: {
      id: "osm_schools_per100k",
      label_es: "Escuelas mapeadas en OSM por 100.000 hab.",
      label_en: "Schools mapped in OpenStreetMap per 100,000 people",
      unit: "por 100.000 hab.",
      good_direction: "neutral",
      pillars: ["educacion"],
      source_key: "OSM_GEOFABRIK",
      source_name: SOURCE_NAME,
      citation_prefix: "osm-amenity-school",
    },
  },
  {
    value: "bank",
    spec: {
      id: "osm_banks_per100k",
      label_es: "Sucursales bancarias mapeadas en OSM por 100.000 hab.",
      label_en: "Bank branches mapped in OpenStreetMap per 100,000 people",
      unit: "por 100.000 hab.",
      good_direction: "neutral",
      pillars: ["cohesion-social-inclusion"],
      source_key: "OSM_GEOFABRIK",
      source_name: SOURCE_NAME,
      citation_prefix: "osm-amenity-bank",
    },
  },
];

// ─── URL builders ────────────────────────────────────────────────────────────

/** Per-country, per-tag taginfo page (the citation deep link). */
export function osmAmenityUrl(iso3: string, value: OsmAmenity): string {
  const region = OSM_TAGINFO_REGION[iso3];
  return region
    ? `${TAGINFO_ROOT}/${region}/tags/amenity=${value}#chronology`
    : // Uncovered geos never receive a value; the tag definition keeps the
      // helper total without pointing at another country's extract.
      `https://wiki.openstreetmap.org/wiki/Tag:amenity%3D${value}`;
}

export function osmChronologyApiUrl(region: string, value: OsmAmenity): string {
  return `${TAGINFO_ROOT}/${region}/api/4/tag/chronology?key=amenity&value=${value}`;
}

export function osmStatsApiUrl(region: string, value: OsmAmenity): string {
  return `${TAGINFO_ROOT}/${region}/api/4/tag/stats?key=amenity&value=${value}`;
}

export function wdiPopulationApiUrl(fromYear: number, toYear: number): string {
  const isoList = [...ISO3_COUNTRIES].join(";");
  return (
    `https://api.worldbank.org/v2/country/${isoList}/indicator/SP.POP.TOTL` +
    `?format=json&per_page=2000&date=${fromYear}:${toYear}`
  );
}

// ─── Pure parsers ────────────────────────────────────────────────────────────

export interface ChronologyRow {
  date?: string;
  nodes?: number;
  ways?: number;
  relations?: number;
}

export interface StatsRow {
  type?: string;
  count?: number;
}

/** Sum of every daily net delta (should equal the current stats total). */
export function chronologyTotal(rows: ChronologyRow[]): number {
  let s = 0;
  for (const r of rows) s += (r.nodes ?? 0) + (r.ways ?? 0) + (r.relations ?? 0);
  return s;
}

/** Current total from a /tag/stats payload (`type: "all"`), or null. */
export function statsAllCount(rows: StatsRow[] | undefined | null): number | null {
  const all = (rows ?? []).find((r) => r.type === "all");
  return all && Number.isFinite(all.count) ? Number(all.count) : null;
}

/**
 * Year-end cumulative counts from chronology deltas.
 * Emits years in [max(fromYear, first year with an object), lastCompleteYear].
 * `lastCompleteYear` must be < the `data_until` year unless data_until is
 * Dec 31 · the running year is never emitted. Negative cumulatives (should not
 * happen) abort the series rather than being clamped.
 */
export function yearEndCounts(
  rows: ChronologyRow[],
  fromYear: number,
  lastCompleteYear: number,
): SeriesPoint[] {
  const sorted = rows
    .filter((r) => typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date))
    .sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0));
  if (!sorted.length) return [];
  const firstYear = parseInt(sorted[0].date!.slice(0, 4), 10);
  const out: SeriesPoint[] = [];
  let cum = 0;
  let i = 0;
  for (let y = firstYear; y <= lastCompleteYear; y++) {
    const cutoff = `${y}-12-31`;
    while (i < sorted.length && sorted[i].date! <= cutoff) {
      const r = sorted[i++];
      cum += (r.nodes ?? 0) + (r.ways ?? 0) + (r.relations ?? 0);
    }
    if (cum < 0) return [];
    if (y >= fromYear && cum > 0) out.push({ year: y, value: cum });
  }
  return out;
}

/** Last full calendar year covered by a taginfo `data_until` timestamp. */
export function lastCompleteYear(dataUntil: string | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dataUntil ?? "");
  if (!m) return null;
  const y = parseInt(m[1], 10);
  return m[2] === "12" && m[3] === "31" ? y : y - 1;
}

export function reconciles(chronTotal: number, statsCount: number | null, tol = RECONCILE_TOLERANCE): boolean {
  if (statsCount == null || statsCount <= 0) return false;
  return Math.abs(chronTotal - statsCount) <= Math.max(tol * statsCount, RECONCILE_ABS_SLACK);
}

interface WbRow {
  countryiso3code?: string;
  date?: string;
  value?: number | null;
}

/** WDI rows → iso3 → year → population (LAC Futuros geos only, nulls dropped). */
export function populationFromWbRows(rows: WbRow[]): Map<string, Map<number, number>> {
  const out = new Map<string, Map<number, number>>();
  const allowed = new Set<string>(ISO3_COUNTRIES as readonly string[]);
  for (const r of rows) {
    const iso = String(r.countryiso3code ?? "").trim().toUpperCase();
    if (!allowed.has(iso)) continue;
    const year = parseInt(String(r.date), 10);
    const v = r.value;
    if (!Number.isFinite(year) || v == null || !Number.isFinite(v) || v <= 0) continue;
    const m = out.get(iso) ?? new Map<number, number>();
    m.set(year, Number(v));
    out.set(iso, m);
  }
  return out;
}

/** counts ÷ same-year population × 100k; years without population are dropped. */
export function per100k(counts: SeriesPoint[], pop: Map<number, number> | undefined): SeriesPoint[] {
  if (!pop) return [];
  return toSeries(
    counts.map((c) => {
      const p = pop.get(c.year);
      return { year: c.year, value: p ? Math.round((c.value / p) * 1e5 * 100) / 100 : null };
    }),
  );
}

// ─── Fetch (own UA, bounded timeout, never throws) ──────────────────────────

async function getJson<T>(url: string, timeoutMs = 90_000, retries = 2): Promise<T | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": OSM_UA },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return (await res.json()) as T;
    } catch {
      // fall through to backoff
    }
    if (attempt < retries) await new Promise((r) => setTimeout(r, 3_000 * (attempt + 1)));
  }
  return null;
}

interface ChronologyPayload { data_until?: string; data?: ChronologyRow[] }
interface StatsPayload { data_until?: string; data?: StatsRow[] }

export const adapterOsmAmenities: Adapter = {
  name: "OpenStreetMap amenities (Geofabrik taginfo)",
  run: async () => {
    const out: IndicatorData[] = [];
    const wb = await getJson<[unknown, WbRow[] | null]>(
      wdiPopulationApiUrl(OSM_START_YEAR, new Date().getUTCFullYear()),
      60_000,
    );
    const popRows = Array.isArray(wb) ? (wb[1] ?? []) : [];
    const pop = populationFromWbRows(popRows);
    if (pop.size < 8) {
      console.warn(`  [osm-amenities] WDI population returned ${pop.size} geos · honest empty`);
      return [];
    }

    const isos = Object.keys(OSM_TAGINFO_REGION);
    for (const pick of OSM_AMENITY_PICKS) {
      const results = await mapLimit(isos, 3, async (iso3) => {
        const region = OSM_TAGINFO_REGION[iso3];
        const chron = await getJson<ChronologyPayload>(osmChronologyApiUrl(region, pick.value));
        if (!chron?.data?.length) {
          console.warn(`  [osm-amenities] ${iso3} ${pick.value}: chronology empty or unavailable upstream · skipped`);
          return null;
        }
        const stats = await getJson<StatsPayload>(osmStatsApiUrl(region, pick.value), 30_000);
        const total = chronologyTotal(chron.data);
        const current = statsAllCount(stats?.data);
        if (!reconciles(total, current)) {
          console.warn(
            `  [osm-amenities] ${iso3} ${pick.value}: chronology ${total} vs stats ${current} · not reconciled, skipped`,
          );
          return null;
        }
        const lastYear = lastCompleteYear(chron.data_until);
        if (lastYear == null) return null;
        const series = per100k(yearEndCounts(chron.data, OSM_START_YEAR, lastYear), pop.get(iso3));
        return series.length >= 2 ? ([iso3, series] as const) : null;
      });
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const r of results) if (r) byCountry.set(r[0], r[1]);
      if (byCountry.size < 8) {
        console.warn(`  [osm-amenities] amenity=${pick.value}: only ${byCountry.size} countries · skipped`);
        continue;
      }
      out.push({
        spec: { ...pick.spec, source_url: (iso3: string) => osmAmenityUrl(iso3, pick.value) },
        byCountry,
      });
    }
    return out;
  },
};
