import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  EMBER_MIX_TUPLES,
  EMBER_MONTHLY_MIX_CSV,
  EMBER_MONTHLY_MIX_SOURCE,
  EMBER_MONTHLY_MIX_VERSION,
  EmberMixShapeError,
  adapterEmberMonthlyMix,
  parseEmberMonthlyMix,
  splitCsvLine,
} from "./ember-monthly-mix";

// Verbatim rows recorded from the live CSV on 30 Sep 2026. Zero network.
const FIXTURE = fs.readFileSync(path.join(import.meta.dir, "fixtures", "ember-monthly-mix-sample.csv"), "utf8");
const TS = "2026-09-30T18:00:00.000Z";
const NOW = new Date(TS);
const HEADER = FIXTURE.split("\n")[0];

test("fixture parses real recorded CHL values", () => {
  const obs = parseEmberMonthlyMix(FIXTURE, EMBER_MONTHLY_MIX_CSV, TS, NOW);
  const chl = obs.find((o) => o.iso3 === "CHL" && o.period === "2026-04")!;
  expect(chl.renewables_share_pct).toBe(61.96);
  expect(chl.wind_solar_share_pct).toBe(41.79);
  expect(chl.fossil_share_pct).toBe(38.03);
  expect(chl.coal_share_pct).toBe(18.44);
  expect(chl.demand_twh).toBe(6.94);
  expect(chl.co2_intensity_gco2_kwh).toBe(296.83);
  expect(chl.source).toBe(EMBER_MONTHLY_MIX_SOURCE);
  expect(chl.version).toBe(EMBER_MONTHLY_MIX_VERSION);
  expect(chl.source_url).toBe(EMBER_MONTHLY_MIX_CSV);
  expect(chl.observation_ts).toBe("2026-04-01T00:00:00.000Z");
});

test("drops aggregates and non-Futuros geos, never re-emits Total Generation", () => {
  const obs = parseEmberMonthlyMix(FIXTURE, EMBER_MONTHLY_MIX_CSV, TS, NOW);
  expect([...new Set(obs.map((o) => o.iso3))].sort()).toEqual(["CHL", "URY"]);
  expect(obs.length).toBe(4);
  for (const o of obs) expect((o as Record<string, unknown>).total_generation_twh).toBeUndefined();
});

test("missing upstream tuple is omitted, not imputed (URY has no coal row)", () => {
  const obs = parseEmberMonthlyMix(FIXTURE, EMBER_MONTHLY_MIX_CSV, TS, NOW);
  const ury = obs.find((o) => o.iso3 === "URY" && o.period === "2026-04")!;
  expect(ury.renewables_share_pct).toBe(96.84);
  expect("coal_share_pct" in ury).toBe(false);
});

test("stale geo is dropped whole", () => {
  const obs = parseEmberMonthlyMix(FIXTURE, EMBER_MONTHLY_MIX_CSV, TS, new Date("2028-12-01T00:00:00Z"));
  expect(obs.length).toBe(0);
});

test("parser guard: missing column throws", () => {
  const bad = FIXTURE.replace("ISO 3 code", "ISO3");
  expect(() => parseEmberMonthlyMix(bad, EMBER_MONTHLY_MIX_CSV, TS, NOW)).toThrow(EmberMixShapeError);
});

test("parser guard: out-of-band value throws", () => {
  const bad = FIXTURE.replace("Renewables,%,61.96", "Renewables,%,6196");
  expect(() => parseEmberMonthlyMix(bad, EMBER_MONTHLY_MIX_CSV, TS, NOW)).toThrow(EmberMixShapeError);
});

test("parser guard: zero LATAM matches throws", () => {
  const onlyAgg = FIXTURE.split("\n").filter((l, i) => i === 0 || l.startsWith("Germany") || l.startsWith("Latin")).join("\n");
  expect(() => parseEmberMonthlyMix(onlyAgg, EMBER_MONTHLY_MIX_CSV, TS, NOW)).toThrow(EmberMixShapeError);
});

test("blank values are dropped", () => {
  const blanked = FIXTURE.replace("Demand,Demand,TWh,6.94,", "Demand,Demand,TWh,,");
  const obs = parseEmberMonthlyMix(blanked, EMBER_MONTHLY_MIX_CSV, TS, NOW);
  const chl = obs.find((o) => o.iso3 === "CHL" && o.period === "2026-04")!;
  expect("demand_twh" in chl).toBe(false);
  expect(chl.renewables_share_pct).toBe(61.96);
});

test("csv splitter handles quoted commas", () => {
  expect(splitCsvLine('a,"Hydro, Bioenergy and Other Renewables",c')).toEqual(["a", "Hydro, Bioenergy and Other Renewables", "c"]);
  expect(splitCsvLine(HEADER).length).toBe(18);
});

test("adapter shape and tuple set", () => {
  expect(adapterEmberMonthlyMix.source).toBe(EMBER_MONTHLY_MIX_SOURCE);
  expect(EMBER_MIX_TUPLES.map((t) => t.metric)).toEqual([
    "renewables_share_pct", "wind_solar_share_pct", "fossil_share_pct",
    "coal_share_pct", "demand_twh", "co2_intensity_gco2_kwh",
  ]);
  for (const t of EMBER_MIX_TUPLES) {
    expect(t.label_es).not.toContain("—");
    expect(t.label_en).not.toContain("—");
  }
});
