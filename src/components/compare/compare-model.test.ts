import { describe, expect, it } from "bun:test";
import {
  fmtCell,
  fmtDelta,
  fmtIndex,
  fmtValue,
  median,
  medianOf,
  rankRow,
  toneOf,
  type CompareCell,
} from "./compare-model";

const ROSTER = ["ARG", "BRA", "CHL", "MEX"];
const cell = (value: number | null, year: number | null = 2024): CompareCell => ({ value, year });

describe("median", () => {
  it("takes the middle of an odd sample and the mean of the two middles of an even one", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it("ignores nulls and non-finite values rather than counting them as zero", () => {
    expect(median([1, null, 3, undefined, NaN])).toBe(2);
    expect(median([null, undefined])).toBeNull();
  });
});

describe("medianOf", () => {
  it("carries the sample size, so a row with gaps cannot claim n=25", () => {
    const row = { ARG: cell(10), BRA: cell(20), CHL: cell(null), MEX: cell(30) };
    expect(medianOf(row, ROSTER)).toEqual({ value: 20, n: 3 });
  });

  it("reports n=0 and a null median when the row is empty", () => {
    expect(medianOf({}, ROSTER)).toEqual({ value: null, n: 0 });
  });
});

describe("rankRow", () => {
  it("ranks 1 = highest when higher is better", () => {
    const row = { ARG: cell(10), BRA: cell(30), CHL: cell(20), MEX: cell(null) };
    const r = rankRow(row, ROSTER, "up");
    expect(r.BRA).toEqual({ rank: 1, of: 3 });
    expect(r.CHL).toEqual({ rank: 2, of: 3 });
    expect(r.ARG).toEqual({ rank: 3, of: 3 });
  });

  it("ranks 1 = lowest when lower is better (homicides, Gini, emissions)", () => {
    const row = { ARG: cell(10), BRA: cell(30), CHL: cell(20) };
    expect(rankRow(row, ROSTER, "down").ARG).toEqual({ rank: 1, of: 3 });
  });

  it("leaves a country with no figure unranked and out of the denominator", () => {
    const row = { ARG: cell(10), BRA: cell(20) };
    const r = rankRow(row, ROSTER, "up");
    expect(r.MEX).toBeNull();
    expect(r.ARG).toEqual({ rank: 2, of: 2 });
  });
});

describe("formatting", () => {
  it("formats a figure in its own unit", () => {
    expect(fmtValue(12345, "USD")).toBe("$12.3k");
    expect(fmtValue(940, "USD")).toBe("$940");
    expect(fmtValue(87.63, "%")).toBe("87.6%");
    expect(fmtValue(77.543, "años")).toBe("77.54");
    expect(fmtValue(null, "años")).toBe("—");
  });

  it("keeps the índice an integer scale — a decimal would imply precision it lacks", () => {
    expect(fmtIndex(74)).toBe("74");
    expect(fmtIndex(73.6)).toBe("74");
    expect(fmtIndex(null)).toBe("—");
  });

  it("dispatches on the active scale", () => {
    expect(fmtCell(74, "index", "años")).toBe("74");
    expect(fmtCell(77.543, "value", "años")).toBe("77.54");
  });

  it("signs the gap to the regional median and drops it when either side is missing", () => {
    expect(fmtDelta(74, 68, "index", "")).toBe("+6");
    expect(fmtDelta(62, 68, "index", "")).toBe("−6");
    expect(fmtDelta(77.5, 74.0, "value", "años")).toBe("+3.50");
    expect(fmtDelta(null, 68, "index", "")).toBe("");
    expect(fmtDelta(74, null, "index", "")).toBe("");
  });
});

describe("toneOf", () => {
  const row = [10, 20, 30];

  it("reads the top half as good when higher is better", () => {
    expect(toneOf(30, row, "value", "up")).toBe("good");
    expect(toneOf(10, row, "value", "up")).toBe("bad");
  });

  it("inverts on a good-direction of down", () => {
    expect(toneOf(30, row, "value", "down")).toBe("bad");
    expect(toneOf(10, row, "value", "down")).toBe("good");
  });

  it("ignores the direction on the índice, which already absorbed it", () => {
    expect(toneOf(30, row, "index", "down")).toBe("good");
  });

  it("stays neutral on a missing figure or a flat row", () => {
    expect(toneOf(null, row, "value", "up")).toBe("");
    expect(toneOf(10, [10, 10], "value", "up")).toBe("");
  });
});
