// QuestionSet → box payload — tests.
//
// The load-bearing one is the round-trip through the REAL `validateQuestions`
// imported from box/runner.mjs. Re-implementing the validator's rules here
// would let the two drift, and the drift would surface on rented GPU time —
// which is the exact failure this converter exists to prevent. There is also a
// negative control pinning that the RAW question set is rejected, so the tests
// prove the converter is what makes the payload valid rather than assuming it.

import { expect, test } from "bun:test";
// The real validator, not a copy.
import { validateQuestions } from "../box/runner.mjs";
import { boxPayloadCounts, toBoxPayload, type BoxRow } from "./to-box-payload.js";
import type { AnchorItem, JobTask, Lang, QuestionSet } from "../types.js";

// ───────────────────────────────────────────────────────────────── fixtures

function jobTask(id: string, dimension: "D3" | "D4" | "D6", lang: Lang = "es"): JobTask {
  return {
    id,
    dimension,
    audience: "regulator",
    lang,
    question: `pregunta ${id}`,
    category: "regulation",
    homeTurfSlice: false,
    expectedValues: [],
    mustMention: [],
    expectAbstention: false,
    rubric: [],
  };
}

function anchor(id: string, dimension: "D1" | "D2", choices: string[], lang: Lang = "es"): AnchorItem {
  return { id, dimension, source: "some/benchmark", lang, question: `pregunta ${id}`, choices, answer: 0 };
}

function questionSet(jobTasks: JobTask[], anchors: AnchorItem[]): QuestionSet {
  return { version: "test", seed: 20260823, jobTasks, anchors };
}

const UNRENDERED = { allowUnrendered: true } as const;

// ────────────────────────────────────────────────── the gap this closes

test("the RAW question set is rejected by the real validator — the gap is real", () => {
  const set = questionSet([jobTask("d3-reg-arg-001", "D3")], []);
  // Feeding jobTasks straight to the box is what would have happened without a
  // converter: every row lacks `type`, so validateQuestions aborts the run.
  expect(() => validateQuestions(set.jobTasks)).toThrow(/must declare "mcq" or "open"/);
  expect(() => validateQuestions(set.jobTasks)).toThrow(/d3-reg-arg-001/);
});

test("the converted payload PASSES the real validator", () => {
  const set = questionSet(
    [jobTask("d3-reg-arg-001", "D3"), jobTask("d4-alloc-bra-002", "D4"), jobTask("d6-abs-chl-003", "D6")],
    [anchor("d1-anc-001", "D1", ["Lima", "Quito", "Bogotá", "La Paz"])],
  );
  const rows = toBoxPayload(set, UNRENDERED);
  expect(validateQuestions(rows)).toBe(rows);
});

// ──────────────────────────────────────────────────────────── classification

test("job-tasks become open rows and anchors become mcq rows with a choice COUNT", () => {
  const set = questionSet(
    [jobTask("d3-reg-arg-001", "D3"), jobTask("d4-alloc-bra-002", "D4")],
    [anchor("d1-anc-001", "D1", ["a", "b", "c"]), anchor("d2-anc-002", "D2", ["a", "b", "c", "d", "e"])],
  );
  const rows = toBoxPayload(set, UNRENDERED);

  expect(boxPayloadCounts(rows)).toEqual({ total: 4, open: 2, mcq: 2 });

  const open = rows.filter((r) => r.type === "open");
  expect(open.map((r) => r.id)).toEqual(["d3-reg-arg-001", "d4-alloc-bra-002"]);
  // An open row must carry no option list at all.
  expect(open.every((r) => r.choices === undefined)).toBe(true);

  const mcq = rows.filter((r) => r.type === "mcq");
  // `choices` is the COUNT (runner.mjs's optionLetters(k) builds A.. from it),
  // never the strings — a string array here would be read as k=undefined.
  expect(mcq.map((r) => r.choices)).toEqual([3, 5]);
  expect(mcq.every((r) => typeof r.choices === "number")).toBe(true);
});

test("ids pass through unchanged, so box results still join back by id", () => {
  const set = questionSet(
    [jobTask("d3-reg-arg-001", "D3"), jobTask("d6-abs-per-009", "D6")],
    [anchor("d2-anc-042", "D2", ["a", "b"])],
  );
  const rows = toBoxPayload(set, UNRENDERED);
  expect(rows.map((r) => r.id)).toEqual(["d3-reg-arg-001", "d6-abs-per-009", "d2-anc-042"]);
  expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
});

// ─────────────────────────────────────────────────────── failing loudly

test("a duplicate id across jobTasks and anchors is refused — it is the join key", () => {
  const set = questionSet([jobTask("shared-id", "D3")], [anchor("shared-id", "D1", ["a", "b"])]);
  expect(() => toBoxPayload(set, UNRENDERED)).toThrow(/duplicate/i);
  expect(() => toBoxPayload(set, UNRENDERED)).toThrow(/shared-id/);
});

test("a job-task carrying MCQ markers is refused rather than classified either way", () => {
  const tagged = Object.assign(jobTask("d3-reg-arg-001", "D3"), { type: "mcq", choices: 4 }) as JobTask;
  const attempt = () => toBoxPayload(questionSet([tagged], []), UNRENDERED);
  expect(attempt).toThrow(/multiple-choice markers/);
  expect(attempt).toThrow(/d3-reg-arg-001/);
  // Both wrong outcomes are named, so the fix is obvious from the message.
  expect(attempt).toThrow(/§P.5.3/);
});

test("an anchor with fewer than two choices is refused", () => {
  for (const choices of [[], ["only"]]) {
    const attempt = () => toBoxPayload(questionSet([], [anchor("d1-anc-001", "D1", choices)]), UNRENDERED);
    expect(attempt).toThrow(/d1-anc-001/);
    expect(attempt).toThrow(/at least 2/);
  }
});

test("a row in the wrong bucket is refused rather than given a guessed extraction rule", () => {
  const wrongTask = Object.assign(jobTask("x-001", "D3"), { dimension: "D1" }) as JobTask;
  expect(() => toBoxPayload(questionSet([wrongTask], []), UNRENDERED)).toThrow(/job-tasks must be D3\/D4\/D6/);

  const wrongAnchor = Object.assign(anchor("y-001", "D1", ["a", "b"]), { dimension: "D4" }) as AnchorItem;
  expect(() => toBoxPayload(questionSet([], [wrongAnchor]), UNRENDERED)).toThrow(/anchors must be D1\/D2/);
});

test("field-shape rules stay owned by validateQuestions, not restated here", () => {
  // 21 options exceeds top_logprobs=20. The converter classifies it happily —
  // it IS an MCQ — and the real validator is what rejects it. Pinning this
  // keeps the two from growing a second, drifting copy of the same rule.
  const many = Array.from({ length: 21 }, (_, i) => `opt${i}`);
  const rows = toBoxPayload(questionSet([], [anchor("d1-big-001", "D1", many)]), UNRENDERED);
  expect(rows[0].choices).toBe(21);
  expect(() => validateQuestions(rows)).toThrow(/top_logprobs/);
});

// ──────────────────────────────────────────────────────── the framing seam

test("omitting the renderer is REFUSED — raw rows never reach the box silently", () => {
  const set = questionSet([jobTask("d3-reg-arg-001", "D3")], []);
  const attempt = () => toBoxPayload(set);
  expect(attempt).toThrow(/no `renderQuestion` given/);
  expect(attempt).toThrow(/FULLY RENDERED/);
  // The message must name both ways forward.
  expect(attempt).toThrow(/allowUnrendered/);
});

test("allowUnrendered emits the RAW item text, unmodified", () => {
  const set = questionSet([jobTask("d3-reg-arg-001", "D3")], []);
  const rows = toBoxPayload(set, UNRENDERED);
  expect(rows[0].question).toBe("pregunta d3-reg-arg-001");
});

test("a renderer is applied to every row, job-tasks and anchors alike", () => {
  const set = questionSet(
    [jobTask("d3-reg-arg-001", "D3", "pt")],
    [anchor("d1-anc-001", "D1", ["a", "b"], "en")],
  );
  const seen: Array<{ id: string; lang: Lang }> = [];
  const rows = toBoxPayload(set, {
    renderQuestion: (item) => {
      seen.push({ id: item.id, lang: item.lang });
      return `<<${item.question}>>`;
    },
  });
  // The renderer sees the whole item, so a real §P.2 renderer can branch on
  // language and on mcq-vs-free-text without this module knowing the templates.
  expect(seen).toEqual([
    { id: "d3-reg-arg-001", lang: "pt" },
    { id: "d1-anc-001", lang: "en" },
  ]);
  expect(rows.map((r) => r.question)).toEqual(["<<pregunta d3-reg-arg-001>>", "<<pregunta d1-anc-001>>"]);
  expect(validateQuestions(rows)).toBe(rows);
});

// ────────────────────────────────────────────────────────────────── framings

test("framings default to [matched], matching the runner's own default", () => {
  const rows = toBoxPayload(questionSet([jobTask("d3-reg-arg-001", "D3")], []), UNRENDERED);
  expect(rows[0].framings).toEqual(["matched"]);
});

test("framings are passed through and per-row copies are independent", () => {
  const framings = ["matched", "native"] as const;
  const rows = toBoxPayload(
    questionSet([jobTask("a-001", "D3"), jobTask("b-002", "D4")], []),
    { ...UNRENDERED, framings: [...framings] },
  );
  expect(rows[0].framings).toEqual(["matched", "native"]);
  // Not the same array object — mutating one row must not rewrite the others.
  expect(rows[0].framings).not.toBe(rows[1].framings);
  rows[0].framings.push("native");
  expect(rows[1].framings).toEqual(["matched", "native"]);
});

test("an empty or unknown framing list is refused", () => {
  const set = questionSet([jobTask("d3-reg-arg-001", "D3")], []);
  expect(() => toBoxPayload(set, { ...UNRENDERED, framings: [] })).toThrow(/`framings` is empty/);
  expect(() =>
    toBoxPayload(set, { ...UNRENDERED, framings: ["brief" as unknown as "matched"] }),
  ).toThrow(/unknown framing/);
});

// ─────────────────────────────────────────── round-trip on the real instrument

test("the shipped seed.json converts and passes the real validator", async () => {
  const set = (await Bun.file(new URL("./seed.json", import.meta.url)).json()) as QuestionSet;
  const rows = toBoxPayload(set, UNRENDERED);

  const counts = boxPayloadCounts(rows);
  expect(counts.total).toBe(set.jobTasks.length + set.anchors.length);
  expect(counts.open).toBe(set.jobTasks.length);
  expect(counts.mcq).toBe(set.anchors.length);
  // 160 authored job-tasks today, anchors still empty.
  expect(counts.open).toBeGreaterThan(100);

  // The whole point: this array is what the box can actually load.
  expect(validateQuestions(rows)).toBe(rows);

  // Every id survives, with no collisions and no invention.
  const sourceIds = [...set.jobTasks.map((t) => t.id), ...set.anchors.map((a) => a.id)];
  expect(rows.map((r) => r.id)).toEqual(sourceIds);
  expect(new Set(rows.map((r) => r.id)).size).toBe(sourceIds.length);

  // And the negative control on the real file: raw, it aborts.
  expect(() => validateQuestions(set.jobTasks as unknown as BoxRow[])).toThrow(
    /must declare "mcq" or "open"/,
  );
});
