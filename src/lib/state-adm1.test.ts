// Pure-function tests for the subnational (ADM1) provenance contract.
//
// Every assertion here pins something the 2026-08-13 audit found broken at
// state level: a curated anchor that rendered as a cited measurement,
// a coverage verdict that called 5 of 10 modelled ejes "datos reales", and an
// absent cell that rendered as an estimate we had made.
//
// Run with `bun test src/lib/state-adm1.test.ts`.

import { test, expect } from "bun:test";
import {
  MEASURED_COVERAGE,
  effectiveDelta,
  isRealRow,
  rowProvenance,
  slugifyState,
  stateCoverage,
  stateParamScore,
  type AdmCacheRow,
  type StatePillar,
} from "./state-adm1";

function row(over: Partial<AdmCacheRow>): AdmCacheRow {
  return {
    parameter: "seguridad",
    state_slug: "jalisco",
    state_value: 20,
    national_value: 25.6,
    national_unit: "/100k",
    good_direction: "down",
    citation_id: "inegi-homicidio-mex-estados-2024",
    ...over,
  };
}

function pillars(covs: Array<AdmCacheRow["coverage"] | null>): StatePillar[] {
  return covs.map((c, i) => {
    const r = c == null ? null : row({ coverage: c, parameter: `p${i}` });
    return { slug: `p${i}`, name: `P${i}`, score: 50, nationalScore: 50, row: r, real: isRealRow(r) };
  });
}

// ---------------------------------------------------------------------------
// The five tiers
// ---------------------------------------------------------------------------

test("only official / primary / partial count as a measurement", () => {
  expect([...MEASURED_COVERAGE].sort()).toEqual(["official", "partial", "primary"]);
});

test("rowProvenance separates all five outcomes", () => {
  expect(rowProvenance(row({ coverage: "official" }))).toBe("measured");
  expect(rowProvenance(row({ coverage: "primary" }))).toBe("measured");
  expect(rowProvenance(row({ coverage: "partial" }))).toBe("regional");
  expect(rowProvenance(row({ coverage: "anchored" }))).toBe("anchored");
  expect(rowProvenance(row({ coverage: "synthetic" }))).toBe("modeled");
  expect(rowProvenance(null)).toBe("absent");
});

test("a measured tier with no citation degrades to modeled, never to measured", () => {
  expect(rowProvenance(row({ coverage: "official", citation_id: undefined }))).toBe("modeled");
  expect(isRealRow(row({ coverage: "primary", citation_id: undefined }))).toBe(false);
});

// The regression this file exists for: 11 cells shipped as
// `coverage:"partial", confidence:"medium"` while carrying the NATIONAL
// citation and a hand-authored magnitude, so isRealRow() returned true and the
// UI painted a source chip over expert judgement.
test("a curated anchor is never a real row, whatever its confidence", () => {
  expect(isRealRow(row({ coverage: "anchored", confidence: "medium" }))).toBe(false);
  expect(isRealRow(row({ coverage: "anchored", confidence: "high" }))).toBe(false);
  expect(isRealRow(row({ coverage: "synthetic", confidence: "high" }))).toBe(false);
});

test("a shared regional measurement is real, and stays distinguishable", () => {
  const r = row({ coverage: "partial" });
  expect(isRealRow(r)).toBe(true);
  expect(rowProvenance(r)).toBe("regional");
});

// ---------------------------------------------------------------------------
// The coverage verdict
// ---------------------------------------------------------------------------

test("5 measured of 10 is PARTIAL coverage, not real coverage", () => {
  const c = stateCoverage(pillars(["official", "primary", "partial", "partial", "primary", "synthetic", "synthetic", "synthetic", "synthetic", "synthetic"]));
  expect(c.real).toBe(5);
  expect(c.tier).toBe("partial");
});

test("only a fully measured unit earns the measured tier", () => {
  expect(stateCoverage(pillars(new Array(10).fill("primary"))).tier).toBe("measured");
  expect(stateCoverage(pillars(new Array(9).fill("primary").concat(["synthetic"]))).tier).toBe("partial");
});

test("zero observations is the modeled tier", () => {
  expect(stateCoverage(pillars(new Array(10).fill("synthetic"))).tier).toBe("modeled");
  expect(stateCoverage(pillars(new Array(10).fill("anchored"))).tier).toBe("modeled");
});

test("the breakdown accounts for every eje exactly once", () => {
  const c = stateCoverage(pillars(["official", "partial", "anchored", "synthetic", null, "primary", "synthetic", "anchored", null, "partial"]));
  expect(c.measured).toBe(2);
  expect(c.regional).toBe(2);
  expect(c.anchored).toBe(2);
  expect(c.modeled).toBe(2);
  expect(c.absent).toBe(2);
  expect(c.measured + c.regional + c.anchored + c.modeled + c.absent).toBe(c.total);
});

// ---------------------------------------------------------------------------
// The composite may only move on a measured delta
// ---------------------------------------------------------------------------

test("a modelled or curated delta leaves the national score untouched", () => {
  const base = 60;
  expect(stateParamScore(base, row({ coverage: "synthetic", delta_vs_country_pct: -30 }))).toBe(base);
  expect(stateParamScore(base, row({ coverage: "anchored", delta_vs_country_pct: -30 }))).toBe(base);
  expect(stateParamScore(base, null)).toBe(base);
});

test("a measured delta shifts the score, signed by good_direction", () => {
  // homicides: lower is better, so a -20% state value lifts the score.
  expect(stateParamScore(60, row({ coverage: "official", delta_vs_country_pct: -20, good_direction: "down" }))).toBe(72);
  expect(stateParamScore(60, row({ coverage: "official", delta_vs_country_pct: -20, good_direction: "up" }))).toBe(48);
  expect(stateParamScore(60, row({ coverage: "official", delta_vs_country_pct: -20, good_direction: "neutral" }))).toBe(60);
});

// ---------------------------------------------------------------------------
// Negative national anchors (WGI-style z-scores) invert the stored delta
// ---------------------------------------------------------------------------

test("effectiveDelta recomputes against |national| when the anchor is negative", () => {
  expect(effectiveDelta(row({ national_value: -0.5, state_value: -0.4, delta_vs_country_pct: -20 }))).toBe(20);
  expect(effectiveDelta(row({ national_value: 0.5, state_value: 0.4, delta_vs_country_pct: -20 }))).toBe(-20);
  expect(effectiveDelta(row({ delta_vs_country_pct: null }))).toBe(null);
});

// ---------------------------------------------------------------------------
// The slug is the fetch URL: any divergence from the bakers is a 404
// ---------------------------------------------------------------------------

test("slugifyState drops diacritics and apostrophes", () => {
  expect(slugifyState("O'Higgins")).toBe("ohiggins");
  expect(slugifyState("Región de Antofagasta")).toBe("region-de-antofagasta");
  expect(slugifyState("Ciudad de México")).toBe("ciudad-de-mexico");
  expect(slugifyState("Entre Ríos")).toBe("entre-rios");
  expect(slugifyState("Ñuble")).toBe("nuble");
  expect(slugifyState("Bogotá D.C.")).toBe("bogota-d-c");
});
