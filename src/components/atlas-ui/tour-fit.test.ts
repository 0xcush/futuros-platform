import { describe, expect, test } from "bun:test";
import { TOUR_FIT_CLASSES, hasMoreBelow } from "./tour-fit";

describe("hasMoreBelow", () => {
  test("true while copy remains below the visible area", () => {
    // 390×844 pillars beat, measured: 787px of copy in a 488px region.
    expect(hasMoreBelow({ scrollTop: 0, clientHeight: 488, scrollHeight: 787 })).toBe(true);
    expect(hasMoreBelow({ scrollTop: 200, clientHeight: 488, scrollHeight: 787 })).toBe(true);
  });
  test("false at the end, and within sub-pixel slack of it", () => {
    expect(hasMoreBelow({ scrollTop: 299, clientHeight: 488, scrollHeight: 787 })).toBe(false);
    expect(hasMoreBelow({ scrollTop: 297.5, clientHeight: 488, scrollHeight: 787 })).toBe(false);
  });
  test("false when the copy fits", () => {
    expect(hasMoreBelow({ scrollTop: 0, clientHeight: 184, scrollHeight: 184 })).toBe(false);
  });
});

describe("TOUR_FIT_CLASSES", () => {
  test("every rule is scoped to the card or to an attribute the hook writes", () => {
    for (const cls of TOUR_FIT_CLASSES.split(" ")) {
      expect(cls).toMatch(/\[&_\[data-(tour-card|atlas-more|atlas-kbd-hint)\]/);
    }
  });
});
