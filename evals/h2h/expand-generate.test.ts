import { expect, test } from "bun:test";
import { estimateSpend, selectExpandItems } from "./expand-generate.js";
import type { QuestionSet } from "../types.js";

test("estimateSpend scales with arm counts", () => {
  expect(estimateSpend(10, 10)).toBeCloseTo(10 * 0.06 + 10 * 0.28, 5);
});

test("selectExpandItems keeps D3/D4 decision-maker tasks only", () => {
  const set: QuestionSet = {
    version: "t",
    seed: 1,
    anchors: [],
    jobTasks: [
      { id: "d3", dimension: "D3", audience: "regulator", lang: "es", question: "q", category: "c", homeTurfSlice: false, expectedValues: [], mustMention: [], expectAbstention: false, rubric: [] },
      { id: "d6", dimension: "D6", audience: "regulator", lang: "es", question: "q", category: "c", homeTurfSlice: false, expectedValues: [], mustMention: [], expectAbstention: false, rubric: [] },
    ],
  };
  expect(selectExpandItems(set).map((t) => t.id)).toEqual(["d3"]);
});
