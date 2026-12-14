import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import { fichaUrl } from "../../../../src/lib/ogdilac-country";
import {
  adapterOgdilacIndicators,
  dimensionYesShare,
  indicatorsFromSheets,
  OGDILAC_MIN_GEOS,
  SUBSCORES,
  subscoreSeries,
  type OgdilacDimensionCatalog,
  type OgdilacIndicatorSheet,
} from "./ogdilac-indicators";

const ROOT = join(import.meta.dir, "../../../..");

function sheet(iso: string): OgdilacIndicatorSheet {
  return JSON.parse(readFileSync(join(ROOT, "public/data/ogdilac", `${iso}.json`), "utf8"));
}

function byId(data: ReturnType<typeof indicatorsFromSheets>, id: string) {
  const found = data.find((d) => d.spec.id === id);
  if (!found) throw new Error(`missing ${id}`);
  return found;
}

function catalog(): OgdilacDimensionCatalog {
  return JSON.parse(readFileSync(join(ROOT, "public/data/ogdilac/_catalog.json"), "utf8"));
}

test("the divide-by-100 print matches the CENIA ILIA total for Uruguay 2025", () => {
  const uy = sheet("URY");
  const printed = uy.indices?.find((i) => i.code === "ILIA")?.series?.find((p) => p.year === 2025);
  const ilia = JSON.parse(
    readFileSync(join(ROOT, "scripts/sources/gap/wave-f/ilia-scores.json"), "utf8"),
  ) as { scores: { URY: { "2025": number } } };
  expect(printed).toBeDefined();
  expect(printed!.value * 100).toBeCloseTo(ilia.scores.URY["2025"], 5);
  expect(ilia.scores.URY["2025"]).toBe(62.32);
});

test("real extract emits DGI, GCI, NRI and five dimension shares, not the overall share", async () => {
  const data = await adapterOgdilacIndicators.run();
  const live = data.filter((d) => d.byCountry.size > 0);
  expect(live.map((d) => d.spec.id).sort()).toEqual([
    "ogdilac_dgi",
    "ogdilac_enabler_infra",
    "ogdilac_enabler_institucional",
    "ogdilac_enabler_norma",
    "ogdilac_enabler_servicios",
    "ogdilac_enabler_talento",
    "ogdilac_gci",
    "ogdilac_nri",
    ...SUBSCORES.map((d) => d.id),
  ].sort());
  const retired = data.find((d) => d.spec.id === "ogdilac_enabler_yes_share");
  expect(retired?.byCountry.size).toBe(0);

  const dgi = byId(live, "ogdilac_dgi");
  const gci = byId(live, "ogdilac_gci");
  const nri = byId(live, "ogdilac_nri");
  const inst = byId(live, "ogdilac_enabler_institucional");
  const norma = byId(live, "ogdilac_enabler_norma");
  const talento = byId(live, "ogdilac_enabler_talento");
  const infra = byId(live, "ogdilac_enabler_infra");
  const servicios = byId(live, "ogdilac_enabler_servicios");

  expect(dgi.spec.pillars).toEqual(["gobernanza-democratica"]);
  expect(gci.spec.pillars).toEqual(["gobernanza-democratica"]);
  expect(nri.spec.pillars).toEqual(["infraestructura"]);
  expect(inst.spec.pillars).toEqual(["gobernanza-democratica"]);
  expect(norma.spec.pillars).toEqual(["gobernanza-democratica"]);
  expect(talento.spec.pillars).toEqual(["educacion"]);
  expect(infra.spec.pillars).toEqual(["infraestructura"]);
  expect(servicios.spec.pillars).toEqual(["gobernanza-democratica"]);
  for (const indicator of live) {
    expect(indicator.spec.source_key).toBe("OGDILAC");
    expect(indicator.spec.minPoints).toBe(1);
    expect(indicator.spec.source_url("URY")).toBe("https://ogdilac.org/datos/fichaPais?country=UY");
    expect(indicator.byCountry.has("CUB")).toBe(false);
    expect(indicator.byCountry.size).toBeGreaterThanOrEqual(OGDILAC_MIN_GEOS);
  }

  expect(dgi.byCountry.size).toBe(22);
  expect(gci.byCountry.size).toBe(24);
  expect(nri.byCountry.size).toBe(20);
  for (const share of [inst, norma, talento, infra, servicios]) expect(share.byCountry.size).toBe(24);
  expect(dgi.byCountry.has("SLV")).toBe(false);
  expect(dgi.byCountry.has("NIC")).toBe(false);
  for (const iso of ["BLZ", "GUY", "HTI", "SUR"]) expect(nri.byCountry.has(iso)).toBe(false);

  const uySheet = sheet("URY");
  const uyGci = uySheet.indices?.find((i) => i.code === "UIT");
  const uyNri = uySheet.indices?.find((i) => i.code === "NRI");
  expect(dgi.byCountry.get("URY")).toEqual([{ year: 2023, value: 0.676 }]);
  expect(gci.byCountry.get("URY")?.[1].value).toBeCloseTo((uyGci?.series?.find((p) => p.year === 2024)?.value ?? 0) * 100, 8);
  expect(nri.byCountry.get("URY")?.at(-1)?.value).toBeCloseTo(54.038316, 4);
  expect(inst.byCountry.get("URY")).toEqual([{ year: 2026, value: (10 / 11) * 100 }]);
  expect(norma.byCountry.get("URY")).toEqual([{ year: 2026, value: (7 / 8) * 100 }]);
  expect(talento.byCountry.get("URY")).toEqual([{ year: 2026, value: (2 / 3) * 100 }]);
  expect(infra.byCountry.get("URY")).toEqual([{ year: 2026, value: (9 / 10) * 100 }]);
  expect(servicios.byCountry.get("URY")).toEqual([{ year: 2026, value: (8 / 12) * 100 }]);
  expect(fichaUrl("HTI")).toBe("https://ogdilac.org/datos/fichaPais?country=HT");
});

test("a printed value already above 1.5 is dropped, and seven countries do not pass the floor", () => {
  const isos = ISO3_COUNTRIES.slice(0, 9);
  const sheets: OgdilacIndicatorSheet[] = isos.map((iso, i) => ({
    iso3: iso,
    retrieved_at: "2026-10-02",
    indices: [
      { code: "OCDE", series: [{ year: 2023, value: 0.4 }] },
      { code: "UIT", series: [{ year: 2024, value: i === 0 ? 94.7 : 0.5 }] },
      { code: "NRI", series: [{ year: 2024, value: 0.42 }] },
      { code: "GAIR", series: [{ year: 2025, value: 0.5 }] },
      { code: "ILIA", series: [{ year: 2025, value: 0.62 }] },
      { code: "ONU", series: [{ year: 2024, value: 0.8 }] },
      { code: "BM", series: [{ year: 2025, value: 0.7 }] },
    ],
    enablers: Array.from({ length: 44 }, () => ({ status: i % 2 === 0 ? "SI" : "NO" })),
  }));
  const data = indicatorsFromSheets(sheets, {
    enablers: [
      { id: 1, dimension_id: 1 },
      { id: 2, dimension_id: 2 },
      { id: 3, dimension_id: 3 },
      { id: 4, dimension_id: 4 },
      { id: 5, dimension_id: 5 },
    ],
  });
  const gci = byId(data, "ogdilac_gci");
  expect(gci.byCountry.size).toBe(8);
  expect(gci.byCountry.has(isos[0])).toBe(false);
  expect(gci.byCountry.get(isos[1])?.[0].value).toBeCloseTo(50, 8);
  expect(data.some((d) => /gair|ilia|egdi|gtmi|onu|bm/i.test(d.spec.id))).toBe(false);

  const few = sheets.slice(0, 7).map((s) => ({ ...s, indices: s.indices?.filter((i) => i.code === "OCDE") }));
  expect(indicatorsFromSheets(few, catalog()).some((d) => d.spec.id === "ogdilac_dgi")).toBe(false);
});

test("dimension share uses the exact SI vocabulary and the catalog denominator", () => {
  expect(dimensionYesShare({
    iso3: "URY",
    retrieved_at: "2026-10-02",
    enablers: [
      { id: 1, status: "SI" },
      { id: 2, status: "si" },
      { id: 3, status: "NO" },
      { id: 4, status: "En Desarrollo" },
    ],
  }, [1, 2, 3, 4])).toEqual([{ year: 2026, value: 25 }]);
  expect(dimensionYesShare({ iso3: "URY", retrieved_at: "2026-10-02", enablers: [] }, [1])).toEqual([{ year: 2026, value: 0 }]);
  expect(dimensionYesShare({ iso3: "URY", enablers: [{ id: 1, status: "SI" }] }, [1])).toEqual([]);
});

test("sub-scores land in the parent's pillars on the parent's scale (URY)", async () => {
  const data = await adapterOgdilacIndicators.run();
  const v = (id: string) => byId(data, id).byCountry.get("URY")!;
  expect(v("ogdilac_gci_technical_measures")[0].year).toBe(2024);
  expect(v("ogdilac_gci_technical_measures")[0].value).toBeCloseTo(20, 6);
  expect(v("ogdilac_dgi_digital_by_design")).toEqual([{ year: 2023, value: 0.759 }]);
  expect(v("ogdilac_gair_pub_adopt")[0].value).toBeCloseTo(83.22, 6);
  expect(v("ogdilac_nri_technology")[0].value).toBeCloseTo(45.3596, 4);
  expect(v("ogdilac_ilia_gobernanza")[0].year).toBe(2025);
  expect(v("ogdilac_ilia_gobernanza")[0].value).toBeCloseTo(77.67, 6);
  expect(byId(data, "ogdilac_gair_pub_adopt").spec.pillars).toEqual([
    "gobernanza-democratica",
    "innovacion-soberania-tecnologica",
  ]);
  expect(byId(data, "ogdilac_ilia_gobernanza").spec.pillars).toEqual([
    "gobernanza-democratica",
    "innovacion-soberania-tecnologica",
  ]);
  expect(byId(data, "ogdilac_nri_governance").spec.pillars).toEqual(["infraestructura"]);
  expect(byId(data, "ogdilac_gci_legal_measures").spec.pillars).toEqual(["gobernanza-democratica"]);
  expect(byId(data, "ogdilac_dgi_open_by_default").spec.pillars).toEqual(["gobernanza-democratica"]);
  expect(byId(data, "ogdilac_gci_legal_measures").spec.unit).toBe("índice 0–20");
  expect(byId(data, "ogdilac_dgi_open_by_default").spec.unit).toBe("índice 0–1");
  expect(byId(data, "ogdilac_gair_ai_infra").spec.label_es).toBe("GAIR · Infraestructura de IA (OGDILAC)");
  expect(byId(data, "ogdilac_gair_ai_infra").spec.label_en).toBe("GAIR · AI infrastructure (OGDILAC)");
});

test("NRI and GAIR governance columns stay distinct; GTMI and EGDI subs are not emitted", async () => {
  const ids = (await adapterOgdilacIndicators.run()).map((d) => d.spec.id);
  expect(ids).toContain("ogdilac_nri_governance");
  expect(ids).toContain("ogdilac_gair_governance");
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.some((id) => /^ogdilac_(bm|onu|gtmi|egdi)_/.test(id))).toBe(false);
  expect(SUBSCORES).toHaveLength(24);
});

test("sub guard: unknown column ignored, above 1.5 dropped per sub, year from latest", () => {
  const s: OgdilacIndicatorSheet = {
    iso3: "URY",
    retrieved_at: "2026-10-02",
    indices: [{
      code: "UIT",
      series: [],
      latest: {
        year: 2024,
        subs: [
          { column: "legal_measures", value: 0.19 },
          { column: "technical_measures", value: 7 },
          { column: "brand_new_column", value: 0.1 },
        ],
      },
    }],
  };
  const legal = subscoreSeries(s, "UIT", "legal_measures", true);
  expect(legal[0].year).toBe(2024);
  expect(legal[0].value).toBeCloseTo(19, 6);
  expect(subscoreSeries(s, "UIT", "technical_measures", true)).toEqual([]);
  expect(subscoreSeries(s, "OCDE", "open_by_default", false)).toEqual([]);
  expect(SUBSCORES.some((d) => d.column === "brand_new_column")).toBe(false);
});
