/**
 * Pins the honesty contract of the source-level harvest stamp: the verdict is
 * judged against the source's own cadence, never a flat clock. The two failures
 * this guards are opposite and both were live before it existed — an annual
 * source labelled "stale" for a pull that was exactly on schedule, and a monthly
 * source three cycles behind rendering with no verdict at all.
 */
import { describe, expect, it } from "bun:test";
import { harvestStatus, sourceFreshnessFor } from "./source-freshness";

const DAY = 86_400_000;
const NOW = Date.parse("2026-09-10T00:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW - n * DAY).toISOString();

describe("harvestStatus", () => {
  it("returns nothing without a parseable last_refreshed", () => {
    expect(harvestStatus(undefined, NOW)).toBeUndefined();
    expect(harvestStatus({}, NOW)).toBeUndefined();
    expect(harvestStatus({ last_refreshed: "not-a-date" }, NOW)).toBeUndefined();
  });

  it("keeps an annual source current at 100 days, where a flat 90-day rule cried stale", () => {
    const s = harvestStatus({ last_refreshed: daysAgo(100), cadence_months: 12 }, NOW);
    expect(s).toMatchObject({ state: "current", ageDays: 100, stamp: "2026-06-02" });
  });

  it("flags a monthly source at 100 days, where a flat rule showed no verdict", () => {
    expect(harvestStatus({ last_refreshed: daysAgo(100), cadence_months: 1 }, NOW)?.state).toBe("overdue");
  });

  it("gives one cadence period of grace before a missed pull becomes a missed cycle", () => {
    expect(harvestStatus({ last_refreshed: daysAgo(45), cadence_months: 1 }, NOW)?.state).toBe("due");
    expect(harvestStatus({ last_refreshed: daysAgo(400), cadence_months: 12 }, NOW)?.state).toBe("due");
    expect(harvestStatus({ last_refreshed: daysAgo(800), cadence_months: 12 }, NOW)?.state).toBe("overdue");
  });

  it("prefers the ledger's own next_refresh_due over the derived one", () => {
    const row = { last_refreshed: daysAgo(100), cadence_months: 12, next_refresh_due: daysAgo(1) };
    expect(harvestStatus(row, NOW)?.state).toBe("due");
  });

  it("declines a verdict when the row declares no cadence, still showing date and age", () => {
    const s = harvestStatus({ last_refreshed: daysAgo(400), cadence_basis: "unavailable" }, NOW);
    expect(s).toMatchObject({ state: "unknown", ageDays: 400 });
  });

  it("treats a non-positive cadence as undeclared rather than instantly overdue", () => {
    expect(harvestStatus({ last_refreshed: daysAgo(400), cadence_months: 0 }, NOW)?.state).toBe("unknown");
    expect(harvestStatus({ last_refreshed: daysAgo(400), cadence_months: null }, NOW)?.state).toBe("unknown");
  });

  it("never reports a negative age for a stamp in the future", () => {
    expect(harvestStatus({ last_refreshed: daysAgo(-5), cadence_months: 12 }, NOW)?.ageDays).toBe(0);
  });
});

describe("sourceFreshnessFor", () => {
  const sources = { "series:IBGE": { last_refreshed: daysAgo(2), cadence_months: 1 } };

  it("resolves a series id to its ledger row", () => {
    expect(sourceFreshnessFor(sources, "ibge-ipca-2025-BRA")?.cadence_months).toBe(1);
  });

  it("stamps nothing for an external citation, a missing id or a missing block", () => {
    expect(sourceFreshnessFor(sources, "web-something-2025")).toBeUndefined();
    expect(sourceFreshnessFor(sources, undefined)).toBeUndefined();
    expect(sourceFreshnessFor(null, "ibge-ipca-2025-BRA")).toBeUndefined();
  });
});
