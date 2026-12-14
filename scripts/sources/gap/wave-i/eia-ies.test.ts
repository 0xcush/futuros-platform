import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES } from "../../lib";
import {
  EIA_IES_KEY, EIA_IES_LANDING, PREFIXES, SOURCES, eiaIesUrlForId,
} from "./eia-ies.meta";
import {
  adapterEiaIes, assertIntlShape, buildEiaIesIndicators, EIA_IES_SPECS, freshOnly,
  lossesShare, parseIntlLines, WANTED, type IntlTable,
} from "./eia-ies";

// Verbatim INTL.txt lines (bulk INTL.zip, last_updated 2026-09-21, fetched 2026-09-30)
// for BRA, COL, HTI, PRY: 47-33, 47-34, 44-1, 44-2, 2-9, 2-12, 2-3, 2-4.
const FIXTURE = readFileSync(path.join(import.meta.dir, "fixtures/eia-intl-sample.ndjson"), "utf8").split("\n");
const NOW = 2026;

test("adapter is exported with a stable name", () => {
  expect(adapterEiaIes.name).toBe("EIA International Energy Statistics (use, intensity, grid losses)");
  expect(typeof adapterEiaIes.run).toBe("function");
});

test("EIA_IES registry entry is complete and every citation prefix is registered", () => {
  const m = SOURCES[EIA_IES_KEY];
  expect(m).toBeDefined();
  expect(m.url_root).toBe(EIA_IES_LANDING);
  expect(m.url_root.length).toBeGreaterThan(40);
  for (const s of [m.methodology, m.methodology_en!, m.methodology_pt!]) expect(s.length).toBeGreaterThan(80);
  expect(m.license).toBe("open");
  expect(typeof m.url_template).toBe("function");
  const pfx = new Set(PREFIXES.map(([p]) => p));
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe(EIA_IES_KEY);
  }
  for (const spec of Object.values(EIA_IES_SPECS)) {
    expect(pfx.has(`${spec.citation_prefix}-`)).toBe(true);
    expect(spec.source_key).toBe(EIA_IES_KEY);
    // prefixes must not be a leading segment of the existing EIA adapter's ids
    expect("eia-electricity-generation".startsWith(spec.citation_prefix)).toBe(false);
    expect("eia-renewable-share".startsWith(spec.citation_prefix)).toBe(false);
    for (const s of spec.pillars) {
      expect([
        "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
        "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
        "cohesion-social-inclusion", "gobernanza-democratica",
      ]).toContain(s);
    }
  }
  expect(new Set(Object.values(EIA_IES_SPECS).map((s) => s.id)).size).toBe(3);
});

test("no em-dash in user-facing strings", () => {
  const m = SOURCES[EIA_IES_KEY];
  for (const s of [m.full, m.methodology, m.methodology_en!, m.methodology_pt!, m.cadence]) {
    expect(s.includes("—")).toBe(false);
  }
  for (const spec of Object.values(EIA_IES_SPECS)) {
    for (const s of [spec.label_es, spec.label_en, spec.unit, spec.source_name]) expect(s.includes("—")).toBe(false);
  }
});

test("source_url and url_template deep-link the exact series, never url_root", () => {
  for (const iso of ISO3_COUNTRIES) {
    for (const spec of Object.values(EIA_IES_SPECS)) {
      const u = spec.source_url(iso);
      expect(u).not.toBe(EIA_IES_LANDING);
      expect(u).toContain(`countryRegionId%3A${iso}`);
      const id = `${spec.citation_prefix}-${iso.toLowerCase()}-2024`;
      expect(eiaIesUrlForId(id)).toBe(u);
    }
  }
  expect(EIA_IES_SPECS.perCapita.source_url("BRA")).toContain("productId%3A47");
  expect(EIA_IES_SPECS.perCapita.source_url("BRA")).toContain("activityId%3A33");
  expect(EIA_IES_SPECS.intensity.source_url("BRA")).toContain("unitId%3ATBTUUSDPP");
  expect(EIA_IES_SPECS.losses.source_url("BRA")).toContain("activityId%3A9%3BproductId%3A2");
  expect(eiaIesUrlForId("eia-ies-epc-latam-2024")).toBe(EIA_IES_LANDING);
  expect(eiaIesUrlForId("something-else-bra-2024")).toBe(EIA_IES_LANDING);
});

test("parser keeps only wanted annual LAC series with numeric values from 2000", () => {
  const p = parseIntlLines(FIXTURE);
  expect(p.intlLines).toBe(32);
  // 44-1 / 44-2 are not WANTED (self-sufficiency rejected) -> 6 series x 4 geos
  expect(p.matched).toBe(24);
  expect(p.table.has("44-1-QBTU")).toBe(false);
  const bra = p.table.get(WANTED.perCapita)!.get("BRA")!;
  expect(bra.get(2024)).toBeCloseTo(50.40854589365788, 10);
  expect([...bra.keys()].every((y) => y >= 2000)).toBe(true);
  for (const byIso of p.table.values()) for (const years of byIso.values()) {
    for (const v of years.values()) expect(Number.isFinite(v)).toBe(true);
  }
});

test("parser drops NA/-- values, non-LAC geos, monthly series and junk lines", () => {
  const lines = [
    "not json at all",
    '{"category_id":"123","name":"a category line"}',
    '{"series_id":"INTL.47-33-USA-MBTUPP.A","data":[["2024",280],["2023",279]]}',
    '{"series_id":"INTL.47-33-BRA-MBTUPP.M","data":[["202401",4]]}',
    '{"series_id":"INTL.47-33-MEX-MBTUPP.A","data":[["2025","NA"],["2024",60.5],["2023","--"],["2022",59],["1999",40]]}',
  ];
  const p = parseIntlLines(lines);
  expect(p.matched).toBe(1);
  const mex = p.table.get(WANTED.perCapita)!.get("MEX")!;
  expect([...mex.entries()].sort()).toEqual([[2022, 59], [2024, 60.5]]);
  expect(p.table.get(WANTED.perCapita)!.has("USA")).toBe(false);
});

test("parser guard fails loudly on a changed layout", () => {
  expect(() => assertIntlShape(parseIntlLines(['{"foo":"bar"}']))).toThrow(/parser guard/);
  expect(() => assertIntlShape(parseIntlLines(['{"series_id":"INTL.57-1-BRA-TBPD.A","data":[["2024",3000]]}'])))
    .toThrow(/no anchor series/);
  expect(() => assertIntlShape(parseIntlLines(FIXTURE))).not.toThrow();
});

test("losses share = loss / (gen + imports - exports), matching the published components", () => {
  const p = parseIntlLines(FIXTURE);
  const loss = lossesShare(p.table, NOW);
  const bra = loss.get("BRA")!;
  const last = bra[bra.length - 1];
  expect(last.year).toBe(2024);
  // 112.491692 / (737.07547 + 14.09819 - 2.51) * 100
  expect(last.value).toBeCloseTo(15.03, 2);
  const pry = loss.get("PRY")!;
  expect(pry[pry.length - 1].value).toBeGreaterThan(30);
});

test("a year missing any component or with a non-positive denominator is dropped", () => {
  const t: IntlTable = new Map([
    [WANTED.losses, new Map([["BOL", new Map([[2022, 1], [2023, 1], [2024, 1]])]])],
    [WANTED.generation, new Map([["BOL", new Map([[2022, 10], [2023, 0], [2024, 10]])]])],
    [WANTED.imports, new Map([["BOL", new Map([[2022, 0], [2023, 0], [2024, 0]])]])],
    [WANTED.exports, new Map([["BOL", new Map([[2022, 0], [2024, 0]])]])],
  ]);
  // 2023: den 0 -> dropped; only 2022 & 2024 remain
  expect(lossesShare(t, NOW).get("BOL")).toEqual([{ year: 2022, value: 10 }, { year: 2024, value: 10 }]);
});

test("vintage floor drops stale countries; no back-fill", () => {
  expect(freshOnly([{ year: 2022, value: 1 }, { year: 2023, value: 2 }], NOW)).toEqual([]);
  expect(freshOnly([{ year: 2023, value: 1 }, { year: 2024, value: 2 }], NOW)).toHaveLength(2);
});

test("8-country floor: the 4-geo fixture yields no indicators; 8 synthetic geos do", () => {
  const p = parseIntlLines(FIXTURE);
  expect(buildEiaIesIndicators(p.table, NOW)).toEqual([]);
  const geos = ["ARG", "BOL", "BRA", "CHL", "COL", "CRI", "MEX", "PER"];
  const pc = new Map(geos.map((g) => [g, new Map([[2023, 10], [2024, 11]])]));
  const t: IntlTable = new Map([[WANTED.perCapita, pc]]);
  const out = buildEiaIesIndicators(t, NOW);
  expect(out.map((d) => d.spec.id)).toEqual(["eia_ies_energy_use_per_capita"]);
  expect(out[0].byCountry.size).toBe(8);
});
