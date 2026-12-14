/**
 * ReliefWeb disasters (HDX mirror) contract tests. Zero network: the fixture
 * holds 6 real rows of the HDX export fetched 2026-09-30 (description column
 * blanked to keep it small): Hurricane Melissa 2025 (BHS/CUB/DOM/HTI/JAM/TCA),
 * Colombia earthquake 2026 (running year), Guatemala dengue 2024 (epidemic),
 * Peru floods 2023, Georgia flash floods 2023 (out of LAC) and Hurricane Mitch
 * 1998 (before the window).
 */
import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  RW_FIRST_YEAR, RW_REQUIRED_COLUMNS, RW_SPECS, adapterReliefwebDisasters, indicatorsFromDisasters,
  isClimate, lastFullYear, parseReliefwebCsv, reliefwebUrl, seriesFromDisasters, type RwDisaster,
} from "./reliefweb-disasters";
import { PREFIXES, SOURCES } from "./reliefweb-disasters.meta";

const FIXTURE = fs.readFileSync(path.join(import.meta.dir, "fixtures/reliefweb-disasters.csv"), "utf8");

test("adapter is exported with a stable name", () => {
  expect(adapterReliefwebDisasters.name).toBe("ReliefWeb disasters list (HDX mirror)");
  expect(typeof adapterReliefwebDisasters.run).toBe("function");
});

test("RELIEFWEB registry entry, licence and prefixes", () => {
  const m = SOURCES.RELIEFWEB;
  expect(m).toBeDefined();
  expect(m.key).toBe("RELIEFWEB");
  expect(m.license).toBe("cc-by");
  for (const s of [m.methodology, m.methodology_en, m.methodology_pt]) expect(s.length).toBeGreaterThan(80);
  const pfx = new Set(PREFIXES.map(([p]) => p));
  for (const spec of Object.values(RW_SPECS)) {
    expect(pfx.has(`${spec.citation_prefix}-`), spec.citation_prefix).toBe(true);
    expect(spec.source_key).toBe("RELIEFWEB");
    expect(spec.good_direction).toBe("neutral");
    expect(spec.pillars).toEqual(["medio-ambiente-clima"]);
    for (const s of [spec.label_es, spec.label_en, spec.source_name]) expect(s.includes("—")).toBe(false);
  }
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("RELIEFWEB");
  }
});

test("per-country deep link is strictly more specific than url_root", () => {
  const root = SOURCES.RELIEFWEB.url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = reliefwebUrl(iso);
    expect(u).not.toBe(root);
    expect(u.replace(/\/$/, "")).not.toBe(root.replace(/\/$/, ""));
    expect(u).toMatch(/advanced-search=%28C\d+%29$/);
  }
  expect(reliefwebUrl("HTI")).toBe("https://reliefweb.int/disasters?advanced-search=%28C113%29");
});

test("parser keeps LAC countries only, dedups ids, reads event year", () => {
  const dup = FIXTURE + FIXTURE.split("\n").slice(1).join("\n");
  const ds = parseReliefwebCsv(dup, 1);
  expect(ds.map((d) => d.id).sort()).toEqual(["51516", "52048", "52461", "52670", "6417"]);
  const melissa = ds.find((d) => d.id === "52461")!;
  expect(melissa.year).toBe(2025);
  expect(melissa.iso3).toEqual(["CUB", "DOM", "HTI", "JAM"]); // BHS, TCA dropped
  expect(melissa.types).toEqual(["FL", "TC"]);
  expect(isClimate(melissa)).toBe(true);
  expect(isClimate(ds.find((d) => d.id === "52048")!)).toBe(false); // dengue
  expect(isClimate(ds.find((d) => d.id === "52670")!)).toBe(false); // earthquake
});

test("parser guard fails loudly on layout change or truncated export", () => {
  expect(() => parseReliefwebCsv(FIXTURE)).toThrow(/truncated/);
  const broken = FIXTURE.replace(",country-iso3,", ",country-iso,");
  expect(() => parseReliefwebCsv(broken, 1)).toThrow(/missing country-iso3/);
  expect(() => parseReliefwebCsv("", 1)).toThrow(/empty/);
  expect(RW_REQUIRED_COLUMNS).toContain("date-event");
});

test("series: window, running year excluded, zeros only inside exposed countries", () => {
  const ds = parseReliefwebCsv(FIXTURE, 1);
  const s = seriesFromDisasters(ds, () => true, RW_FIRST_YEAR, 2025);
  // Mitch 1998 is before the window and COL 2026 after it: neither country appears via them.
  expect(s.has("COL")).toBe(false);
  expect(s.has("NIC")).toBe(false);
  expect([...s.keys()].sort()).toEqual(["CUB", "DOM", "GTM", "HTI", "JAM", "PER"]);
  const hti = s.get("HTI")!;
  expect(hti.length).toBe(2025 - RW_FIRST_YEAR + 1);
  expect(hti[0]).toEqual({ year: 2000, value: 0 });
  expect(hti.at(-1)).toEqual({ year: 2025, value: 1 });
  expect(s.get("PER")!.find((p) => p.year === 2023)!.value).toBe(1);
  const climate = seriesFromDisasters(ds, isClimate, RW_FIRST_YEAR, 2025);
  expect(climate.has("GTM")).toBe(false); // only the dengue epidemic
});

test("8-country floor: thin fixture yields no indicator", () => {
  const ds = parseReliefwebCsv(FIXTURE, 1);
  expect(indicatorsFromDisasters(ds, 2025)).toEqual([]);
});

test("8-country floor passes with enough exposed countries and counts multi-country once each", () => {
  const isos = ["ARG", "BOL", "BRA", "CHL", "COL", "ECU", "MEX", "PER", "URY"];
  const ds: RwDisaster[] = [
    { id: "1", year: 2024, iso3: isos, types: ["FL"] },
    { id: "2", year: 2024, iso3: ["ARG"], types: ["EP"] },
  ];
  const out = indicatorsFromDisasters(ds, 2025);
  expect(out.map((o) => o.spec.id)).toEqual(["reliefweb_disasters_all", "reliefweb_disasters_climate"]);
  const all = out[0].byCountry.get("ARG")!;
  expect(all.find((p) => p.year === 2024)!.value).toBe(2);
  expect(out[1].byCountry.get("ARG")!.find((p) => p.year === 2024)!.value).toBe(1);
});

test("lastFullYear never ships the running year", () => {
  expect(lastFullYear(new Date("2026-09-30T00:00:00Z"))).toBe(2025);
});
