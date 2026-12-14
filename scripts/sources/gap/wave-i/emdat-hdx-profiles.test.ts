/**
 * EM-DAT country profiles (HDX mirror) contract tests. Zero network: the fixture
 * holds the header, the HXL tag row and 22 real rows of the CRED global file
 * EMDAT-country-profiles_2026_09_30.xlsx fetched 2026-09-30: every Trinidad and
 * Tobago row (blank deaths/affected cells), Haiti 2021 and 2024, Brazil 2024,
 * Colombia 2026 (running year) and Afghanistan 2000 (out of LAC).
 */
import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { ISO3_COUNTRIES } from "../../lib";
import {
  EMDAT_COLUMNS, EMDAT_FIRST_YEAR, EMDAT_SPECS, adapterEmdatHdxProfiles, emdatUrl, gridFromXlsx,
  indicatorsFromRows, isClimate, lastFullYear, parseEmdatRows, seriesFromRows, xlsxResourceUrl,
} from "./emdat-hdx-profiles";
import { PREFIXES, SOURCES } from "./emdat-hdx-profiles.meta";
import { GAP_SOURCE_REGISTRY } from "../../../../src/lib/gap-sources";
import { deepLinkFor, inferSourceKey, lookupSourceMeta } from "../../../../src/lib/source-registry";

const GRID: unknown[][] = JSON.parse(
  fs.readFileSync(path.join(import.meta.dir, "fixtures/emdat-hdx-profiles.json"), "utf8"),
);
const ROWS = parseEmdatRows(GRID, 1);
const LAST = 2025;

const valueAt = (m: Map<string, { year: number; value: number }[]>, iso: string, y: number) =>
  m.get(iso)?.find((p) => p.year === y)?.value;

test("adapter is exported with a stable name", () => {
  expect(adapterEmdatHdxProfiles.name).toBe("EM-DAT country profiles (HDX mirror)");
  expect(typeof adapterEmdatHdxProfiles.run).toBe("function");
});

test("reuses the built-in EMDAT key; every prefix routes to it", () => {
  expect(Object.keys(SOURCES)).toEqual([]);
  expect(GAP_SOURCE_REGISTRY.EMDAT).toBeUndefined(); // no shadow meta
  const meta = lookupSourceMeta("EMDAT" as never);
  expect(meta).toBeDefined();
  expect(meta!.url_root.length).toBeGreaterThan(10);
  const pfx = new Set(PREFIXES.map(([p]) => p));
  for (const spec of Object.values(EMDAT_SPECS)) {
    expect(pfx.has(`${spec.citation_prefix}-`), spec.citation_prefix).toBe(true);
    expect(spec.source_key).toBe("EMDAT");
    expect(spec.good_direction).toBe("neutral");
    expect(spec.pillars).toEqual(["medio-ambiente-clima"]);
    for (const s of [spec.label_es, spec.label_en, spec.source_name]) expect(s.includes("—")).toBe(false);
    // Built-in resolution works for the final citation id even before the gap index lists this module.
    expect(inferSourceKey(`${spec.citation_prefix}-hti-2025`)).toBe("EMDAT");
    // bakedUrl falls back to the adapter's per-country link when the registry has no template.
    expect(deepLinkFor(`${spec.citation_prefix}-hti-2025`)).toBe(meta!.url_root);
  }
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("EMDAT");
  }
});

test("per-country deep link is strictly more specific than url_root", () => {
  const root = lookupSourceMeta("EMDAT" as never)!.url_root.replace(/\/$/, "");
  for (const iso of ISO3_COUNTRIES) {
    const u = emdatUrl(iso);
    expect(u.replace(/\/$/, "")).not.toBe(root);
    expect(u.startsWith("https://data.humdata.org/dataset/emdat-country-profiles")).toBe(true);
  }
  expect(emdatUrl("HTI")).toBe("https://data.humdata.org/dataset/emdat-country-profiles-hti");
  expect(emdatUrl("TTO")).toBe("https://data.humdata.org/dataset/emdat-country-profiles");
});

test("parser keeps LAC Natural rows, blanks stay null", () => {
  expect(ROWS.some((r) => r.iso3 === "AFG")).toBe(false);
  const tto2018 = ROWS.find((r) => r.iso3 === "TTO" && r.year === 2018)!;
  expect(tto2018.events).toBe(1);
  expect(tto2018.deaths).toBeNull();
  expect(tto2018.affected).toBe(150000);
});

test("parser guard fails loudly on layout change or truncation", () => {
  const renamed = GRID.map((r, i) => (i === 0 ? (r as string[]).map((h) => (h === EMDAT_COLUMNS.deaths ? "Deaths" : h)) : r));
  expect(() => parseEmdatRows(renamed, 1)).toThrow(/missing Total Deaths/);
  expect(() => parseEmdatRows([GRID[0], ...GRID.slice(2)], 1)).toThrow(/HXL/);
  expect(() => parseEmdatRows(GRID)).toThrow(/truncated/);
  expect(() => parseEmdatRows([])).toThrow(/empty/);
});

test("series: real values, census zeros, unreported years dropped, running year excluded", () => {
  const events = seriesFromRows(ROWS, "events", EMDAT_FIRST_YEAR, LAST);
  const deaths = seriesFromRows(ROWS, "deaths", EMDAT_FIRST_YEAR, LAST);
  const affected = seriesFromRows(ROWS, "affected", EMDAT_FIRST_YEAR, LAST);
  const climate = seriesFromRows(ROWS, "climate", EMDAT_FIRST_YEAR, LAST);
  // Brazil 2024: 11 events, 275 deaths (sample cross-check).
  expect(valueAt(events, "BRA", 2024)).toBe(11);
  expect(valueAt(deaths, "BRA", 2024)).toBe(275);
  // Haiti 2021: 2,575 earthquake + 7 flood deaths; the storm row's blank deaths do not zero the year.
  expect(valueAt(deaths, "HTI", 2021)).toBe(2582);
  expect(valueAt(events, "HTI", 2021)).toBe(4);
  expect(valueAt(climate, "HTI", 2021)).toBe(3); // earthquake is geophysical
  // Census zero: TTO has no EM-DAT row in 2002.
  expect(valueAt(events, "TTO", 2002)).toBe(0);
  expect(valueAt(deaths, "TTO", 2002)).toBe(0);
  // Not reported: TTO 2018 had an event with blank deaths -> dropped, not 0.
  expect(valueAt(events, "TTO", 2018)).toBe(1);
  expect(valueAt(deaths, "TTO", 2018)).toBeUndefined();
  expect(valueAt(affected, "TTO", 2018)).toBe(150000);
  // TTO 2005: both blank -> dropped from both.
  expect(valueAt(deaths, "TTO", 2005)).toBeUndefined();
  expect(valueAt(affected, "TTO", 2005)).toBeUndefined();
  // Running year never shipped; COL only has 2026 rows, so no COL series at all.
  expect(events.has("COL")).toBe(false);
  for (const s of events.values()) expect(s.every((p) => p.year >= EMDAT_FIRST_YEAR && p.year <= LAST)).toBe(true);
  // A country with events has every window year for the count metric.
  expect(events.get("TTO")!.length).toBe(LAST - EMDAT_FIRST_YEAR + 1);
  // Out-of-LAC never appears.
  expect(events.has("AFG")).toBe(false);
});

test("isClimate covers the three hydro-meteorological subgroups only", () => {
  const sub = (s: string) => isClimate({ year: 2020, iso3: "HTI", subgroup: s, events: 1, deaths: null, affected: null });
  expect(sub("Hydrological")).toBe(true);
  expect(sub("Meteorological")).toBe(true);
  expect(sub("Climatological")).toBe(true);
  expect(sub("Geophysical")).toBe(false);
  expect(sub("Biological")).toBe(false);
});

test("8-country floor: the 3-country fixture yields no indicator", () => {
  expect(indicatorsFromRows(ROWS, LAST)).toEqual([]);
});

test("xlsx round-trip through gridFromXlsx keeps numbers and blanks", () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(GRID as unknown[][]), "EM-DAT (2026-09-30)");
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const rows = parseEmdatRows(gridFromXlsx(buf), 1);
  expect(rows.length).toBe(ROWS.length);
  expect(rows.find((r) => r.iso3 === "HTI" && r.year === 2021 && r.subgroup === "Geophysical")!.deaths).toBe(2575);
});

test("resolves the dated XLSX resource from package_show", () => {
  const pkg = { result: { resources: [
    { format: "CSV", name: "other.csv", url: "https://x/other.csv" },
    { format: "XLSX", name: "EMDAT-country-profiles_2026_09_30.xlsx",
      url: "https://data.humdata.org/dataset/74163686-a029-4e27-8fbf-c5bfcd13f953/resource/c5ce40d6-07b1-4f36-955a-d6196436ff6b/download/emdat-country-profiles_2026_09_30.xlsx" },
  ] } };
  expect(xlsxResourceUrl(pkg)).toMatch(/emdat-country-profiles_2026_09_30\.xlsx$/);
  expect(xlsxResourceUrl(null)).toBeNull();
  expect(xlsxResourceUrl({ result: { resources: [] } })).toBeNull();
});

test("lastFullYear excludes the running year", () => {
  expect(lastFullYear(new Date("2026-09-30T00:00:00Z"))).toBe(2025);
});
