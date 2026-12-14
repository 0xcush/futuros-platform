// Pure-logic tests for the analytical compute engine, run against the REAL
// corpus (no network, no key). Verifies the math AND the provenance threading
// (every result resolves to its input cells' citations). Run with `bun test`.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { runCompute } from "./compute.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);
/* eslint-disable @typescript-eslint/no-explicit-any */
// The corpus's CURRENT homicide series: UNODC via UN SDG, vintage 2024. The
// older `vc_ihr_psrc_p5` cell is still baked but stops at 2023; pinning the
// engine's fixtures (and, through them, the prompt and tool-description
// examples) to a superseded vintage is exactly how a stale id survives a
// freshness sweep, so the canonical id is the one under test.
const SEC = { parameter: "seguridad", indicator: "unsdg_homicide" }; // homicide rate /100k
const FIVE = ["BRA", "MEX", "COL", "CHL", "ARG"];

test("change: Brazil homicide 2020→2023 falls ~10.0%, cited to its inputs", async () => {
  const { result, citations } = await runCompute(data, { op: "change", ...SEC, country: "BRA", from_year: 2020, to_year: 2023 });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.pct_change).toBeLessThan(0);
  expect(r.pct_change).toBeCloseTo(-10.0, 0);
  expect(r.inputs.length).toBe(2);
  expect(citations.length).toBeGreaterThan(0); // provenance resolved
});

test("change: WGI z-score (negative base) reports abs_change, refuses the sign-flipping percent", async () => {
  // pv_est ECU is negative throughout (z-score): 2021 −0.19 → 2024 −0.59 is a
  // DETERIORATION; the ratio formula would have reported a misleading percent.
  // (BRA's 2024 point was revised upward in the 2025 WGI release, so the
  // window no longer deteriorates — pin the fixture to a country that still does.)
  const { result } = await runCompute(data, {
    op: "change", parameter: "gobernanza-democratica", indicator: "pv_est", country: "ECU", from_year: 2021, to_year: 2024,
  });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.abs_change).toBeLessThan(0);
  expect(r.pct_change).toBeNull();
  expect(r.pct_change_note).toBeTruthy();
});

test("cagr: Brazil homicide 2020→2023 ≈ -3.5%/yr", async () => {
  const { result } = await runCompute(data, { op: "cagr", ...SEC, country: "BRA", from_year: 2020, to_year: 2023 });
  expect((result as any).cagr_pct_per_year).toBeCloseTo(-3.5, 0);
});

test("rank: Colombia has the highest homicide rate of the five (2023)", async () => {
  const { result, citations } = await runCompute(data, { op: "rank", ...SEC, countries: FIVE, year: 2023, order: "desc" });
  const r = result as any;
  expect(r.ranked[0].rank).toBe(1);
  expect(r.ranked[0].country).toMatch(/Colombia/i);
  for (let i = 1; i < r.ranked.length; i++) expect(r.ranked[i].value).toBeLessThanOrEqual(r.ranked[i - 1].value);
  expect(citations.length).toBeGreaterThan(0);
});

test("gap_to_frontier: Chile's gap to the safest peer (min better) is positive", async () => {
  const { result } = await runCompute(data, { op: "gap_to_frontier", ...SEC, country: "CHL", countries: FIVE, year: 2023, frontier: "min" });
  const r = result as any;
  expect(r.frontier_country).toMatch(/Argentina/i); // lowest homicide of the five
  expect(r.gap_abs).toBeGreaterThan(0);
});

test("correlation of an indicator with itself = 1.0", async () => {
  const { result } = await runCompute(data, { op: "correlation", ...SEC, indicator_b: "unsdg_homicide", countries: FIVE, year: 2023 });
  const r = result as any;
  expect(r.n).toBeGreaterThanOrEqual(3);
  expect(r.pearson_r).toBeCloseTo(1, 5);
});

test("forecast: linear projection of Brazil homicide to 2030 is a cited projection with a band", async () => {
  const { result, citations } = await runCompute(data, { op: "forecast", ...SEC, country: "BRA", to_year: 2030 });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.projection).toBe(true);
  expect(r.projected_year).toBe(2030);
  expect(Number.isFinite(r.projected_value)).toBe(true);
  expect(r.ci95_low).toBeLessThanOrEqual(r.projected_value);
  expect(r.ci95_high).toBeGreaterThanOrEqual(r.projected_value);
  expect(r.inputs.length).toBe(2); // fit-window endpoints, both cited
  expect(citations.length).toBeGreaterThan(0); // provenance resolved
});

test("forecast: cagr method returns a compound-growth projection", async () => {
  const { result } = await runCompute(data, { op: "forecast", ...SEC, country: "BRA", to_year: 2030, method: "cagr" });
  const r = result as any;
  expect(r.method).toMatch(/PROJECTION/);
  expect(typeof r.cagr_pct_per_year).toBe("number");
  expect(Number.isFinite(r.projected_value)).toBe(true);
});

test("forecast: a past to_year is rejected (use change instead)", async () => {
  const r = (await runCompute(data, { op: "forecast", ...SEC, country: "BRA", to_year: 2000 }) as any).result;
  expect(r.error).toBeTruthy();
});

test("explain_change: ranks same-pillar co-movers of Brazil homicide, cited, by |r|", async () => {
  const { result, citations } = await runCompute(data, { op: "explain_change", ...SEC, country: "BRA", from_year: 2010, to_year: 2020 });
  const r = result as any;
  expect(r.error).toBeUndefined();
  expect(r.subject.indicator).toBeTruthy();
  expect(Array.isArray(r.drivers)).toBe(true);
  expect(r.drivers.length).toBeGreaterThan(0);
  for (let i = 1; i < r.drivers.length; i++) {
    expect(Math.abs(r.drivers[i].r)).toBeLessThanOrEqual(Math.abs(r.drivers[i - 1].r)); // ranked by |r|
  }
  expect(["same", "opposite"]).toContain(r.drivers[0].co_direction);
  expect(citations.length).toBeGreaterThan(0); // subject + drivers cited
});

test("explain_change: rejects an inverted window", async () => {
  const r = (await runCompute(data, { op: "explain_change", ...SEC, country: "BRA", from_year: 2020, to_year: 2010 }) as any).result;
  expect(r.error).toBeTruthy();
});

test("unknown op and bad operands fail gracefully", async () => {
  expect(((await runCompute(data, { op: "bogus", ...SEC })).result as any).error).toBeTruthy();
  expect(((await runCompute(data, { op: "change", ...SEC, country: "BRA", from_year: 2023, to_year: 2020 })).result as any).error).toBeTruthy();
});
