// Pure-function tests for the platform-wide two-year freshness rule. Both the vintage badges (P6) and the freshness gate (P10) read these
// helpers, so the boundary must be pinned once, here.
// Run with `bun test src/lib/vintage.test.ts`.

import { test, expect } from "bun:test";
import { STALE_AFTER_YEARS, isStale, vintageOf, vintageStatus, yearsBehind } from "./vintage";

const NOW = new Date("2026-08-13T00:00:00Z");

// ---------------------------------------------------------------------------
// The rule: at most 2 years behind
// ---------------------------------------------------------------------------

test("the threshold is two years", () => {
  expect(STALE_AFTER_YEARS).toBe(2);
});

test("boundary: 2024 is current in 2026, 2023 is stale", () => {
  expect(isStale(2026, NOW)).toBe(false);
  expect(isStale(2025, NOW)).toBe(false);
  expect(isStale(2024, NOW)).toBe(false); // exactly at the limit
  expect(isStale(2023, NOW)).toBe(true);
  expect(isStale(2014, NOW)).toBe(true); // Ecuador's R&D figure
});

test("an unknown vintage is not a staleness claim", () => {
  expect(isStale(null, NOW)).toBe(false);
  expect(isStale(undefined, NOW)).toBe(false);
  expect(vintageStatus(null, NOW)).toBe("unknown");
  expect(vintageStatus(2023, NOW)).toBe("stale");
  expect(vintageStatus(2025, NOW)).toBe("current");
});

test("yearsBehind never goes negative", () => {
  expect(yearsBehind(2020, NOW)).toBe(6);
  expect(yearsBehind(2027, NOW)).toBe(0);
  expect(yearsBehind(null, NOW)).toBeNull();
});

// ---------------------------------------------------------------------------
// Resolving the year off the shapes the data actually has
// ---------------------------------------------------------------------------

test("explicit vintage_year wins over everything", () => {
  expect(
    vintageOf({ vintage_year: 2024, year: 2019, series: [{ year: 2018 }], citation_id: "wb-x-2011" }, NOW),
  ).toBe(2024);
});

test("falls through vintage_year -> year -> last series point -> citation id", () => {
  expect(vintageOf({ year: 2022, series: [{ year: 2018 }] }, NOW)).toBe(2022);
  expect(vintageOf({ series: [{ year: 2022 }, { year: 2023 }, { year: 2024 }] }, NOW)).toBe(2024);
  // ADM1 cells carry no year field at all — only the citation id.
  expect(vintageOf({ citation_id: "wb-sp-dyn-le00-in-ecu-2024" }, NOW)).toBe(2024);
  expect(vintageOf({ citation_id: "cepal-homicidios-2024-ecu" }, NOW)).toBe(2024);
});

test("skips trailing series points that carry no year", () => {
  expect(vintageOf({ series: [{ year: 2021 }, { year: null }] }, NOW)).toBe(2021);
});

test("indicator codes inside a citation id are not read as years", () => {
  expect(vintageOf({ citation_id: "wb-sp-dyn-le00-in-ecu" }, NOW)).toBeNull();
  expect(vintageOf({ citation_id: "wb-it-net-bbnd-p2" }, NOW)).toBeNull();
});

test("a missing or undated record resolves to null, not to now", () => {
  expect(vintageOf(null, NOW)).toBeNull();
  expect(vintageOf({}, NOW)).toBeNull();
  expect(vintageOf({ vintage_year: null, series: [] }, NOW)).toBeNull();
});

test("implausible years are rejected rather than trusted", () => {
  expect(vintageOf({ vintage_year: 2099 }, NOW)).toBeNull(); // beyond now + 1
  expect(vintageOf({ vintage_year: 1492 }, NOW)).toBeNull(); // predates any series
  expect(vintageOf({ vintage_year: 2027 }, NOW)).toBe(2027); // edition published early
});

test("year-ish strings are accepted (baked JSON is not always numeric)", () => {
  expect(vintageOf({ vintage_year: "2023" }, NOW)).toBe(2023);
  expect(vintageOf({ series: [{ year: "2025" }] }, NOW)).toBe(2025);
});
