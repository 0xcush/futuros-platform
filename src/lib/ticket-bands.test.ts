// Pure-function tests for the capex ticket ladder.
//
// Both ends of the funnel read this module — the /enviar-piloto intake select and
// the /pilotos filter — so the two properties that made the old arrangement
// useless are pinned here: the ladder must be gapless (every capex lands in
// exactly one band, so a proposer's answer cannot fall outside what the catalog
// searches on) and the labels must be derived, not hand-written.
// Run with `bun test src/lib/ticket-bands.test.ts`.

import { test, expect } from "bun:test";
import {
  TICKET_BANDS,
  TICKET_BAND_IDS,
  bandOf,
  formatBand,
  inBand,
  ticketBandCounts,
} from "./ticket-bands";

// ---------------------------------------------------------------------------
// The ladder itself
// ---------------------------------------------------------------------------

test("the ladder is contiguous and ascending — no gap, no overlap", () => {
  let prevMax = 0;
  for (const b of TICKET_BANDS) {
    expect(b.min).toBe(prevMax);
    expect(b.max).toBeGreaterThan(b.min);
    prevMax = b.max;
  }
  expect(prevMax).toBe(Infinity);
});

test("ids are unique", () => {
  expect(new Set(TICKET_BAND_IDS).size).toBe(TICKET_BAND_IDS.length);
});

// ---------------------------------------------------------------------------
// bandOf — half-open [min, max), so a boundary figure has one home
// ---------------------------------------------------------------------------

test("bounds are half-open: the boundary belongs to the band above", () => {
  expect(bandOf(249_999)).toBe("lt-250k");
  expect(bandOf(250_000)).toBe("250k-1m");
  expect(bandOf(999_999)).toBe("250k-1m");
  expect(bandOf(1_000_000)).toBe("1m-5m");
  expect(bandOf(10_000_000)).toBe("10m-25m");
  expect(bandOf(50_000_000)).toBe("gt-50m");
});

test("the catalog's real extremes resolve", () => {
  expect(bandOf(900_000)).toBe("250k-1m"); // cheapest pilot in the index
  expect(bandOf(320_000_000)).toBe("gt-50m"); // most expensive
});

test("an absent or nonsense capex is not silently filed in a band", () => {
  expect(bandOf(null)).toBeNull();
  expect(bandOf(undefined)).toBeNull();
  expect(bandOf(NaN)).toBeNull();
  expect(bandOf(-1)).toBeNull();
});

test("inBand is exactly one band per figure", () => {
  const hits = TICKET_BAND_IDS.filter((id) => inBand(7_500_000, id));
  expect(hits).toEqual(["5m-10m"]);
});

// ---------------------------------------------------------------------------
// formatBand — one notation, derived from the bounds
// ---------------------------------------------------------------------------

test("labels are derived from the bounds in a single notation", () => {
  expect(formatBand("lt-250k")).toBe("< US$250k");
  expect(formatBand("250k-1m")).toBe("US$250k–1M");
  expect(formatBand("1m-5m")).toBe("US$1–5M");
  expect(formatBand("5m-10m")).toBe("US$5–10M");
  expect(formatBand("10m-25m")).toBe("US$10–25M");
  expect(formatBand("25m-50m")).toBe("US$25–50M");
  expect(formatBand("gt-50m")).toBe("≥ US$50M");
});

test("every label carries the US$ prefix and no label leads with a bare comparator figure", () => {
  for (const id of TICKET_BAND_IDS) {
    const label = formatBand(id);
    expect(label).toContain("US$");
    // the audit found "> US$20 M" next to "US$ 5 M – 20 M": comparator before the
    // figure, no space inside the amount, en-dash for ranges.
    expect(label).not.toMatch(/US\$\s/);
    expect(label).not.toContain("-");
  }
});

// ---------------------------------------------------------------------------
// Counts — what drives which pills the filter renders
// ---------------------------------------------------------------------------

test("counts cover every band and ignore records with no capex", () => {
  const counts = ticketBandCounts([
    { capex_base_usd: 900_000 },
    { capex_base_usd: 2_000_000 },
    { capex_base_usd: 2_400_000 },
    { capex_base_usd: 60_000_000 },
    { capex_base_usd: null },
    {},
  ]);
  expect(Object.keys(counts).sort()).toEqual([...TICKET_BAND_IDS].sort());
  expect(counts["250k-1m"]).toBe(1);
  expect(counts["1m-5m"]).toBe(2);
  expect(counts["gt-50m"]).toBe(1);
  expect(counts["lt-250k"]).toBe(0); // the intake floor the catalog never reaches
});
