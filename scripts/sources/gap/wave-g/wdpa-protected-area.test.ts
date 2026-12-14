import { expect, test } from "bun:test";
import fixture from "./fixtures/wdpa-protected-area.json";
import { ISO3_COUNTRIES } from "../../lib";
import {
  WDPA_PICKS,
  WdpaShapeError,
  adapterWdpaProtectedArea,
  wdpaApiUrl,
  wdpaIndicatorUrl,
  wdpaRowsFromPayload,
  wdpaSeriesFromRows,
} from "./wdpa-protected-area";
import { PREFIXES, SOURCES } from "./wdpa-protected-area.meta";

const VALID_PILLARS = new Set([
  "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
  "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
  "cohesion-social-inclusion", "gobernanza-democratica",
]);

test("adapter exposes a stable name and two picks with valid pillars", () => {
  expect(adapterWdpaProtectedArea.name).toBe("WDPA protected areas (UNEP-WCMC via WDI)");
  expect(WDPA_PICKS.map((p) => p.code)).toEqual(["ER.LND.PTLD.ZS", "ER.MRN.PTMR.ZS"]);
  for (const p of WDPA_PICKS) {
    for (const s of p.spec.pillars) expect(VALID_PILLARS.has(s), s).toBe(true);
    expect(p.spec.source_key).toBe("WDPA");
    expect(`${p.spec.label_es}${p.spec.label_en}${p.spec.source_name}`).not.toContain("—");
  }
});

test("WDPA registry entry is well formed and every citation prefix resolves", () => {
  const meta = SOURCES.WDPA;
  expect(meta).toBeDefined();
  expect(meta.url_root.length).toBeGreaterThan(20);
  expect(meta.methodology.length).toBeGreaterThan(80);
  expect(meta.methodology_en.length).toBeGreaterThan(80);
  expect(meta.methodology_pt.length).toBeGreaterThan(80);
  const pfx = new Set(PREFIXES.map(([p, k]) => (k === "WDPA" ? p : "")));
  for (const p of WDPA_PICKS) expect(pfx.has(`${p.spec.citation_prefix}-`)).toBe(true);
  for (const [p] of PREFIXES) expect(p).toMatch(/^[a-z-]+-$/);
});

test("per-country URL is the specific WDI record, never the url_root", () => {
  for (const iso of ISO3_COUNTRIES) {
    const u = wdpaIndicatorUrl("ER.LND.PTLD.ZS", iso);
    expect(u).not.toBe(SOURCES.WDPA.url_root);
    expect(u).toContain("?locations=");
  }
  expect(wdpaIndicatorUrl("ER.MRN.PTMR.ZS", "CRI")).toBe(
    "https://data.worldbank.org/indicator/ER.MRN.PTMR.ZS?locations=CR",
  );
  expect(wdpaApiUrl("ER.LND.PTLD.ZS")).toContain("ARG;BLZ;");
});

test("recorded fixture parses to real values; landlocked marine rows are dropped", () => {
  const terr = wdpaSeriesFromRows(wdpaRowsFromPayload(fixture["ER.LND.PTLD.ZS"], "ER.LND.PTLD.ZS"));
  expect([...terr.keys()].sort()).toEqual(["ARG", "BOL", "CRI"]);
  expect(terr.get("CRI")!.at(-1)).toEqual({ year: 2025, value: 26.6 });
  expect(terr.get("ARG")!.at(-1)).toEqual({ year: 2025, value: 8.8 });
  const years = terr.get("BOL")!.map((p) => p.year);
  expect(years).toEqual([...years].sort((a, b) => a - b));

  const marine = wdpaSeriesFromRows(wdpaRowsFromPayload(fixture["ER.MRN.PTMR.ZS"], "ER.MRN.PTMR.ZS"));
  expect(marine.has("BOL")).toBe(false);
  expect(marine.get("CRI")!.at(-1)).toEqual({ year: 2025, value: 28.4 });
});

test("parser drops nulls, out-of-LAC/aggregate codes, impossible shares and enforces minPoints", () => {
  const ind = { id: "ER.LND.PTLD.ZS" };
  const rows = [
    { indicator: ind, countryiso3code: "PER", date: "2024", value: 22.0 },
    { indicator: ind, countryiso3code: "PER", date: "2025", value: 22.1 },
    { indicator: ind, countryiso3code: "URY", date: "2025", value: 3.1 }, // 1 point < minPoints
    { indicator: ind, countryiso3code: "HTI", date: "2024", value: null },
    { indicator: ind, countryiso3code: "HTI", date: "2025", value: 8.6 },
    { indicator: ind, countryiso3code: "USA", date: "2025", value: 13 },
    { indicator: ind, countryiso3code: "LCN", date: "2025", value: 25 },
    { indicator: ind, countryiso3code: "GTM", date: "2024", value: 140 },
    { indicator: ind, countryiso3code: "GTM", date: "2025", value: 20.1 },
  ];
  const out = wdpaSeriesFromRows(wdpaRowsFromPayload([{}, rows], "ER.LND.PTLD.ZS"));
  expect([...out.keys()]).toEqual(["PER"]);
  expect(out.get("PER")).toEqual([
    { year: 2024, value: 22.0 },
    { year: 2025, value: 22.1 },
  ]);
});

test("parser guard fails loudly on shape drift", () => {
  expect(() => wdpaRowsFromPayload({ message: "x" }, "ER.LND.PTLD.ZS")).toThrow(WdpaShapeError);
  expect(() => wdpaRowsFromPayload([{}, null], "ER.LND.PTLD.ZS")).toThrow(WdpaShapeError);
  expect(() =>
    wdpaRowsFromPayload([{}, [{ indicator: { id: "OTHER" }, countryiso3code: "ARG", date: "2025", value: 1 }]], "ER.LND.PTLD.ZS"),
  ).toThrow(WdpaShapeError);
});
