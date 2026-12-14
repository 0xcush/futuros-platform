import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";
import { inferSourceKey } from "../../../src/lib/source-registry";
import {
  PNADC_SPECS,
  buildIndicatorBlock,
  citationId,
  metadataNewest,
  newestCode,
  parseQuarterCode,
  parseSidraValues,
  q4Annual,
  sidraDeepLink,
  sidraValuesUrl,
  slugifyState,
} from "./index";

const fx = (t: number) => JSON.parse(readFileSync(resolve(import.meta.dir, "fixtures", `t${t}.json`), "utf8"));
const spec = (key: string) => PNADC_SPECS.find((s) => s.key === key)!;

describe("sidra-pnadc URL builders", () => {
  test("values URL requests n1 + n3 for the exact variable", () => {
    expect(sidraValuesUrl(spec("desocup"))).toBe("https://apisidra.ibge.gov.br/values/t/4099/n1/all/n3/all/v/4099/p/all");
    expect(sidraValuesUrl(spec("rendreal"), "last 1")).toBe(
      "https://apisidra.ibge.gov.br/values/t/5436/n1/all/n3/all/v/5932/p/last 1/c2/6794",
    );
  });
  test("deep links are per-UF table views, never the SIDRA landing", () => {
    for (const s of PNADC_SPECS) {
      const u = sidraDeepLink(s, "29");
      expect(u).toContain(`/tabela/${s.table}#/n3/29/v/${s.variable}/p/all`);
      expect(u).not.toBe("https://sidra.ibge.gov.br");
      expect(sidraDeepLink(s, "29")).not.toBe(sidraDeepLink(s, "35"));
    }
  });
  test("citation ids resolve to IBGE and never collide with the national NSO prefix", () => {
    const id = citationId(spec("desocup"), "bahia", 2026);
    expect(id).toBe("ibge-pnadcuf-desocup-bra-bahia-2026");
    expect(inferSourceKey(id)).toBe("IBGE");
    // curated NSO BRA prunes ids starting with these prefixes + "-"
    for (const p of ["ibge-pnadc-desocupacao", "ibge-pib", "ibge-ipca", "ibge-pibpercapita"]) {
      for (const s of PNADC_SPECS) expect(citationId(s, "bahia", 2026).startsWith(p + "-")).toBe(false);
    }
  });
});

describe("sidra-pnadc parser (verbatim SIDRA fixtures)", () => {
  test("parses Brasil + UFs for table 4099", () => {
    const m = parseSidraValues(fx(4099), 4099);
    expect(m.size).toBe(4);
    const br = m.get("1")!;
    expect(br.level).toBe("n1");
    expect(br.quarters[0]).toMatchObject({ period: "2012-Q1", value: 8 });
    const sp = m.get("35")!;
    expect(sp.name).toBe("São Paulo");
    expect(sp.quarters.at(-1)).toMatchObject({ period: "2026-Q2", value: 5.4 });
    expect(newestCode(m)).toBe("202602");
  });
  test("informality starts at 2015-Q4 (no back-fill)", () => {
    const m = parseSidraValues(fx(8529), 12466);
    expect(m.get("35")!.quarters[0]).toMatchObject({ period: "2015-Q4", value: 26.6 });
    expect(q4Annual(m.get("35")!.quarters)[0]).toEqual({ year: 2015, value: 26.6 });
  });
  test("income keeps the upstream 2020Q2..2022Q1 gap: no 2020/2021 Q4 points", () => {
    const m = parseSidraValues(fx(5436), 5932);
    const years = q4Annual(m.get("29")!.quarters).map((p) => p.year);
    expect(years).not.toContain(2020);
    expect(years).not.toContain(2021);
    expect(years).toContain(2019);
    expect(years).toContain(2022);
  });
  test("rejects CV rows, other variables, markers and bad levels", () => {
    const header = fx(4099)[0];
    const row = (o: Record<string, string>) => ({
      NC: "3", D1C: "29", D1N: "Bahia", D2C: "5932", D3C: "202504", V: "2000", ...o,
    });
    const rows = [
      header,
      row({}),
      row({ D2C: "5940", V: "1.9" }), // coefficient of variation
      row({ D3C: "202503", V: "-" }),
      row({ D3C: "202502", V: "..." }),
      row({ D3C: "202501", V: "X" }),
      row({ NC: "2", D1C: "2", D1N: "Nordeste", V: "2100" }), // macro-region
      row({ D3C: "2025", V: "5" }), // malformed quarter
    ];
    const m = parseSidraValues(rows, 5932);
    expect([...m.keys()]).toEqual(["29"]);
    expect(m.get("29")!.quarters).toEqual([{ code: "202504", period: "2025-Q4", year: 2025, q: 4, value: 2000 }]);
    expect(parseSidraValues(null, 5932).size).toBe(0);
    expect(parseSidraValues({ error: "x" }, 5932).size).toBe(0);
  });
  test("quarter codes + metadata", () => {
    expect(parseQuarterCode("202602")).toEqual({ year: 2026, q: 2, period: "2026-Q2" });
    expect(parseQuarterCode("202605")).toBeNull();
    expect(metadataNewest({ periodicidade: { fim: 202602 } })).toBe("202602");
    expect(metadataNewest({})).toBeNull();
  });
});

describe("sidra-pnadc indicator block", () => {
  test("Q4 annual series with like-for-like national anchor", () => {
    const m = parseSidraValues(fx(4099), 4099);
    const b = buildIndicatorBlock(spec("desocup"), m.get("29")!, m.get("1"), "bahia")!;
    expect(b.coverage).toBe("official");
    expect(b.first_year).toBe(2012);
    expect(b.last_year).toBe(2025);
    expect(b.vintage_year).toBe(2025);
    expect(b.state_series.length).toBe(14);
    expect(b.national_series.length).toBe(b.state_series.length);
    expect(b.latest_quarter.period).toBe("2026-Q2");
    expect(b.latest_quarter.value).toBe(9.1);
    expect(b.citation_id).toBe("ibge-pnadcuf-desocup-bra-bahia-2026");
    // every annual point is literally a published Q4 value
    const q4 = new Map(m.get("29")!.quarters.filter((x) => x.q === 4).map((x) => [x.year, x.value]));
    for (const p of b.state_series) expect(q4.get(p.year)).toBe(p.value);
    expect(b.notes_es).not.toContain("—");
  });
  test("returns null below two Q4 points (no padding)", () => {
    const g = { code: "29", name: "Bahia", level: "n3" as const, quarters: [{ code: "202504", period: "2025-Q4", year: 2025, q: 4, value: 8 }] };
    expect(buildIndicatorBlock(spec("desocup"), g, undefined, "bahia")).toBeNull();
  });
});

describe("sidra-pnadc unit identity", () => {
  test("fixture UF names slug to canonical BRA ADM1 units", () => {
    const canon = new Set((ADM1_BY_ISO3.BRA ?? []).map((u) => slugifyState(u.name)));
    for (const t of [4099, 8529, 5436]) {
      for (const r of fx(t).slice(1)) if (r.NC === "3") expect(canon.has(slugifyState(r.D1N))).toBe(true);
    }
  });
  test("spec ids and parameters are valid", () => {
    const valid = new Set(["trabajo-economia", "cohesion-social-inclusion"]);
    for (const s of PNADC_SPECS) {
      expect(valid.has(s.parameter)).toBe(true);
      expect(s.label_es + s.label_en + s.note_es).not.toContain("—");
    }
    expect(new Set(PNADC_SPECS.map((s) => s.id)).size).toBe(PNADC_SPECS.length);
  });
});
