import { expect, test } from "bun:test";
import { V2_CONFIRMATORY_FAMILY, V2_D6_SECONDARY_FAMILY, V2_HOLM_FAMILY_SIZE } from "./v2-family.js";
import { minimumDetectableEffect } from "./inference.js";

test("V2 confirmatory Holm family has nine pre-registered cells", () => {
  expect(V2_HOLM_FAMILY_SIZE).toBe(9);
  expect(V2_CONFIRMATORY_FAMILY.length).toBe(9);
  const keys = new Set(V2_CONFIRMATORY_FAMILY.map((t) => `${t.dimension}|${t.contrast}|${t.metric}`));
  expect(keys.size).toBe(9);
});

test("D6 secondary family is separate from confirmatory primary", () => {
  expect(V2_D6_SECONDARY_FAMILY.length).toBe(4);
  expect(V2_D6_SECONDARY_FAMILY.every((t) => t.dimension === "D6")).toBe(true);
});

test("D4 B−C MDE at n=60 is well below the n=17 detection edge (V1 Holm miss)", () => {
  const psi = 8 / 17; // V1 D4 B−C discordance
  const mde17 = minimumDetectableEffect(17, psi);
  const mde60 = minimumDetectableEffect(60, psi);
  expect(mde17).toBeGreaterThan(0.40);
  expect(mde60).toBeLessThan(0.30);
  expect(mde60).toBeLessThan(mde17);
});

test("D6 secondary family is not mixed into the funder primary (no D6 in m=9)", () => {
  expect(V2_CONFIRMATORY_FAMILY.some((t) => t.dimension === "D6")).toBe(false);
  expect(V2_HOLM_FAMILY_SIZE).toBe(9);
});
