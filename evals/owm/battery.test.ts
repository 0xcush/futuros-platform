import { expect, test } from "bun:test";
import type { JobTask } from "../h2h/types.js";
import { d3d4Battery, evSlice, pilotItems } from "./battery.js";

const mk = (overrides: Partial<JobTask>): JobTask => ({
  id: "t1",
  dimension: "D3",
  audience: "regulator",
  lang: "es",
  question: "q",
  category: "c",
  homeTurfSlice: false,
  expectedValues: [],
  mustMention: [],
  expectAbstention: false,
  rubric: [],
  ...overrides,
});

test("d3d4Battery excludes home-turf and non D3/D4", () => {
  const tasks = [
    mk({ id: "d3", dimension: "D3" }),
    mk({ id: "d4", dimension: "D4" }),
    mk({ id: "ht", dimension: "D3", homeTurfSlice: true }),
    mk({ id: "d6", dimension: "D6" as never }),
  ];
  expect(d3d4Battery(tasks).map((t) => t.id)).toEqual(["d3", "d4"]);
});

test("evSlice keeps only single-EV official items", () => {
  const ev = { value: 1, unit: "u", year: 2024, corpusCitationId: "x", corpusAgrees: true, groundTruthClass: "official" as const, tolerance: 0.1, primarySource: { publisher: "p", seriesId: "s", url: "u", retrievedAt: "t", publishedPrecision: 0.1 } };
  const staff = { ...ev, groundTruthClass: "staff-estimate" as const };
  const tasks = [
    mk({ id: "yes", expectedValues: [ev] }),
    mk({ id: "staff", expectedValues: [staff] }),
    mk({ id: "no", expectedValues: [] }),
  ];
  expect(evSlice(tasks).map((t) => t.id)).toEqual(["yes"]);
});

test("pilotItems returns three stratified items", () => {
  const ev = { value: 1, unit: "u", year: 2024, corpusCitationId: "x", corpusAgrees: true, groundTruthClass: "official" as const, tolerance: 0.1, primarySource: { publisher: "p", seriesId: "s", url: "u", retrievedAt: "t", publishedPrecision: 0.1 } };
  const tasks = [
    mk({ id: "d3ev", dimension: "D3", expectedValues: [ev] }),
    mk({ id: "d4ev", dimension: "D4", expectedValues: [ev] }),
    mk({ id: "d3no", dimension: "D3", expectedValues: [] }),
  ];
  const p = pilotItems(tasks);
  expect(p).toHaveLength(3);
});
