// Deterministic unit tests for the offline retrieval scorer (no network/key).
// Builds a tiny hand-encoded int8 index and asserts ranking + filter behavior.
import { test, expect } from "bun:test";
import { decodeI8, normalizeVec, scoreEntries, type ScoreEntry } from "./retrieval-score.js";

/** Encode an int8 array the way the bake does: base64 of the raw bytes. */
const enc = (arr: number[]): string => Buffer.from(Int8Array.from(arr).buffer).toString("base64");

test("decodeI8 round-trips signed bytes through base64", () => {
  const d = decodeI8(enc([127, -127, 0, 64, -64]));
  expect([...d]).toEqual([127, -127, 0, 64, -64]);
});

test("normalizeVec returns a unit vector", () => {
  const u = normalizeVec([3, 4]); // |v|=5
  expect(u[0]).toBeCloseTo(0.6, 6);
  expect(u[1]).toBeCloseTo(0.8, 6);
});

test("scoreEntries ranks the aligned vector first", () => {
  const entries: ScoreEntry[] = [
    { dataset_id: "a", ref: { id: "x" }, title: "x-axis", country: "BRA", v: enc([127, 0, 0]) },
    { dataset_id: "a", ref: { id: "y" }, title: "y-axis", country: "MEX", v: enc([0, 127, 0]) },
    { dataset_id: "b", ref: { id: "d" }, title: "diagonal", country: "CHL", v: enc([90, 90, 0]) },
  ];
  const hits = scoreEntries([1, 0, 0], entries);
  expect(hits[0].ref.id).toBe("x"); // perfectly aligned
  expect(hits[1].ref.id).toBe("d"); // 45° diagonal beats orthogonal
  expect(hits[2].ref.id).toBe("y"); // orthogonal → ~0
  expect(hits[0].score).toBeGreaterThan(hits[1].score);
  expect(hits[2].score).toBeCloseTo(0, 5);
});

test("scoreEntries applies dataset/country/parameter filters", () => {
  const entries: ScoreEntry[] = [
    { dataset_id: "personas", ref: { id: "p1" }, title: "p1", country: "BRA", parameter: "salud", v: enc([127, 0, 0]) },
    { dataset_id: "personas", ref: { id: "p2" }, title: "p2", country: "MEX", parameter: "salud", v: enc([127, 0, 0]) },
    { dataset_id: "cases", ref: { id: "c1" }, title: "c1", country: "BRA", parameter: "seguridad", v: enc([127, 0, 0]) },
  ];
  expect(scoreEntries([1, 0, 0], entries, { datasets: ["personas"] }).map((h) => h.ref.id)).toEqual(["p1", "p2"]);
  expect(scoreEntries([1, 0, 0], entries, { country: "bra" }).map((h) => h.ref.id).sort()).toEqual(["c1", "p1"]);
  expect(scoreEntries([1, 0, 0], entries, { parameter: "seguridad" }).map((h) => h.ref.id)).toEqual(["c1"]);
});

test("scoreEntries honors the limit", () => {
  const entries: ScoreEntry[] = Array.from({ length: 5 }, (_, i) => ({
    dataset_id: "a",
    ref: { id: String(i) },
    title: String(i),
    v: enc([127 - i, i, 0]),
  }));
  expect(scoreEntries([1, 0, 0], entries, {}, 2)).toHaveLength(2);
});
