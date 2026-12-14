/**
 * inegi-enoe-microdatos.test.ts · zero-network tests for the keyless ENOE
 * microdata adapter. Fixtures are SYNTHETIC rows under the real 2026 T2 SDEM
 * header (no real microdata is committed): scripts/sources/fixtures/inegi-enoe-microdatos/.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  EnoeSchemaError,
  MEX_ENTIDADES,
  NATIONAL_CVE,
  ENOE_MD_PREFIX,
  aggregateSdem,
  buildEnoeCells,
  citationIdFor,
  enoeStem,
  enoeZipUrl,
  isSdemDataMember,
  isZip,
  rateFor,
  sdemCsvFromZip,
  unemploymentRate,
  type EnoeQuarter,
} from "./inegi-enoe-microdatos";
import { ADM1_BY_ISO3 } from "../../src/data/adm1-units";
import { slugifyState } from "../../src/lib/state-adm1";

const FIX = resolve(import.meta.dir, "fixtures/inegi-enoe-microdatos");
const CSV = readFileSync(resolve(FIX, "sdem-synthetic.csv"), "latin1");
const ZIP = readFileSync(resolve(FIX, "enoe-synthetic.zip"));
const agg = () => aggregateSdem(CSV, { checkNationalTotal: false });

describe("URLs", () => {
  test("stem switches to enoen for ENOE Nueva (2020 T3 to 2022 T4)", () => {
    expect(enoeStem(2020, 2)).toBe("enoe");
    expect(enoeStem(2020, 3)).toBe("enoen");
    expect(enoeStem(2022, 4)).toBe("enoen");
    expect(enoeStem(2023, 1)).toBe("enoe");
  });
  test("zip url is the exact keyless GET", () => {
    expect(enoeZipUrl(2026, 2)).toBe(
      "https://www.inegi.org.mx/contenidos/programas/enoe/15ymas/datosabiertos/2026/conjunto_de_datos_enoe_2026_2t_csv.zip",
    );
    expect(enoeZipUrl(2022, 2)).toContain("/2022/conjunto_de_datos_enoen_2022_2t_csv.zip");
    expect(() => enoeZipUrl(2026, 5)).toThrow();
    expect(() => enoeZipUrl(2004, 1)).toThrow();
  });
  test("SDEM member matcher ignores catalogos, dictionaries and other tables", () => {
    expect(isSdemDataMember("conjunto_de_datos_sdem_enoe_2026_2t/conjunto_de_datos/conjunto_de_datos_sdem_enoe_2026_2t.csv")).toBe(true);
    expect(isSdemDataMember("conjunto_de_datos_sdem_enoen_2022_2t/conjunto_de_datos/conjunto_de_datos_sdem_enoen_2022_2t.csv")).toBe(true);
    expect(isSdemDataMember("conjunto_de_datos_sdem_enoe_2026_2t/catalogos/cve_ent.csv")).toBe(false);
    expect(isSdemDataMember("conjunto_de_datos_coe1_enoe_2026_2t/conjunto_de_datos/conjunto_de_datos_coe1_enoe_2026_2t.csv")).toBe(false);
  });
});

describe("zip handling", () => {
  test("extracts the SDEM member from the fixture zip", () => {
    expect(isZip(ZIP)).toBe(true);
    expect(sdemCsvFromZip(ZIP).replace(/\r/g, "")).toBe(CSV.replace(/\r/g, ""));
  });
  test("soft-404 HTML is not a zip", () => {
    expect(isZip(Buffer.from("<!DOCTYPE html><html>no encontrado</html>"))).toBe(false);
  });
  test("zip without an SDEM member fails loudly", () => {
    expect(() => sdemCsvFromZip(Buffer.from("PK\x05\x06" + "\0".repeat(18), "latin1"))).toThrow(EnoeSchemaError);
  });
});

describe("aggregateSdem", () => {
  test("weights with fac_tri and applies INEGI filters", () => {
    const a = agg();
    const cdmx = a.get("09")!;
    // 4 ocupados x 100 (1 informal, 1 subocupado) + 1 desocupado x 100; every excluded row dropped.
    expect(cdmx.ocupada).toBe(400);
    expect(cdmx.informal).toBe(100);
    expect(cdmx.subocupada).toBe(100);
    expect(cdmx.desocupada).toBe(100);
    expect(cdmx.n_ocupada).toBe(4);
    const chis = a.get("07")!;
    expect(chis.ocupada).toBe(700);
    expect(chis.informal).toBe(600);
    const nat = a.get(NATIONAL_CVE)!;
    expect(nat.ocupada).toBe(1100);
    expect(nat.informal).toBe(700);
  });
  test("rates: TIL1, subocupación, and the cross-check TD", () => {
    const a = agg();
    expect(rateFor(a.get("09"), "til1", 0)).toBe(25);
    expect(rateFor(a.get("09"), "subocupacion", 0)).toBe(25);
    expect(rateFor(a.get("07"), "til1", 0)).toBe(85.7);
    expect(unemploymentRate(a.get("09"))).toBe(20);
  });
  test("thin state estimates are dropped, never shown", () => {
    expect(rateFor(agg().get("09"), "til1")).toBeNull(); // 4 respondents < 300
    expect(rateFor(undefined, "til1", 0)).toBeNull();
  });
  test("handles a UTF-8 BOM decoded either way", () => {
    const utf8 = aggregateSdem("﻿" + CSV, { checkNationalTotal: false });
    const latin = aggregateSdem("ï»¿" + CSV, { checkNationalTotal: false });
    expect(utf8.get("09")!.ocupada).toBe(400);
    expect(latin.get("09")!.ocupada).toBe(400);
  });
  test("accepts the older `ent` / `fac` column names", () => {
    const [h, ...rest] = CSV.split("\n");
    const legacy = [h!.replace(",cve_ent,", ",ent,").replace(",fac_tri,", ",fac,"), ...rest].join("\n");
    expect(aggregateSdem(legacy, { checkNationalTotal: false }).get("07")!.ocupada).toBe(700);
  });
  test("schema guard: missing column throws", () => {
    const [h, ...rest] = CSV.split("\n");
    const broken = [h!.replace(",emp_ppal,", ",emp_ppal_x,"), ...rest].join("\n");
    expect(() => aggregateSdem(broken, { checkNationalTotal: false })).toThrow(/missing column emp_ppal/);
  });
  test("schema guard: entidad outside 01..32 throws", () => {
    const bad = CSV.replace(/\r?\n0,0,0,0,0,0,0,0,0,0,9,/, "\n0,0,0,0,0,0,0,0,0,0,33,");
    expect(() => aggregateSdem(bad, { checkNationalTotal: false })).toThrow(/outside 01\.\.32/);
  });
  test("schema guard: ragged rows above 0.1% throw", () => {
    expect(() => aggregateSdem(CSV + "1,2,3\n", { checkNationalTotal: false })).toThrow(/field count/);
  });
  test("schema guard: implausible national total throws", () => {
    expect(() => aggregateSdem(CSV)).toThrow(/implausible national ocupada/);
  });
  test("schema guard: no data rows throws", () => {
    expect(() => aggregateSdem(CSV.split("\n")[0]!)).toThrow(/no data rows/);
  });
});

describe("buildEnoeCells", () => {
  const q = (year: number): EnoeQuarter => ({ year, quarter: 2, url: enoeZipUrl(year, 2), agg: agg() });
  test("one cell per entidad with >=2 real points; citation deep-links the newest zip", () => {
    const { cells, citation, national } = buildEnoeCells([q(2026), q(2025)], "til1", "trabajo-economia", { minRespondents: 0 });
    expect(cells.map((c) => c.state_slug).sort()).toEqual(["chiapas", "ciudad-de-mexico"]);
    const cdmx = cells.find((c) => c.state_slug === "ciudad-de-mexico")!;
    expect(cdmx.state_series).toEqual([{ year: 2025, value: 25 }, { year: 2026, value: 25 }]);
    expect(cdmx.citation_id).toBe("enoe-til1-mex-2026t2");
    expect(cdmx.source_url).toBe(enoeZipUrl(2026, 2));
    expect(cdmx.detail[0]!.source_url).toBe(enoeZipUrl(2025, 2));
    expect(cdmx.vintage_year).toBe(2026);
    expect(national).toEqual([{ year: 2025, value: 63.6 }, { year: 2026, value: 63.6 }]);
    expect(citation!.url).toBe(enoeZipUrl(2026, 2));
    expect(citation!.title).not.toContain("—");
    expect(cdmx.notes_es).not.toContain("—");
  });
  test("a single quarter is not a series (no imputation)", () => {
    expect(buildEnoeCells([q(2026)], "til1", "trabajo-economia", { minRespondents: 0 }).cells).toEqual([]);
  });
  test("default respondent floor drops thin fixture states", () => {
    expect(buildEnoeCells([q(2025), q(2026)], "subocupacion", "trabajo-economia").cells).toEqual([]);
  });
  test("empty input yields nothing", () => {
    expect(buildEnoeCells([], "til1", "trabajo-economia")).toEqual({ cells: [], citation: null, national: [] });
  });
});

describe("identity + registry wiring", () => {
  test("32 entidades, slugs match canonical ADM1 units", () => {
    expect(MEX_ENTIDADES.length).toBe(32);
    const canon = new Set((ADM1_BY_ISO3.MEX ?? []).map((u) => slugifyState(u.name)));
    for (const e of MEX_ENTIDADES) {
      expect(slugifyState(e.name)).toBe(e.slug);
      expect(canon.has(e.slug)).toBe(true);
    }
  });
  test("citation ids carry the metric prefix and quarter", () => {
    expect(citationIdFor("subocupacion", { year: 2026, quarter: 2 })).toBe("enoe-subocup-mex-2026t2");
    for (const p of Object.values(ENOE_MD_PREFIX)) expect(p.startsWith("enoe-")).toBe(true);
  });
});
