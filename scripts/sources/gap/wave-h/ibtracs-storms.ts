/**
 * NOAA NCEI IBTrACS v04r01 · tropical-cyclone exposure per country and season.
 *
 * Keyless open CSVs (US federal data, public domain; WMO RSMC tracks under the
 * WMO data policy, free redistribution with attribution). Verified 2026-09-30:
 *   https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.{NA,EP,SA}.list.v04r01.csv
 *   NA 57 MB / 127k rows, EP 47 MB / 101k rows, SA 56 KB. HTTP 200 with a browser UA.
 * Citation requested: Knapp et al. (2010) BAMS 91:363-376; dataset DOI 10.25921/82ty-9e16.
 *
 * IBTrACS has NO country field, so geography is assigned here:
 *   - Track points (3-hourly, main + PROVISIONAL tracks; spur tracks dropped) are
 *     tested against the 25 Futuros country polygons shipped in
 *     public/geo/boundaries/countries.geojson (Natural Earth 50m v5, CC0).
 *   - Distance = 0 inside the polygon, otherwise the minimum great-circle-ish
 *     distance to the polygon boundary (local equirectangular projection,
 *     < 0.5% error at 100 km).
 *   - Wind = USA_WIND (1-min, kt) and WMO_WIND when USA_WIND is blank. NATURE
 *     ET (extratropical) and DS (disturbance) points never count.
 *
 * Three indicators, all counted as UNIQUE storms (SID) per country per SEASON:
 *   ibtracs_storms_ts_within_100km  · any point with wind >= 34 kt within 100 km
 *   ibtracs_hurricanes_within_100km · any point with wind >= 64 kt within 100 km
 *   ibtracs_landfalls               · the storm CENTRE touched this country's land
 *       (polygon, 10 km coastline tolerance) at wind >= 34 kt: every fix plus 12
 *       interpolated positions along each 3-hour segment are tested, so a fast
 *       crossing between two offshore fixes still counts.
 *   Why not IBTrACS DIST2LAND/LANDFALL alone: they flag contact with ANY land
 *   (cays, the Caymans, the Bahamas) and carry no country, so the first contact
 *   is often not the Futuros country (measured: Rafael 2024 over western Cuba
 *   was missed by a LANDFALL=0 transition rule). The geometric rule is exact to
 *   the Natural Earth 50m coastline.
 *
 * Honesty choices:
 *   - Seasons 1980..(current year - 1): satellite-era homogeneous, full seasons
 *     only (the running season is a partial year and is never shipped).
 *   - A zero inside an exposed country's series is a measurement (IBTrACS is a
 *     complete census of these basins), not an imputation. Countries with no
 *     qualifying storm in the whole window (southern cone, Andes) get NO series:
 *     their structural zero would be hazard trivia, not information.
 *   - good_direction "neutral": hazard exposure, not performance, so it stays
 *     out of the composite.
 *   - Storms crossing basins appear in both NA and EP files; points are
 *     de-duplicated by (SID, ISO_TIME).
 */
import fs from "node:fs";
import path from "node:path";
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  BROWSER_UA, ISO3_COUNTRIES,
} from "../../lib";

export const IBTRACS_CSV_ROOT =
  "https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv";

export const IBTRACS_BASINS = ["NA", "EP", "SA"] as const;
export type IbtracsBasin = (typeof IBTRACS_BASINS)[number];

export function ibtracsBasinUrl(basin: IbtracsBasin): string {
  return `${IBTRACS_CSV_ROOT}/ibtracs.${basin}.list.v04r01.csv`;
}

/**
 * The basin file that carries most of each country's storms. Values combine
 * NA + EP + SA; the citation deep-links the dominant basin's file.
 */
export const IBTRACS_DOMINANT_BASIN: Record<string, IbtracsBasin> = {
  MEX: "EP", SLV: "EP", GTM: "EP",
  BRA: "SA", ARG: "SA", URY: "SA",
};

export function ibtracsUrl(iso3: string): string {
  return ibtracsBasinUrl(IBTRACS_DOMINANT_BASIN[iso3] ?? "NA");
}

export const FIRST_SEASON = 1980;
export const TS_KT = 34;
export const HU_KT = 64;
export const RADIUS_KM = 100;
export const LANDFALL_TOL_KM = 10;
const KM_PER_DEG = 111.195;

// ───────────────────────── geometry ─────────────────────────

type Ring = Array<[number, number]>; // [lon, lat]
export interface CountryShape {
  iso3: string;
  /** polygons → rings (first = outer, rest = holes) */
  polygons: Ring[][];
  bbox: [number, number, number, number]; // minLon, minLat, maxLon, maxLat
}

export function shapesFromGeojson(gj: {
  features: Array<{ properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }>;
}): CountryShape[] {
  const allowed = new Set<string>(ISO3_COUNTRIES);
  const out: CountryShape[] = [];
  for (const f of gj.features ?? []) {
    const iso3 = String(f.properties?.iso_a3 ?? "").toUpperCase();
    if (!allowed.has(iso3) || !f.geometry) continue;
    const polys: Ring[][] =
      f.geometry.type === "Polygon"
        ? [f.geometry.coordinates as Ring[]]
        : f.geometry.type === "MultiPolygon"
          ? (f.geometry.coordinates as Ring[][])
          : [];
    if (!polys.length) continue;
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
    for (const poly of polys) for (const ring of poly) for (const [lon, lat] of ring) {
      if (lon < minLon) minLon = lon; if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat; if (lat > maxLat) maxLat = lat;
    }
    out.push({ iso3, polygons: polys, bbox: [minLon, minLat, maxLon, maxLat] });
  }
  return out;
}

function ringContains(ring: Ring, lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Approximate km from (lon,lat) to the country; 0 when inside. `cap` short-circuits by bbox. */
export function distanceToShapeKm(shape: CountryShape, lon: number, lat: number, cap = Infinity): number {
  const kx = Math.cos((lat * Math.PI) / 180) * KM_PER_DEG;
  const [a, b, c, d] = shape.bbox;
  const dxBox = lon < a ? (a - lon) * kx : lon > c ? (lon - c) * kx : 0;
  const dyBox = lat < b ? (b - lat) * KM_PER_DEG : lat > d ? (lat - d) * KM_PER_DEG : 0;
  if (Math.hypot(dxBox, dyBox) > cap) return Infinity;
  for (const poly of shape.polygons) {
    if (!ringContains(poly[0], lon, lat)) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) if (ringContains(poly[h], lon, lat)) { inHole = true; break; }
    if (!inHole) return 0;
  }
  let best = Infinity;
  for (const poly of shape.polygons) for (const ring of poly) {
    for (let i = 0; i + 1 < ring.length; i++) {
      const x1 = (ring[i][0] - lon) * kx, y1 = (ring[i][1] - lat) * KM_PER_DEG;
      const x2 = (ring[i + 1][0] - lon) * kx, y2 = (ring[i + 1][1] - lat) * KM_PER_DEG;
      const dx = x2 - x1, dy = y2 - y1;
      const L = dx * dx + dy * dy;
      let t = L > 0 ? -(x1 * dx + y1 * dy) / L : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const px = x1 + t * dx, py = y1 + t * dy;
      const dd = px * px + py * py;
      if (dd < best) best = dd;
    }
  }
  return Math.sqrt(best);
}

// ───────────────────────── parsing ─────────────────────────

export interface TrackPoint {
  sid: string;
  season: number;
  time: string;
  nature: string;
  lat: number;
  lon: number;
  /** null when both USA_WIND and WMO_WIND are blank */
  wind: number | null;
  dist2land: number | null;
  landfall: number | null;
}

export interface IbtracsColumns {
  SID: number; SEASON: number; ISO_TIME: number; NATURE: number; LAT: number; LON: number;
  WMO_WIND: number; TRACK_TYPE: number; DIST2LAND: number; LANDFALL: number; USA_WIND: number;
}

export function columnsFromHeader(header: string): IbtracsColumns | null {
  const cols = header.trim().split(",");
  const need = [
    "SID", "SEASON", "ISO_TIME", "NATURE", "LAT", "LON", "WMO_WIND", "TRACK_TYPE",
    "DIST2LAND", "LANDFALL", "USA_WIND",
  ] as const;
  const out: Record<string, number> = {};
  for (const n of need) {
    const i = cols.indexOf(n);
    if (i < 0) return null;
    out[n] = i;
  }
  return out as unknown as IbtracsColumns;
}

function num(s: string | undefined): number | null {
  const t = (s ?? "").trim();
  if (t === "") return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** Region of interest: Caribbean, Central America, Mexico, northern and eastern South America. */
const ROI = { minLat: -45, maxLat: 36, minLon: -125, maxLon: -25 };

/**
 * One CSV line → TrackPoint, or null when the row is the units line, a spur
 * track, outside [FIRST_SEASON, lastSeason], or outside the region of interest.
 */
export function parseIbtracsLine(line: string, c: IbtracsColumns, lastSeason: number): TrackPoint | null {
  const f = line.split(",");
  if (f.length <= c.USA_WIND) return null;
  const tt = f[c.TRACK_TYPE].trim();
  if (tt !== "main" && tt !== "PROVISIONAL") return null;
  const season = num(f[c.SEASON]);
  if (season == null || season < FIRST_SEASON || season > lastSeason) return null;
  const lat = num(f[c.LAT]);
  let lon = num(f[c.LON]);
  if (lat == null || lon == null) return null;
  if (lon > 180) lon -= 360;
  if (lat < ROI.minLat || lat > ROI.maxLat || lon < ROI.minLon || lon > ROI.maxLon) return null;
  const usa = num(f[c.USA_WIND]);
  const wmo = num(f[c.WMO_WIND]);
  return {
    sid: f[c.SID].trim(),
    season,
    time: f[c.ISO_TIME].trim(),
    nature: f[c.NATURE].trim(),
    lat, lon,
    wind: usa ?? wmo,
    dist2land: num(f[c.DIST2LAND]),
    landfall: num(f[c.LANDFALL]),
  };
}

/** Parses a whole CSV text (fixtures / small files). Streaming ingest uses the same line parser. */
export function parseIbtracsCsv(text: string, lastSeason: number): TrackPoint[] {
  const lines = text.split(/\r?\n/);
  const c = columnsFromHeader(lines[0] ?? "");
  if (!c) return [];
  const out: TrackPoint[] = [];
  for (let i = 1; i < lines.length; i++) {
    const p = parseIbtracsLine(lines[i], c, lastSeason);
    if (p) out.push(p);
  }
  return out;
}

// ───────────────────────── aggregation ─────────────────────────

const NON_TROPICAL = new Set(["ET", "DS"]);

function qualifies(p: TrackPoint, kt: number): boolean {
  return p.wind != null && p.wind >= kt && !NON_TROPICAL.has(p.nature);
}

export interface ExposureCounts {
  /** iso3 → season → unique SIDs */
  ts: Map<string, Map<number, Set<string>>>;
  hu: Map<string, Map<number, Set<string>>>;
  landfall: Map<string, Map<number, Set<string>>>;
}

function add(m: Map<string, Map<number, Set<string>>>, iso: string, season: number, sid: string) {
  let y = m.get(iso);
  if (!y) m.set(iso, (y = new Map()));
  let s = y.get(season);
  if (!s) y.set(season, (s = new Set()));
  s.add(sid);
}

/** Pure: track points (any order, may contain cross-basin duplicates) → unique storms per country-season. */
export function exposureFromPoints(points: TrackPoint[], shapes: CountryShape[]): ExposureCounts {
  const out: ExposureCounts = { ts: new Map(), hu: new Map(), landfall: new Map() };
  // de-duplicate (SID, ISO_TIME) and group by storm
  const bySid = new Map<string, Map<string, TrackPoint>>();
  for (const p of points) {
    let m = bySid.get(p.sid);
    if (!m) bySid.set(p.sid, (m = new Map()));
    if (!m.has(p.time)) m.set(p.time, p);
  }
  for (const [sid, m] of bySid) {
    const track = [...m.values()].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    for (let i = 0; i < track.length; i++) {
      const p = track[i];
      if (!qualifies(p, TS_KT)) continue;
      const isHu = qualifies(p, HU_KT);
      for (const s of shapes) {
        const d = distanceToShapeKm(s, p.lon, p.lat, RADIUS_KM);
        if (d > RADIUS_KM) continue;
        add(out.ts, s.iso3, p.season, sid);
        if (isHu) add(out.hu, s.iso3, p.season, sid);
      }
      // landfall: centre over this country's land somewhere on the segment p→q
      const q = track[i + 1];
      for (const iso of landContacts(p, q, shapes)) add(out.landfall, iso, p.season, sid);
    }
  }
  return out;
}

/**
 * Countries whose land (10 km coastline tolerance) the storm centre touches on
 * the segment p→q, sampled in 12 steps (every ~15 min on a 3-hourly track).
 * With no next fix, only p itself is tested.
 */
export function landContacts(p: TrackPoint, q: TrackPoint | undefined, shapes: CountryShape[]): Set<string> {
  const STEPS = q ? 12 : 0;
  const hits = new Set<string>();
  for (let k = 0; k <= STEPS; k++) {
    const t = STEPS ? k / STEPS : 0;
    const lon = q ? p.lon + (q.lon - p.lon) * t : p.lon;
    const lat = q ? p.lat + (q.lat - p.lat) * t : p.lat;
    for (const s of shapes) {
      if (hits.has(s.iso3)) continue;
      if (distanceToShapeKm(s, lon, lat, LANDFALL_TOL_KM) <= LANDFALL_TOL_KM) hits.add(s.iso3);
    }
  }
  return hits;
}

/**
 * Unique-storm sets → annual series. A country gets a series only if it had at
 * least one event in the window; then every season FIRST_SEASON..lastSeason is
 * emitted (0 = measured zero). Unexposed countries are omitted, never zero-filled.
 */
export function seriesFromExposure(
  m: Map<string, Map<number, Set<string>>>,
  lastSeason: number,
): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  const allowed = new Set<string>(ISO3_COUNTRIES);
  for (const [iso, bySeason] of m) {
    if (!allowed.has(iso)) continue;
    let total = 0;
    for (const s of bySeason.values()) total += s.size;
    if (total === 0) continue;
    const series: SeriesPoint[] = [];
    for (let y = FIRST_SEASON; y <= lastSeason; y++) series.push({ year: y, value: bySeason.get(y)?.size ?? 0 });
    out.set(iso, series);
  }
  return out;
}

// ───────────────────────── specs ─────────────────────────

const BASE: Omit<IndicatorSpec, "id" | "label_es" | "label_en" | "unit" | "citation_prefix"> = {
  good_direction: "neutral",
  pillars: ["medio-ambiente-clima"],
  source_key: "IBTRACS",
  source_name: "NOAA NCEI · IBTrACS v04r01 (International Best Track Archive for Climate Stewardship)",
  source_url: ibtracsUrl,
};

export const IBTRACS_SPECS = {
  ts: {
    ...BASE,
    id: "ibtracs_storms_ts_within_100km",
    label_es: "Tormentas tropicales y huracanes (viento >=34 kt) a menos de 100 km del territorio",
    label_en: "Tropical storms and hurricanes (wind >=34 kt) passing within 100 km of the territory",
    unit: "número de tormentas/año",
    citation_prefix: "ibtracs-ts100",
  },
  hu: {
    ...BASE,
    id: "ibtracs_hurricanes_within_100km",
    label_es: "Huracanes (viento >=64 kt) a menos de 100 km del territorio",
    label_en: "Hurricanes (wind >=64 kt) passing within 100 km of the territory",
    unit: "número de huracanes/año",
    citation_prefix: "ibtracs-hu100",
  },
  landfall: {
    ...BASE,
    id: "ibtracs_landfalls",
    label_es: "Ciclones tropicales (viento >=34 kt) cuyo centro tocó tierra en el territorio",
    label_en: "Tropical cyclones (wind >=34 kt) whose centre made landfall in the territory",
    unit: "número de ciclones/año",
    citation_prefix: "ibtracs-landfall",
  },
} satisfies Record<keyof ExposureCounts, IndicatorSpec>;

/** Last complete season: the running year is always partial. */
export function lastFullSeason(now = new Date()): number {
  return now.getUTCFullYear() - 1;
}

export function indicatorsFromExposure(ex: ExposureCounts, lastSeason: number): IndicatorData[] {
  const out: IndicatorData[] = [];
  for (const k of ["ts", "hu", "landfall"] as const) {
    const byCountry = seriesFromExposure(ex[k], lastSeason);
    if (byCountry.size < 8) {
      console.warn(`  [ibtracs] ${IBTRACS_SPECS[k].id}: only ${byCountry.size} exposed countries · skipped`);
      continue;
    }
    out.push({ spec: IBTRACS_SPECS[k], byCountry });
  }
  return out;
}

// ───────────────────────── network ─────────────────────────

/** Streams one basin CSV line by line (57 MB for NA) so the full text is never held as one string. */
async function streamBasin(basin: IbtracsBasin, lastSeason: number, sink: TrackPoint[]): Promise<boolean> {
  const url = ibtracsBasinUrl(basin);
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = sink.length;
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": BROWSER_UA, Accept: "text/csv,*/*" },
        signal: AbortSignal.timeout(300_000),
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      let cols: IbtracsColumns | null = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (value) buf += value;
        // split once per chunk (not slice per line, which re-copies the tail)
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const raw of lines) {
          const line = raw.replace(/\r$/, "");
          if (!cols) {
            cols = columnsFromHeader(line);
            if (!cols) throw new Error("unexpected header");
            continue;
          }
          const p = parseIbtracsLine(line, cols, lastSeason);
          if (p) sink.push(p);
        }
        if (done) break;
      }
      if (buf.trim() && cols) {
        const p = parseIbtracsLine(buf, cols, lastSeason);
        if (p) sink.push(p);
      }
      return true;
    } catch (e) {
      sink.length = before;
      console.warn(`  [ibtracs] ${basin} attempt ${attempt + 1} failed: ${(e as Error).message}`);
    }
  }
  return false;
}

const GEOJSON_PATH = path.resolve(import.meta.dir, "../../../../public/geo/boundaries/countries.geojson");

export const adapterIbtracsStorms: Adapter = {
  name: "NOAA IBTrACS tropical storm exposure",
  run: async () => {
    let shapes: CountryShape[];
    try {
      shapes = shapesFromGeojson(JSON.parse(fs.readFileSync(GEOJSON_PATH, "utf8")));
    } catch (e) {
      console.warn(`  [ibtracs] country polygons unreadable (${(e as Error).message}) · honest empty`);
      return [];
    }
    if (shapes.length < 20) {
      console.warn(`  [ibtracs] only ${shapes.length} country polygons · honest empty`);
      return [];
    }
    const lastSeason = lastFullSeason();
    const points: TrackPoint[] = [];
    for (const b of IBTRACS_BASINS) {
      const ok = await streamBasin(b, lastSeason, points);
      // A missing basin would silently undercount (or drop BRA entirely), so
      // the whole source is skipped rather than half-shipped.
      if (!ok) {
        console.warn(`  [ibtracs] ${b} basin unreachable · honest empty`);
        return [];
      }
    }
    return indicatorsFromExposure(exposureFromPoints(points, shapes), lastSeason);
  },
};
