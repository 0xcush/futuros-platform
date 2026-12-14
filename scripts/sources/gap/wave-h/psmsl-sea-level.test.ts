import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import { SOURCES, PREFIXES } from "./psmsl-sea-level.meta";
import {
  ANOMALY_SPEC,
  PSMSL_REFERENCE_STATIONS,
  PSMSL_URL_ROOT,
  TREND_SPEC,
  adapterPsmslSeaLevel,
  anomalySeries,
  buildIndicators,
  isCurrent,
  parseRlrAnnual,
  psmslAnnualUrl,
  psmslStationUrl,
  trendMmPerYear,
} from "./psmsl-sea-level";

const fx = (n: string) => readFileSync(join(import.meta.dir, "fixtures", n), "utf8");
const VALPARAISO = fx("psmsl-499.rlrdata"); // CHL, recorded 2026-09-30
const MONTEVIDEO = fx("psmsl-431.rlrdata"); // URY, recorded 2026-09-30

test("adapter name is stable", () => {
  expect(adapterPsmslSeaLevel.name).toBe("PSMSL sea level (RLR annual)");
});

test("PSMSL registry metadata is complete and prefixes cover every citation_prefix", () => {
  const m = SOURCES.PSMSL;
  expect(m).toBeDefined();
  expect(m.url_root).toBe(PSMSL_URL_ROOT);
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en?.length ?? 0).toBeGreaterThan(80);
  expect(m.methodology_pt?.length ?? 0).toBeGreaterThan(80);
  expect(m.methodology).not.toContain("—");
  const pfx = PREFIXES.map(([p]) => p);
  for (const spec of [ANOMALY_SPEC, TREND_SPEC]) {
    expect(pfx).toContain(`${spec.citation_prefix}-`);
    expect(spec.source_key).toBe("PSMSL");
    expect(spec.pillars).toEqual(["medio-ambiente-clima"]);
    expect(spec.good_direction).toBe("neutral");
    expect(spec.label_es).not.toContain("—");
  }
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("PSMSL");
  }
});

test("station deep links are more specific than url_root for every pinned ISO3", () => {
  for (const iso of ISO3_COUNTRIES) {
    const u = psmslStationUrl(iso);
    expect(u).not.toBe(PSMSL_URL_ROOT);
    expect(u.replace(/\/$/, "")).not.toBe(PSMSL_URL_ROOT.replace(/\/$/, ""));
  }
  expect(psmslStationUrl("CHL")).toBe("https://psmsl.org/data/obtaining/stations/499.php");
  expect(psmslAnnualUrl(499)).toBe("https://psmsl.org/data/obtaining/rlr.annual.data/499.rlrdata");
  for (const iso of Object.keys(PSMSL_REFERENCE_STATIONS)) {
    expect(ISO3_COUNTRIES).toContain(iso);
  }
});

test("parser drops -99999 and attention-flagged rows, never imputes", () => {
  const body = [
    " 2020;  7100;N;000",
    " 2021;-99999;N;000",
    " 2022;  7110;Y;000",
    " 2023;  7200;N;001",
    "garbage",
    " 2024;  7120;N;000",
  ].join("\n");
  const pts = parseRlrAnnual(body);
  expect(pts.map((p) => p.year)).toEqual([2020, 2022, 2024]);
  expect(pts.find((p) => p.year === 2021)).toBeUndefined();
});

test("Valparaíso fixture parses to real values and a guarded trend", () => {
  const pts = parseRlrAnnual(VALPARAISO);
  expect(pts.at(-1)).toEqual({ year: 2025, value: 7086 });
  expect(pts.find((p) => p.year === 2023)?.value).toBe(7098);
  const t = trendMmPerYear(pts);
  expect(t).not.toBeNull();
  expect(t!.year).toBe(2025);
  expect(t!.value).toBeGreaterThan(1);
  expect(t!.value).toBeLessThan(4);
  const a = anomalySeries(pts)!;
  expect(a[0].year).toBeGreaterThanOrEqual(2000);
  // anomaly = value minus the station's own 2015-2024 mean
  const base = pts.filter((p) => p.year >= 2015 && p.year <= 2024);
  const mean = base.reduce((s, p) => s + p.value, 0) / base.length;
  expect(a.at(-1)!.value).toBeCloseTo(7086 - mean, 1);
});

test("short records are refused by the 20-year trend guard", () => {
  const short = Array.from({ length: 13 }, (_, i) => ({ year: 2012 + i, value: 7000 + 9 * i }));
  expect(trendMmPerYear(short)).toBeNull();
  const thinBase = [{ year: 2015, value: 1 }, { year: 2024, value: 2 }];
  expect(anomalySeries(thinBase)).toBeNull();
});

test("vintage guard and 8-country floor", () => {
  const chl = parseRlrAnnual(VALPARAISO);
  const ury = parseRlrAnnual(MONTEVIDEO);
  expect(isCurrent(chl, 2024)).toBe(true);
  expect(isCurrent(chl.filter((p) => p.year <= 2022), 2024)).toBe(false);

  // Only two countries: below floor, nothing emitted.
  expect(buildIndicators(new Map([["CHL", chl], ["URY", ury]]), 2024)).toEqual([]);

  // Nine pinned countries using the same record: anomaly and trend both clear the floor.
  const isos = ["ARG", "CHL", "COL", "CRI", "CUB", "DOM", "ECU", "PER", "URY"];
  const m = new Map(isos.map((i) => [i, chl]));
  m.set("BRA", chl.filter((p) => p.year <= 2022)); // stale: dropped
  m.set("MEX", chl); // not pinned: dropped
  const out = buildIndicators(m, 2024);
  expect(out.map((d) => d.spec.id).sort()).toEqual([ANOMALY_SPEC.id, TREND_SPEC.id].sort());
  for (const d of out) {
    expect(d.byCountry.has("BRA")).toBe(false);
    expect(d.byCountry.has("MEX")).toBe(false);
    expect(d.byCountry.size).toBe(9);
  }
});
