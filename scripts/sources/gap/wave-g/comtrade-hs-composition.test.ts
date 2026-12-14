import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import * as Meta from "./comtrade-hs-composition.meta";
import {
  COMTRADE_PREVIEW,
  ComtradeShapeError,
  GROUPS,
  SPECS,
  adapterComtradeHsComposition,
  assertComtradeShape,
  comtradeCountryUrl,
  seriesFromShares,
  sharesFromRows,
  type ComtradeRow,
  type ReporterYear,
} from "./comtrade-hs-composition";

// Verbatim recording of
// comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode=152&period=2024&partnerCode=0&cmdCode=TOTAL,AG2&flowCode=X
// fetched 2026-09-30.
const FIXTURE = JSON.parse(
  readFileSync(join(import.meta.dir, "fixtures/comtrade-hs-composition-chl-2024.json"), "utf8"),
);

test("adapter is exported with a stable name", () => {
  expect(adapterComtradeHsComposition.name).toBe(
    "UN Comtrade HS export composition (keyless preview)",
  );
  expect(typeof adapterComtradeHsComposition.run).toBe("function");
});

test("UNCOMTRADE metadata module and every citation prefix are declared", () => {
  const meta = Meta.SOURCES.UNCOMTRADE;
  expect(meta).toBeDefined();
  expect(meta.url_root).toBe("https://comtradeplus.un.org/");
  expect(meta.methodology.length).toBeGreaterThan(80);
  expect(meta.methodology_en.length).toBeGreaterThan(80);
  expect(meta.methodology_pt.length).toBeGreaterThan(80);
  const pfx = new Map(Meta.PREFIXES);
  for (const spec of Object.values(SPECS)) {
    expect(pfx.get(`${spec.citation_prefix}-`), spec.citation_prefix).toBe("UNCOMTRADE");
    expect(spec.source_key).toBe("UNCOMTRADE");
    for (const s of [spec.label_es, spec.label_en, spec.source_name]) {
      expect(s.includes("—")).toBe(false);
    }
  }
});

test("indicator pillars are exact parameter slugs", () => {
  const valid = new Set([
    "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
    "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
    "cohesion-social-inclusion", "gobernanza-democratica",
  ]);
  for (const spec of Object.values(SPECS)) for (const p of spec.pillars) expect(valid.has(p)).toBe(true);
});

test("per-country URL is the exact preview GET, never the landing", () => {
  for (const iso of ISO3_COUNTRIES) {
    const u = comtradeCountryUrl(iso, 2024);
    expect(u).not.toBe(Meta.SOURCES.UNCOMTRADE.url_root);
    expect(u).not.toBe(COMTRADE_PREVIEW);
    expect(u).toContain("period=2024");
    expect(u).toContain("flowCode=X");
  }
  expect(comtradeCountryUrl("CHL", 2024)).toContain("reporterCode=152");
});

test("parser guard accepts the recorded payload and fails loudly on drift", () => {
  const rows = assertComtradeShape(FIXTURE);
  expect(rows.length).toBe(96);
  expect(assertComtradeShape({ data: [] })).toEqual([]);
  expect(() => assertComtradeShape(null)).toThrow(ComtradeShapeError);
  expect(() => assertComtradeShape({ error: "Maximum number of periods for preview is 1" }))
    .toThrow(/missing data\[\] array: Maximum/);
  expect(() => assertComtradeShape({ data: [{ reporter: 152, value: 1 }] })).toThrow(/row shape drift/);
  const renamed = { data: [{ ...FIXTURE.data[0], cmdCode: undefined, commodityCode: "15" }] };
  expect(() => assertComtradeShape(renamed)).toThrow(ComtradeShapeError);
});

test("Chile 2024 shares match the recorded upstream values", () => {
  const rows = assertComtradeShape(FIXTURE);
  const s = sharesFromRows(rows, 152);
  expect(s).not.toBeNull();
  // Computed independently from the fixture: sum of chapter primaryValue / TOTAL.
  expect(s!.extractive).toBeCloseTo(58.18, 2);
  expect(s!.agrifood).toBeCloseTo(24.28, 2);
  expect(s!.machinery).toBeCloseTo(1.32, 2);
  // Wrong reporter code → nothing matches → no value (never borrowed).
  expect(sharesFromRows(rows, 76)).toBeNull();
});

test("a reporter-year whose chapters do not sum to TOTAL is dropped", () => {
  const rows = assertComtradeShape(FIXTURE) as ComtradeRow[];
  const noTotal = rows.filter((r) => r.cmdCode !== "TOTAL");
  expect(sharesFromRows(noTotal, 152)).toBeNull();
  const truncated = rows.filter((r) => r.cmdCode !== "74");
  expect(sharesFromRows(truncated, 152)).toBeNull();
  const dup = [...rows, { ...rows.find((r) => r.cmdCode === "26")!, motCode: 0 }];
  expect(sharesFromRows(dup, 152)).toBeNull();
  const nulls = rows.map((r) => (r.cmdCode === "TOTAL" ? { ...r, primaryValue: null } : r));
  expect(sharesFromRows(nulls, 152)).toBeNull();
  // Non-aggregate dimension rows (e.g. a mode-of-transport split) are ignored.
  const withMot = [...rows, { ...rows.find((r) => r.cmdCode === "26")!, motCode: 2100 }];
  expect(sharesFromRows(withMot, 152)).not.toBeNull();
});

test("series builder enforces minPoints, the vintage floor and LAC-only geos", () => {
  const sh = (v: number) => ({ extractive: v, agrifood: 1, machinery: 2 });
  const obs: ReporterYear[] = [
    { iso3: "CHL", year: 2023, shares: sh(55) },
    { iso3: "CHL", year: 2024, shares: sh(58.18) },
    { iso3: "PER", year: 2024, shares: sh(60) },            // 1 point only
    { iso3: "CUB", year: 2021, shares: sh(30) },
    { iso3: "CUB", year: 2022, shares: sh(31) },            // newest < 2024
    { iso3: "USA", year: 2023, shares: sh(10) },
    { iso3: "USA", year: 2024, shares: sh(11) },            // out of LAC
  ];
  const m = seriesFromShares(obs, "extractive");
  expect([...m.keys()]).toEqual(["CHL"]);
  expect(m.get("CHL")).toEqual([{ year: 2023, value: 55 }, { year: 2024, value: 58.18 }]);
  expect(GROUPS.map((g) => g.key).sort()).toEqual(["agrifood", "extractive", "machinery"]);
});
