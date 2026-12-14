import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  IFS_FX_CODE,
  IFS_RESERVES_CODE,
  adapterFredMirror,
  buildFredMirrorIndicators,
  defaultMinLatestYear,
  depreciationFromRates,
  ifsApiUrl,
  ifsSeriesUrl,
  isoFromIfsCode,
  levelsFromIfsDocs,
  type DbnomicsDoc,
} from "./fred-mirror";
import { PREFIXES, SOURCES } from "./fred-mirror.meta";

// Verbatim DBnomics recording, trimmed to 12 geos and periods >= 2019.
const FIXTURE = JSON.parse(
  readFileSync(join(import.meta.dir, "fixtures", "fred-mirror-ifs.json"), "utf8"),
) as Record<string, { series: { docs: DbnomicsDoc[] } }>;
const FX_DOCS = FIXTURE[IFS_FX_CODE].series.docs;
const RES_DOCS = FIXTURE[IFS_RESERVES_CODE].series.docs;

test("adapter is named and exposes run()", () => {
  expect(adapterFredMirror.name).toBe("FRED mirror (IMF IFS via DBnomics)");
  expect(typeof adapterFredMirror.run).toBe("function");
});

test("IMF_IFS metadata: deep links beat url_root, methodology is substantive, prefixes resolve", () => {
  const meta = SOURCES.IMF_IFS;
  expect(meta).toBeDefined();
  expect(meta.url_root.length).toBeGreaterThan(20);
  expect(meta.methodology.length).toBeGreaterThan(80);
  expect(meta.methodology_en!.length).toBeGreaterThan(80);
  expect(meta.methodology_pt!.length).toBeGreaterThan(80);
  const pfx = new Map(PREFIXES);
  expect(pfx.get("imf-ifs-fxdep-")).toBe("IMF_IFS");
  expect(pfx.get("imf-ifs-reserves-")).toBe("IMF_IFS");
  for (const [p] of PREFIXES) expect(p.endsWith("-") && p === p.toLowerCase()).toBe(true);
  for (const iso3 of ISO3_COUNTRIES) {
    for (const code of [IFS_FX_CODE, IFS_RESERVES_CODE]) {
      const u = ifsSeriesUrl(code, iso3);
      expect(u).not.toBe(meta.url_root);
      expect(u.startsWith(meta.url_root + "/A.")).toBe(true);
    }
  }
  expect(ifsSeriesUrl(IFS_FX_CODE, "BRA")).toBe(
    "https://db.nomics.world/IMF/IFS/A.BR.ENDA_XDC_USD_RATE",
  );
});

test("api URL asks for all 25 geos in one mask", () => {
  const u = decodeURIComponent(ifsApiUrl(IFS_FX_CODE));
  expect(u).toContain("/series/IMF/IFS/A.");
  expect(u).toContain(".ENDA_XDC_USD_RATE?observations=1");
  const iso2s = u.split("/IFS/A.")[1].split(".")[0].split("+");
  expect(iso2s.length).toBe(ISO3_COUNTRIES.length);
});

test("isoFromIfsCode keeps only Futuros geos and annual codes", () => {
  expect(isoFromIfsCode("A.BR.RAXG_USD")).toBe("BRA");
  expect(isoFromIfsCode("A.US.RAXG_USD")).toBe("");
  expect(isoFromIfsCode("M.BR.RAXG_USD")).toBe("");
  expect(isoFromIfsCode("garbage")).toBe("");
});

test("levels parser drops NA, stale countries and pre-window years; never imputes", () => {
  const docs: DbnomicsDoc[] = [
    { series_code: "A.MX.X", period: ["1999", "2022", "2023", "2024"], value: [9, "NA", 17.7, 18.3] },
    { series_code: "A.VE.X", period: ["2016", "2017"], value: [9.2, 9.975] },
    { series_code: "A.US.X", period: ["2024"], value: [1] },
    { series_code: "A.CL.X", period: ["2023", "2024-06"], value: [840, 950] },
  ];
  const m = levelsFromIfsDocs(docs, { minLatestYear: 2024 });
  expect(m.get("MEX")).toEqual([
    { year: 2023, value: 17.7 },
    { year: 2024, value: 18.3 },
  ]);
  expect(m.has("VEN")).toBe(false); // stale (2017)
  expect(m.has("CHL")).toBe(false); // monthly period ignored -> latest annual 2023 < 2024
  expect(m.size).toBe(1);
});

test("depreciation needs consecutive observed years", () => {
  const dep = depreciationFromRates([
    { year: 2020, value: 100 },
    { year: 2021, value: 110 },
    { year: 2023, value: 121 }, // 2022 missing -> no 2023 point
    { year: 2024, value: 121 },
  ]);
  expect(dep).toEqual([
    { year: 2021, value: 10 },
    { year: 2024, value: 0 },
  ]);
});

test("fixture: builds both indicators with real 2024 values; stale geos dropped", () => {
  const out = buildFredMirrorIndicators(FX_DOCS, RES_DOCS, { minLatestYear: 2024 });
  expect(out.map((d) => d.spec.id)).toEqual([
    "fred_mirror_fx_depreciation_pct",
    "fred_mirror_reserves_ex_gold_usd",
  ]);
  const [fx, res] = out;

  // FX: 10 fresh geos (CUB 1974 and VEN 2017 dropped).
  expect(fx.byCountry.size).toBe(10);
  expect(fx.byCountry.has("CUB")).toBe(false);
  expect(fx.byCountry.has("VEN")).toBe(false);
  const ecu = fx.byCountry.get("ECU")!;
  expect(ecu[ecu.length - 1]).toEqual({ year: 2024, value: 0 }); // dollarised
  const arg = fx.byCountry.get("ARG")!;
  expect(arg[arg.length - 1].year).toBe(2024);
  expect(arg[arg.length - 1].value).toBeGreaterThan(100); // 2024 ARS/USD avg more than doubled
  const bra = fx.byCountry.get("BRA")!;
  expect(bra[bra.length - 1].year).toBe(2024);
  expect(bra[bra.length - 1].value).toBeGreaterThan(0);

  // Reserves: JAM/PRY stop at 2023, CUB/VEN stale -> 8 geos, values as reported.
  expect(res.byCountry.size).toBe(8);
  for (const iso of ["JAM", "PRY", "CUB", "VEN"]) expect(res.byCountry.has(iso)).toBe(false);
  const braRes = res.byCountry.get("BRA")!;
  expect(braRes[braRes.length - 1]).toEqual({ year: 2024, value: 318856.510331902 });

  for (const d of out) {
    expect(d.spec.pillars).toEqual(["trabajo-economia"]);
    expect(d.spec.source_key).toBe("IMF_IFS");
    expect(d.spec.citation_prefix.startsWith("imf-ifs-")).toBe(true);
    expect(d.spec.label_es).not.toContain("—");
    expect(d.spec.source_name).not.toContain("—");
    for (const s of d.byCountry.values()) {
      for (let i = 1; i < s.length; i++) expect(s[i].year).toBeGreaterThan(s[i - 1].year);
      for (const p of s) expect(Number.isFinite(p.value)).toBe(true);
    }
  }
});

test("under the 8-geo floor an indicator is skipped, and dead fetches yield []", () => {
  const out = buildFredMirrorIndicators(FX_DOCS.slice(0, 3), null, { minLatestYear: 2024 });
  expect(out).toEqual([]);
  expect(buildFredMirrorIndicators(null, null, { minLatestYear: 2024 })).toEqual([]);
});

test("freshness floor tracks the 2-year vintage rule", () => {
  expect(defaultMinLatestYear(new Date("2026-09-30T00:00:00Z"))).toBe(2024);
});
