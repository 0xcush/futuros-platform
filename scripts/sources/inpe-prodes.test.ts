import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  AMZ_LOINAME_TO_UF,
  assertAmazonMapping,
  biomeTotal,
  buildCells,
  cerradoDataUrl,
  parseUfLoinames,
  parseUfPeriods,
  ratesUrl,
  slugifyUf,
  type ProdesFetch,
} from "./inpe-prodes";
import { slugifyState } from "../../src/lib/state-adm1";
import { ADM1_BY_ISO3 } from "../../src/data/adm1-units";
import { inferSourceKey } from "../../src/lib/source-registry";

const FX = resolve(import.meta.dir, "fixtures/inpe-prodes");
const fx = (n: string) => JSON.parse(readFileSync(resolve(FX, n), "utf8"));

const amzNames = parseUfLoinames(fx("loinames-prodes_legal_amazon.uf.json"));
const cerNames = parseUfLoinames(fx("loinames-prodes_cerrado.uf.json"));
const amazon = parseUfPeriods(fx("rates2025.trimmed.json"), amzNames, { decimals: 0 });
const cerrado = parseUfPeriods(fx("data-prodes_cerrado.trimmed.json"), cerNames, { decimals: 1 });

test("live loinames config matches the pinned Legal Amazon map", () => {
  expect(amzNames.size).toBe(9);
  for (const [gid, uf] of Object.entries(AMZ_LOINAME_TO_UF)) expect(amzNames.get(Number(gid))).toBe(uf);
  expect(cerNames.size).toBe(13);
});

test("Amazon rates parse to official state values (PRODES 2004 + 2025)", () => {
  const v = (uf: string, y: number) => amazon.find((r) => r.uf === uf)?.series.find((p) => p.year === y)?.value;
  expect(v("Mato Grosso", 2004)).toBe(11814);
  expect(v("Pará", 2004)).toBe(8870);
  expect(v("Pará", 2025)).toBe(2064);
  expect(v("Mato Grosso", 2025)).toBe(1593);
  expect(biomeTotal(amazon).find((p) => p.year === 2025)?.value).toBe(5731);
  expect(() => assertAmazonMapping(amzNames, amazon)).not.toThrow();
});

test("tripwire aborts when the UF map is shuffled", () => {
  const swapped = new Map(amzNames);
  swapped.set(18281, "Mato Grosso");
  swapped.set(18285, "Pará");
  const bad = parseUfPeriods(fx("rates2025.trimmed.json"), swapped);
  expect(() => assertAmazonMapping(swapped, bad)).toThrow();
});

test("Cerrado keeps only 12-month periods, never the 1500-2000 mask or biennials", () => {
  const years = new Set(cerrado.flatMap((r) => r.series.map((p) => p.year)));
  expect([...years].sort()).toEqual([2013, 2024, 2025]);
  const ma = cerrado.find((r) => r.uf === "Maranhão")!;
  expect(ma.series.find((p) => p.year === 2024)?.value).toBe(2486.7);
  expect(ma.series.find((p) => p.year === 2025)?.value).toBe(2005.6);
  // loi != 1 (municipality/conservation-unit) rows are ignored
  expect(cerrado.length).toBe(13);
});

test("unknown UF ids are dropped, not guessed; empty bodies yield nothing", () => {
  const partial = new Map([...amzNames].filter(([gid]) => gid !== 18281));
  expect(parseUfPeriods(fx("rates2025.trimmed.json"), partial).some((r) => r.uf === "Pará")).toBe(false);
  expect(parseUfPeriods(null, amzNames)).toEqual([]);
  expect(parseUfLoinames({}).size).toBe(0);
});

test("slugs match slugifyState and are canonical BRA ADM1 units", () => {
  const canon = new Set(ADM1_BY_ISO3.BRA.map((u) => slugifyState(u.name)));
  for (const r of [...amazon, ...cerrado]) {
    expect(r.slug).toBe(slugifyState(r.uf));
    expect(canon.has(r.slug)).toBe(true);
  }
  expect(slugifyUf("São Paulo")).toBe("sao-paulo");
});

test("buildCells: one cell per UF, Amazon headline with Cerrado in detail, no summing", () => {
  const f: ProdesFetch = { releaseYear: 2025, ratesUrl: ratesUrl(2025), amazon, cerrado };
  const { cells, citations } = buildCells(f, "2026-09-30T00:00:00.000Z");
  expect(cells.length).toBe(9 + 13 - 5);
  const files = new Set(cells.map((c) => c.file));
  expect(files.size).toBe(cells.length);
  const para = cells.find((c) => c.file === "medio-ambiente-clima__BRA__para__inpe_prodes.json")!.cell;
  expect(para.indicator_id).toBe("inpe_prodes_amz_deforestation_km2");
  expect(para.state_last).toBe(2064);
  expect(para.national_last).toBe(5731);
  expect(para.last_year).toBe(2025);
  expect(para.vintage_year).toBe(2025);
  expect((para.detail as Array<{ citation_id: string }>)[0]?.citation_id).toBe("inpe-prodes-cer-uf-2025");
  const piaui = cells.find((c) => c.file === "medio-ambiente-clima__BRA__piaui__inpe_prodes.json")!.cell;
  expect(piaui.indicator_id).toBe("inpe_prodes_cerrado_deforestation_km2");
  expect(piaui.source_url).toBe(cerradoDataUrl());
  for (const c of cells) {
    expect((c.cell.state_series as unknown[]).length).toBeGreaterThanOrEqual(2);
    expect(c.cell.coverage).toBe("official");
    expect(String(c.cell.notes_es)).not.toContain("—");
  }
  expect(citations.map((c) => c.id).sort()).toEqual(["inpe-prodes-amz-uf-2025", "inpe-prodes-cer-uf-2025"]);
  for (const c of citations) {
    expect(inferSourceKey(c.id)).toBe("INPE");
    expect(c.url).not.toBe("http://terrabrasilis.dpi.inpe.br");
    expect(c.url.startsWith("https://terrabrasilis.dpi.inpe.br/app/prodes/dashboard/deforestation/files/")).toBe(true);
  }
});

test("inpe-prodes citation ids resolve to INPE", () => {
  expect(inferSourceKey("inpe-prodes-amz-uf-2025")).toBe("INPE");
  expect(inferSourceKey("inpe-prodes-cer-uf-2025")).toBe("INPE");
});
