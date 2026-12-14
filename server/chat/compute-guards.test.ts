// Guard-rail tests for the compute engine, run against a SYNTHETIC in-memory
// corpus so the hazardous shapes (negative-base indicators, mixed vintages,
// unresolvable peer-set entries) are pinned deterministically regardless of
// what the real corpus happens to contain. The math/provenance happy paths are
// covered against the real corpus in compute.test.ts. Run with `bun test`.

import { test, expect } from "bun:test";
import type { DataSource } from "./data.js";
import { runCompute } from "./compute.js";

/* eslint-disable @typescript-eslint/no-explicit-any */

const cell = (geo: string, indicators: unknown[]) => ({
  status: "ready",
  payload: { geography_label: geo, indicators },
});
// pv_est mirrors a WGI z-score: negative values, where the ratio formula would
// report a deterioration (-0.1 → -0.52) as a large positive percent change.
const pv = (value: number, vintage: number, cite: string, series: Array<{ year: number; value: number }>) => ({
  id: "pv_est", label: "Estabilidad política (WGI)", unit: "índice", value, vintage_year: vintage, citation_id: cite, series,
});
const pos = (value: number, cite: string, series: Array<{ year: number; value: number }>) => ({
  id: "pos_ind", label: "Indicador positivo", unit: "%", value, vintage_year: 2024, citation_id: cite, series,
});

const FILES: Record<string, unknown> = {
  "geographies.json": [
    { iso_code: "BRA", name_es: "Brasil", level: "country" },
    { iso_code: "CHL", name_es: "Chile", level: "country" },
    { iso_code: "URY", name_es: "Uruguay", level: "country" },
    { iso_code: "ARG", name_es: "Argentina", level: "country" },
    { iso_code: "PER", name_es: "Perú", level: "country" },
  ],
  "parameters.json": [{ slug: "gobernanza-democratica", name_es: "Gobernanza Democrática" }],
  "citations.json": [
    { id: "c-bra", source: "WGI", title: "WGI Brasil", url: "" },
    { id: "c-chl", source: "WGI", title: "WGI Chile", url: "" },
    { id: "c-ury", source: "WGI", title: "WGI Uruguay", url: "" },
    { id: "c-arg", source: "WGI", title: "WGI Argentina", url: "" },
    { id: "c-per", source: "WGI", title: "WGI Perú", url: "" },
  ],
  "parameter-cache/gobernanza-democratica__BRA.json": cell("Brasil", [
    pv(-0.52, 2024, "c-bra", [{ year: 2015, value: -0.1 }, { year: 2020, value: -0.3 }, { year: 2024, value: -0.52 }]),
    pos(50, "c-bra", [{ year: 2015, value: 40 }, { year: 2020, value: 45 }, { year: 2024, value: 50 }]),
  ]),
  "parameter-cache/gobernanza-democratica__CHL.json": cell("Chile", [
    pv(0.4, 2022, "c-chl", [{ year: 2015, value: 0.5 }, { year: 2020, value: 0.45 }, { year: 2022, value: 0.4 }]),
    pos(60, "c-chl", [{ year: 2015, value: 50 }, { year: 2020, value: 55 }, { year: 2022, value: 60 }]),
  ]),
  "parameter-cache/gobernanza-democratica__URY.json": cell("Uruguay", [
    pv(0.8, 2024, "c-ury", [{ year: 2015, value: 0.7 }, { year: 2020, value: 0.75 }, { year: 2024, value: 0.8 }]),
    pos(70, "c-ury", [{ year: 2015, value: 60 }, { year: 2020, value: 65 }, { year: 2024, value: 70 }]),
  ]),
  "parameter-cache/gobernanza-democratica__ARG.json": cell("Argentina", [
    pv(-0.1, 2024, "c-arg", [{ year: 2015, value: 0 }, { year: 2020, value: -0.05 }, { year: 2024, value: -0.1 }]),
    pos(55, "c-arg", [{ year: 2015, value: 45 }, { year: 2020, value: 50 }, { year: 2024, value: 55 }]),
  ]),
  // Both series end BEFORE 2024, at different years: pins that the pair-wise
  // drop report credits the BINDING (earlier-ending) side, pos_ind at 2019.
  "parameter-cache/gobernanza-democratica__PER.json": cell("Perú", [
    pv(0.1, 2021, "c-per", [{ year: 2015, value: 0.2 }, { year: 2021, value: 0.1 }]),
    pos(48, "c-per", [{ year: 2015, value: 42 }, { year: 2019, value: 48 }]),
  ]),
};
const data: DataSource = { async readJson<T>(p: string) { return (FILES[p] ?? null) as T | null; } };

const GOV = { parameter: "gobernanza-democratica", indicator: "pv_est" };

test("change: negative-base indicator yields pct_change null + note, correct abs_change", async () => {
  const { result } = await runCompute(data, { op: "change", ...GOV, country: "BRA", from_year: 2015, to_year: 2024 });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.abs_change).toBeCloseTo(-0.42, 5); // a deterioration
  expect(r.pct_change).toBeNull(); // NOT +420%
  expect(r.pct_change_note).toMatch(/not meaningful/);
});

test("change: positive-base indicator keeps its percent change", async () => {
  const { result } = await runCompute(data, {
    op: "change", parameter: "gobernanza-democratica", indicator: "pos_ind", country: "BRA", from_year: 2015, to_year: 2024,
  });
  const r = result as any;
  expect(r.pct_change).toBeCloseTo(25, 5); // 40 → 50
  expect(r.pct_change_note).toBeUndefined();
});

test("rank: catalog-normalizes countries[] entries ('Brasil' → BRA)", async () => {
  const { result } = await runCompute(data, { op: "rank", ...GOV, countries: ["Brasil", "CHL", "URY"], year: 2020 });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.ranked.length).toBe(3);
  expect(r.ranked.map((x: any) => x.country)).toContain("Brasil");
  expect(r.ignored_countries).toBeUndefined();
  expect(r.countries_without_data).toBeUndefined(); // fully-covered results carry no note
});

test("rank: unresolvable countries[] entries are reported, never silently dropped", async () => {
  const { result } = await runCompute(data, { op: "rank", ...GOV, countries: ["Wakanda", "CHL", "URY"], year: 2020 });
  const r = result as any;
  expect(r.ranked.length).toBe(2);
  expect(r.ignored_countries).toEqual(["Wakanda"]);
  expect(r.ignored_note).toMatch(/does NOT cover/);
});

test("rank at a fixed year names countries whose series ends earlier, never silently drops them", async () => {
  const { result } = await runCompute(data, { op: "rank", ...GOV, countries: ["BRA", "CHL", "URY"], year: 2024 });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.ranked.length).toBe(2); // Chile's pv_est series ends 2022
  expect(r.countries_without_data).toEqual([
    { country: "Chile", reason: "no 2024 data point", last_available_year: 2022 },
  ]);
  expect(r.missing_data_note).toMatch(/EXCLUDED/);
  expect(r.missing_data_note).toMatch(/not proof/i);
  expect(r.ignored_countries).toBeUndefined(); // resolution succeeded; this is a data gap
});

test("gap_to_frontier names peers dropped for lack of a data point", async () => {
  const { result } = await runCompute(data, {
    op: "gap_to_frontier", ...GOV, country: "URY", countries: ["BRA", "CHL", "URY"], frontier: "min", year: 2024,
  });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.frontier_country).toBe("Brasil"); // lowest pv_est among the covered peers
  expect(r.countries_without_data[0].country).toBe("Chile");
  expect(r.countries_without_data[0].last_available_year).toBe(2022);
});

test("correlation names countries without a paired point at the year", async () => {
  const { result } = await runCompute(data, {
    op: "correlation", ...GOV, indicator_b: "pos_ind", countries: ["BRA", "CHL", "URY", "ARG"], year: 2024,
  });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.n).toBe(3); // ARG keeps the pair count ≥3 after Chile drops
  expect(r.countries_without_data.length).toBe(1);
  expect(r.countries_without_data[0].country).toBe("Chile");
});

test("correlation drop report credits the BINDING side when both series end early", async () => {
  // PER: pv_est ends 2021, pos_ind ends 2019. Advising a 2021 re-run would
  // still fail (no pos_ind point); the binding horizon is 2019.
  const { result } = await runCompute(data, {
    op: "correlation", ...GOV, indicator_b: "pos_ind", countries: ["BRA", "URY", "ARG", "PER"], year: 2024,
  });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.n).toBe(3);
  expect(r.countries_without_data).toEqual([
    { country: "Perú", reason: "no 2024 data point", last_available_year: 2019 },
  ]);
});

test("rank without a year flags the vintage mix (2022 vs 2024 headline values)", async () => {
  const { result } = await runCompute(data, { op: "rank", ...GOV, countries: ["BRA", "CHL", "URY"] });
  const r = result as any;
  expect(r.mixed_vintages).toBe(true);
  expect(r.vintage_note).toMatch(/2022-2024/);
});

test("rank at an explicit shared year carries no vintage flag", async () => {
  const { result } = await runCompute(data, { op: "rank", ...GOV, countries: ["BRA", "CHL", "URY"], year: 2020 });
  expect((result as any).mixed_vintages).toBeUndefined();
});

test("gap_to_frontier: negative frontier yields gap_pct null + note, gap_abs intact", async () => {
  const { result } = await runCompute(data, {
    op: "gap_to_frontier", ...GOV, country: "CHL", countries: ["BRA", "CHL", "URY"], frontier: "min", year: 2020,
  });
  const r = result as any;
  expect(r.frontier_country).toBe("Brasil"); // lowest pv_est
  expect(r.gap_abs).toBeCloseTo(0.75, 5); // 0.45 − (−0.3)
  expect(r.gap_pct).toBeNull(); // ratio to a negative base would invert
  expect(r.gap_pct_note).toMatch(/not meaningful/);
});

test("gap_to_frontier: positive frontier keeps gap_pct", async () => {
  const { result } = await runCompute(data, {
    op: "gap_to_frontier", ...GOV, country: "CHL", countries: ["BRA", "CHL", "URY"], frontier: "max", year: 2020,
  });
  const r = result as any;
  expect(r.frontier_country).toBe("Uruguay");
  expect(r.gap_pct).toBeCloseTo(-40, 1); // (0.45/0.75 − 1)×100
});

test("correlation without a year discloses per-country latest vintages in its method", async () => {
  const { result } = await runCompute(data, {
    op: "correlation", ...GOV, indicator_b: "pos_ind", countries: ["BRA", "CHL", "URY"],
  });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.method).toMatch(/latest vintage/);
});

test("explain_change: negative-base subject gets change_pct null + note + abs_change", async () => {
  const { result } = await runCompute(data, { op: "explain_change", ...GOV, country: "BRA", from_year: 2015, to_year: 2024 });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.subject.change_pct).toBeNull();
  expect(r.subject.change_pct_note).toMatch(/not meaningful/);
  expect(r.subject.abs_change).toBeCloseTo(-0.42, 5);
  const driver = r.drivers.find((d: any) => d.indicator === "pos_ind");
  expect(driver.change_pct).toBeCloseTo(25, 5); // positive-base driver unaffected
});
