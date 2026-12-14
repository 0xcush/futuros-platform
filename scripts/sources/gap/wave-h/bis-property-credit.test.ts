import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import { PREFIXES, SOURCES } from "../../../../src/lib/gap-sources-h/bis-property-credit";
import {
  BIS_FLOWS,
  adapterBisPropertyCredit,
  bisFetchUrl,
  bisSeriesUrl,
  parseQuarter,
  seriesFromBisCsv,
  seriesFromBisRows,
} from "./bis-property-credit";

const fx = (f: string) => readFileSync(path.join(import.meta.dir, "fixtures", f), "utf8");

test("adapter shape and four shipped indicators (DSR deliberately absent)", () => {
  expect(adapterBisPropertyCredit.name).toBe("BIS property prices and credit");
  expect(BIS_FLOWS.map((f) => f.spec.id)).toEqual([
    "bis_rppi_real",
    "bis_credit_private_gdp",
    "bis_credit_households_gdp",
    "bis_credit_gap",
  ]);
  const valid = new Set(["trabajo-economia", "cohesion-social-inclusion"]);
  for (const f of BIS_FLOWS) {
    expect(f.spec.good_direction).toBe("neutral");
    expect(f.spec.source_key).toBe("BISSTATS");
    for (const p of f.spec.pillars) expect(valid.has(p)).toBe(true);
    expect(f.spec.source_name.includes("—")).toBe(false);
    expect(f.spec.label_es.includes("—")).toBe(false);
  }
});

test("BISSTATS registry entry is complete and every prefix resolves to it", () => {
  const m = SOURCES.BISSTATS;
  expect(m).toBeDefined();
  expect(m.url_root.length).toBeGreaterThan(10);
  expect(m.methodology.length).toBeGreaterThan(80);
  expect(m.methodology_en?.length ?? 0).toBeGreaterThan(80);
  expect(m.methodology_pt?.length ?? 0).toBeGreaterThan(80);
  const pfx = new Map(PREFIXES);
  for (const f of BIS_FLOWS) expect(pfx.get(`${f.spec.citation_prefix}-`)).toBe("BISSTATS");
  // Never the bare "bis-" namespace: ingest pruning would wipe bis-cbpol-*.
  for (const [p] of PREFIXES) {
    expect(p).not.toBe("bis-");
    expect(p.startsWith("bis-cbpol")).toBe(false);
  }
  // No citation prefix is a leading segment of another's `prefix-` namespace.
  const ns = BIS_FLOWS.map((f) => `${f.spec.citation_prefix}-`);
  for (const a of ns) for (const b of ns) if (a !== b) expect(b.startsWith(a)).toBe(false);
});

test("per-country deep link is the exact series, more specific than url_root", () => {
  const root = SOURCES.BISSTATS.url_root;
  for (const f of BIS_FLOWS) {
    for (const iso of ISO3_COUNTRIES) {
      const u = bisSeriesUrl(f, iso);
      expect(u).not.toBe(root);
      expect(u.startsWith("https://stats.bis.org/api/v2/data/dataflow/BIS/")).toBe(true);
    }
  }
  expect(bisSeriesUrl(BIS_FLOWS[0], "CHL")).toBe(
    "https://stats.bis.org/api/v2/data/dataflow/BIS/WS_SPP/1.0/Q.CL.R.628?format=csv&startPeriod=2000",
  );
  expect(bisSeriesUrl(BIS_FLOWS[2], "ARG")).toContain("/WS_TC/2.0/Q.AR.H.A.M.770.A?");
  const fetchUrl = bisFetchUrl(BIS_FLOWS[3]);
  expect(fetchUrl).toContain("/WS_CREDIT_GAP/Q.AR+BZ+BO+BR+");
  expect(fetchUrl.split("+").length).toBe(ISO3_COUNTRIES.length);
});

test("parseQuarter accepts only YYYY-Qn", () => {
  expect(parseQuarter("2026-Q2")).toEqual({ year: 2026, q: 2 });
  expect(parseQuarter("2026")).toBeNull();
  expect(parseQuarter("2026-05")).toBeNull();
  expect(parseQuarter(undefined)).toBeNull();
});

test("SPP fixture (REF_AREA): last quarter per year, US dropped", () => {
  const m = seriesFromBisCsv(fx("bis-spp.csv"), "REF_AREA");
  expect([...m.keys()].sort()).toEqual(["BRA", "CHL"]);
  const chl = m.get("CHL")!;
  expect(chl.map((p) => p.year)).toEqual([2024, 2025, 2026]);
  expect(chl[chl.length - 1].value).toBeCloseTo(204.5155, 4); // 2026-Q1, live 2026-09-30
});

test("TC fixture (BORROWERS_CTY): households % GDP, US dropped", () => {
  const m = seriesFromBisCsv(fx("bis-tc-households.csv"), "BORROWERS_CTY");
  expect([...m.keys()].sort()).toEqual(["ARG", "MEX"]);
  expect(m.get("MEX")!.at(-1)!.year).toBe(2026);
  // Wrong country column finds nothing, rather than mis-assigning rows.
  expect(seriesFromBisCsv(fx("bis-tc-households.csv"), "REF_AREA").size).toBe(0);
});

test("parser drops blanks, NaN, aggregates, non-quarterly periods and thin series", () => {
  const rows = [
    { REF_AREA: "CL", TIME_PERIOD: "2024-Q1", OBS_VALUE: "100" },
    { REF_AREA: "CL", TIME_PERIOD: "2024-Q4", OBS_VALUE: "110" },
    { REF_AREA: "CL", TIME_PERIOD: "2024-Q3", OBS_VALUE: "105" }, // out of order, not the latest
    { REF_AREA: "CL", TIME_PERIOD: "2025-Q2", OBS_VALUE: "" },     // blank, not imputed
    { REF_AREA: "CL", TIME_PERIOD: "2025-Q1", OBS_VALUE: "120" },
    { REF_AREA: "CO", TIME_PERIOD: "2024-Q1", OBS_VALUE: "NaN" },
    { REF_AREA: "CO", TIME_PERIOD: "2025-Q1", OBS_VALUE: "90" },   // one year only -> dropped
    { REF_AREA: "XM", TIME_PERIOD: "2024-Q1", OBS_VALUE: "1" },    // aggregate
    { REF_AREA: "5R", TIME_PERIOD: "2025-Q1", OBS_VALUE: "1" },
    { REF_AREA: "US", TIME_PERIOD: "2024-Q1", OBS_VALUE: "1" },
    { REF_AREA: "US", TIME_PERIOD: "2025-Q1", OBS_VALUE: "1" },
    { REF_AREA: "PE", TIME_PERIOD: "2024", OBS_VALUE: "1" },       // annual period, not quarterly
    { REF_AREA: "PE", TIME_PERIOD: "2025", OBS_VALUE: "1" },
  ];
  const m = seriesFromBisRows(rows, "REF_AREA");
  expect([...m.keys()]).toEqual(["CHL"]);
  expect(m.get("CHL")).toEqual([
    { year: 2024, value: 110 },
    { year: 2025, value: 120 },
  ]);
  expect(seriesFromBisRows(rows, "REF_AREA", 3).size).toBe(0);
});
