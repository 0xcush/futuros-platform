/**
 * tse-brazil.test.ts · zero-network tests for the TSE adm1_series source.
 * Fixture: fixtures/tse-brazil-detalhe.csv (same header subset and quoting as
 * detalhe_votacao_munzona_<YEAR>_BR.csv). Snapshot: data/tse-brazil-turnout.json
 * (committed derived aggregate, fetched 2026-09-30).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ADM1_BY_ISO3 } from "../../../../src/data/adm1-units";
import * as TseMeta from "./tse-brazil.meta";
import {
  aggregateDetalhe,
  blankNullPct,
  buildSnapshot,
  buildTseCell,
  buildTseCitation,
  parseSemicolonCsv,
  slugifyUf,
  tseCitationId,
  tseDetalheRecordUrl,
  tseDetalheZipUrl,
  turnoutPct,
  TSE_UF_NAME,
  type TseSnapshot,
} from "./tse-brazil";

const HERE = import.meta.dir;
const rows = parseSemicolonCsv(readFileSync(resolve(HERE, "fixtures/tse-brazil-detalhe.csv"), "utf8"));
const snap = JSON.parse(readFileSync(resolve(HERE, "data/tse-brazil-turnout.json"), "utf8")) as TseSnapshot;

describe("parseSemicolonCsv", () => {
  test("strips quotes and keys by header", () => {
    expect(rows.length).toBe(9);
    expect(rows[0]!.SG_UF).toBe("SP");
    expect(rows[0]!.QT_APTOS).toBe("1000");
  });
});

describe("aggregateDetalhe", () => {
  const agg = aggregateDetalhe(rows, { cargo: "Presidente", turno: 1 });

  test("sums zones per UF, first round and presidential only", () => {
    const sp = agg.byUf.get("SP")!;
    expect(sp).toEqual({ aptos: 2000, comparecimento: 1560, brancos: 30, nulos: 50 });
    expect(turnoutPct(sp)).toBe(78);
    expect(blankNullPct(sp)).toBe(5.13);
  });

  test("drops ZZ (abroad) and VT (in-transit) from UF cells but keeps them in the national total", () => {
    expect(agg.byUf.has("ZZ")).toBe(false);
    expect(agg.byUf.has("VT")).toBe(false);
    expect(agg.national.aptos).toBe(2000 + 500 + 100 + 50 + 900);
  });

  test("a row with a blank count is skipped, never zero-filled", () => {
    expect(agg.skipped).toBe(1);
    expect(agg.byUf.has("BA")).toBe(false);
  });

  test("zero electorate gives null, not 0", () => {
    expect(turnoutPct({ aptos: 0, comparecimento: 0, brancos: 0, nulos: 0 })).toBeNull();
    expect(blankNullPct({ aptos: 10, comparecimento: 0, brancos: 0, nulos: 0 })).toBeNull();
  });
});

describe("buildSnapshot / buildTseCell", () => {
  const a22 = aggregateDetalhe(rows, { cargo: "Presidente", turno: 1 });
  const a18 = aggregateDetalhe(rows.filter((r) => r.SG_UF !== "RS"), { cargo: "Presidente", turno: 1 });
  const s = buildSnapshot(new Map([[2018, a18], [2022, a22]]), new Map(), "2026-09-30");

  test("a UF missing from one edition is absent from that year, not filled", () => {
    const rs = s.states.find((x) => x.uf === "RS")!;
    expect(rs.presidential_turnout.map((p) => p.year)).toEqual([2022]);
    expect(buildTseCell(s, rs)).toBeNull(); // < 2 points
  });

  test("cell carries national series, delta and a deep-linked citation", () => {
    const sp = s.states.find((x) => x.uf === "SP")!;
    const cell = buildTseCell(s, sp)!;
    expect(cell.parameter).toBe("gobernanza-democratica");
    expect(cell.state_slug).toBe("sao-paulo");
    expect(cell.state_series.length).toBe(2);
    expect(cell.national_series.length).toBe(2);
    expect(cell.citation_id).toBe(tseCitationId("sao-paulo", 2022));
    expect(cell.source_url).toBe(tseDetalheRecordUrl(2022));
    const cit = buildTseCitation(s, sp)!;
    expect(cit.id).toBe(cell.citation_id);
    expect(cit.url).not.toBe(TseMeta.SOURCES.TSE!.url_root);
    expect(JSON.stringify(cell)).not.toContain("—");
    expect(JSON.stringify(cit)).not.toContain("—");
  });
});

describe("UF identity", () => {
  test("all 27 UF slugs resolve to canonical ADM1_BY_ISO3.BRA units", () => {
    const canon = new Set((ADM1_BY_ISO3.BRA ?? []).map((u) => slugifyUf(u.name)));
    expect(Object.keys(TSE_UF_NAME).length).toBe(27);
    for (const name of Object.values(TSE_UF_NAME)) expect(canon.has(slugifyUf(name))).toBe(true);
  });
});

describe("committed snapshot (live-fetched 2026-09-30)", () => {
  test("covers 27 UFs, presidential 2002-2022 and municipal through 2024", () => {
    expect(snap.states.length).toBe(27);
    expect(snap.presidential_years).toEqual([2002, 2006, 2010, 2014, 2018, 2022]);
    expect(snap.municipal_years.at(-1)).toBe(2024);
    for (const st of snap.states) expect(st.presidential_turnout.length).toBe(6);
  });

  test("reproduces the official TSE national 2022 first-round figures", () => {
    const n = snap.national.counts["2022"]!.presidential!;
    expect(n.aptos).toBe(156_454_011);
    expect(snap.national.presidential_turnout.at(-1)).toEqual({ year: 2022, value: 79.05 });
    expect(snap.national.presidential_blank_null.at(-1)).toEqual({ year: 2022, value: 4.41 });
  });

  test("DF has no municipal series (no mayoral election)", () => {
    const df = snap.states.find((s) => s.uf === "DF")!;
    expect(df.municipal_turnout.length).toBe(0);
  });

  test("every value is a real percentage", () => {
    for (const st of snap.states)
      for (const p of [...st.presidential_turnout, ...st.presidential_blank_null, ...st.municipal_turnout]) {
        expect(p.value).toBeGreaterThan(0);
        expect(p.value).toBeLessThan(100);
      }
  });
});

describe("registry metadata", () => {
  const meta = TseMeta.SOURCES.TSE!;
  test("TSE source meta is complete", () => {
    expect(meta.url_root.length).toBeGreaterThan(20);
    expect(meta.methodology.length).toBeGreaterThan(80);
    expect(meta.methodology_en.length).toBeGreaterThan(80);
    expect(meta.methodology_pt.length).toBeGreaterThan(80);
    expect(meta.license).toBe("cc-by");
  });
  test("citation ids are claimed by a TSE prefix rule", () => {
    const id = tseCitationId("bahia", 2022);
    expect(TseMeta.PREFIXES.some(([p, k]) => id.startsWith(p) && k === "TSE")).toBe(true);
    for (const [p] of TseMeta.PREFIXES) expect(p).toMatch(/^[a-z0-9-]+-$/);
  });
  test("record URLs are strictly more specific than url_root", () => {
    for (const y of [2002, 2022, 2024]) {
      expect(tseDetalheRecordUrl(y)).not.toBe(meta.url_root);
      expect(tseDetalheZipUrl(y)).toContain(`_${y}.zip`);
    }
  });
});
