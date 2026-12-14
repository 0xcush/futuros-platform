import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import { PREFIXES, SOURCES } from "./osm-amenities.meta";
import {
  OSM_AMENITY_PICKS,
  OSM_TAGINFO_REGION,
  OSM_UA,
  adapterOsmAmenities,
  chronologyTotal,
  lastCompleteYear,
  osmAmenityUrl,
  osmChronologyApiUrl,
  per100k,
  populationFromWbRows,
  reconciles,
  statsAllCount,
  yearEndCounts,
} from "./osm-amenities";

const FIX = path.join(import.meta.dir, "fixtures");
const chron = JSON.parse(
  readFileSync(path.join(FIX, "osm-amenities-uruguay-hospital-chronology.json"), "utf8"),
);
const stats = JSON.parse(
  readFileSync(path.join(FIX, "osm-amenities-uruguay-hospital-stats.json"), "utf8"),
);

const PARAM_SLUGS = new Set([
  "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
  "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
  "cohesion-social-inclusion", "gobernanza-democratica",
]);

test("adapter is exported with a stable name", () => {
  expect(adapterOsmAmenities.name).toBe("OpenStreetMap amenities (Geofabrik taginfo)");
  expect(typeof adapterOsmAmenities.run).toBe("function");
});

test("OSM_GEOFABRIK metadata: share-alike licence, methodology, prefixes cover every pick", () => {
  const meta = SOURCES.OSM_GEOFABRIK;
  expect(meta).toBeDefined();
  expect(meta.license).toBe("share-alike");
  expect(meta.url_root.length).toBeGreaterThan(20);
  for (const m of [meta.methodology, meta.methodology_en, meta.methodology_pt]) {
    expect((m ?? "").length).toBeGreaterThan(80);
    expect(m).toContain("OpenStreetMap");
    expect(m).not.toContain("—");
  }
  const pfx = new Set(PREFIXES.map(([p]) => p));
  for (const pick of OSM_AMENITY_PICKS) {
    expect(pfx.has(`${pick.spec.citation_prefix}-`), pick.spec.citation_prefix).toBe(true);
    expect(pick.spec.citation_prefix.startsWith("osm-amenity-")).toBe(true);
    expect(pick.spec.source_key).toBe("OSM_GEOFABRIK");
  }
  for (const [p] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(p).not.toBe("osm-");
  }
});

test("specs are neutral, use valid pillar slugs, no em-dashes", () => {
  for (const pick of OSM_AMENITY_PICKS) {
    expect(pick.spec.good_direction).toBe("neutral");
    for (const p of pick.spec.pillars) expect(PARAM_SLUGS.has(p), p).toBe(true);
    for (const s of [pick.spec.label_es, pick.spec.label_en, pick.spec.source_name]) {
      expect(s).not.toContain("—");
    }
    expect(pick.spec.label_es).toContain("OSM");
  }
});

test("source URLs are per-country deep links, more specific than url_root", () => {
  const root = SOURCES.OSM_GEOFABRIK.url_root;
  for (const iso of ISO3_COUNTRIES) {
    for (const pick of OSM_AMENITY_PICKS) {
      const u = osmAmenityUrl(iso, pick.value);
      expect(u).not.toBe(root);
      expect(u).not.toBe(root.replace(/\/$/, ""));
    }
  }
  expect(osmAmenityUrl("URY", "hospital")).toBe(
    "https://taginfo.geofabrik.de/south-america:uruguay/tags/amenity=hospital#chronology",
  );
  expect(osmChronologyApiUrl("south-america:uruguay", "school")).toBe(
    "https://taginfo.geofabrik.de/south-america:uruguay/api/4/tag/chronology?key=amenity&value=school",
  );
  // Combined HTI+DOM extract and missing TTO are honestly uncovered.
  for (const iso of ["HTI", "DOM", "TTO"]) expect(OSM_TAGINFO_REGION[iso]).toBeUndefined();
  for (const iso of Object.keys(OSM_TAGINFO_REGION)) {
    expect((ISO3_COUNTRIES as readonly string[]).includes(iso), iso).toBe(true);
  }
  expect(Object.keys(OSM_TAGINFO_REGION).length).toBe(22);
  expect(OSM_UA).not.toMatch(/^Mozilla/);
});

test("recorded Uruguay hospital chronology reconciles with stats and yields year-end counts", () => {
  const total = chronologyTotal(chron.data);
  expect(total).toBe(137);
  expect(statsAllCount(stats.data)).toBe(137);
  expect(reconciles(total, statsAllCount(stats.data))).toBe(true);
  expect(lastCompleteYear(chron.data_until)).toBe(2025);

  const counts = yearEndCounts(chron.data, 2010, 2025);
  const byYear = Object.fromEntries(counts.map((p) => [p.year, p.value]));
  expect(counts[0]).toEqual({ year: 2010, value: 6 });
  expect(byYear[2021]).toBe(140);
  // 2022 had no edits: the running total carries, it is a real year-end state.
  expect(byYear[2022]).toBe(140);
  expect(byYear[2025]).toBe(135);
  // Running year (2026) never emitted.
  expect(byYear[2026]).toBeUndefined();
  expect(counts.length).toBe(16);
});

test("reconciliation guard rejects drift, missing stats and zero totals", () => {
  expect(reconciles(100, 101)).toBe(true);
  expect(reconciles(100, 110)).toBe(false);
  // Tiny counts get 3 objects of absolute slack; beyond that they drop.
  expect(reconciles(49, 46)).toBe(true);
  expect(reconciles(1309, 1257)).toBe(false);
  expect(reconciles(100, null)).toBe(false);
  expect(reconciles(0, 0)).toBe(false);
  expect(statsAllCount([{ type: "nodes", count: 3 }])).toBeNull();
});

test("lastCompleteYear only counts Dec 31 as a closed year", () => {
  expect(lastCompleteYear("2026-09-29T15:08:41Z")).toBe(2025);
  expect(lastCompleteYear("2025-12-31T23:00:00Z")).toBe(2025);
  expect(lastCompleteYear(undefined)).toBeNull();
});

test("yearEndCounts drops a negative running total instead of clamping", () => {
  const rows = [
    { date: "2012-01-01", nodes: 1, ways: 0, relations: 0 },
    { date: "2013-01-01", nodes: -3, ways: 0, relations: 0 },
  ];
  expect(yearEndCounts(rows, 2010, 2014)).toEqual([]);
  expect(yearEndCounts([], 2010, 2014)).toEqual([]);
});

test("per100k divides by same-year population and drops years without it (no imputation)", () => {
  const pop = populationFromWbRows([
    { countryiso3code: "URY", date: "2024", value: 3386588 },
    { countryiso3code: "URY", date: "2025", value: 3384688 },
    { countryiso3code: "URY", date: "2023", value: null },
    { countryiso3code: "USA", date: "2025", value: 340000000 },
    { countryiso3code: "LCN", date: "2025", value: 660000000 },
  ]);
  expect([...pop.keys()]).toEqual(["URY"]);
  const s = per100k(
    [
      { year: 2023, value: 137 },
      { year: 2024, value: 137 },
      { year: 2025, value: 135 },
    ],
    pop.get("URY"),
  );
  expect(s).toEqual([
    { year: 2024, value: 4.05 },
    { year: 2025, value: 3.99 },
  ]);
  expect(per100k([{ year: 2024, value: 1 }], undefined)).toEqual([]);
});
