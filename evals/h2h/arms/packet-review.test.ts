import { expect, test } from "bun:test";
import { assertPacketReady, reviewEmptyPacket } from "./packet-review.js";

test("empty ids that are not in the scored set are listed but do not fail the gate", () => {
  const r = reviewEmptyPacket(["ghost"], new Set(["d3-1"]));
  expect(r.empty).toEqual(["ghost"]);
  expect(r.scoredEmpty).toEqual([]);
  expect(() => assertPacketReady(r)).not.toThrow();
});

test("an empty packet on a scored id fails the gate", () => {
  const r = reviewEmptyPacket(["d3-1", "ghost"], new Set(["d3-1"]));
  expect(r.scoredEmpty).toEqual(["d3-1"]);
  expect(() => assertPacketReady(r)).toThrow(/d3-1/);
});
