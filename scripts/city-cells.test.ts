import { expect, test } from "bun:test";
import { citationYear, cityId, maxIndicatorYear, slugifyCity } from "./city-lib";
import type { CityCell, CityIndicator } from "./city-lib";
import { validateCityCell } from "./check-city-cells";
import { CITY_UNITS, findCityUnit } from "../src/data/city-units";

// Offline only — no network, no filesystem beyond module imports (bun test
// gates prebuild, which gates every build and scheduled refresh).

test("slugifyCity matches the drawer slugify on the first cohort", () => {
  expect(slugifyCity("São Paulo")).toBe("sao-paulo");
  expect(slugifyCity("Ciudad Autónoma de Buenos Aires")).toBe("ciudad-autonoma-de-buenos-aires");
  expect(slugifyCity("Bogotá D.C.")).toBe("bogota-d-c");
  expect(slugifyCity("Ciudad de México")).toBe("ciudad-de-mexico");
  expect(slugifyCity("Santiago")).toBe("santiago");
});

test("registry slugs are exactly slugifyCity(name) — lockstep with consumers", () => {
  for (const u of CITY_UNITS) expect(u.slug).toBe(slugifyCity(u.name));
});

test("citation ids must end in -<year>", () => {
  expect(citationYear("ibge-censo-pop-bra-sao-paulo-municipio-2022")).toBe(2022);
  expect(citationYear("dane-pobreza-bogota")).toBeNull();
});

const unit = findCityUnit("BRA", "sao-paulo")!;

function fixtureIndicator(over: Partial<CityIndicator> = {}): CityIndicator {
  return {
    label_es: "Población residente (Censo 2022)",
    value: 11451999,
    unit_es: "personas",
    year: 2022,
    citation_id: "ibge-censo-pop-bra-sao-paulo-municipio-2022",
    source_url: "https://apisidra.ibge.gov.br/values/t/4714/n6/3550308/v/93/p/2022",
    coverage: "official",
    ...over,
  };
}

function fixtureCell(over: Partial<CityCell> = {}): CityCell {
  const indicators = over.indicators ?? { population: fixtureIndicator() };
  return {
    iso3: "BRA",
    city_slug: "sao-paulo",
    city_name: unit.name,
    city_id: cityId("BRA", "sao-paulo"),
    grain_es: unit.grain_es,
    nso_code: unit.nso_code,
    adm1_code: unit.adm1_code,
    source: "IBGE",
    coverage: "official",
    generated_at: "2026-09-01T00:00:00.000Z",
    vintage_year: maxIndicatorYear(indicators),
    indicators,
    note_es: "fixture",
    ...over,
  };
}

const CITED = new Map<string, string | undefined>([
  [
    "ibge-censo-pop-bra-sao-paulo-municipio-2022",
    "https://apisidra.ibge.gov.br/values/t/4714/n6/3550308/v/93/p/2022",
  ],
]);

test("a well-formed cell has zero violations", () => {
  expect(validateCityCell("BRA__sao-paulo.json", fixtureCell(), CITED)).toEqual([]);
});

test("orphan slug is rejected (Y1)", () => {
  const v = validateCityCell("BRA__rio-de-janeiro.json", fixtureCell(), CITED);
  expect(v.some((x) => x.rule === "Y1")).toBe(true);
});

test("modelled coverage tiers are structurally rejected (Y4)", () => {
  const cell = fixtureCell({
    indicators: { population: fixtureIndicator({ coverage: "synthetic" as never }) },
  });
  expect(validateCityCell("BRA__sao-paulo.json", cell, CITED).some((x) => x.rule === "Y4")).toBe(true);
});

test("citation_id year must match the indicator year (Y5)", () => {
  const cell = fixtureCell({
    indicators: { population: fixtureIndicator({ year: 2023 }) },
    vintage_year: 2023,
  });
  expect(validateCityCell("BRA__sao-paulo.json", cell, CITED).some((x) => x.rule === "Y5")).toBe(true);
});

test("unregistered citation id is rejected (Y5)", () => {
  const v = validateCityCell("BRA__sao-paulo.json", fixtureCell(), new Map<string, string>());
  expect(v.some((x) => x.rule === "Y5" && x.detail.includes("no row"))).toBe(true);
});

test("source_url must equal its citation row's url (Y5)", () => {
  const cell = fixtureCell({
    indicators: {
      population: fixtureIndicator({
        source_url: "https://apisidra.ibge.gov.br/values/t/4714/n6/3550308/v/93/p/2010",
      }),
    },
  });
  const v = validateCityCell("BRA__sao-paulo.json", cell, CITED);
  expect(v.some((x) => x.rule === "Y5" && x.detail.includes("citation row"))).toBe(true);
});

test("landing-page source_url is rejected (Y5)", () => {
  const cell = fixtureCell({
    indicators: { population: fixtureIndicator({ source_url: "https://www.ibge.gov.br" }) },
  });
  expect(validateCityCell("BRA__sao-paulo.json", cell, CITED).some((x) => x.rule === "Y5")).toBe(true);
});

test("vintage_year must equal the max indicator year (Y6)", () => {
  const cell = fixtureCell({ vintage_year: 2020 });
  expect(validateCityCell("BRA__sao-paulo.json", cell, CITED).some((x) => x.rule === "Y6")).toBe(true);
});

// ---- The real cohort, validated in memory before any file is written ----

import { CITY_SPECS, buildCityCell, collectCitations } from "./ingest-city-cohort";

test("every cohort spec resolves to a registered unit and passes the gate", () => {
  const citationUrls = new Map<string, string | undefined>(
    collectCitations(CITY_SPECS).map((c) => [c.id, c.url]),
  );
  for (const spec of CITY_SPECS) {
    const u = findCityUnit(spec.iso3, spec.slug);
    expect(u).toBeDefined();
    const cell = buildCityCell(spec, u!);
    const violations = validateCityCell(`${spec.iso3}__${spec.slug}.json`, cell, citationUrls);
    expect(violations).toEqual([]);
  }
});

test("cohort covers exactly the registered units (Y2 closure)", () => {
  const specKeys = CITY_SPECS.map((s) => `${s.iso3}/${s.slug}`).sort();
  const unitKeys = CITY_UNITS.map((u) => `${u.iso3}/${u.slug}`).sort();
  expect(specKeys).toEqual(unitKeys);
});

test("derived quotients reproduce the verified values", () => {
  const byId = Object.fromEntries(
    CITY_SPECS.flatMap((s) => {
      const cell = buildCityCell(s, findCityUnit(s.iso3, s.slug)!);
      return Object.entries(cell.indicators).map(([k, v]) => [`${s.slug}:${k}`, v.value]);
    }),
  );
  expect(byId["sao-paulo:pib_per_capita"]).toBe(93156.23);   // 1 066 825 105 mil R$ × 1000 ÷ 11 451 999
  expect(byId["ciudad-de-mexico:desocupacion_censal"]).toBe(2.24); // 114 488 ÷ 5 099 957
  expect(byId["ciudad-de-mexico:analfabetismo"]).toBe(1.42);       // 107 444 ÷ 7 547 545
  expect(byId["ciudad-de-mexico:sin_afiliacion_salud"]).toBe(27.17); // 2 502 789 ÷ 9 209 944
});

test("citation ids are unique across the cohort", () => {
  const ids = collectCitations(CITY_SPECS).map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
});
