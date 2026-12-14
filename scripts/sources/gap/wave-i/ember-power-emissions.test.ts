import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ISO3_COUNTRIES, parseCsv } from "../../lib";
import {
  EMBER_PE_KEY, EMBER_PE_PREFIXES, PREFIXES, SOURCES,
} from "./ember-power-emissions.meta";
import { EMBER_COUNTRY_PAGES, EMBER_ENTITY } from "../ember-links";
import { deepLinkFor, inferSourceKey, lookupSourceMeta, type SourceKey } from "../../../../src/lib/source-registry";
import {
  adapterEmberPowerEmissions, assertEmberShape, EMBER_PE_INDICATORS, EMBER_SOURCE_NAME,
  emberCountryUrl, indicatorsFromEmberRows, seriesFromEmberRows,
} from "./ember-power-emissions";

// Verbatim rows from Ember yearly_full_release_long_format.csv (fetched 2026-09-30):
// CO2 intensity + total power emissions for ARG BRA CHL COL MEX PER URY PRY HTI (2023-2025),
// gas % for ARG BRA CHL MEX PER only (below the 8-country floor), MEX gas TWh (same Variable,
// other Unit), USA CO2 intensity (non-LAC) and the "Latin America and Caribbean" Region rows.
const ROWS = parseCsv(readFileSync(path.join(import.meta.dir, "fixtures/ember-power-emissions-sample.csv"), "utf8"));
const NOW = 2026;
const [CI, TOT, GAS] = EMBER_PE_INDICATORS;

const EXISTING_EMBER_PREFIXES = [
  "ember-renewables-pct", "ember-wind-solar-pct", "ember-demand-per-capita", "ember-fossil-pct",
  "ember-coal-pct", "ember-hydro-pct", "ember-re-capacity-gw", "ember-ws-capacity-gw",
];
const SLUGS = [
  "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
  "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
  "cohesion-social-inclusion", "gobernanza-democratica",
];

test("adapter is exported with a stable name", () => {
  expect(adapterEmberPowerEmissions.name).toBe("Ember power-sector emissions");
  expect(typeof adapterEmberPowerEmissions.run).toBe("function");
});

test("reuses the EMBER key: prefix-only module, every prefix resolves to EMBER", () => {
  expect(SOURCES).toEqual({});
  const meta = lookupSourceMeta(EMBER_PE_KEY as SourceKey);
  expect(meta).toBeDefined();
  expect(meta!.license).toBe("cc-by");
  expect(meta!.methodology.length).toBeGreaterThan(80);
  const pfx = new Set(PREFIXES.map(([p]) => p));
  for (const [p, k] of PREFIXES) {
    expect(p).toBe(p.toLowerCase());
    expect(p.endsWith("-")).toBe(true);
    expect(k).toBe("EMBER");
  }
  for (const ind of EMBER_PE_INDICATORS) {
    const s = ind.spec;
    expect(pfx.has(`${s.citation_prefix}-`)).toBe(true);
    expect(s.source_key).toBe("EMBER");
    expect(s.source_name).toBe(EMBER_SOURCE_NAME);
    expect(inferSourceKey(`${s.citation_prefix}-bra-2025`)).toBe("EMBER");
    for (const sl of s.pillars) expect(SLUGS).toContain(sl);
    expect(s.label_es.includes("—")).toBe(false);
    expect(s.label_en.includes("—")).toBe(false);
    // pruning hazard: no prefix is a leading segment of another Ember prefix (either way)
    for (const other of EXISTING_EMBER_PREFIXES) {
      expect(`${other}-`.startsWith(`${s.citation_prefix}-`)).toBe(false);
      expect(`${s.citation_prefix}-`.startsWith(`${other}-`)).toBe(false);
    }
  }
  expect(new Set(Object.values(EMBER_PE_PREFIXES)).size).toBe(3);
});

test("per-country URL is specific, never a known-404 slug, and matches the registry deep link", () => {
  const root = lookupSourceMeta("EMBER" as SourceKey)!.url_root;
  const pages = new Set(Object.keys(EMBER_COUNTRY_PAGES));
  for (const iso of ISO3_COUNTRIES) {
    for (const prefix of Object.values(EMBER_PE_PREFIXES)) {
      const u = emberCountryUrl(iso, prefix);
      expect(u).not.toBe(root);
      if (pages.has(iso)) {
        expect(u.startsWith("https://ember-energy.org/countries-and-regions/")).toBe(true);
      } else {
        // Country-page slugs outside EMBER_COUNTRY_PAGES redirect to /page-not-found/.
        expect(u).not.toContain("/countries-and-regions/");
        expect(u.startsWith("https://ember-energy.org/data/electricity-data-explorer/?data=")).toBe(true);
        expect(u).toContain(`entity=${encodeURIComponent(EMBER_ENTITY[iso])}`);
      }
      expect(deepLinkFor(`${prefix}-${iso.toLowerCase()}-2025`)).toBe(u);
    }
  }
  expect(emberCountryUrl("COL", EMBER_PE_PREFIXES.co2Intensity)).toBe(
    "https://ember-energy.org/data/electricity-data-explorer/?data=emissions&entity=Colombia",
  );
  expect(emberCountryUrl("DOM", EMBER_PE_PREFIXES.gasPct)).toBe(
    "https://ember-energy.org/data/electricity-data-explorer/?data=generation&entity=Dominican%20Republic%20(the)",
  );
  expect(emberCountryUrl("CHL")).toBe("https://ember-energy.org/countries-and-regions/chile/");
  expect(() => emberCountryUrl("USA")).toThrow();
});

test("pre-existing Ember prefixes also stop hitting dead country pages", () => {
  for (const prefix of ["ember-renewables-pct", "ember-fossil-pct", "ember-re-capacity-gw", "ember-demand-per-capita"]) {
    const u = deepLinkFor(`${prefix}-per-2024`);
    expect(u).not.toContain("/countries-and-regions/");
    expect(u).toContain("entity=Peru");
  }
  expect(deepLinkFor("ember-re-capacity-gw-per-2024")).toContain("data=capacity");
  expect(deepLinkFor("ember-demand-per-capita-per-2024")).toContain("data=demand");
});

test("parser keeps real values, drops non-LAC, aggregates and other units", () => {
  const ci = seriesFromEmberRows(ROWS, CI.tuple, { now: NOW });
  expect(ci.size).toBe(9);
  expect(ci.has("USA")).toBe(false);
  expect([...ci.keys()].every((k) => k.length === 3)).toBe(true);
  expect(ci.get("MEX")).toEqual([
    { year: 2023, value: 489.05 }, { year: 2024, value: 483.14 }, { year: 2025, value: 474.02 },
  ]);
  expect(ci.get("HTI")!.at(-1)).toEqual({ year: 2024, value: 534.88 });
  const tot = seriesFromEmberRows(ROWS, TOT.tuple, { now: NOW });
  expect(tot.get("BRA")!.at(-1)).toEqual({ year: 2025, value: 82.52 });
  const gas = seriesFromEmberRows(ROWS, GAS.tuple, { now: NOW });
  expect(gas.get("MEX")!.at(-1)).toEqual({ year: 2025, value: 61.61 }); // %, not TWh
  expect(gas.get("MEX")!.every((p) => p.value <= 100)).toBe(true);
});

test("blanks and NA are dropped, never imputed; minPoints and vintage floor enforced", () => {
  const base = ROWS.find((r) => r["ISO 3 code"] === "ARG" && r.Variable === "CO2 intensity" && r.Year === "2025")!;
  const rows = [
    { ...base, Year: "2023", Value: "" },
    { ...base, Year: "2024", Value: "NA" },
    { ...base, Year: "2025", Value: "342.91" },
    { ...base, "ISO 3 code": "CHL", Year: "2020", Value: "300" },
    { ...base, "ISO 3 code": "CHL", Year: "2021", Value: "290" },
  ];
  const s = seriesFromEmberRows(rows, CI.tuple, { now: NOW });
  expect(s.has("ARG")).toBe(false); // one real point < minPoints 2
  expect(s.has("CHL")).toBe(false); // newest 2021 < 2026 - 2
  const s1 = seriesFromEmberRows(rows, CI.tuple, { now: NOW, minPoints: 1 });
  expect(s1.get("ARG")).toEqual([{ year: 2025, value: 342.91 }]);
});

test("8-country floor: gas share (5 geos in fixture) is skipped, the other two ship", () => {
  const out = indicatorsFromEmberRows(ROWS, { now: NOW });
  expect(out.map((d) => d.spec.id).sort()).toEqual(
    ["ember_power_co2_intensity_gco2_kwh", "ember_power_co2_mt"],
  );
  for (const d of out) {
    expect(d.byCountry.size).toBeGreaterThanOrEqual(8);
    expect(d.spec.source_url("BRA")).toBe("https://ember-energy.org/countries-and-regions/brazil/");
  }
});

test("parser guard fails loudly on layout drift", () => {
  expect(() => assertEmberShape([])).toThrow(/zero rows/);
  const renamed = ROWS.map(({ Value, ...rest }) => ({ ...rest, Val: Value }));
  expect(() => assertEmberShape(renamed)).toThrow(/missing column/);
  const noTuples = ROWS.map((r) => ({ ...r, Category: "Something else" }));
  expect(() => assertEmberShape(noTuples)).toThrow(/tuples/);
  expect(() => indicatorsFromEmberRows(noTuples)).toThrow();
});
