import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  JN_METRICS,
  JnLayoutError,
  findLatestJnZip,
  isJnMainCsv,
  jnBaseDate,
  parseJnCsv,
  parseJnNumber,
  tjSiglaToUf,
} from "./cnj-justica-numeros";
import { buildJnCell, jnCitationId } from "./adm1/bake-cnj-jn";
import { ADM1_BY_ISO3 } from "../../src/data/adm1-units";
import { inferSourceKey, lookupSourceMeta } from "../../src/lib/source-registry";

const FIX = resolve(import.meta.dir, "__fixtures__/cnj-jn");
// Verbatim subset (columns ano..f2, TJ/TJAC/TJDFT/TJRR/TJSP + TRF1, 2023-2025) of
// JN_23-Jun-2026.csv from https://www.cnj.jus.br/wp-content/uploads/2026/09/17-set-2026.zip
const CSV = readFileSync(resolve(FIX, "jn-subset.csv")).toString("latin1");
const LANDING = readFileSync(resolve(FIX, "landing-zip-anchors.html"), "utf8");
const BRA_UFS = new Set((ADM1_BY_ISO3.BRA ?? []).map((u) => u.code));

describe("cnj-justica-numeros · pure helpers", () => {
  test("tjSiglaToUf maps state courts only", () => {
    expect(tjSiglaToUf("TJSP")).toBe("SP");
    expect(tjSiglaToUf("TJDFT")).toBe("DF");
    expect(tjSiglaToUf("TJ")).toBeNull();
    expect(tjSiglaToUf("TRF1")).toBeNull();
    expect(tjSiglaToUf("TJMSP")).toBeNull();
  });

  test("every TJ<UF> maps onto a canonical BRA ADM1 unit (27)", () => {
    expect(BRA_UFS.size).toBe(27);
    for (const uf of BRA_UFS) expect(tjSiglaToUf(uf === "DF" ? "TJDFT" : `TJ${uf}`)).toBe(uf);
  });

  test("parseJnNumber: decimal comma, nd, junk", () => {
    expect(parseJnNumber("0,684638229886354")).toBeCloseTo(0.6846382, 6);
    expect(parseJnNumber("2909")).toBe(2909);
    expect(parseJnNumber("nd")).toBeNull();
    expect(parseJnNumber("")).toBeNull();
    expect(parseJnNumber("1.234,5")).toBeNull(); // no thousands separator in JN; refuse rather than guess
  });

  test("findLatestJnZip picks newest 'Base de dados' ZIP, not IPC-Jus/DEA", () => {
    const r = findLatestJnZip(LANDING);
    expect(r).not.toBeNull();
    expect(r!.zipUrl).toBe("https://www.cnj.jus.br/wp-content/uploads/2026/09/17-set-2026.zip");
    expect(r!.uploaded).toBe("2026-09");
    expect(findLatestJnZip("<html>redesigned</html>")).toBeNull();
  });

  test("jnBaseDate + member picker", () => {
    expect(jnBaseDate("JN_23-Jun-2026.csv")).toBe("2026-06-23");
    expect(jnBaseDate("BD_Consolidado_JF_Secao_23_Jun_2026.csv")).toBeNull();
    expect(isJnMainCsv("JN_23-Jun-2026.csv")).toBe(true);
    expect(isJnMainCsv("BD_Consolidado_JF_Secao_23_Jun_2026.csv")).toBe(false);
  });
});

describe("cnj-justica-numeros · parser on real fixture", () => {
  const parsed = parseJnCsv(CSV, BRA_UFS, 4);

  test("real published values, scaled, Federal rows excluded", () => {
    const tc = parsed.byState.get("tc")!;
    expect([...tc.keys()].sort()).toEqual(["AC", "DF", "RR", "SP"]);
    expect(tc.get("SP")).toEqual([
      { year: 2023, value: 77.8 },
      { year: 2024, value: 71.1 },
      { year: 2025, value: 68.5 },
    ]);
    expect(parsed.byState.get("ch")!.get("DF")!.at(-1)).toEqual({ year: 2025, value: 15495 });
    expect(parsed.byState.get("f2")!.get("AC")!.at(-1)).toEqual({ year: 2025, value: 9.72 });
    expect(parsed.national.get("tc")!.at(-1)).toEqual({ year: 2025, value: 65 });
    expect(parsed.latestYear).toBe(2025);
  });

  test("published TC equals CNJ definition cp/(cp+tbaix) (anchor sanity)", () => {
    // TJSP 2025: cp 19,683,764 · tbaix 9,066,842
    expect(Math.round((19683764 / (19683764 + 9066842)) * 1000) / 10).toBe(68.5);
  });

  test("nd cells are dropped, not imputed", () => {
    const lines = CSV.split("\r\n");
    const header = lines[0]!.split(";");
    const tcIdx = header.indexOf("tc");
    const patched = lines
      .map((l) => {
        const c = l.split(";");
        if (c[2] === "TJRR" && c[0] === "2024") c[tcIdx] = "nd";
        return c.join(";");
      })
      .join("\r\n");
    const p = parseJnCsv(patched, BRA_UFS, 4);
    expect(p.byState.get("tc")!.get("RR")!.map((x) => x.year)).toEqual([2023, 2025]);
  });

  test("buildJnCell: cell shape, national anchor, detail[], vintage", () => {
    const cell = buildJnCell({
      parsed,
      uf: "SP",
      stateName: "São Paulo",
      slug: "sao-paulo",
      zipUrl: "https://www.cnj.jus.br/wp-content/uploads/2026/09/17-set-2026.zip",
      baseDate: "2026-06-23",
    })!;
    expect(cell.parameter).toBe("justicia-estado-derecho");
    expect(cell.citation_id).toBe(jnCitationId(2025));
    expect(cell.state_last).toBe(68.5);
    expect(cell.national_last).toBe(65);
    expect(cell.vintage_year).toBe(2025);
    expect(cell.delta_series.at(-1)).toEqual({ year: 2025, value: 5.4 });
    expect(cell.detail.map((d) => d.col)).toEqual(JN_METRICS.slice(1).map((m) => m.col));
    expect(cell.notes_es.includes("—")).toBe(false);
    expect(cell.source_url).not.toBe(lookupSourceMeta(inferSourceKey(cell.citation_id))!.url_root);
  });

  test("citation prefix resolves to the CNJ registry key", () => {
    expect(inferSourceKey(jnCitationId(2025))).toBe("CNJ");
  });
});

describe("cnj-justica-numeros · loud layout guard", () => {
  test("state floor (default 25) fails on a partial file", () => {
    expect(() => parseJnCsv(CSV, BRA_UFS)).toThrow(JnLayoutError);
  });
  test("missing column", () => {
    expect(() => parseJnCsv(CSV.replace(";tc;", ";tcx;"), BRA_UFS, 4)).toThrow(/missing columns: tc/);
  });
  test("unmapped Estadual sigla", () => {
    expect(() => parseJnCsv(CSV.replace("2025;Estadual;TJAC", "2025;Estadual;TJXX"), BRA_UFS, 4)).toThrow(/unmapped/);
  });
  test("missing national aggregate row", () => {
    const noAgg = CSV.split("\r\n").filter((l) => !l.includes(";Estadual;TJ;")).join("\r\n");
    expect(() => parseJnCsv(noAgg, BRA_UFS, 4)).toThrow(/aggregate row/);
  });
  test("out-of-range value (e.g. TC already in % upstream)", () => {
    expect(() => parseJnCsv(CSV.replace("0,684638229886354", "68,4638229886354"), BRA_UFS, 4)).toThrow(/outside/);
  });
  test("ragged row", () => {
    expect(() => parseJnCsv(CSV + "\r\n2025;Estadual;TJAC", BRA_UFS, 4)).toThrow(/row width/);
  });
});
