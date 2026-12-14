// QuestionSet → the box runner's flat `questions.json` payload.
//
// THE GAP THIS CLOSES. `box/runner.mjs` reads a FLAT ARRAY of rows and, since
// the MCQ ranking work, `validateQuestions` aborts the run at load unless every
// row declares `type: "mcq" | "open"` (§P.5.1 vs §P.5.3 — the runner refuses to
// guess which extraction rule applies). Our instrument is not that shape: it is
// a `QuestionSet` object with `jobTasks` and `anchors`, and NOT ONE of its rows
// carries `type`. Nothing in the repository converted between the two, so the
// first time anyone rendered a box payload the runner would have rejected every
// row — on rented GPU time, with the box already spun up.
//
// WHAT THIS DOES AND DOES NOT DO. Shape conversion only:
//
//   jobTasks (D3/D4/D6, free-text)  → type: "open"
//   anchors  (D1/D2, multiple choice) → type: "mcq" + `choices` (the COUNT;
//                                       runner.mjs's optionLetters(k) derives
//                                       A.. from it)
//
// Ids pass through UNCHANGED, because the id is the join key that carries box
// results back into `ingestBoxResults` and the paired analysis.
//
// ═══════════════════════════════════════════════════════════════════════════
//  THE FRAMING SEAM — NOT IMPLEMENTED HERE, ON PURPOSE
// ═══════════════════════════════════════════════════════════════════════════
//
// box/README.md defines `question` as "the FULLY RENDERED user message (§P.2)".
// Rendering means wrapping the raw item text in the §P.2 framing template —
// MCQ-T1/T2/T3 or FT-T1/T2/T3, per language, with the matched framing's
// "Extensión máxima: 600 tokens" line present or absent. Which template each
// arm uses is decided by the §P.6 robustness sweep, whose result slots
// (§P.6.5/§P.6.6) are still marked [FILLED AT PILOT COMPLETION]. Inventing a
// renderer here would pre-empt a pre-registered selection, so this module
// takes one as {@link BoxPayloadOptions.renderQuestion} instead.
//
// Omitting it does not silently emit raw text: `toBoxPayload` REFUSES unless
// the caller passes `allowUnrendered: true`, which is the explicit "I know
// these rows are not §P.2-rendered" acknowledgement. Shipping unrendered rows
// to a rented box is exactly the class of mistake this file exists to prevent.
//
// This module does NOT re-implement `validateQuestions`. Field-shape rules
// (empty strings, option counts above top_logprobs, first-token collisions)
// stay owned by the runner; two copies would drift and the drift would surface
// on paid hardware. Callers should run the real validator over the output —
// the tests in this directory do exactly that.

import { buildQuestionIndex } from "../orchestrate.js";
// Single definition of "this row looks like a multiple-choice item", shared
// with the R1 driver. Duplicating it is how the two classifications drift.
import { mcqMarkersOn } from "../r1-pilot.js";
import type { AnchorItem, Framing, JobTask, QuestionSet } from "../types.js";

/** One row of the box's `questions.json`, per box/README.md §Input schema. */
export interface BoxRow {
  id: string;
  /** The user message the box sends. §P.2-rendered when a renderer was given. */
  question: string;
  type: "mcq" | "open";
  /** MCQ only: the option COUNT. runner.mjs derives letters A.. from it. */
  choices?: number;
  framings: Framing[];
}

export interface BoxPayloadOptions {
  /**
   * The §P.2 rendering seam. Receives the item and returns the fully rendered
   * user message. Not implemented in this module — see the header.
   */
  renderQuestion?: (item: JobTask | AnchorItem) => string;
  /**
   * Explicit acknowledgement that rows will carry RAW item text rather than a
   * §P.2-rendered message. Required when `renderQuestion` is omitted.
   */
  allowUnrendered?: boolean;
  /** Defaults to `["matched"]`, matching runner.mjs's own `q.framings ?? ["matched"]`. */
  framings?: Framing[];
}

const FRAMINGS: readonly Framing[] = ["matched", "native"];
const JOB_TASK_DIMENSIONS = new Set(["D3", "D4", "D6"]);
const ANCHOR_DIMENSIONS = new Set(["D1", "D2"]);

/**
 * Convert a frozen `QuestionSet` into the flat array `validateQuestions` accepts.
 *
 * Fails loudly on anything it cannot classify rather than defaulting: a row
 * that reaches the box under the wrong extraction rule produces a number that
 * looks like a score and is not one.
 */
export function toBoxPayload(set: QuestionSet, opts: BoxPayloadOptions = {}): BoxRow[] {
  const framings = opts.framings ?? ["matched"];
  if (!framings.length) {
    throw new Error("toBoxPayload: `framings` is empty — a row with no framing is never generated.");
  }
  for (const f of framings) {
    if (!FRAMINGS.includes(f)) {
      throw new Error(
        `toBoxPayload: unknown framing ${JSON.stringify(f)} — expected ${FRAMINGS.map((x) => `"${x}"`).join(" or ")}.`,
      );
    }
  }

  if (!opts.renderQuestion && !opts.allowUnrendered) {
    throw new Error(
      "toBoxPayload: no `renderQuestion` given. box/README.md defines `question` as the FULLY " +
        "RENDERED user message (§P.2), and this module deliberately does not implement the framing " +
        "templates — which template each arm uses is decided by the §P.6 sweep, whose result slots " +
        "are still [FILLED AT PILOT COMPLETION]. Pass `renderQuestion` to render, or " +
        "`allowUnrendered: true` to acknowledge that the payload carries raw item text.",
    );
  }
  const render = opts.renderQuestion ?? ((item: JobTask | AnchorItem) => item.question);

  // Throws on a duplicate id across jobTasks and anchors. The id is the join
  // key for the whole study, so a collision here silently merges two items'
  // results downstream — it must never become a payload.
  buildQuestionIndex(set);

  const rows: BoxRow[] = [];

  for (const task of set.jobTasks) {
    const markers = mcqMarkersOn(task);
    if (markers.length) {
      throw new Error(
        `toBoxPayload: job-task ${task.id} carries multiple-choice markers (${markers.join(", ")}) ` +
          `but sits in \`jobTasks\`, which this converter classifies as free-text ("open"). It cannot ` +
          `be classified: emitting it as "open" would score an MCQ under the §P.5.3 free-text rule, ` +
          `and emitting it as "mcq" would invent an option list. Move it to \`anchors\` or drop the markers.`,
      );
    }
    if (!JOB_TASK_DIMENSIONS.has(task.dimension)) {
      throw new Error(
        `toBoxPayload: job-task ${task.id} has dimension ${JSON.stringify(task.dimension)}; ` +
          `job-tasks must be ${[...JOB_TASK_DIMENSIONS].join("/")}. Refusing to guess its extraction rule.`,
      );
    }
    rows.push({ id: task.id, question: render(task), type: "open", framings: [...framings] });
  }

  for (const anchor of set.anchors) {
    if (!ANCHOR_DIMENSIONS.has(anchor.dimension)) {
      throw new Error(
        `toBoxPayload: anchor ${anchor.id} has dimension ${JSON.stringify(anchor.dimension)}; ` +
          `anchors must be ${[...ANCHOR_DIMENSIONS].join("/")}. Refusing to guess its extraction rule.`,
      );
    }
    if (!Array.isArray(anchor.choices) || anchor.choices.length < 2) {
      throw new Error(
        `toBoxPayload: anchor ${anchor.id} has ${anchor.choices?.length ?? 0} choice(s); an MCQ row ` +
          `needs at least 2 so the runner can rank option letters. Cannot classify it as "mcq", and it ` +
          `is not free-text either.`,
      );
    }
    // `choices` is the COUNT, not the strings: runner.mjs's optionLetters(k)
    // builds A.. from it. Upper bounds (26 letters, top_logprobs=20) and
    // first-token collisions stay owned by validateQuestions — not restated here.
    rows.push({
      id: anchor.id,
      question: render(anchor),
      type: "mcq",
      choices: anchor.choices.length,
      framings: [...framings],
    });
  }

  return rows;
}

/** Row counts by extraction rule — for a runbook line or a sanity check before
 *  shipping a payload to the box. */
export function boxPayloadCounts(rows: readonly BoxRow[]): { total: number; open: number; mcq: number } {
  return {
    total: rows.length,
    open: rows.filter((r) => r.type === "open").length,
    mcq: rows.filter((r) => r.type === "mcq").length,
  };
}
