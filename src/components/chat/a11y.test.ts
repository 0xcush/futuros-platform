// Tests for the modal focus-trap wrap decision. Run with `bun test`.

import { test, expect } from "bun:test";
import { nextTrapIndex } from "./a11y";

test("no focusables → let the event through", () => {
  expect(nextTrapIndex(0, -1, false)).toBeNull();
  expect(nextTrapIndex(0, 0, true)).toBeNull();
});

test("Tab from the last element wraps to the first", () => {
  expect(nextTrapIndex(5, 4, false)).toBe(0);
});

test("Shift+Tab from the first element wraps to the last", () => {
  expect(nextTrapIndex(5, 0, true)).toBe(4);
});

test("mid-dialog tabbing uses native order (null)", () => {
  expect(nextTrapIndex(5, 2, false)).toBeNull();
  expect(nextTrapIndex(5, 2, true)).toBeNull();
});

test("focus outside the dialog re-enters at the matching edge", () => {
  expect(nextTrapIndex(5, -1, false)).toBe(0);
  expect(nextTrapIndex(5, -1, true)).toBe(4);
});

test("single focusable always wraps onto itself", () => {
  expect(nextTrapIndex(1, 0, false)).toBe(0);
  expect(nextTrapIndex(1, 0, true)).toBe(0);
});
