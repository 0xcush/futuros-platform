import { describe, expect, test } from "bun:test";
import { cumulativeCountByYear } from "./adapters/peeringdb";

describe("cumulativeCountByYear (PeeringDB path)", () => {
  test("builds honest cumulative facility counts from created dates", () => {
    const series = cumulativeCountByYear([
      "2018-01-15T00:00:00Z",
      "2018-06-01T00:00:00Z",
      "2020-03-01T00:00:00Z",
      "2021-12-01T00:00:00Z",
    ]);
    expect(series.length).toBeGreaterThanOrEqual(2);
    expect(series[0]?.year).toBe(2018);
    expect(series[0]?.value).toBe(2);
    const y2020 = series.find((p) => p.year === 2020);
    expect(y2020?.value).toBe(3);
    const y2021 = series.find((p) => p.year === 2021);
    expect(y2021?.value).toBe(4);
  });

  test("returns empty when fewer than two distinct years", () => {
    expect(cumulativeCountByYear(["2020-01-01", "2020-06-01"])).toEqual([]);
    expect(cumulativeCountByYear(["not-a-date"])).toEqual([]);
  });

  test("does not treat date strings as MW objects (regression for duplicate cumulativeByYear)", () => {
    // If the MW overload were wrongly selected, reading .year/.mw off strings
    // would yield NaN / empty — this asserts the count path stays selected.
    const series = cumulativeCountByYear([
      "2015-01-01T00:00:00Z",
      "2019-01-01T00:00:00Z",
    ]);
    expect(series.every((p) => Number.isFinite(p.value) && p.value >= 1)).toBe(true);
    expect(series.at(-1)?.value).toBe(2);
  });
});
