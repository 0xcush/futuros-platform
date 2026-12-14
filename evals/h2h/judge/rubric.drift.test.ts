/** Drift guard for the DELIBERATE duplication between `judge/rubric.ts` and
 *  `box/judge.mjs`. The box is network-isolated and cannot import from this
 *  repo, so the rubric text and the parse contract are copied by hand over
 *  there. rubric.ts claims "this file's tests are what keep the two copies
 *  honest" — until now nothing actually read judge.mjs, so the two could drift
 *  silently and the automated fallback judge would score on a different rubric
 *  than the human-in-the-loop path. This file reads judge.mjs as TEXT (never
 *  imports it: it is a runnable script) and asserts containment. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AXES, INSTRUCTIONS } from "./rubric.js";

const JUDGE_MJS = join(import.meta.dir, "..", "box", "judge.mjs");
const source = readFileSync(JUDGE_MJS, "utf8");

/** Spec §9.1 bias guards, by their label in the instruction text. */
const BIAS_GUARDS = ["Length:", "Format:", "Language:", "Style:", "Position:", "Identity:"];

test("box/judge.mjs carries all four v2 axis names", () => {
  expect(AXES).toEqual([
    "decision_usefulness",
    "actionability",
    "jurisdictional_specificity",
    "epistemic_calibration",
  ]);
  // Named-list form so a failure reports the missing axis, not the whole file.
  expect(AXES.filter((axis) => !source.includes(axis))).toEqual([]);
});

test("box/judge.mjs carries every named bias guard", () => {
  // Each guard is really in the canonical text...
  expect(BIAS_GUARDS.filter((g) => !INSTRUCTIONS.includes(`- ${g}`))).toEqual([]);
  // ...and in the box copy.
  expect(BIAS_GUARDS.filter((g) => !source.includes(`- ${g}`))).toEqual([]);
});

test("box/judge.mjs contains the canonical INSTRUCTIONS verbatim", () => {
  // Strongest form of the containment check: the whole rubric, character for
  // character. Any edit to rubric.ts that is not mirrored in judge.mjs fails here.
  // Boolean form on purpose: a toContain failure here would dump the whole
  // 3.3 kB rubric twice into the test output.
  expect(source.includes(INSTRUCTIONS)).toBe(true);
});

test("box/judge.mjs keeps its rationale-first procedure and strict-JSON contract", () => {
  const required = [
    "Write the rationale FIRST",
    "return ONLY this JSON",
    "unparseable judge response: wrong verdict count",
  ];
  expect(required.filter((r) => !source.includes(r))).toEqual([]);
});

test("box/judge.mjs only runs under its import.meta.main guard", () => {
  // Without the guard, reading or importing the module would fire a real run.
  expect(source.includes("if (import.meta.main)")).toBe(true);
});
