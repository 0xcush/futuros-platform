import { expect, test } from "bun:test";
import { ANCHOR_SEED, fisherYates, itemSeed, mulberry32 } from "./rng.js";

test("mulberry32 is deterministic and in [0, 1)", () => {
  const a = mulberry32(ANCHOR_SEED);
  const b = mulberry32(ANCHOR_SEED);
  const seq = [a(), a(), a()];
  expect(seq).toEqual([b(), b(), b()]);
  expect(seq.every((x) => x >= 0 && x < 1)).toBe(true);
});

test("fisherYates of a sorted list is a permutation and is replayable", () => {
  const src = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const once = fisherYates(src, mulberry32(ANCHOR_SEED));
  const twice = fisherYates(src, mulberry32(ANCHOR_SEED));
  expect(once).toEqual(twice);
  expect([...once].sort()).toEqual(src);
  expect(once).not.toEqual(src);
});

test("itemSeed is stable, differs by id, and refuses NUL", () => {
  expect(itemSeed(ANCHOR_SEED, "x")).toBe(itemSeed(ANCHOR_SEED, "x"));
  expect(itemSeed(ANCHOR_SEED, "x")).not.toBe(itemSeed(ANCHOR_SEED, "y"));
  expect(() => itemSeed(ANCHOR_SEED, "a\0b")).toThrow(/NUL/);
});
