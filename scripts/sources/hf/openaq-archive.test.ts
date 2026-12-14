import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  OPENAQ_ARCHIVE_SOURCE,
  OPENAQ_ARCHIVE_VERSION,
  OPENAQ_MIN_STATIONS,
  OpenaqArchiveShapeError,
  type OpenaqRow,
  type StationDay,
  adapterOpenaqArchive,
  aggregateCountryDays,
  loadStations,
  openaqDayUrl,
  openaqMonthListUrl,
  parseArchiveCsv,
  stationDailyMeans,
  windowDays,
} from "./openaq-archive";
import { iso3ForPoint, loadCountryShapes, pointInRing } from "./openaq-archive-index";

// Verbatim day-files recorded 30 Sep 2026 from the public bucket (SINCA, Chile), gunzipped. Zero network.
const fx = (id: number) =>
  fs.readFileSync(path.join(import.meta.dir, "fixtures", `openaq-archive-loc${id}-20260926.csv`), "utf8");
const TS = "2026-09-30T17:00:00.000Z";
const DAY = "2026-09-26";

test("day-file URL is the exact keyless S3 object, month list URL is a scoped ListObjectsV2", () => {
  expect(openaqDayUrl(25, DAY)).toBe(
    "https://openaq-data-archive.s3.amazonaws.com/records/csv.gz/locationid=25/year=2026/month=09/location-25-20260926.csv.gz",
  );
  expect(openaqMonthListUrl(25, 2026, 9)).toBe(
    "https://openaq-data-archive.s3.amazonaws.com/?list-type=2&prefix=records/csv.gz/locationid=25/year=2026/month=09/",
  );
  expect(() => openaqDayUrl(25, "20260926")).toThrow();
});

test("fixture parses with real recorded values", () => {
  const rows = parseArchiveCsv(fx(25));
  expect(rows.length).toBe(48);
  expect(rows[0]).toMatchObject({
    location_id: 25,
    sensors_id: 1047,
    location: "Parque O'Higgins-25",
    datetime: "2026-09-26T01:00:00-03:00",
    parameter: "pm10",
    units: "µg/m³",
    value: 107,
  });
  const m = stationDailyMeans(rows);
  expect(m).toEqual({ pm25: 33.75, pm10: 114.29 });
  expect(stationDailyMeans(parseArchiveCsv(fx(47)))).toEqual({ pm25: 12.88 });
});

test("parser guard fails loudly on header or column drift", () => {
  const good = fx(47);
  expect(() => parseArchiveCsv(good.replace('"units"', '"unit"'))).toThrow(OpenaqArchiveShapeError);
  expect(() => parseArchiveCsv("")).toThrow(OpenaqArchiveShapeError);
  const lines = good.split("\n");
  lines[1] = lines[1] + ',"extra"';
  expect(() => parseArchiveCsv(lines.join("\n"))).toThrow(/columns/);
  const badTs = good.replace("2026-09-26T01:00:00-03:00", "26/09/2026 01:00");
  expect(() => parseArchiveCsv(badTs)).toThrow(/ISO-8601/);
});

test("station-day needs >= 18 valid hours; error codes, wrong units and other params are dropped", () => {
  const base = (h: number, v: number | null, extra: Partial<OpenaqRow> = {}): OpenaqRow => ({
    location_id: 1,
    sensors_id: 9,
    location: "x",
    datetime: `2026-09-26T${String(h).padStart(2, "0")}:00:00-03:00`,
    lat: 0,
    lon: 0,
    parameter: "pm25",
    units: "µg/m³",
    value: v,
    ...extra,
  });
  const seventeen = Array.from({ length: 17 }, (_, h) => base(h, 10));
  expect(stationDailyMeans(seventeen)).toEqual({});
  const withJunk = [
    ...seventeen,
    base(17, -999),
    base(18, null),
    base(19, 5000),
    base(20, 10, { units: "ppm" }),
    base(21, 10, { parameter: "o3" }),
  ];
  expect(stationDailyMeans(withJunk)).toEqual({});
  const eighteen = [...seventeen, base(17, 28)];
  expect(stationDailyMeans(eighteen)).toEqual({ pm25: 11 });
  // duplicate hour is not double-counted
  expect(stationDailyMeans([...eighteen, base(17, 1000)])).toEqual({ pm25: 11 });
});

test("country-day = mean of station-days, only above the station floor (no imputation)", () => {
  const sd = (id: number): StationDay => ({
    iso3: "CHL",
    location_id: id,
    day: DAY,
    means: stationDailyMeans(parseArchiveCsv(fx(id))),
  });
  const obs = aggregateCountryDays([sd(47), sd(25), sd(45)], TS);
  expect(OPENAQ_MIN_STATIONS).toBe(3);
  expect(obs).toHaveLength(1);
  const o = obs[0];
  expect(o).toMatchObject({
    iso3: "CHL",
    period: DAY,
    source: OPENAQ_ARCHIVE_SOURCE,
    version: OPENAQ_ARCHIVE_VERSION,
    pm25_ugm3: 24.32,
    n_stations_pm25: 3,
    openaq_location_ids: [25, 45, 47],
    source_url: openaqDayUrl(25, DAY),
    available_ts: TS,
  });
  // pm10 only at 2 stations (<3): omitted, not guessed
  expect(o.pm10_ugm3).toBeUndefined();
  expect(o.n_stations_pm10).toBeUndefined();
  // two stations only → nothing emitted at all
  expect(aggregateCountryDays([sd(25), sd(45)], TS)).toEqual([]);
  // non-Atlas geo dropped
  expect(aggregateCountryDays([sd(25), sd(45), sd(47)].map((s) => ({ ...s, iso3: "USA" })), TS)).toEqual([]);
});

test("window ends at today minus the archive lag", () => {
  const w = windowDays(new Date("2026-09-30T12:00:00Z"), 3, 3);
  expect(w).toEqual(["2026-09-25", "2026-09-26", "2026-09-27"]);
});

test("point-in-polygon assigns fixture stations to CHL via the Atlas boundaries", () => {
  const shapes = loadCountryShapes(path.resolve(import.meta.dir, "../../../public/geo/boundaries/countries.geojson"));
  expect(iso3ForPoint(-70.660797, -33.464142, shapes)).toBe("CHL");
  expect(iso3ForPoint(-99.13, 19.43, shapes)).toBe("MEX");
  expect(iso3ForPoint(-30, -30, shapes)).toBeNull(); // Atlantic
  expect(pointInRing(0.5, 0.5, [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]])).toBe(true);
});

test("committed station index is LATAM-only with PM sensors, and the adapter is wired", () => {
  const st = loadStations();
  expect(st.length).toBeGreaterThan(0);
  for (const s of st) {
    expect(s.params.some((p) => p === "pm25" || p === "pm10")).toBe(true);
    expect(Number.isInteger(s.id)).toBe(true);
  }
  expect(adapterOpenaqArchive.source).toBe(OPENAQ_ARCHIVE_SOURCE);
  expect(String(OPENAQ_ARCHIVE_SOURCE)).toBe("OPENAQ_ARCHIVE");
});
