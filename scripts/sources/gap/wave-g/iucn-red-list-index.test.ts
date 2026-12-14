import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  RLI_SPEC,
  adapterIucnRedListIndex,
  assertRliShape,
  rliByCountry,
  rliSeriesFromRows,
  rliUrl,
  type RliRow,
} from "./iucn-red-list-index";
import { SOURCES, PREFIXES } from "./iucn-red-list-index.meta";

const fixture = JSON.parse(
  readFileSync(join(import.meta.dir, "fixtures/iucn-red-list-index-bra.json"), "utf8"),
);

test("adapter + spec are well-formed", () => {
  expect(adapterIucnRedListIndex.name).toBe("IUCN Red List Index (UN SDG 15.5.1)");
  expect(RLI_SPEC.pillars).toEqual(["medio-ambiente-clima"]);
  expect(RLI_SPEC.source_key).toBe("IUCNRLI");
  expect(RLI_SPEC.source_name).not.toContain("—");
  expect(RLI_SPEC.label_es).not.toContain("—");
});

test("IUCNRLI source meta + prefix rule", () => {
  const meta = SOURCES.IUCNRLI;
  expect(meta).toBeDefined();
  expect(meta.url_root.length).toBeGreaterThan(20);
  expect(meta.methodology.length).toBeGreaterThan(80);
  expect(meta.methodology_en?.length ?? 0).toBeGreaterThan(80);
  expect(meta.methodology_pt?.length ?? 0).toBeGreaterThan(80);
  expect(meta.license).toBe("non-commercial");
  expect(PREFIXES).toContainEqual(["iucn-rli-", "IUCNRLI"]);
  expect(`${RLI_SPEC.citation_prefix}-`).toBe("iucn-rli-");
});

test("per-country URL is the exact SDG GET and differs from url_root", () => {
  const root = SOURCES.IUCNRLI.url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = rliUrl(iso);
    expect(u).not.toBe(root);
    expect(u).toContain("seriesCode=ER_RSK_LST");
    expect(u).toMatch(/&areaCode=\d+&/);
  }
  expect(rliUrl("BRA")).toContain("areaCode=76&");
});

test("recorded Brazil payload parses to real 2018-2025 values", () => {
  const rows = assertRliShape(fixture);
  const s = rliSeriesFromRows(rows, "BRA");
  expect(s.length).toBe(8);
  expect(s[0].year).toBe(2018);
  expect(s.at(-1)).toEqual({ year: 2025, value: 0.7834 });
  // Wrong geo gets nothing out of Brazil's payload.
  expect(rliSeriesFromRows(rows, "MEX")).toEqual([]);
});

test("parser guard fails loudly on a moved contract", () => {
  expect(() => assertRliShape({})).toThrow(/no data\[\]/);
  expect(() => assertRliShape({ data: [{ series: "ER_PTD_TERR", geoAreaCode: "76", timePeriodStart: 2025, value: "1" }] })).toThrow(/unexpected series/);
  expect(() => assertRliShape({ data: [{ series: "ER_RSK_LST", geoAreaCode: "76" }] })).toThrow(/contract changed/);
});

test("drops nulls, out-of-range, pre-2000, conflicting years, non-LAC; enforces minPoints", () => {
  const rows: RliRow[] = [
    { series: "ER_RSK_LST", geoAreaCode: "32", timePeriodStart: 1999, value: "0.9" }, // pre-window
    { series: "ER_RSK_LST", geoAreaCode: "32", timePeriodStart: 2020, value: "0.86" },
    { series: "ER_RSK_LST", geoAreaCode: "32", timePeriodStart: 2021, value: null }, // null
    { series: "ER_RSK_LST", geoAreaCode: "32", timePeriodStart: 2022, value: "1.4" }, // out of range
    { series: "ER_RSK_LST", geoAreaCode: "32", timePeriodStart: 2023, value: "0.85" },
    { series: "ER_RSK_LST", geoAreaCode: "32", timePeriodStart: 2023, value: "0.80" }, // conflict
    { series: "ER_RSK_LST", geoAreaCode: "32", timePeriodStart: 2024, value: "0.858" },
  ];
  expect(rliSeriesFromRows(rows, "ARG")).toEqual([
    { year: 2020, value: 0.86 },
    { year: 2024, value: 0.858 },
  ]);
  const one: RliRow[] = [{ series: "ER_RSK_LST", geoAreaCode: "84", timePeriodStart: 2025, value: "0.86" }];
  const usa: RliRow[] = [
    { series: "ER_RSK_LST", geoAreaCode: "840", timePeriodStart: 2024, value: "0.8" },
    { series: "ER_RSK_LST", geoAreaCode: "840", timePeriodStart: 2025, value: "0.8" },
  ];
  const m = rliByCountry([["ARG", rows], ["BLZ", one], ["USA", usa]]);
  expect([...m.keys()]).toEqual(["ARG"]); // BLZ below minPoints, USA not LAC
});
