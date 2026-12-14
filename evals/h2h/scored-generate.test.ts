import { expect, test } from "bun:test";
import { loadQuestionSet } from "./questions/load.js";
import { prioritizeItems, selectSlice } from "./scored-generate.js";

test("prioritizeItems puts EV-bearing job-tasks before anchors", async () => {
  const { set } = await loadQuestionSet("evals/h2h/questions/seed.json", "public/data/citations.json");
  const ordered = prioritizeItems(set);
  expect(ordered.length).toBe(set.jobTasks.length + set.anchors.length);
  const first = ordered[0]!;
  expect("expectedValues" in first && first.expectedValues.length === 1).toBe(true);
  const firstAnchor = ordered.findIndex((i) => "choices" in i);
  expect(firstAnchor).toBeGreaterThan(set.jobTasks.filter((t) => t.expectedValues.length === 1).length - 1);
});

test("selectSlice isolates the four comparison dimensions", async () => {
  const { set } = await loadQuestionSet("evals/h2h/questions/seed.json", "public/data/citations.json");
  const d1 = selectSlice(set, "d1");
  expect(d1.every((i) => "choices" in i && i.dimension === "D1")).toBe(true);
  expect(d1).toHaveLength(200);
  const ht = selectSlice(set, "d2-ht");
  expect(ht.every((i) => "homeTurfSlice" in i && i.homeTurfSlice)).toBe(true);
  expect(ht).toHaveLength(32);
  expect(selectSlice(set, "d3").every((i) => "dimension" in i && i.dimension === "D3" && !i.homeTurfSlice)).toBe(true);
  expect(selectSlice(set, "d4").every((i) => "dimension" in i && i.dimension === "D4" && !i.homeTurfSlice)).toBe(true);
});
