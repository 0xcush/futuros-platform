/**
 * pisa.test.ts — contract tests for the OECD PISA adapter. Zero network: the
 * grids come from a trimmed verbatim recording of StatLink wh9d4z
 * (fixtures/pisa-trend-grids.json) and the OOXML test uses inline XML shaped
 * like the real `x:`-prefixed StatLink parts.
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import { SOURCES, PREFIXES } from "./pisa.meta";
import {
  PISA_EN_TO_ISO3,
  PISA_PICKS,
  adapterOecdPisa,
  gridFromSheetXml,
  parseSharedStrings,
  pisaCountryUrl,
  pisaSeriesFromGrid,
  sheetMemberPath,
  stripElementPrefixes,
} from "./pisa";

const fixture = JSON.parse(
  readFileSync(path.join(import.meta.dir, "fixtures/pisa-trend-grids.json"), "utf8"),
) as { sheets: Record<string, Array<[number, string[]]>> };

function gridFor(sheet: string): string[][] {
  const g: string[][] = [];
  for (const [r, cells] of fixture.sheets[sheet]) g[r] = cells;
  return g;
}

test("adapter is exported with a stable name", () => {
  expect(adapterOecdPisa.name).toBe("OECD PISA mean scores");
  expect(typeof adapterOecdPisa.run).toBe("function");
});

test("OECD_PISA metadata: url_root, methodology, licence, prefixes", () => {
  const m = SOURCES.OECD_PISA;
  expect(m).toBeDefined();
  expect(m.key).toBe("OECD_PISA");
  expect(m.url_root).toBe("https://doi.org/10.1787/53f23881-en");
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en.length).toBeGreaterThan(80);
  expect(m.methodology_pt.length).toBeGreaterThan(80);
  expect(m.license).toBe("non-commercial");
  const pfx = new Set(PREFIXES.map(([p, k]) => `${p}|${k}`));
  for (const pick of PISA_PICKS) {
    expect(pfx.has(`${pick.spec.citation_prefix}-|OECD_PISA`)).toBe(true);
    expect(pick.spec.source_key).toBe("OECD_PISA");
    expect(pick.spec.pillars).toEqual(["educacion"]);
    // Must never shadow built-in `oecd-*` citations.
    expect(pick.spec.citation_prefix.startsWith("oecd")).toBe(false);
  }
  for (const [p] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
  }
});

test("labels and methodology carry no em-dash", () => {
  for (const pick of PISA_PICKS) {
    for (const s of [pick.spec.label_es, pick.spec.label_en, pick.spec.unit, pick.spec.source_name]) {
      expect(s.includes("—")).toBe(false);
    }
  }
  const m = SOURCES.OECD_PISA;
  for (const s of [m.methodology, m.methodology_en, m.methodology_pt, m.cadence]) {
    expect(s.includes("—")).toBe(false);
  }
});

test("per-country URL is more specific than url_root for every ISO3", () => {
  const root = SOURCES.OECD_PISA.url_root;
  for (const iso of ISO3_COUNTRIES) {
    const u = pisaCountryUrl(iso);
    expect(u).not.toBe(root);
    expect(u).toContain(`primaryCountry=${iso}`);
  }
});

test("name map only targets Futuros ISO3 codes", () => {
  const set = new Set<string>(ISO3_COUNTRIES);
  for (const iso of Object.values(PISA_EN_TO_ISO3)) expect(set.has(iso)).toBe(true);
});

test("math trend grid: real values, gaps dropped, year overrides applied", () => {
  const { byCountry, caution } = pisaSeriesFromGrid(gridFor("Table I.B1.5.4"));
  // Aggregates and non-LAC rows never leak in.
  for (const k of byCountry.keys()) expect(k.length).toBe(3);
  expect(byCountry.has("OECD")).toBe(false);
  expect([...byCountry.keys()].some((k) => !Object.values(PISA_EN_TO_ISO3).includes(k))).toBe(false);

  const chl = byCountry.get("CHL")!;
  // Chile has no 2003 math ("m"): series starts 2006, never imputed.
  expect(chl[0]).toEqual({ year: 2006, value: 411.4 });
  expect(chl[chl.length - 1]).toEqual({ year: 2022, value: 411.7 });
  expect(chl.map((p) => p.year)).toEqual([2006, 2009, 2012, 2015, 2018, 2022]);

  // Costa Rica PISA 2009+ → 2010.
  expect(byCountry.get("CRI")!.map((p) => p.year)).toEqual([2010, 2012, 2015, 2018, 2022]);
  // Guatemala / Paraguay PISA-D → 2017.
  expect(byCountry.get("GTM")).toEqual([{ year: 2017, value: 334.3 }, { year: 2022, value: 344.2 }]);
  expect(byCountry.get("PRY")!.map((p) => p.year)).toEqual([2017, 2022]);

  // Jamaica: single 2022 edition, starred row.
  expect(byCountry.get("JAM")).toEqual([{ year: 2022, value: 377.4 }]);
  expect(caution.has("JAM")).toBe(true);
  expect(caution.has("CHL")).toBe(false);

  expect(byCountry.get("URY")![byCountry.get("URY")!.length - 1]).toEqual({ year: 2022, value: 408.7 });
  expect(byCountry.get("MEX")![byCountry.get("MEX")!.length - 1]).toEqual({ year: 2022, value: 395 });
});

test("reading and science grids parse to the headline 2022 means", () => {
  const read = pisaSeriesFromGrid(gridFor("Table I.B1.5.5")).byCountry;
  expect(read.get("CHL")!.at(-1)).toEqual({ year: 2022, value: 448 });
  expect(read.get("BRA")!.at(-1)).toEqual({ year: 2022, value: 410.4 });
  expect(read.get("CHL")![0].year).toBe(2000);
  const sci = pisaSeriesFromGrid(gridFor("Table I.B1.5.6")).byCountry;
  expect(sci.get("URY")!.at(-1)).toEqual({ year: 2022, value: 435.4 });
  expect(sci.get("SLV")).toEqual([{ year: 2022, value: 373.1 }]);
  // Series are ascending and null-free.
  for (const s of [...read.values(), ...sci.values()]) {
    for (let i = 1; i < s.length; i++) expect(s[i].year).toBeGreaterThan(s[i - 1].year);
    for (const p of s) expect(Number.isFinite(p.value)).toBe(true);
  }
});

test("grid without a PISA header or Mean-score sub-header yields nothing", () => {
  expect(pisaSeriesFromGrid([["Chile", "411"]]).byCountry.size).toBe(0);
  const noMean = [[], ["", "PISA 2018", "", "PISA 2022"], ["", "Score dif.", "", "Score dif."], ["Chile", "1", "", "2"]];
  expect(pisaSeriesFromGrid(noMean).byCountry.size).toBe(0);
});

test("OOXML reader handles x:-prefixed StatLink parts", () => {
  const wb =
    '<x:workbook xmlns:x="m" xmlns:r="r"><x:sheets>' +
    '<x:sheet name="TOC" sheetId="1" r:id="rId1" />' +
    '<x:sheet name="Table I.B1.5.4" sheetId="8" r:id="rId2" />' +
    "</x:sheets></x:workbook>";
  const rels =
    '<Relationships><Relationship Type="t" Target="/xl/worksheets/sheet1.xml" Id="rId1" />' +
    '<Relationship Type="t" Target="/xl/worksheets/sheet5.xml" Id="rId2" /></Relationships>';
  expect(sheetMemberPath(wb, rels, "Table I.B1.5.4")).toBe("xl/worksheets/sheet5.xml");
  expect(sheetMemberPath(wb, rels, "missing")).toBeNull();

  const ss = parseSharedStrings(
    '<sst><si><t>PISA 2022</t></si><si><t>Mean score</t></si><si><t>Chile</t></si><si><t>m</t></si><si><t>PISA 2018</t></si></sst>',
  );
  expect(ss).toEqual(["PISA 2022", "Mean score", "Chile", "m", "PISA 2018"]);
  const sheet =
    '<x:worksheet><x:sheetData>' +
    '<x:row r="8"><x:c r="B8" t="s"><x:v>4</x:v></x:c><x:c r="D8" t="s"><x:v>0</x:v></x:c></x:row>' +
    '<x:row r="9"><x:c r="B9" t="s"><x:v>1</x:v></x:c><x:c r="D9" t="s"><x:v>1</x:v></x:c></x:row>' +
    '<x:row r="15"><x:c r="A15" t="s"><x:v>2</x:v></x:c><x:c r="B15" t="s"><x:v>3</x:v></x:c>' +
    '<x:c r="D15" s="45"><x:v>411.69657070809609</x:v></x:c></x:row>' +
    "</x:sheetData></x:worksheet>";
  const grid = gridFromSheetXml(sheet, ss);
  expect(grid[14][0]).toBe("Chile");
  expect(grid[14][3]).toBe("411.69657070809609");
  expect(pisaSeriesFromGrid(grid).byCountry.get("CHL")).toEqual([{ year: 2022, value: 411.7 }]);
  expect(stripElementPrefixes("<x:c r=\"A1\"></x:c>")).toBe('<c r="A1"></c>');
});
