/**
 * mapbiomas-stats.test.ts · pure-parser tests on verbatim cells cut from the
 * real MapBiomas files (scripts/sources/fixtures/mapbiomas-stats.json). No network.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  MAPBIOMAS_INITIATIVES,
  aggregateArgProvinces,
  aggregateLongTable,
  areaMismatchNote,
  buildCell,
  citationIdFor,
  classifyArg,
  classifyBra,
  classifyChl,
  metricSeries,
  nationalAgg,
  newerVintageHrefs,
  resolveAdm1,
} from "./mapbiomas-stats";
import { inferSourceKey, lookupSourceMeta } from "../../src/lib/source-registry";
import { inferSourceKey } from "../../src/lib/source-registry";

const FX = JSON.parse(readFileSync(resolve(import.meta.dir, "fixtures/mapbiomas-stats.json"), "utf8")) as {
  bra: string[][]; chl: string[][]; arg_misiones_hist: string[][]; arg_misiones_cob: string[][];
};
const last = <T,>(a: T[]) => a[a.length - 1]!;
const NOW = "2026-09-30T12:00:00.000Z";

describe("mapbiomas-stats · unit identity", () => {
  test("resolves canonical names, aliases and diacritics", () => {
    expect(resolveAdm1("BRA", "Pará")?.slug).toBe("para");
    expect(resolveAdm1("BRA", "São Paulo")?.slug).toBe("sao-paulo");
    expect(resolveAdm1("CHL", "Aysén del General Carlos Ibáñez del Campo")?.slug).toBe("aysen");
    expect(resolveAdm1("CHL", "Libertador General Bernardo O'Higgins")?.slug).toBe("ohiggins");
    expect(resolveAdm1("CHL", "Metropolitana de Santiago")?.slug).toBe("metropolitana");
    expect(resolveAdm1("CHL", "Magallanes y de la Antártica Chilena")?.slug).toBe("magallanes");
    expect(resolveAdm1("ARG", "CABA")?.slug).toBe("ciudad-autonoma-de-buenos-aires");
    expect(resolveAdm1("ARG", "Entre Ríos")?.slug).toBe("entre-rios");
  });
  test("unknown units are rejected, never guessed", () => {
    expect(resolveAdm1("BRA", "Atlantis")).toBeNull();
    expect(resolveAdm1("ARG", "Islas Malvinas")).toBeNull();
  });
});

describe("mapbiomas-stats · class grouping", () => {
  test("BRA legend", () => {
    expect(classifyBra("Natural", "1. Forest")).toEqual({ native: true, forest: true, agro: false });
    expect(classifyBra("Natural", "2. Herbaceous and Shrubby Vegetation")).toEqual({ native: true, forest: false, agro: false });
    expect(classifyBra("Antropic", "3. Farming")).toEqual({ native: false, forest: false, agro: true });
    expect(classifyBra("Natural", "5. Water")).toEqual({ native: false, forest: false, agro: false });
    expect(classifyBra("Undefined", "7. Not Observed").native).toBe(false);
  });
  test("CHL legend", () => {
    expect(classifyChl("Natural", "Forest formation")).toEqual({ native: true, forest: true, agro: false });
    expect(classifyChl("Natural", "Natural non forest formation").native).toBe(true);
    expect(classifyChl("Anthropic", "Farming and silviculture").agro).toBe(true);
    expect(classifyChl("Natural", "Water Bodies").native).toBe(false);
  });
  test("ARG leaves", () => {
    expect(classifyArg("Bosques cerrados")).toEqual({ native: true, forest: true, agro: false });
    expect(classifyArg("Herbáceas inundables").native).toBe(true);
    expect(classifyArg("Silvicultura").agro).toBe(true);
    expect(classifyArg("Ríos, lagunas, lagos y océano")).toEqual({ native: false, forest: false, agro: false });
  });
});

describe("mapbiomas-stats · BRA Col.11 (Acre + Sergipe fixture)", () => {
  const agg = aggregateLongTable("BRA", FX.bra, { stateCol: "state", classify: classifyBra });
  test("aggregates every biome row of a state", () => {
    expect([...agg.states.keys()].sort()).toEqual(["acre", "sergipe"]);
    expect(agg.unresolved).toEqual([]);
    expect(agg.warnings).toEqual([]);
  });
  test("recomputes the published shares", () => {
    const acre = agg.states.get("acre")!.years;
    expect(last(metricSeries(acre, "native_share"))).toEqual({ year: 2025, value: 84.15 });
    expect(last(metricSeries(acre, "forest_share")).value).toBe(84.12);
    expect(last(metricSeries(acre, "agro_share")).value).toBe(15.11);
    expect(metricSeries(acre, "native_share")[0]).toEqual({ year: 1985, value: 96.98 });
    const se = agg.states.get("sergipe")!.years;
    expect(last(metricSeries(se, "native_share")).value).toBe(21.77);
    expect(last(metricSeries(se, "forest_share")).value).toBe(18.62);
  });
  test("only the year columns present are emitted (no interpolation)", () => {
    expect(metricSeries(agg.states.get("acre")!.years, "forest_ha").map((p) => p.year)).toEqual([1985, 2000, 2025]);
  });
  test("builds a cited adm1-series cell", () => {
    const built = buildCell(MAPBIOMAS_INITIATIVES.BRA, agg.states.get("acre")!, nationalAgg(agg), NOW, 164173)!;
    expect(built.cell.parameter).toBe("medio-ambiente-clima");
    expect(built.cell.state_slug).toBe("acre");
    expect(built.cell.citation_id).toBe("mapbiomas-lulc-bra-acre-2025");
    expect(built.cell.source_url).toBe(MAPBIOMAS_INITIATIVES.BRA.fileUrl);
    expect(built.cell.vintage_year).toBe(2025);
    expect(built.cell.state_last).toBe(84.15);
    expect(built.cell.national_series.length).toBe(built.cell.state_series.length);
    expect(built.cell.detail.map((d) => d.col)).toEqual(["forest_share", "forest_ha", "agro_share"]);
    expect(built.citation.id).toBe(built.cell.citation_id);
    expect(built.citation.url).not.toBe("https://mapbiomas.org");
    expect(built.citation.title).not.toContain("—");
    expect(built.cell.notes_es).not.toContain("—");
    expect(built.cell.notes_es).not.toContain("Nota de delimitación");
  });
});

describe("mapbiomas-stats · CHL Col.2 (Arica y Parinacota fixture)", () => {
  const agg = aggregateLongTable("CHL", FX.chl, { stateCol: "territory_level_2", classify: classifyChl });
  test("sums communes into the region and skips blank rows", () => {
    expect([...agg.states.keys()]).toEqual(["arica-y-parinacota"]);
    const s = metricSeries(agg.states.get("arica-y-parinacota")!.years, "native_share");
    expect(s[0]).toEqual({ year: 1999, value: 47.44 });
    expect(last(s)).toEqual({ year: 2024, value: 50.31 });
  });
  test("missing columns yield an empty aggregate with a warning", () => {
    const bad = aggregateLongTable("CHL", [["foo", "bar"], ["1", "2"]], { stateCol: "territory_level_2", classify: classifyChl });
    expect(bad.states.size).toBe(0);
    expect(bad.warnings.length).toBe(1);
  });
});

describe("mapbiomas-stats · ARG Col.3 (Misiones fixture)", () => {
  const sheets = [{ province: "Misiones", hist: FX.arg_misiones_hist, cob: FX.arg_misiones_cob }];
  test("Hist sheet sums to the Cob total and recomputes the shares", () => {
    const agg = aggregateArgProvinces(sheets);
    expect(agg.warnings).toEqual([]);
    const y = agg.states.get("misiones")!.years;
    expect(last(metricSeries(y, "native_share"))).toEqual({ year: 2025, value: 55.32 });
    expect(last(metricSeries(y, "forest_share")).value).toBe(53.62);
    expect(last(metricSeries(y, "forest_ha")).value).toBe(1603445);
    expect(last(metricSeries(y, "agro_share")).value).toBe(41.34);
  });
  test("an incomplete Hist sheet drops the province instead of biasing shares", () => {
    const truncated = FX.arg_misiones_hist.filter((r) => r[0] !== "Pasturas");
    const agg = aggregateArgProvinces([{ province: "Misiones", hist: truncated, cob: FX.arg_misiones_cob }]);
    expect(agg.states.size).toBe(0);
    expect(agg.warnings[0]).toContain("dropped");
  });
  test("an unknown class leaf drops the province", () => {
    const odd = [...FX.arg_misiones_hist, ["Clase nueva", "1", "1", "1", "1"]];
    const agg = aggregateArgProvinces([{ province: "Misiones", hist: odd, cob: FX.arg_misiones_cob }]);
    expect(agg.states.size).toBe(0);
  });
});

describe("mapbiomas-stats · honesty guards", () => {
  test("a state with a single observed year produces no cell", () => {
    const one = [FX.bra[0], ...FX.bra.slice(1).filter((r) => r[4] === "Acre")].map((r, i) =>
      i === 0 ? r : r.map((c, j) => (FX.bra[0][j] === "y1985" || FX.bra[0][j] === "y2000" ? "" : c)),
    );
    const agg = aggregateLongTable("BRA", one, { stateCol: "state", classify: classifyBra });
    expect(buildCell(MAPBIOMAS_INITIATIVES.BRA, agg.states.get("acre")!, nationalAgg(agg), NOW)).toBeNull();
  });
  test("area mismatch is disclosed, not hidden", () => {
    expect(areaMismatchNote(3_632_500, 20_698)).toContain("Nota de delimitación");
    expect(areaMismatchNote(16_417_300, 164_173)).toBe("");
  });
  test("vintage drift detection", () => {
    const ini = MAPBIOMAS_INITIATIVES.BRA;
    expect(newerVintageHrefs(ini, `<a href="${ini.fileUrl}">x</a>`)).toEqual([]);
    const next = "https://brasil.mapbiomas.org/wp-content/uploads/sites/3/2027/08/MAPBIOMAS_BRAZIL-COL.12-BIOME_STATE.xlsx";
    expect(newerVintageHrefs(ini, `<a href="${ini.fileUrl}"></a><a href="${next}"></a>`)).toEqual([next]);
  });
});

describe("mapbiomas-stats · registry wiring", () => {
  test("citation ids resolve to the existing MAPBIOMAS key with a deep link", () => {
    const id = citationIdFor("CHL", "los-rios", 2024);
    expect(id).toBe("mapbiomas-lulc-chl-los-rios-2024");
    expect(inferSourceKey(id)).toBe("MAPBIOMAS");
    const meta = lookupSourceMeta("MAPBIOMAS" as never);
    expect(meta?.url_root).toBe("https://mapbiomas.org");
    for (const ini of Object.values(MAPBIOMAS_INITIATIVES)) {
      expect(ini.fileUrl.startsWith("https://")).toBe(true);
      expect(ini.fileUrl.replace(/\/$/, "")).not.toBe(meta?.url_root);
    }
  });
  test("built-in mapbiomas- prefix resolves to MAPBIOMAS", () => {
    expect(inferSourceKey("mapbiomas-lulc-bra-sao-paulo-2025")).toBe("MAPBIOMAS");
  });
});
