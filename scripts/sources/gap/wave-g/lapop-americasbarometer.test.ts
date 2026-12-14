import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ISO3_COUNTRIES } from "../../lib";
import { GAP_G_SOURCE_REGISTRY, GAP_G_PREFIX_RULES } from "../../../../src/lib/gap-sources-g";
import * as LapopMeta from "./lapop-americasbarometer.meta";
import {
  LAPOP_ITEMS,
  LAPOP_URL_ROOT,
  LapopSchemaError,
  adapterLapopAmericasBarometer,
  assertLapopSchema,
  indicatorsFromRds,
  lapopCells,
  lapopCountryUrl,
  lapopFileUrl,
  seriesFromCells,
} from "./lapop-americasbarometer";
import { RdsFormatError, dataFrameColumns, readRds } from "./lapop-rds";
import { ITEM_CODEBOOK, buildLapopRds, syntheticRows } from "./fixtures/lapop-build-fixture";

// Committed synthetic fixture (no LAPOP microdata; regenerate with the builder).
const FIXTURE = new Uint8Array(readFileSync(new URL("./fixtures/lapop-synthetic.rds", import.meta.url)));
const item = (v: string) => LAPOP_ITEMS.find((i) => i.variable === v)!;

test("committed fixture equals the builder output (fixture is reproducible)", () => {
  const cols = dataFrameColumns(readRds(FIXTURE));
  const rebuilt = dataFrameColumns(readRds(buildLapopRds(syntheticRows())));
  expect([...cols.keys()]).toEqual([...rebuilt.keys()]);
  expect(Array.from(cols.get("ing4")!.num!).map(String)).toEqual(Array.from(rebuilt.get("ing4")!.num!).map(String));
});

test("RDS reader decodes haven_labelled columns, strings and NA", () => {
  const cols = dataFrameColumns(readRds(FIXTURE));
  const ing4 = cols.get("ing4")!;
  expect(ing4.classes).toContain("haven_labelled");
  expect(ing4.labels!.get(7)).toBe("Strongly agree");
  expect(cols.get("pais_lab")!.str!.slice(0, 2)).toEqual(["MX", "MX"]);
  expect(cols.get("pais_lab")!.str!.includes(null)).toBe(true);
  expect(Number.isNaN(cols.get("b47a")!.num![3])).toBe(true);
  expect(cols.get("wave")!.labels!.get(1)).toBe("2004");
});

test("weighted share: weight1500, NA and zero weights excluded, out-of-LAC dropped", () => {
  const cols = dataFrameColumns(readRds(FIXTURE));
  const cells = lapopCells(cols, item("ing4"), 3);
  // 8 countries x 2 waves; US, ZZ, null and under-floor VE never appear.
  expect(cells.length).toBe(16);
  expect(cells.every((c) => c.pct === 60)).toBe(true);
  expect(cells.some((c) => c.iso3 === "USA" || c.iso3 === "VEN")).toBe(false);
  const mx21 = cells.find((c) => c.iso3 === "MEX" && c.wave === 9)!;
  expect(mx21.n).toBe(4); // zero-weight + NA rows excluded
  // b47a has one NA per country-wave: 2 of 4 weight units -> 50%, n = 3
  const b47a = lapopCells(cols, item("b47a"), 3);
  expect(b47a.every((c) => c.pct === 50 && c.n === 3)).toBe(true);
  // vic1ext == 2 only for the weight-2 respondent -> 40%
  expect(lapopCells(cols, item("vic1ext"), 3).every((c) => c.pct === 40)).toBe(true);
  // size floor: with the default 300 nothing in the toy panel survives
  expect(lapopCells(cols, item("ing4")).length).toBe(0);
});

test("year = modal fieldwork year; later wave wins a year tie; ascending series", () => {
  const cols = dataFrameColumns(readRds(FIXTURE));
  const cells = lapopCells(cols, item("ing4"), 3);
  expect(cells.find((c) => c.iso3 === "MEX" && c.wave === 10)!.year).toBe(2023);
  const s = seriesFromCells([
    { iso3: "MEX", wave: 10, year: 2023, pct: 61, n: 1500 },
    { iso3: "MEX", wave: 9, year: 2023, pct: 50, n: 1500 },
    { iso3: "MEX", wave: 8, year: 2019, pct: 58, n: 1500 },
  ]);
  expect(s.get("MEX")).toEqual([
    { year: 2019, value: 58 },
    { year: 2023, value: 61 },
  ]);
});

test("indicatorsFromRds enforces the 8-country floor (no imputation)", () => {
  const data = indicatorsFromRds(FIXTURE, LAPOP_ITEMS, 3);
  expect(data.length).toBe(LAPOP_ITEMS.length);
  const ing4 = data.find((d) => d.spec.id === "lapop_democracy_support")!;
  expect(ing4.byCountry.size).toBe(8);
  expect(ing4.byCountry.get("CHL")).toEqual([
    { year: 2021, value: 60 },
    { year: 2023, value: 60 },
  ]);
  const seven = syntheticRows().filter((r) => r.pais_lab !== "AR");
  expect(indicatorsFromRds(buildLapopRds(seven), LAPOP_ITEMS, 3).length).toBe(0);
});

test("parser guard fails loudly on schema drift", () => {
  const missing = buildLapopRds(syntheticRows(), { drop: ["weight1500"] });
  expect(() => indicatorsFromRds(missing, LAPOP_ITEMS, 3)).toThrow(LapopSchemaError);
  const relabelled = buildLapopRds(syntheticRows(), {
    codebook: { ...ITEM_CODEBOOK, ing4: { 1: "Strongly agree", 7: "Strongly disagree" } },
  });
  expect(() => indicatorsFromRds(relabelled, LAPOP_ITEMS, 3)).toThrow(/ing4 code 1/);
  const waves = buildLapopRds(syntheticRows(), { waveLabels: { 1: "2006" } });
  expect(() => assertLapopSchema(dataFrameColumns(readRds(waves)))).toThrow(/wave codebook/);
  expect(() => readRds(FIXTURE.subarray(0, 40))).toThrow();
  expect(() => readRds(new TextEncoder().encode("version https://git-lfs"))).toThrow(RdsFormatError);
});

test("citation URLs: pinned, per-country, strictly more specific than url_root", () => {
  expect(lapopFileUrl()).toContain("/resolve/7dd6357b49302786b9876573f9bac2832b23cbce/gm26_shiny_data_en.rds");
  for (const iso of ISO3_COUNTRIES) {
    const u = lapopCountryUrl(iso);
    expect(u).not.toBe(LAPOP_URL_ROOT);
    expect(u.startsWith("https://huggingface.co/spaces/lapop-central/")).toBe(true);
  }
  expect(lapopCountryUrl("MEX")).toEndWith("#pais_lab=MX");
});

test("specs: stable ids, valid pillar slugs, unique prefixes that resolve to LAPOP", () => {
  const SLUGS = new Set([
    "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
    "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
    "cohesion-social-inclusion", "gobernanza-democratica",
  ]);
  const ids = new Set<string>();
  const prefixes = new Set(LapopMeta.PREFIXES.map(([p]) => p));
  for (const it of LAPOP_ITEMS) {
    expect(ids.has(it.spec.id)).toBe(false);
    ids.add(it.spec.id);
    for (const p of it.spec.pillars) expect(SLUGS.has(p), p).toBe(true);
    expect(it.spec.source_key).toBe("LAPOP");
    expect(prefixes.has(`${it.spec.citation_prefix}-`), it.spec.citation_prefix).toBe(true);
    expect(it.spec.label_es.includes("—") || it.spec.label_en.includes("—")).toBe(false);
  }
  const meta = LapopMeta.SOURCES.LAPOP;
  expect(meta.url_root).toBe(LAPOP_URL_ROOT);
  expect(meta.methodology.length).toBeGreaterThan(80);
  expect(meta.methodology).toContain("LAPOP Lab");
  expect(meta.license).toBe("non-commercial");
  expect(adapterLapopAmericasBarometer.name).toContain("LAPOP");
});

// Only meaningful once the module is registered in gap-sources-g/index.ts.
test("merged wave-G table carries LAPOP once registered", () => {
  if (!GAP_G_SOURCE_REGISTRY.LAPOP) return;
  expect(GAP_G_PREFIX_RULES.some(([p, k]) => p === "lapop-ing4-" && k === "LAPOP")).toBe(true);
});
