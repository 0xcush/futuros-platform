/**
 * Frontier corpus — SPACE lane.
 *
 * Six bakeable adapters + two cite-only citation producers, all probe-verified
 * live on 2026-08-23 from this machine. Spec: state/FRONTIER_SOURCES_2026-08.md
 * §2.1 (rows 19–22), §5.2, §7.1, §7.4. Citation prefixes: the `space` block of
 * state/FRONTIER_CITATION_PREFIXES.md.
 *
 * What this lane answers
 * ──────────────────────
 *   1. How many satellites does each state actually operate, and how many has it
 *      ever put in orbit?                       → GCAT_SATCAT (cc-by, bakeable)
 *   2. How many of its objects are registered with the UN?
 *      → GCAT psatcat's own `UNReg` field (cc-by, BAKEABLE) as the honest twin of
 *        UNOOSA_OSOINDEX (cite-only, citation reference ONLY).
 *   3. Can it talk to a satellite without renting foreign teleport time?
 *                                              → SATNOGS_NETWORK (share-alike)
 *   4. Does it own the Earth-observation layer it governs its territory with?
 *      → GCAT EO payloads in orbit (sovereign hardware) + the three-way supply
 *        split INPE (regional) / Copernicus (European) / Landsat (American),
 *        with NASA_CMR as the dataset-supply denominator.
 *
 * THE URUGUAY FINDING — do not "correct" it
 * ─────────────────────────────────────────
 * GCAT attributes 55 objects to `UY` and 42 to `BR`. That is not a bug and it is
 * not a mislabel. 52 of Uruguay's 55 rows carry Owner = Manufacturer = `URUGUS`,
 * and GCAT's own orgs table (tsv/tables/orgs.tsv, verified 2026-08-23) resolves
 * that code as:
 *
 *     URUGUS | URUGUS | UY | O/PL | "URUGUS S.A., Satellogic S.A., Montevideo
 *                                    satellite factory" | Montevideo | parent SATELOG
 *
 * i.e. Satellogic's Uruguayan manufacturing-and-operating subsidiary. All 52 are
 * `Category: IMG` — the Ñusat/Aleph optical imaging fleet. So Uruguay leads the
 * region on the OPERATOR-OF-RECORD measure (who owns and flies the spacecraft)
 * while Brazil leads on institutional breadth (INPE, FAB, Embratel, 13 distinct
 * UN registration documents against Uruguay's 6). UNOOSA's independent register
 * reproduces the same ordering from a completely different ledger — Uruguay 53,
 * Brazil 46 by state/organization — which is why this lane publishes BOTH the
 * ownership count and the domestic-manufacture count: they are different
 * questions and the gap between them IS the sovereignty measurement.
 *
 * GCAT country codes are its OWN scheme, and three of the traps bite exactly here
 * (all verified against orgs.tsv, 2026-08-23):
 *     DR  = Deutsches Reich, NOT the Dominican Republic
 *     NI  = Northern Ireland, NOT Nicaragua
 *     B   = Belgium, NOT Belize
 *     PAR = Panamá (PCZ is the historical US Panama Canal Zone)
 *     SR  = Suriname, CU = Cuba, CR = Costa Rica  (these three do read as ISO2)
 * Nine of the 25 have no GCAT organisation at all, so they cannot have an object:
 * BLZ DOM GUY HND HTI JAM NIC SLV TTO. Those are published as fetched zeros.
 *
 * WHAT STAYS UNMEASURABLE
 * ───────────────────────
 * Orbital slots and spectrum filings. The ITU gates the Space Network List behind
 * the paid BR IFIC DVD; the online query accepts the parameter and then states
 * "The Parts and Special Sections are not available online" (spec §6.1). There is
 * NO free source for who holds orbital territory, and this lane emits no
 * indicator, no proxy and no estimate for it. The absence is the finding.
 *
 * LICENCE GATE (structural, see scripts/sources/registry/schema.ts)
 * ────────────────────────────────────────────────────────────────
 * UNOOSA_OSOINDEX and STARLINK_AVAILABILITY are `redistribute:false`. They are
 * therefore NOT in `SPACE_ADAPTERS` and produce no IndicatorData — they are
 * exported separately as `runSpaceCiteOnlyFacts()`, which returns cited facts
 * with a per-country deep link for the citation layer and nothing bakeable.
 *
 * SILENT-FAILURE TRAPS asserted here (spec §7.1)
 * ─────────────────────────────────────────────
 *   • USGS_LANDSATLOOK_STAC — `context.matched` is ABSENT; only `numberMatched`
 *     carries the total. Reading the former records a silent zero.
 *   • COPERNICUS_CDSE — an unescaped `$filter` silently becomes an UNFILTERED
 *     query returning the whole catalogue under HTTP 200. Guarded by fetching the
 *     unfiltered per-year total first and DROPPING any country whose count equals
 *     it (see `cdseUnfilteredSentinel`).
 *   • STARLINK_AVAILABILITY — HEAD returns 404, GET returns 200. Never liveness-
 *     check it with HEAD.
 *   • UNOOSA — every filter parameter we could construct is silently IGNORED and
 *     the endpoint returns the full 24,866-object count under HTTP 200. The
 *     per-state census is therefore taken from the FACETS of the single
 *     unfiltered call, which is the only form that is actually filtered.
 *   • GCAT — two header lines, and satcat.tsv holds ONE row per object at its
 *     ORIGINAL ownership phase: a `Status: N` row means the object left that
 *     state's ownership (Satmex 5/6/8 → Eutelsat, Brasilsat B1–B4 → Star One).
 *     Counting only `O`/`OX` is therefore correct for "still owned AND in orbit".
 *
 * A fetch failure is NEVER a zero: every parse asserts the BODY (row counts,
 * expected header columns, a numeric total) and returns [] for the whole source
 * rather than emitting a country as zero. A zero the catalogue actually reports
 * IS published as a value.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  fetchJson,
  fetchText,
  mapLimit,
  sleep,
  toSeries,
} from "../lib";

const ISO3S: string[] = [...ISO3_COUNTRIES];
const NOW_YEAR = new Date().getFullYear();
/** Last calendar year that is complete — EO catalogues are counted per full year. */
const LAST_FULL_YEAR = NOW_YEAR - 1;
/** EO window for the STAC catalogues (INPE, LandsatLook) — cheap, ~1 s per call. */
const EO_YEARS: number[] = [];
for (let y = 2020; y <= LAST_FULL_YEAR; y++) EO_YEARS.push(y);

/**
 * CDSE gets a SHORTER window. Measured 2026-08-23 on this network: one
 * `$count=true&$top=0` Sentinel-2 call costs 5 s for a small country, 10 s for
 * Brazil and 17 s unfiltered. Six years × 25 countries ran past 25 minutes and
 * had to be abandoned; three years finishes in ~4. The indicator exists to size
 * the European share of each country's EO supply, which three full years already
 * answers — a longer Sentinel series is not worth a half-hour of someone else's
 * catalogue server on every ingest.
 */
const CDSE_YEARS: number[] = EO_YEARS.slice(-3);

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/**
 * Portuguese labels. `IndicatorSpec` carries only label_es/label_en, so PT lives
 * here keyed by indicator id; the integrator joins it into the bake.
 */
export const SPACE_LABELS_PT: Record<string, string> = {
  gcat_payloads_in_orbit: "Satélites em órbita operados pelo Estado (GCAT)",
  gcat_payloads_orbited_cumulative: "Satélites colocados em órbita (acumulado, GCAT)",
  gcat_eo_payloads_in_orbit: "Satélites de observação da Terra em órbita (GCAT)",
  gcat_un_registered_payloads: "Cargas úteis com documento de registro na ONU (GCAT)",
  gcat_domestic_built_payloads: "Satélites construídos por fabricante nacional (acumulado, GCAT)",
  satnogs_ground_stations: "Estações terrenas SatNOGS registradas (acumulado)",
  satnogs_ground_stations_online: "Estações terrenas SatNOGS on-line",
  bdcstac_amazonia1_scenes: "Cenas do Amazonia-1 (satélite brasileiro) sobre o país",
  bdcstac_cbers_scenes: "Cenas do CBERS-4/4A (Brasil-China) sobre o país",
  cdse_sentinel2_products: "Produtos Sentinel-2 (Copernicus, europeu) sobre o país",
  landsat_c2l2_scenes: "Cenas Landsat Collection 2 (EUA) sobre o país",
  nasacmr_eo_collections: "Conjuntos de dados de observação da Terra da NASA que cobrem o país",
};

// ─── shared helpers ──────────────────────────────────────────────────────────

/**
 * Optional on-disk cache for the big bulk files (GCAT satcat is 19 MB, psatcat
 * 5 MB, SatNOGS 2.8 MB). OFF unless FUTUROS_SPACE_CACHE=1, so a production
 * ingest always re-fetches; development runs stop hammering a personal academic
 * host (GCAT's own auth note: "mirror it, do not hammer it").
 */
const CACHE_DIR = "/tmp/futuros-space-cache";
const CACHE_ON = process.env.FUTUROS_SPACE_CACHE === "1";

async function fetchTextCached(url: string, timeoutMs: number): Promise<string | null> {
  const file = path.join(CACHE_DIR, url.replace(/[^a-z0-9]+/gi, "_").slice(-120));
  if (CACHE_ON) {
    try {
      const st = fs.statSync(file);
      if (Date.now() - st.mtimeMs < 12 * 3600_000) return fs.readFileSync(file, "utf8");
    } catch {
      /* no cache entry */
    }
  }
  const text = await fetchText(url, { timeoutMs, retries: 2 });
  if (text && CACHE_ON) {
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(file, text);
    } catch {
      /* cache is best-effort */
    }
  }
  return text;
}

/** Tab-separated table with GCAT's two header lines (`#Col…` then `# Updated …`). */
interface Tsv {
  cols: Record<string, number>;
  rows: string[][];
  updated: string;
}

function parseGcatTsv(text: string, expect: string[]): Tsv | null {
  const lines = text.split("\n");
  if (lines.length < 3) return null;
  const header = lines[0].replace(/\r$/, "").split("\t");
  const cols: Record<string, number> = {};
  header.forEach((h, i) => (cols[h.trim()] = i));
  for (const need of expect) {
    if (!(need in cols)) {
      console.warn(`  [gcat] column "${need}" missing — refusing to parse`);
      return null;
    }
  }
  const updated = (lines[1] || "").replace(/^#\s*Updated\s*/i, "").trim();
  const rows: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.startsWith("#")) continue;
    const parts = line.replace(/\r$/, "").split("\t");
    if (parts.length < header.length) continue;
    rows.push(parts);
  }
  return { cols, rows, updated };
}

const cell = (r: string[], t: Tsv, name: string) => (r[t.cols[name]] ?? "").trim();

/** GCAT VagueDate → year. "1957 Oct  4", "2026 Jan 16 1234:56", "2000 Dec", "-". */
function vagueYear(s: string): number | null {
  const m = /^\s*(\d{4})/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 1940 && y <= NOW_YEAR + 1 ? y : null;
}

/** Cumulative running total from a sparse {year → count} map over a year range. */
function cumulativeSeries(
  counts: Map<number, number>,
  from: number,
  to: number,
): SeriesPoint[] {
  const out: Array<{ year: number; value: number }> = [];
  let acc = 0;
  for (let y = from; y <= to; y++) {
    acc += counts.get(y) ?? 0;
    out.push({ year: y, value: acc });
  }
  return toSeries(out);
}

// ─── country geometry (bboxes + polygons), read once from the wired boundaries ─

interface CountryGeo {
  iso3: string;
  bbox: [number, number, number, number]; // w, s, e, n
  rings: number[][][]; // flattened list of linear rings (outer + holes, lon/lat)
}

let GEO_CACHE: Map<string, CountryGeo> | null = null;

/**
 * `public/geo/boundaries/countries.geojson` — Natural Earth 50 m, CC0, exactly
 * our 25 ADM0 features with a precomputed `bbox`. This is the same wired
 * boundary file the rest of the app renders, so SatNOGS point-in-polygon and the
 * EO bounding boxes agree with the maps.
 */
function loadCountryGeo(): Map<string, CountryGeo> | null {
  if (GEO_CACHE) return GEO_CACHE;
  const file = path.join(REPO_ROOT, "public", "geo", "boundaries", "countries.geojson");
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    console.warn(`  [space] boundaries unreadable (${(e as Error).message}) — geo lane skipped`);
    return null;
  }
  const fc = JSON.parse(raw) as {
    features: Array<{
      properties: { iso_a3: string; bbox: [number, number, number, number] };
      geometry: { type: string; coordinates: any };
    }>;
  };
  const map = new Map<string, CountryGeo>();
  for (const f of fc.features ?? []) {
    const iso3 = f.properties?.iso_a3;
    if (!iso3 || !ISO3S.includes(iso3)) continue;
    const rings: number[][][] = [];
    const g = f.geometry;
    if (g.type === "Polygon") rings.push(...(g.coordinates as number[][][]));
    else if (g.type === "MultiPolygon") {
      for (const poly of g.coordinates as number[][][][]) rings.push(...poly);
    }
    if (!f.properties.bbox || rings.length === 0) continue;
    map.set(iso3, { iso3, bbox: f.properties.bbox, rings });
  }
  if (map.size !== ISO3S.length) {
    console.warn(`  [space] boundaries hold ${map.size}/${ISO3S.length} countries`);
  }
  GEO_CACHE = map;
  return map;
}

/** Ray-casting point-in-polygon over every ring of the country's geometry. */
function pointInCountry(lon: number, lat: number, geo: CountryGeo): boolean {
  const [w, s, e, n] = geo.bbox;
  if (lon < w || lon > e || lat < s || lat > n) return false;
  let inside = false;
  for (const ring of geo.rings) {
    let ringInside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0];
      const yi = ring[i][1];
      const xj = ring[j][0];
      const yj = ring[j][1];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
        ringInside = !ringInside;
      }
    }
    // Natural Earth winds holes as separate rings; XOR across rings handles both
    // multi-part territories and enclaves.
    if (ringInside) inside = !inside;
  }
  return inside;
}

// ═══════════════════════════════════════════════════════════════════════════
//  1. GCAT — General Catalog of Artificial Space Objects (CC BY 4.0, bakeable)
// ═══════════════════════════════════════════════════════════════════════════

const GCAT_SATCAT_TSV = "https://planet4589.org/space/gcat/tsv/cat/satcat.tsv";
const GCAT_PSATCAT_TSV = "https://planet4589.org/space/gcat/tsv/cat/psatcat.tsv";
const GCAT_ORGS_TSV = "https://planet4589.org/space/gcat/tsv/tables/orgs.tsv";

/**
 * ISO3 → GCAT `State` code. Verified row-by-row against orgs.tsv on 2026-08-23;
 * see the module header for the four codes that do NOT read as ISO2. `null`
 * means GCAT holds no organisation for that country at all, so the catalogue
 * cannot contain one of its objects — a fetched zero, not a gap.
 */
const GCAT_STATE_BY_ISO3: Record<string, string | null> = {
  ARG: "AR", BLZ: null, BOL: "BO", BRA: "BR", CHL: "CL",
  COL: "CO", CRI: "CR", CUB: "CU", DOM: null, ECU: "EC",
  GTM: "GT", GUY: null, HND: null, HTI: null, JAM: null,
  MEX: "MX", NIC: null, PAN: "PAR", PER: "PE", PRY: "PY",
  SLV: null, SUR: "SR", TTO: null, URY: "UY", VEN: "VE",
};

/** Phase statuses meaning the object never reached orbit, or is a cataloguing artefact. */
const NEVER_ORBITED = new Set(["F", "AF", "S", "ERR", "LF"]);
/** Phase statuses meaning "still up there, still this state's". `OX` = tracked-lost. */
const STILL_IN_ORBIT = new Set(["O", "OX"]);

/**
 * psatcat `Category` tokens that make a payload an Earth-observation asset.
 * IMG optical imaging · IMG-R radar imaging · MET meteorology · MET-RO radio
 * occultation · EOSCI Earth-observation science · GEOD geodesy. Compound values
 * ("COM/MET-RO", "IMG/SCI") are split on "/" and match if ANY token qualifies.
 *
 * MATERIAL CAVEAT ON BRAZIL. GCAT carries ONE `State` per object, and it records
 * the CBERS series under `CN` ("Zi Yuan 1-01…04A", Owner `ZZWYZ/INPE`,
 * Manufacturer `CAST/INPE`) — verified 2026-08-23. So Brazil's EO count here is
 * Amazonia-1 plus the two ICEYE-built Carcará SAR satellites, and EXCLUDES the
 * China-Brazil CBERS fleet that INPE co-owns and operates. That is precisely why
 * the INPE Brazil Data Cube adapter below splits `AMZ1` (Brazilian-designed and
 * Brazilian-built) from `CB4/CB4A` (Chinese co-built): the two indicators
 * together, not either alone, describe Brazil's sovereign EO position. Also
 * note SCD-1/SCD-2 are `COM` (data-collection relays), not imaging, and are
 * correctly excluded.
 */
const EO_CATEGORY_PREFIXES = ["IMG", "MET", "EOSCI", "GEOD"];

const isEoCategory = (category: string): boolean =>
  category
    .split("/")
    .some((tok) => EO_CATEGORY_PREFIXES.some((p) => tok.trim().toUpperCase().startsWith(p)));

const gcatSpec = (
  s: Omit<IndicatorSpec, "source_url" | "source_key" | "source_name">,
  file: string,
): IndicatorSpec => ({
  ...s,
  source_key: "GCAT_SATCAT",
  source_name: "GCAT · General Catalog of Artificial Space Objects (J. McDowell)",
  // GCAT publishes no per-object and no per-state page (probed 2026-08-23:
  // /data/cat/S55045.html and /data/orgs/URUGUS.html both 404). The catalogue
  // FILE the number is computed from is the most specific record that exists,
  // and satcat vs psatcat are genuinely different records.
  source_url: () => file,
});

export const adapterGcatSatcat: Adapter = {
  name: "GCAT space catalogue (satcat + psatcat + orgs)",
  run: async () => {
    const [satText, psatText, orgText] = await Promise.all([
      fetchTextCached(GCAT_SATCAT_TSV, 300_000),
      fetchTextCached(GCAT_PSATCAT_TSV, 300_000),
      fetchTextCached(GCAT_ORGS_TSV, 180_000),
    ]);
    if (!satText || !psatText || !orgText) {
      console.warn("  [gcat] one of satcat/psatcat/orgs failed to download — source skipped");
      return [];
    }

    const sat = parseGcatTsv(satText, ["#JCAT", "Type", "LDate", "DDate", "Status", "State", "Manufacturer", "Primary"]);
    const psat = parseGcatTsv(psatText, ["#JCAT", "Category", "UNReg", "UNState"]);
    const orgs = parseGcatTsv(orgText, ["#Code", "StateCode"]);
    if (!sat || !psat || !orgs) return [];

    // BODY assertions — a truncated or reshaped file must not read as zeros.
    if (sat.rows.length < 50_000 || psat.rows.length < 20_000 || orgs.rows.length < 2_000) {
      console.warn(
        `  [gcat] implausible row counts (satcat ${sat.rows.length}, psatcat ${psat.rows.length}, ` +
          `orgs ${orgs.rows.length}) — source skipped rather than published as zeros`,
      );
      return [];
    }

    const orgState = new Map<string, string>();
    for (const r of orgs.rows) {
      const code = cell(r, orgs, "#Code");
      const state = cell(r, orgs, "StateCode");
      if (code) orgState.set(code, state);
    }
    const payloadMeta = new Map<string, { category: string; unReg: string; unState: string }>();
    for (const r of psat.rows) {
      payloadMeta.set(cell(r, psat, "#JCAT"), {
        category: cell(r, psat, "Category"),
        unReg: cell(r, psat, "UNReg"),
        unState: cell(r, psat, "UNState"),
      });
    }

    const stateToIso3 = new Map<string, string>();
    for (const [iso3, code] of Object.entries(GCAT_STATE_BY_ISO3)) {
      if (code) stateToIso3.set(code, iso3);
    }

    interface Obj {
      iso3: string;
      launchYear: number;
      endYear: number | null;
      inOrbitNow: boolean;
      isEo: boolean;
      unRegistered: boolean;
      domesticBuilt: boolean;
    }
    const objects: Obj[] = [];
    let firstLatamLaunch = NOW_YEAR;

    for (const r of sat.rows) {
      const iso3 = stateToIso3.get(cell(r, sat, "State"));
      if (!iso3) continue;
      const type = cell(r, sat, "Type");
      // Byte 1 = coarse type; only 'P' is an orbital payload. Byte 2 = 'A' marks
      // an alias/lease phase that duplicates another row — excluded.
      if (type[0] !== "P" || type[1] === "A") continue;
      if (cell(r, sat, "Primary") !== "Earth") continue;
      const status = cell(r, sat, "Status");
      if (NEVER_ORBITED.has(status)) continue;
      const launchYear = vagueYear(cell(r, sat, "LDate"));
      if (launchYear == null) continue;

      const meta = payloadMeta.get(cell(r, sat, "#JCAT"));
      const gcatState = GCAT_STATE_BY_ISO3[iso3];
      const manufacturers = cell(r, sat, "Manufacturer").split("/").map((m) => m.trim());

      objects.push({
        iso3,
        launchYear,
        endYear: STILL_IN_ORBIT.has(status) ? null : vagueYear(cell(r, sat, "DDate")),
        inOrbitNow: STILL_IN_ORBIT.has(status),
        isEo: meta ? isEoCategory(meta.category) : false,
        unRegistered: !!meta && meta.unReg !== "" && meta.unReg !== "-",
        domesticBuilt: manufacturers.some((m) => !!m && orgState.get(m) === gcatState),
      });
      if (launchYear < firstLatamLaunch) firstLatamLaunch = launchYear;
    }

    if (objects.length < 100) {
      console.warn(`  [gcat] only ${objects.length} LATAM payloads parsed — source skipped`);
      return [];
    }
    const endYear = vagueYear(sat.updated) ?? NOW_YEAR;
    console.log(
      `  [gcat] satcat updated "${sat.updated}"; ${objects.length} LATAM payloads, ` +
        `series ${firstLatamLaunch}–${endYear}`,
    );

    // in-orbit-at-year-end: launched by Y, and either still up or decayed after Y.
    const inOrbitSeries = (pick: (o: Obj) => boolean): Map<string, SeriesPoint[]> => {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const iso3 of ISO3S) {
        const mine = objects.filter((o) => o.iso3 === iso3 && pick(o));
        const pts: Array<{ year: number; value: number }> = [];
        for (let y = firstLatamLaunch; y <= endYear; y++) {
          pts.push({
            year: y,
            value: mine.filter((o) => o.launchYear <= y && (o.endYear == null || o.endYear > y)).length,
          });
        }
        byCountry.set(iso3, toSeries(pts));
      }
      return byCountry;
    };

    const cumulativeByLaunch = (pick: (o: Obj) => boolean): Map<string, SeriesPoint[]> => {
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const iso3 of ISO3S) {
        const counts = new Map<number, number>();
        for (const o of objects) {
          if (o.iso3 !== iso3 || !pick(o)) continue;
          counts.set(o.launchYear, (counts.get(o.launchYear) ?? 0) + 1);
        }
        byCountry.set(iso3, cumulativeSeries(counts, firstLatamLaunch, endYear));
      }
      return byCountry;
    };

    const out: IndicatorData[] = [];

    out.push({
      spec: gcatSpec(
        {
          id: "gcat_payloads_in_orbit",
          label_es: "Satélites en órbita operados por el Estado",
          label_en: "Satellites in orbit operated by the state",
          unit: "satélites",
          good_direction: "up",
          pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
          citation_prefix: "gcat-satcat-payloads-in-orbit",
        },
        GCAT_SATCAT_TSV,
      ),
      byCountry: inOrbitSeries(() => true),
    });

    out.push({
      spec: gcatSpec(
        {
          id: "gcat_payloads_orbited_cumulative",
          label_es: "Satélites puestos en órbita (acumulado histórico)",
          label_en: "Satellites ever placed in orbit (cumulative)",
          unit: "satélites",
          good_direction: "up",
          pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
          citation_prefix: "gcat-satcat-payloads-orbited",
        },
        GCAT_SATCAT_TSV,
      ),
      byCountry: cumulativeByLaunch(() => true),
    });

    out.push({
      spec: gcatSpec(
        {
          id: "gcat_eo_payloads_in_orbit",
          label_es: "Satélites propios de observación de la Tierra en órbita",
          label_en: "State-owned Earth-observation satellites in orbit",
          unit: "satélites",
          good_direction: "up",
          pillars: ["medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica"],
          citation_prefix: "gcat-satcat-eo-payloads-in-orbit",
        },
        GCAT_PSATCAT_TSV,
      ),
      byCountry: inOrbitSeries((o) => o.isEo),
    });

    out.push({
      spec: gcatSpec(
        {
          id: "gcat_un_registered_payloads",
          label_es: "Cargas útiles con documento de registro ante la ONU",
          label_en: "Payloads carrying a UN registration document",
          unit: "cargas útiles",
          good_direction: "up",
          pillars: ["gobernanza-democratica", "infraestructura", "justicia-estado-derecho"],
          citation_prefix: "gcat-satcat-un-registered",
        },
        GCAT_PSATCAT_TSV,
      ),
      byCountry: cumulativeByLaunch((o) => o.unRegistered),
    });

    out.push({
      spec: gcatSpec(
        {
          id: "gcat_domestic_built_payloads",
          label_es: "Satélites construidos por un fabricante nacional (acumulado)",
          label_en: "Satellites built by a domestic manufacturer (cumulative)",
          unit: "satélites",
          good_direction: "up",
          pillars: ["innovacion-soberania-tecnologica", "infraestructura", "trabajo-economia"],
          citation_prefix: "gcat-satcat-domestic-built",
        },
        GCAT_SATCAT_TSV,
      ),
      byCountry: cumulativeByLaunch((o) => o.domesticBuilt),
    });

    return out;
  },
};

// ═══════════════════════════════════════════════════════════════════════════
//  2. SatNOGS — open ground-station network (CC BY-SA, bakeable, share-alike)
// ═══════════════════════════════════════════════════════════════════════════

const SATNOGS_API = "https://network.satnogs.org/api/stations/?format=json";

interface SatnogsStation {
  id: number;
  lat: number;
  lng: number;
  created?: string;
  status?: string;
  observations?: number;
}

/** Country → representative station id, so each citation deep-links to a record. */
const satnogsTopStation = new Map<string, number>();

export const adapterSatnogsStations: Adapter = {
  name: "SatNOGS ground-station network",
  run: async () => {
    const geo = loadCountryGeo();
    if (!geo) return [];
    const stations = await fetchJson<SatnogsStation[]>(SATNOGS_API, { timeoutMs: 180_000 });
    if (!Array.isArray(stations) || stations.length < 1_000) {
      console.warn(
        `  [satnogs] payload absent or implausible (${Array.isArray(stations) ? stations.length : "null"}) — skipped`,
      );
      return [];
    }

    const byCountryCreated = new Map<string, Map<number, number>>();
    const online = new Map<string, number>();
    const best = new Map<string, { id: number; obs: number }>();
    let firstYear = NOW_YEAR;
    let assigned = 0;

    for (const s of stations) {
      if (typeof s.lat !== "number" || typeof s.lng !== "number") continue;
      let iso3: string | null = null;
      for (const g of geo.values()) {
        if (pointInCountry(s.lng, s.lat, g)) {
          iso3 = g.iso3;
          break;
        }
      }
      if (!iso3) continue;
      assigned++;
      const year = s.created ? Number(s.created.slice(0, 4)) : NaN;
      if (Number.isFinite(year)) {
        if (year < firstYear) firstYear = year;
        const m = byCountryCreated.get(iso3) ?? new Map<number, number>();
        m.set(year, (m.get(year) ?? 0) + 1);
        byCountryCreated.set(iso3, m);
      }
      if ((s.status ?? "") === "Online") online.set(iso3, (online.get(iso3) ?? 0) + 1);
      const obs = s.observations ?? 0;
      const prev = best.get(iso3);
      if (!prev || obs > prev.obs) best.set(iso3, { id: s.id, obs });
    }

    if (assigned === 0) {
      console.warn("  [satnogs] point-in-polygon assigned 0 stations — skipped (not zeros)");
      return [];
    }
    satnogsTopStation.clear();
    for (const [iso3, b] of best) satnogsTopStation.set(iso3, b.id);
    console.log(
      `  [satnogs] ${stations.length} stations worldwide, ${assigned} inside our 25 ADM0 polygons`,
    );

    const deepLink = (iso3: string) => {
      const id = satnogsTopStation.get(iso3);
      // A country with zero stations has no station record to point at; the API
      // listing IS the record set the zero is read from (and is not url_root).
      return id ? `https://network.satnogs.org/stations/${id}/` : SATNOGS_API;
    };

    const cumulative = new Map<string, SeriesPoint[]>();
    for (const iso3 of ISO3S) {
      cumulative.set(
        iso3,
        cumulativeSeries(byCountryCreated.get(iso3) ?? new Map(), firstYear, NOW_YEAR),
      );
    }
    const onlineNow = new Map<string, SeriesPoint[]>();
    for (const iso3 of ISO3S) {
      onlineNow.set(iso3, [{ year: NOW_YEAR, value: online.get(iso3) ?? 0 }]);
    }

    return [
      {
        spec: {
          id: "satnogs_ground_stations",
          // "registradas en" is deliberate: SatNOGS counts are partly an
          // engagement artefact, never a census of national ground segment.
          label_es: "Estaciones terrenas SatNOGS registradas en el país (acumulado)",
          label_en: "SatNOGS ground stations registered in the country (cumulative)",
          unit: "estaciones",
          good_direction: "up",
          pillars: ["infraestructura", "educacion", "innovacion-soberania-tecnologica"],
          source_key: "SATNOGS_NETWORK",
          source_name: "SatNOGS · Libre Space Foundation",
          citation_prefix: "satnogs-ground-stations",
          source_url: deepLink,
        },
        byCountry: cumulative,
      },
      {
        spec: {
          id: "satnogs_ground_stations_online",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          label_es: "Estaciones terrenas SatNOGS en línea",
          label_en: "SatNOGS ground stations online",
          unit: "estaciones",
          good_direction: "up",
          pillars: ["infraestructura", "innovacion-soberania-tecnologica"],
          source_key: "SATNOGS_NETWORK",
          source_name: "SatNOGS · Libre Space Foundation",
          citation_prefix: "satnogs-ground-stations-online",
          source_url: deepLink,
        },
        byCountry: onlineNow,
      },
    ];
  },
};

// ═══════════════════════════════════════════════════════════════════════════
//  3–5. Earth-observation supply: INPE (regional) / CDSE (European) / Landsat (US)
//        The three run the SAME country bounding box so the ratio is defensible.
// ═══════════════════════════════════════════════════════════════════════════
//
// Every one of the three is a GEOMETRIC query, not a pre-split country table, and
// the boxes are RECTANGULAR: Brazil's box also covers slices of Bolivia, Peru and
// the Atlantic. The labels say "recuadro nacional" for exactly that reason — this
// measures the EO SUPPLY over a country's latitude/longitude envelope, never a
// national capability. Read against `gcat_eo_payloads_in_orbit`, which does
// measure sovereign hardware.

const yearRange = (y: number) => `${y}-01-01T00:00:00Z/${y}-12-31T23:59:59Z`;

// ── 3. INPE Brazil Data Cube (CC BY 4.0, bakeable) ───────────────────────────

const BDC_STAC = "https://data.inpe.br/bdc/stac/v1";

/**
 * CC-licensed collection ids from a Brazilian-operated mission, restricted to the
 * **L4-SR** (analysis-ready surface-reflectance) level.
 *
 * That restriction is load-bearing, not cosmetic. BDC publishes the SAME
 * acquisition at several processing levels — `CB4A-WFI-L2-DN-1`,
 * `CB4A-WFI-L4-DN-1` and `CB4A-WFI-L4-SR-1` are three catalogue entries for one
 * overpass — so querying every CBERS collection at once counts each scene up to
 * three times and inflates the figure ~3×. One level per SENSOR keeps distinct
 * instruments (WFI wide-field, MUX multispectral, WPM) as the distinct
 * acquisitions they are. The `*-16D-*` / `*-8D-*` families are temporal
 * composites (data cubes), not acquisitions, and are excluded by the same rule.
 */
function pickBdcCollections(collections: any[], prefixes: string[]): string[] {
  const ok = /creative[- ]commons|cc[-_ ]?by|cc0|public domain/i;
  return collections
    .filter((c) => typeof c?.id === "string" && prefixes.some((p) => c.id.startsWith(p)))
    .filter((c) => /-L4-SR-/.test(String(c.id)))
    .filter((c) => ok.test(String(c?.license ?? "")))
    .map((c) => String(c.id))
    .sort();
}

function bdcSearchUrl(collections: string[], bbox: number[], year: number, limit = 1): string {
  return (
    `${BDC_STAC}/search?collections=${encodeURIComponent(collections.join(","))}` +
    `&bbox=${bbox.join(",")}&datetime=${encodeURIComponent(yearRange(year))}&limit=${limit}`
  );
}

export const adapterInpeBdcStac: Adapter = {
  name: "INPE Brazil Data Cube — sovereign EO STAC",
  run: async () => {
    const geo = loadCountryGeo();
    if (!geo) return [];
    const cat = await fetchJson<{ collections?: any[] }>(`${BDC_STAC}/collections`, {
      timeoutMs: 120_000,
    });
    const collections = cat?.collections;
    if (!Array.isArray(collections) || collections.length < 20) {
      console.warn("  [bdc] collection list absent or implausible — skipped");
      return [];
    }
    // Licence whitelist by prefix, never the list wholesale: 28 of the 87
    // collections are `proprietary`, and re-hosted Sentinel/Landsat/GOES mosaics
    // must NOT be credited to INPE.
    const amz = pickBdcCollections(collections, ["AMZ1"]);
    const cbers = pickBdcCollections(collections, ["CB4", "CB4A", "CBERS"]);
    console.log(`  [bdc] ${collections.length} collections; AMZ1 ${amz.length}, CBERS ${cbers.length}`);
    if (!amz.length && !cbers.length) return [];

    const families: Array<{
      ids: string[];
      spec: Omit<IndicatorSpec, "source_url">;
      firstYear: number;
    }> = [];
    if (amz.length) {
      families.push({
        ids: amz,
        firstYear: 2021, // Amazonia-1 launched 2021-02-28; earlier years are structural zeros.
        spec: {
          id: "bdcstac_amazonia1_scenes",
          label_es: "Escenas de Amazonia-1 (satélite brasileño) sobre el recuadro nacional",
          label_en: "Amazonia-1 (Brazilian-built satellite) scenes over the national bounding box",
          unit: "escenas/año",
          good_direction: "up",
          pillars: ["medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica"],
          source_key: "INPE_BDC_STAC",
          source_name: "INPE · Brazil Data Cube (STAC)",
          citation_prefix: "bdcstac-amazonia1-scenes",
        },
      });
    }
    if (cbers.length) {
      families.push({
        ids: cbers,
        firstYear: EO_YEARS[0],
        spec: {
          id: "bdcstac_cbers_scenes",
          label_es: "Escenas de CBERS-4/4A (Brasil-China) sobre el recuadro nacional",
          label_en: "CBERS-4/4A (Brazil-China) scenes over the national bounding box",
          unit: "escenas/año",
          good_direction: "up",
          pillars: ["medio-ambiente-clima", "infraestructura"],
          source_key: "INPE_BDC_STAC",
          source_name: "INPE · Brazil Data Cube (STAC)",
          citation_prefix: "bdcstac-cbers-scenes",
        },
      });
    }

    const out: IndicatorData[] = [];
    for (const fam of families) {
      const byCountry = new Map<string, SeriesPoint[]>();
      await mapLimit(ISO3S, 4, async (iso3) => {
        const g = geo.get(iso3);
        if (!g) return;
        const pts: Array<{ year: number; value: number | null }> = [];
        for (const year of EO_YEARS) {
          if (year < fam.firstYear) continue;
          const json = await fetchJson<{ context?: { matched?: number } }>(
            bdcSearchUrl(fam.ids, g.bbox, year),
            { timeoutMs: 90_000 },
          );
          const matched = json?.context?.matched;
          // Assert the BODY: a null response or a non-numeric `matched` is a
          // FETCH FAILURE and must be absent, never written as a zero.
          if (typeof matched !== "number") continue;
          pts.push({ year, value: matched });
          await sleep(120);
        }
        const series = toSeries(pts);
        if (series.length) byCountry.set(iso3, series);
      });
      if (byCountry.size >= 8) {
        out.push({
          spec: {
            ...fam.spec,
            source_url: (iso3: string) => {
              const g = geo.get(iso3);
              return g
                ? bdcSearchUrl(fam.ids, g.bbox, LAST_FULL_YEAR, 10)
                : `${BDC_STAC}/collections/${fam.ids[0]}`;
            },
          },
          byCountry,
        });
      } else {
        console.warn(`  [bdc] ${fam.spec.id}: only ${byCountry.size} countries — skipped`);
      }
    }
    return out;
  },
};

// ── 4. Copernicus Data Space Ecosystem (open, bakeable) ──────────────────────

const CDSE_ODATA = "https://catalogue.dataspace.copernicus.eu/odata/v1/Products";

function cdseUrl(filter: string, top = 0): string {
  return `${CDSE_ODATA}?$count=true&$top=${top}&$filter=${encodeURIComponent(filter)}`;
}

function cdseWindow(year: number): string {
  return (
    `ContentDate/Start gt ${year}-01-01T00:00:00.000Z and ` +
    `ContentDate/Start lt ${year + 1}-01-01T00:00:00.000Z`
  );
}

function cdseBboxPolygon(bbox: number[]): string {
  const [w, s, e, n] = bbox;
  return (
    `OData.CSC.Intersects(area=geography'SRID=4326;` +
    `POLYGON((${w} ${s},${e} ${s},${e} ${n},${w} ${n},${w} ${s}))')`
  );
}

async function cdseCount(filter: string): Promise<number | null> {
  const json = await fetchJson<{ "@odata.count"?: number }>(cdseUrl(filter), {
    timeoutMs: 180_000,
    retries: 1,
  });
  const n = json?.["@odata.count"];
  return typeof n === "number" ? n : null;
}

export const adapterCopernicusCdse: Adapter = {
  name: "Copernicus Data Space Ecosystem — Sentinel-2 catalogue",
  run: async () => {
    const geo = loadCountryGeo();
    if (!geo) return [];

    // THE UNFILTERED SENTINEL. An unescaped/ignored `$filter` returns the WHOLE
    // catalogue under HTTP 200; per year we first fetch the global Sentinel-2
    // total, then drop any country whose count equals it.
    const cdseUnfilteredSentinel = new Map<number, number>();
    for (const year of CDSE_YEARS) {
      const total = await cdseCount(`Collection/Name eq 'SENTINEL-2' and ${cdseWindow(year)}`);
      if (total == null) {
        console.warn(`  [cdse] no unfiltered sentinel for ${year} — that year is dropped`);
        continue;
      }
      cdseUnfilteredSentinel.set(year, total);
    }
    if (!cdseUnfilteredSentinel.size) {
      console.warn("  [cdse] no sentinel totals — source skipped");
      return [];
    }
    console.log(
      `  [cdse] unfiltered Sentinel-2 totals: ` +
        [...cdseUnfilteredSentinel].map(([y, n]) => `${y}=${n}`).join(" "),
    );

    const byCountry = new Map<string, SeriesPoint[]>();
    await mapLimit(ISO3S, 4, async (iso3) => {
      const g = geo.get(iso3);
      if (!g) return;
      const pts: Array<{ year: number; value: number | null }> = [];
      for (const [year, unfiltered] of cdseUnfilteredSentinel) {
        const n = await cdseCount(
          `Collection/Name eq 'SENTINEL-2' and ${cdseBboxPolygon(g.bbox)} and ${cdseWindow(year)}`,
        );
        if (n == null) continue; // fetch failure ⇒ absent
        if (n === unfiltered) {
          console.warn(`  [cdse] ${iso3} ${year} equals the unfiltered total — filter ignored, dropped`);
          continue;
        }
        pts.push({ year, value: n });
        await sleep(150);
      }
      const series = toSeries(pts);
      if (series.length) byCountry.set(iso3, series);
    });

    if (byCountry.size < 8) {
      console.warn(`  [cdse] only ${byCountry.size} countries — skipped`);
      return [];
    }
    return [
      {
        spec: {
          id: "cdse_sentinel2_products",
          label_es: "Productos Sentinel-2 (Copernicus, europeo) sobre el recuadro nacional",
          label_en: "Sentinel-2 (Copernicus, European) products over the national bounding box",
          unit: "productos/año",
          good_direction: "neutral",
          pillars: ["medio-ambiente-clima", "infraestructura"],
          source_key: "COPERNICUS_CDSE",
          source_name: "Copernicus Data Space Ecosystem · catálogo Sentinel",
          citation_prefix: "cdse-sentinel2-products",
          source_url: (iso3: string) => {
            const g = geo.get(iso3);
            if (!g) return `${CDSE_ODATA}?$filter=Collection/Name%20eq%20'SENTINEL-2'`;
            return cdseUrl(
              `Collection/Name eq 'SENTINEL-2' and ${cdseBboxPolygon(g.bbox)} and ${cdseWindow(LAST_FULL_YEAR)}`,
              5,
            );
          },
        },
        byCountry,
      },
    ];
  },
};

// ── 5. USGS LandsatLook STAC (US Government public domain, bakeable) ─────────

const LANDSAT_STAC = "https://landsatlook.usgs.gov/stac-server";
const LANDSAT_COLLECTION = "landsat-c2l2-sr";

async function landsatCount(bbox: number[], year: number): Promise<number | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 120_000);
  try {
    const res = await fetch(`${LANDSAT_STAC}/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        collections: [LANDSAT_COLLECTION],
        bbox,
        datetime: yearRange(year),
        limit: 1,
      }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { numberMatched?: number; context?: { matched?: number } };
    // THE COUNT TRAP (spec §7.1): this server sets `numberMatched` and leaves
    // `context.matched` ABSENT. An adapter reading context.matched records a
    // silent zero for every country.
    const n = json?.numberMatched;
    return typeof n === "number" ? n : null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

function landsatDeepLink(bbox: number[], year: number): string {
  // GET on /search is accepted by this server (verified 2026-08-23) even though
  // the ingest uses POST — so the citation is a URL a reader can actually open.
  return (
    `${LANDSAT_STAC}/search?collections=${LANDSAT_COLLECTION}&bbox=${bbox.join(",")}` +
    `&datetime=${encodeURIComponent(yearRange(year))}&limit=10`
  );
}

export const adapterLandsatLook: Adapter = {
  name: "USGS LandsatLook STAC — Landsat Collection 2",
  run: async () => {
    const geo = loadCountryGeo();
    if (!geo) return [];
    const byCountry = new Map<string, SeriesPoint[]>();
    await mapLimit(ISO3S, 4, async (iso3) => {
      const g = geo.get(iso3);
      if (!g) return;
      const pts: Array<{ year: number; value: number | null }> = [];
      for (const year of EO_YEARS) {
        const n = await landsatCount(g.bbox, year);
        if (n == null) continue; // fetch failure ⇒ absent, never a zero
        pts.push({ year, value: n });
        await sleep(120);
      }
      const series = toSeries(pts);
      if (series.length) byCountry.set(iso3, series);
    });
    if (byCountry.size < 8) {
      console.warn(`  [landsat] only ${byCountry.size} countries — skipped`);
      return [];
    }
    return [
      {
        spec: {
          id: "landsat_c2l2_scenes",
          label_es: "Escenas Landsat Collection 2 (EE. UU.) sobre el recuadro nacional",
          label_en: "Landsat Collection 2 (US) scenes over the national bounding box",
          unit: "escenas/año",
          good_direction: "neutral",
          pillars: ["medio-ambiente-clima", "infraestructura"],
          source_key: "USGS_LANDSATLOOK_STAC",
          source_name: "USGS · LandsatLook STAC (Landsat Collection 2)",
          citation_prefix: "landsat-c2l2-scenes",
          source_url: (iso3: string) => {
            const g = geo.get(iso3);
            return g
              ? landsatDeepLink(g.bbox, LAST_FULL_YEAR)
              : `${LANDSAT_STAC}/collections/${LANDSAT_COLLECTION}`;
          },
        },
        byCountry,
      },
    ];
  },
};

// ── 6. NASA CMR (US Government public domain) — SUPPLY, not capability ───────

const CMR_SEARCH = "https://cmr.earthdata.nasa.gov/search/collections.json";

function cmrUrl(bbox: number[], pageSize = 1): string {
  return `${CMR_SEARCH}?bounding_box=${bbox.join(",")}&page_size=${pageSize}`;
}

/** CMR returns the total in the `CMR-Hits` HEADER, not the body — raw fetch. */
async function cmrHits(bbox: number[]): Promise<number | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  try {
    const res = await fetch(cmrUrl(bbox), { headers: { Accept: "application/json" }, signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const hits = Number(res.headers.get("cmr-hits"));
    await res.text();
    return Number.isFinite(hits) ? hits : null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export const adapterNasaCmr: Adapter = {
  name: "NASA Common Metadata Repository — EO dataset supply",
  run: async () => {
    const geo = loadCountryGeo();
    if (!geo) return [];
    const byCountry = new Map<string, SeriesPoint[]>();
    await mapLimit(ISO3S, 4, async (iso3) => {
      const g = geo.get(iso3);
      if (!g) return;
      const hits = await cmrHits(g.bbox);
      if (hits == null) return; // fetch failure ⇒ absent
      byCountry.set(iso3, [{ year: NOW_YEAR, value: hits }]);
      await sleep(120);
    });
    if (byCountry.size < 8) {
      console.warn(`  [cmr] only ${byCountry.size} countries — skipped`);
      return [];
    }
    return [
      {
        spec: {
          id: "nasacmr_eo_collections",
          snapshot: true, // one observation IS the series (see IndicatorSpec.snapshot)
          // The label carries the caveat because the number cannot be read as a
          // national statistic: CMR returns DATASETS, the box is rectangular and
          // overlaps neighbours, and this measures data SUPPLY, not capability.
          label_es:
            "Conjuntos de datos EO de la NASA que cubren el recuadro nacional (oferta de datos, no capacidad)",
          label_en:
            "NASA EO datasets covering the national bounding box (data supply, not capability)",
          unit: "conjuntos de datos",
          good_direction: "neutral",
          pillars: ["medio-ambiente-clima", "infraestructura"],
          source_key: "NASA_CMR",
          source_name: "NASA · Common Metadata Repository",
          citation_prefix: "nasacmr-eo-collections",
          source_url: (iso3: string) => {
            const g = geo.get(iso3);
            return g ? cmrUrl(g.bbox, 20) : CMR_SEARCH;
          },
        },
        byCountry,
      },
    ];
  },
};

/**
 * The bakeable space lane. UNOOSA_OSOINDEX and STARLINK_AVAILABILITY are
 * deliberately absent — see `runSpaceCiteOnlyFacts`.
 */
export const SPACE_ADAPTERS: Adapter[] = [
  adapterGcatSatcat,
  adapterSatnogsStations,
  adapterInpeBdcStac,
  adapterCopernicusCdse,
  adapterLandsatLook,
  adapterNasaCmr,
];

// ═══════════════════════════════════════════════════════════════════════════
//  CITE-ONLY LAYER — citation references only, NEVER a baked value
// ═══════════════════════════════════════════════════════════════════════════

/**
 * A fact from a `redistribute:false` source. It carries a value so the citation
 * can state it, and a per-country deep link so `check-source-links` passes, but
 * it is NOT an `IndicatorData` and must never reach parameter-cache. The licence
 * gate in scripts/sources/registry/schema.ts is the structural half of this rule;
 * keeping these out of `SPACE_ADAPTERS` is the practical half.
 */
export interface SpaceCiteOnlyFact {
  source_key: "UNOOSA_OSOINDEX" | "STARLINK_AVAILABILITY";
  citation_prefix: string;
  iso3: string;
  /** Numeric where the fact is a count; null where the fact is categorical. */
  value: number | null;
  /** Categorical payload (Starlink service status). */
  status?: string;
  label_es: string;
  label_en: string;
  label_pt: string;
  source_url: string;
  note_es: string;
}

const UNOOSA_CENSUS_QUERY =
  "https://www.unoosa.org/oosa/osoindex/waxs-search.json?criteria=" +
  encodeURIComponent('{"cSearchType":"all"}');

/** UNOOSA writes state names in English long form, not ISO codes (spec §7.4). */
const UNOOSA_NAME_BY_ISO3: Record<string, string> = {
  ARG: "Argentina", BLZ: "Belize", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile",
  COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "Dominican Republic",
  ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haiti",
  JAM: "Jamaica", MEX: "Mexico", NIC: "Nicaragua", PAN: "Panama", PER: "Peru",
  PRY: "Paraguay", SLV: "El Salvador", SUR: "Suriname",
  TTO: "Trinidad and Tobago", URY: "Uruguay", VEN: "Venezuela",
};

/**
 * Build the URL of a state's own UN registration document from the symbol GCAT
 * records in psatcat `UNReg`. Two document families exist and their paths differ;
 * both were verified live on 2026-08-23:
 *   ST/SG/SER.E/1294 → /osoindex/data/documents/uy/st/stsgser.e1294.html
 *   A/AC.105/INF.440 → /osoindex/data/documents/gt/a/aac.105inf440.html
 * GCAT carries typo'd symbols too ("ST?SG/SER.E/1141"), so the numeric part is
 * extracted rather than the string trusted, and every candidate is GET-verified.
 */
function unoosaDocUrl(iso2: string, symbol: string): string | null {
  const st = /SER\.?E[/.](\d+)\s*$/i.exec(symbol);
  if (st) return `https://www.unoosa.org/oosa/osoindex/data/documents/${iso2}/st/stsgser.e${st[1]}.html`;
  const inf = /INF\.?(\d+)\s*$/i.exec(symbol);
  if (inf) return `https://www.unoosa.org/oosa/osoindex/data/documents/${iso2}/a/aac.105inf${inf[1]}.html`;
  return null;
}

/** Trailing document number of a built UNOOSA document URL, for numeric sorting. */
function docNumber(url: string): number {
  const m = /(\d+)\.html$/.exec(url);
  return m ? Number(m[1]) : 0;
}

async function urlResolves(url: string): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  try {
    // GET, not HEAD: unoosa.org serves a 200-with-404-body shell to some HEADs,
    // and a citation that 404s for a reader is worse than no deep link at all.
    const res = await fetch(url, { headers: { Accept: "text/html" }, signal: ctrl.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    clearTimeout(timer);
    return false;
  }
}

/**
 * Cite-only facts for the two `redistribute:false` space sources.
 *
 * UNOOSA — the DE JURE ledger. Every filter parameter we could construct is
 * silently ignored (200 + the full 24,866 count), so the per-state census is read
 * off the FACETS of the single unfiltered call, which is the only reliably
 * filtered form. Per-country deep links point at the state's OWN registration
 * document, discovered from GCAT's psatcat `UNReg`/`UNState` columns and
 * GET-verified; countries with no document fall back to the census query itself.
 *
 * STARLINK — HEAD 404 / GET 200. Keys are ISO2. Categorical, so `value` is null.
 */
export async function runSpaceCiteOnlyFacts(): Promise<SpaceCiteOnlyFact[]> {
  const out: SpaceCiteOnlyFact[] = [];

  // ── UNOOSA ────────────────────────────────────────────────────────────────
  const census = await fetchJson<{
    found?: number;
    facetFields?: Array<{ name: string; values?: Array<{ value: string; count: number }> }>;
  }>(UNOOSA_CENSUS_QUERY, { timeoutMs: 120_000 });
  const facet = census?.facetFields?.find((f) => f.name.includes("stateOrganization"));
  if (!census || typeof census.found !== "number" || !facet?.values?.length) {
    console.warn("  [unoosa] census body missing found/facets — cite-only facts skipped (no zeros)");
  } else {
    const counts = new Map<string, number>();
    for (const v of facet.values) counts.set(v.value.trim(), v.count);

    // Registration document per country, from GCAT (CC-BY) — see unoosaDocUrl.
    const docByIso3 = new Map<string, string>();
    const psatText = await fetchTextCached(GCAT_PSATCAT_TSV, 300_000);
    const psat = psatText ? parseGcatTsv(psatText, ["UNReg", "UNState"]) : null;
    if (psat) {
      const stateToIso3 = new Map<string, string>();
      for (const [iso3, code] of Object.entries(GCAT_STATE_BY_ISO3)) if (code) stateToIso3.set(code, iso3);
      const bySymbol = new Map<string, Set<string>>();
      for (const r of psat.rows) {
        const iso3 = stateToIso3.get(cell(r, psat, "UNState"));
        const sym = cell(r, psat, "UNReg");
        if (!iso3 || !sym || sym === "-") continue;
        const set = bySymbol.get(iso3) ?? new Set<string>();
        set.add(sym);
        bySymbol.set(iso3, set);
      }
      for (const [iso3, syms] of bySymbol) {
        const iso2 = (ISO3_TO_ISO2[iso3] ?? "").toLowerCase();
        // Newest document first — NUMERICALLY. A lexicographic sort puts
        // ".e998" above ".e1294" and cites a 15-year-old submission.
        const candidates = [...syms]
          .map((s) => unoosaDocUrl(iso2, s))
          .filter((u): u is string => !!u)
          .sort((a, b) => docNumber(b) - docNumber(a));
        for (const url of candidates.slice(0, 4)) {
          if (await urlResolves(url)) {
            docByIso3.set(iso3, url);
            break;
          }
        }
      }
    }

    for (const iso3 of ISO3S) {
      const name = UNOOSA_NAME_BY_ISO3[iso3];
      const n = counts.get(name) ?? 0;
      out.push({
        source_key: "UNOOSA_OSOINDEX",
        citation_prefix: "unoosa-registered-objects",
        iso3,
        value: n,
        label_es: "Objetos espaciales inscritos ante la ONU (estado/organización)",
        label_en: "Space objects registered with the UN (state/organization)",
        label_pt: "Objetos espaciais registrados na ONU (estado/organização)",
        source_url: docByIso3.get(iso3) ?? UNOOSA_CENSUS_QUERY,
        note_es:
          n === 0
            ? "El registro de la ONU no contiene ningún objeto inscrito por este Estado."
            : "Censo por faceta stateOrganization sobre la consulta sin filtrar; NO coincide con " +
              "stateOfRegistry, que es un campo distinto. Fuente solo-cita: nunca se hornea.",
      });
    }
    console.log(
      `  [unoosa] found=${census.found}; ` +
        `${out.filter((f) => (f.value ?? 0) > 0).length} of 25 countries have ever registered an object`,
    );
  }

  // ── Starlink ──────────────────────────────────────────────────────────────
  const avail = await fetchJson<{ admin0?: Record<string, { status?: string; expected?: string }> }>(
    "https://api.starlink.com/public-files/availability.json",
    { timeoutMs: 60_000 },
  );
  const admin0 = avail?.admin0;
  if (!admin0 || Object.keys(admin0).length < 100) {
    console.warn("  [starlink] admin0 map absent or implausible — cite-only facts skipped");
  } else {
    for (const iso3 of ISO3S) {
      const rec = admin0[ISO3_TO_ISO2[iso3]];
      if (!rec?.status) continue; // absent, never invented
      out.push({
        source_key: "STARLINK_AVAILABILITY",
        citation_prefix: "starlink-service-status",
        iso3,
        value: null,
        status: rec.status,
        label_es: "Estado del servicio Starlink (constelación LEO extranjera)",
        label_en: "Starlink consumer service status (foreign LEO constellation)",
        label_pt: "Estado do serviço Starlink (constelação LEO estrangeira)",
        source_url: "https://api.starlink.com/public-files/availability.json",
        note_es:
          (rec.expected ? `Fecha declarada: "${rec.expected}". ` : "") +
          "Archivo público de SpaceX, sin versionar y sin licencia: fuente solo-cita, nunca se hornea.",
      });
    }
    const live = out.filter(
      (f) => f.source_key === "STARLINK_AVAILABILITY" && (f.status === "launched" || f.status === "available"),
    ).length;
    console.log(`  [starlink] ${live} of 25 countries have live consumer service`);
  }

  return out;
}
