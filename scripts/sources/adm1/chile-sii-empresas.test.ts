import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";
import { slugifyState as uiSlugify } from "../../../src/lib/state-adm1";
import { SOURCES, PREFIXES } from "./chile-sii-empresas.meta";
import { inferSourceKey, lookupSourceMeta } from "../../../src/lib/source-registry";
import {
  SII_REGION_TO_ADM1,
  SII_TRAM5_REG_URL,
  SII_CITATION_PREFIX,
  SII_METRICS,
  buildAllCells,
  chlUnits,
  citationFor,
  isComplete,
  latestYear,
  normRegion,
  parseTram5RegRows,
  slugifyState,
} from "./chile-sii-empresas";

const FIXTURE = resolve(import.meta.dir, "fixtures/sii-pub-tram5-reg-2023-2024.json");
const rows = (): unknown[][] => JSON.parse(readFileSync(FIXTURE, "utf8")).rows;

test("region table covers all 16 CHL units and every mapped slug is canonical", () => {
  const units = ADM1_BY_ISO3.CHL!;
  expect(units.length).toBe(16);
  const mapped = new Set(Object.values(SII_REGION_TO_ADM1));
  for (const u of units) expect(mapped.has(u.name)).toBe(true);
  for (const u of chlUnits()) expect(u.slug).toBe(uiSlugify(u.name));
  expect(slugifyState("O'Higgins")).toBe("ohiggins");
  expect(slugifyState("Ñuble")).toBe("nuble");
});

test("normRegion handles the curly apostrophe and the missing space in SII labels", () => {
  expect(normRegion("Región del Libertador Gral. Bernardo O’Higgins")).toBe("region del libertador gral bernardo ohiggins");
  expect(normRegion("Región Aisén del Gral.Carlos Ibáñez del Campo")).toBe("region aisen del gral carlos ibanez del campo");
  expect(normRegion("Región de Ñuble")).toBe("region de nuble");
});

test("fixture parses into 16 regions, drops Sin Información, sums 5 tramos", () => {
  const p = parseTram5RegRows(rows());
  expect(p.unknownRegions).toEqual([]);
  expect(p.regions.size).toBe(16);
  expect(latestYear(p)).toBe(2024);
  expect(p.unassignedFirms.get(2024)).toBe(415);
  const rm = p.regions.get("metropolitana")!.get(2024)!;
  expect(isComplete(rm)).toBe(true);
  expect(rm.firms).toBe(690904);
  expect(rm.byTramo.Micro).toBe(369853);
  expect(rm.byTramo.Grande).toBe(11924);
  expect(p.regions.get("valparaiso")!.get(2023)!.firms).toBe(148082);
  expect(p.regions.get("aysen")!.get(2024)!.firms).toBe(12953);
  expect(p.regions.get("ohiggins")).toBeDefined();
});

test("national anchor = sum of 16 regions (same computation), PUB_TOTAL minus unassigned", () => {
  const { national } = buildAllCells(parseTram5RegRows(rows()));
  // PUB_TOTAL 2024 = 1,582,805 firms; 415 had no region.
  expect(national.get(2024)!.firms).toBe(1582805 - 415);
});

test("cells: 32 series (16 × 2 ejes), count cells never claim a national comparison", () => {
  const { cells, skipped } = buildAllCells(parseTram5RegRows(rows()));
  expect(skipped).toEqual([]);
  expect(cells.length).toBe(32);
  const total = cells.find((c) => c.parameter === "trabajo-economia" && c.state_slug === "biobio")!;
  expect(total.state_series).toEqual([{ year: 2023, value: 112016 }, { year: 2024, value: 115202 }]);
  expect(total.national_last).toBeNull();
  expect(total.national_comparable).toBe(false);
  expect(total.delta_series).toEqual([]);
  expect(total.vintage_year).toBe(2024);
  expect(total.citation_id).toBe("sii-empresas-total-chl-2024");
  expect(total.source_url).toBe(SII_TRAM5_REG_URL);
  expect(total.detail.find((d) => d.label_es.startsWith("Empresas MIPYME"))).toBeDefined();
  const fem = cells.find((c) => c.parameter === "cohesion-social-inclusion" && c.state_slug === "metropolitana")!;
  expect(fem.unit).toBe("%");
  expect(fem.national_comparable).toBe(true);
  expect(fem.national_last).toBe(40.6);
  expect(fem.delta_series.length).toBe(2);
  for (const c of cells) {
    expect(c.citation_id.startsWith(SII_CITATION_PREFIX)).toBe(true);
    expect(JSON.stringify(c)).not.toContain("—");
  }
});

test("incomplete region-year (missing tramo) is dropped, never filled; <2 points skips the cell", () => {
  const r = rows();
  const header = r[0]!;
  // remove Aysén's 2024 "Grande" row
  const pruned = [header, ...r.slice(1).filter((x) => !(x[0] === 2024 && x[1] === "Grande" && String(x[2]).includes("Aisén")))];
  const p = parseTram5RegRows(pruned);
  expect(isComplete(p.regions.get("aysen")!.get(2024))).toBe(false);
  const { cells, national, skipped } = buildAllCells(p);
  // Aysén now has 1 complete year → skipped in both ejes, and 2024 drops from the national anchor
  expect(skipped.filter((s) => s.includes("aysen")).length).toBe(2);
  expect(national.has(2024)).toBe(false);
  expect(cells.find((c) => c.state_slug === "aysen")).toBeUndefined();
  // other regions keep their 2024 value, but have no national 2024 comparator
  const rm = cells.find((c) => c.parameter === "cohesion-social-inclusion" && c.state_slug === "metropolitana")!;
  expect(rm.state_series.map((p) => p.year)).toEqual([2023, 2024]);
  expect(rm.national_series.map((p) => p.year)).toEqual([2023]);
});

test("unknown region labels are reported and dropped, not guessed", () => {
  const r = rows();
  const odd = [...r[1]!];
  odd[2] = "Región Inventada";
  const p = parseTram5RegRows([...r, odd]);
  expect(p.unknownRegions).toEqual(["Región Inventada"]);
});

test("missing header column yields an empty parse with a warning (never throws)", () => {
  const p = parseTram5RegRows([["foo", "bar"], [2024, 1]]);
  expect(p.regions.size).toBe(0);
  expect(p.warnings[0]).toContain("header missing");
});

test("SII_CHL registry metadata: specific url_root, long methodology, prefix rule, citation url more specific", () => {
  const meta = SOURCES.SII_CHL!;
  expect(meta.url_root).toBe("https://www.sii.cl/sobre_el_sii/estadisticas_de_empresas.html");
  expect(meta.methodology.length).toBeGreaterThan(80);
  expect(meta.methodology_en.length).toBeGreaterThan(80);
  expect(meta.methodology_pt.length).toBeGreaterThan(80);
  expect(PREFIXES).toEqual([["sii-empresas-", "SII_CHL"]]);
  for (const m of SII_METRICS) {
    const c = citationFor(m, 2024, 2005, "2026-09-30T00:00:00.000Z");
    expect(c.url).not.toBe(meta.url_root);
    expect(c.id.startsWith("sii-empresas-")).toBe(true);
    expect(c.title).not.toContain("—");
  }
});

test("sii-empresas-* resolves to SII_CHL via source-registry", () => {
  for (const m of SII_METRICS) {
    const id = citationFor(m, 2024, 2005, "2026-09-30T00:00:00.000Z").id;
    expect(inferSourceKey(id)).toBe("SII_CHL" as never);
  }
  expect(inferSourceKey("sii-empresas-total-chl-2024")).toBe("SII_CHL" as never);
  expect(lookupSourceMeta("SII_CHL" as never)?.acronym).toBe("SII");
});
