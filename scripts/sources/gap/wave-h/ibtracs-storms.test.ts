/**
 * IBTrACS adapter contract tests. Zero network: the CSV fixture holds real
 * IBTrACS v04r01 NA rows (Hurricane Rafael crossing western Cuba, 2024-11-06,
 * truncated to the first 24 columns) plus three rows that must be dropped or
 * de-duplicated: a repeated fix, a synthetic spur-merge row (SID 2024309N13999)
 * and a 2026 running-season row. Country polygons are the committed
 * public/geo/boundaries/countries.geojson.
 */
import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  FIRST_SEASON, IBTRACS_SPECS, adapterIbtracsStorms, columnsFromHeader, distanceToShapeKm,
  exposureFromPoints, ibtracsUrl, indicatorsFromExposure, landContacts, lastFullSeason,
  parseIbtracsCsv, parseIbtracsLine, seriesFromExposure, shapesFromGeojson,
  type CountryShape, type TrackPoint,
} from "./ibtracs-storms";
import { PREFIXES, SOURCES } from "../../../../src/lib/gap-sources-h/ibtracs-storms";

const FIXTURE = fs.readFileSync(path.join(import.meta.dir, "fixtures/ibtracs-storms.csv"), "utf8");
const SHAPES = shapesFromGeojson(
  JSON.parse(fs.readFileSync(path.join(import.meta.dir, "../../../../public/geo/boundaries/countries.geojson"), "utf8")),
);

test("adapter is exported with a stable name", () => {
  expect(adapterIbtracsStorms.name).toBe("NOAA IBTrACS tropical storm exposure");
  expect(typeof adapterIbtracsStorms.run).toBe("function");
});

test("IBTRACS registry entry, licence and prefixes", () => {
  const m = SOURCES.IBTRACS;
  expect(m).toBeDefined();
  expect(m.key).toBe("IBTRACS");
  expect(m.url_root.length).toBeGreaterThan(40);
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en.length).toBeGreaterThan(80);
  expect(m.methodology_pt.length).toBeGreaterThan(80);
  expect(m.license).toBe("open");
  const pfx = new Set(PREFIXES.map(([p]) => p));
  for (const spec of Object.values(IBTRACS_SPECS)) {
    expect(pfx.has(`${spec.citation_prefix}-`), spec.citation_prefix).toBe(true);
    expect(spec.source_key).toBe("IBTRACS");
    expect(spec.good_direction).toBe("neutral");
    expect(spec.pillars).toEqual(["medio-ambiente-clima"]);
    for (const s of [spec.label_es, spec.label_en, spec.source_name]) expect(s.includes("—")).toBe(false);
  }
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("IBTRACS");
  }
});

test("per-country URL is a basin CSV, strictly more specific than url_root", () => {
  const root = SOURCES.IBTRACS.url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = ibtracsUrl(iso);
    expect(u).not.toBe(root);
    expect(u).toMatch(/\/ibtracs\.(NA|EP|SA)\.list\.v04r01\.csv$/);
  }
  expect(ibtracsUrl("MEX")).toContain("ibtracs.EP.");
  expect(ibtracsUrl("CUB")).toContain("ibtracs.NA.");
  expect(ibtracsUrl("BRA")).toContain("ibtracs.SA.");
});

test("country polygons load for all 25 Futuros geos", () => {
  expect(SHAPES.length).toBe(25);
  const cub = SHAPES.find((s) => s.iso3 === "CUB")!;
  expect(distanceToShapeKm(cub, -82.38, 23.13)).toBe(0); // Havana
  const d = distanceToShapeKm(cub, -82.3, 24.5); // ~140 km north of the coast
  expect(d).toBeGreaterThan(100);
  expect(d).toBeLessThan(200);
});

test("line parser drops units row, spur tracks and out-of-window seasons", () => {
  const lines = FIXTURE.trim().split("\n");
  const c = columnsFromHeader(lines[0])!;
  expect(c).not.toBeNull();
  expect(parseIbtracsLine(lines[1], c, 2025)).toBeNull(); // units row
  const pts = parseIbtracsCsv(FIXTURE, 2025);
  expect(pts.every((p) => p.sid === "2024309N13283")).toBe(true); // no spur, no 2026
  expect(pts.length).toBe(8); // 7 fixes + 1 cross-basin duplicate (de-duplicated later)
  expect(pts[0].wind).toBe(90); // USA_WIND
  expect(pts[1].wind).toBe(95); // USA_WIND present while WMO_WIND is blank
  expect(parseIbtracsCsv(FIXTURE, 2026).some((p) => p.season === 2026)).toBe(true);
  expect(columnsFromHeader("SID,SEASON,LAT")).toBeNull();
});

test("Rafael 2024: within 100 km, hurricane and landfall in CUB, counted once", () => {
  const ex = exposureFromPoints(parseIbtracsCsv(FIXTURE, 2025), SHAPES);
  for (const k of ["ts", "hu", "landfall"] as const) {
    expect(ex[k].get("CUB")?.get(2024)?.size, k).toBe(1);
  }
  expect(ex.landfall.get("MEX")).toBeUndefined();
});

test("extratropical and sub-34 kt fixes never count", () => {
  const base: TrackPoint = {
    sid: "X", season: 2020, time: "2020-01-01 00:00:00", nature: "ET",
    lat: 23.13, lon: -82.38, wind: 80, dist2land: 0, landfall: 0,
  };
  const ex = exposureFromPoints(
    [base, { ...base, sid: "Y", nature: "TS", wind: 30 }, { ...base, sid: "Z", nature: "TS", wind: null }],
    SHAPES,
  );
  expect(ex.ts.size).toBe(0);
  expect(ex.landfall.size).toBe(0);
});

test("segment sampling catches a crossing between two offshore fixes", () => {
  const square: CountryShape = {
    iso3: "CUB",
    polygons: [[[[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1], [0, 0]]]],
    bbox: [0, 0, 0.1, 0.1],
  };
  const p: TrackPoint = {
    sid: "S", season: 2000, time: "t0", nature: "TS", lat: 0.05, lon: -0.5,
    wind: 50, dist2land: 40, landfall: 0,
  };
  const q: TrackPoint = { ...p, time: "t1", lon: 0.6 };
  expect([...landContacts(p, q, [square])]).toEqual(["CUB"]);
  expect([...landContacts(p, undefined, [square])]).toEqual([]);
});

test("series: full window with measured zeros; unexposed and non-LAC geos omitted", () => {
  const m = new Map([
    ["CUB", new Map([[2024, new Set(["a", "b"])]])],
    ["BHS", new Map([[2024, new Set(["a"])]])], // not a Futuros geo
    ["ARG", new Map<number, Set<string>>()], // no events: no series, never zero-filled
  ]);
  const s = seriesFromExposure(m, 2025);
  expect([...s.keys()]).toEqual(["CUB"]);
  const cub = s.get("CUB")!;
  expect(cub[0]).toEqual({ year: FIRST_SEASON, value: 0 });
  expect(cub.find((p) => p.year === 2024)!.value).toBe(2);
  expect(cub[cub.length - 1]).toEqual({ year: 2025, value: 0 });
  expect(cub.length).toBe(2025 - FIRST_SEASON + 1);
});

test("coverage floor: fewer than 8 exposed countries ships nothing", () => {
  const ex = exposureFromPoints(parseIbtracsCsv(FIXTURE, 2025), SHAPES);
  expect(indicatorsFromExposure(ex, 2025)).toEqual([]);
});

test("running season is never shipped", () => {
  expect(lastFullSeason(new Date("2026-09-30T00:00:00Z"))).toBe(2025);
});
