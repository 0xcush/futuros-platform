import { expect, test } from "bun:test";
import { toBoxQuestions } from "./to-box.js";
import { isMcqItem, renderQuestion } from "./render-p2.js";
import type { AnchorItem, JobTask, QuestionSet } from "../types.js";

const anchor: AnchorItem = {
  id: "a1",
  dimension: "D1",
  source: "MMLU",
  lang: "en",
  question: "Which one?",
  choices: ["alpha", "bravo"],
  answer: 1,
};

const task: JobTask = {
  id: "j1",
  dimension: "D3",
  audience: "regulator",
  lang: "es",
  question: "¿Cuál es la cifra?",
  category: "regulacion",
  homeTurfSlice: false,
  expectedValues: [],
  mustMention: [],
  expectAbstention: false,
  rubric: [],
};

const set: QuestionSet = { version: "test", seed: 20260823, jobTasks: [task], anchors: [anchor] };

test("anchors become mcq rows and job-tasks become free-text, via isMcqItem", () => {
  const rows = toBoxQuestions(set);
  expect(rows.map((r) => [r.id, r.kind, r.choiceCount])).toEqual([
    ["a1", "mcq", 2],
    ["j1", "free-text", undefined],
  ]);
  expect(isMcqItem(anchor)).toBe(true);
  expect(isMcqItem(task)).toBe(false);
});

test("the rendered question is exactly renderQuestion's output", () => {
  const rows = toBoxQuestions(set);
  expect(rows[0].question).toBe(renderQuestion(anchor, { template: "T1", framing: "matched" }));
  expect(rows[1].question).toBe(renderQuestion(task, { template: "T1", framing: "matched" }));
});

test("a custom renderQuestion callback is what lands on the row", () => {
  const rows = toBoxQuestions(set, {
    render: (item) => `CUSTOM:${item.id}:${isMcqItem(item) ? "mcq" : "ft"}`,
  });
  expect(rows[0].question).toBe("CUSTOM:a1:mcq");
  expect(rows[1].question).toBe("CUSTOM:j1:ft");
});

test("matched and native free-text renders are stored separately", () => {
  const rows = toBoxQuestions(set, { framings: ["matched", "native"] });
  const ft = rows.find((r) => r.id === "j1")!;
  expect(ft.questionByFraming.matched).toContain("6. Extensión máxima: 600 tokens.");
  expect(ft.questionByFraming.native).not.toContain("600 tokens");
  expect(ft.question).toBe(ft.questionByFraming.matched);
});
