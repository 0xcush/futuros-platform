// Data vintage — how old is the number the user is reading?
//
// The 2026-08-13 review set one rule for the whole platform: **a published
// figure may be at most two years behind the current year.** Anything older is
// stale and must be labelled as such. The threshold lives here as
// a constant so no surface hardcodes a year and no two surfaces disagree — the
// country panorama used to flag at >3 years while the headline strips never
// flagged at all.
//
// Two consumers, one rule:
//   · render sites (headline strips, indicator tiles) — `vintageOf` + `isStale`
//     to print the as-of year and tint it amber;
//   · the freshness scripts — the same helpers, so what the gate counts is
//     exactly what the reader sees.
//
// Pure functions, no React, no fetch. `now` is injectable so tests and the
// scripts can pin a year instead of depending on the clock.

/**
 * Maximum age, in years, of a figure we are willing to publish unlabelled.
 * A figure whose vintage is older than `currentYear - STALE_AFTER_YEARS` is
 * stale. At 2 with a current year of 2026: 2024 and 2025 are current, 2023 is
 * stale.
 */
export const STALE_AFTER_YEARS = 2;

/** Earliest year we accept as a plausible data vintage (nothing predates this). */
const MIN_PLAUSIBLE_YEAR = 1900;

/**
 * A dated record, as loosely typed as the data actually is. Country cells carry
 * `vintage_year`; some payloads carry `year`; series-bearing indicators carry
 * the year on the last observation; ADM1 cells carry no year field at all and
 * only encode it inside `citation_id`.
 */
export interface DatedCell {
  vintage_year?: number | string | null;
  year?: number | string | null;
  series?: Array<{ year?: number | string | null }> | null;
  citation_id?: string | null;
}

/** Coerce a year-ish value to a plausible 4-digit year, or null. */
function toYear(v: unknown, max: number): number | null {
  const n = typeof v === "string" ? Number.parseInt(v, 10) : typeof v === "number" ? v : NaN;
  if (!Number.isFinite(n)) return null;
  const y = Math.trunc(n);
  return y >= MIN_PLAUSIBLE_YEAR && y <= max ? y : null;
}

// A year inside a citation id — "wb-sp-dyn-le00-in-ecu-2024", "cepal-homicidios-2024".
// The leading separator requirement keeps indicator codes ("le00", "p2") and
// version tokens out; the trailing guard keeps longer digit runs out.
const CITATION_YEAR_RE = /(?:^|[-_./ ])((?:19|20)\d{2})(?![0-9])/g;

function yearFromCitationId(id: string, max: number): number | null {
  let last: number | null = null;
  for (const m of id.matchAll(CITATION_YEAR_RE)) {
    const y = toYear(m[1], max);
    if (y != null) last = y; // the last plausible year wins — ids end with the vintage
  }
  return last;
}

/**
 * The as-of year of a cell, resolved in decreasing order of trust:
 * explicit `vintage_year` → explicit `year` → last observation in `series` →
 * a year encoded in `citation_id`. Returns null when the record carries no
 * year anywhere — an unknown vintage, which is not the same as a fresh one.
 *
 * Years in the future (beyond `now + 1`, which allows for a fiscal/edition year
 * published early) are rejected rather than trusted.
 */
export function vintageOf(cell: DatedCell | null | undefined, now: Date = new Date()): number | null {
  if (!cell) return null;
  const max = now.getFullYear() + 1;

  const explicit = toYear(cell.vintage_year, max) ?? toYear(cell.year, max);
  if (explicit != null) return explicit;

  const series = cell.series;
  if (Array.isArray(series)) {
    for (let i = series.length - 1; i >= 0; i--) {
      const y = toYear(series[i]?.year, max);
      if (y != null) return y;
    }
  }

  if (typeof cell.citation_id === "string" && cell.citation_id) {
    return yearFromCitationId(cell.citation_id, max);
  }
  return null;
}

/**
 * How many years behind the current year a vintage is. Null when the vintage is
 * unknown; 0 for a figure from this year or later.
 */
export function yearsBehind(year: number | null | undefined, now: Date = new Date()): number | null {
  if (year == null || !Number.isFinite(year)) return null;
  return Math.max(0, now.getFullYear() - Math.trunc(year));
}

/**
 * Does this vintage violate the two-year rule?
 *
 * An unknown vintage returns **false**: absence of a year is a separate defect
 * (see `vintageStatus`) and must not be rendered as a staleness claim we cannot
 * substantiate. Callers that need to act on it should branch on
 * `vintageStatus(...) === "unknown"`.
 */
export function isStale(year: number | null | undefined, now: Date = new Date()): boolean {
  const behind = yearsBehind(year, now);
  return behind != null && behind > STALE_AFTER_YEARS;
}

/** Three-way vintage verdict, for surfaces that distinguish "old" from "undated". */
export function vintageStatus(
  year: number | null | undefined,
  now: Date = new Date(),
): "current" | "stale" | "unknown" {
  if (year == null || !Number.isFinite(year)) return "unknown";
  return isStale(year, now) ? "stale" : "current";
}
