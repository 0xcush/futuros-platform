import { expect, test } from "bun:test";
import { isVector, mergeVectors, resolveInitialVotes } from "./consenso-votes";

test("the account's stored answers beat a shared ?v= link (never overwrite silently)", () => {
  expect(resolveInitialVotes("dddddddddddd", "aaaaaaaaaaaa", 12)).toBe("aaaaaaaaaaaa");
});

test("a shared link preloads only when the account has no answers, and only if well-formed", () => {
  expect(resolveInitialVotes("aadpaadpaadp", null, 12)).toBe("aadpaadpaadp");
  expect(resolveInitialVotes("aadp", null, 12)).toBeNull();
  expect(resolveInitialVotes("xxxxxxxxxxxx", null, 12)).toBeNull();
  expect(resolveInitialVotes(null, null, 12)).toBeNull();
});

test("a malformed stored vector falls through to the link", () => {
  expect(resolveInitialVotes("aadpaadpaadp", "garbage", 12)).toBe("aadpaadpaadp");
  expect(isVector(42, 12)).toBe(false);
});

test("mergeVectors concatenates baseline + identified and drops malformed entries", () => {
  expect(mergeVectors(["aadpaadpaadp", "bad"], ["dddddddddddd"], 12)).toEqual(["aadpaadpaadp", "dddddddddddd"]);
});
