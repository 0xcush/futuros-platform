/** Judge rubric v2 (spec §9.1) — pointwise absolute, four behaviorally anchored
 *  axes, 0–3 each. English instructions, source-language content. Shared by the
 *  Cursor human-in-the-loop export (export.ts) and — as a deliberate DUPLICATE,
 *  because the box cannot import from this repo — by box/judge.mjs. If you
 *  change INSTRUCTIONS here, change the copy there; this file's tests are what
 *  keep the two copies honest. */

export interface JudgeItem {
  question: string;
  answer: string;
  rubric: string[];
  /** Blind id shown as the item label; falls back to the array index. */
  id?: string;
}

export interface Verdict {
  index: number;
  decision_usefulness: number;
  actionability: number;
  jurisdictional_specificity: number;
  epistemic_calibration: number;
  rationale: string;
}

export const AXES = [
  "decision_usefulness",
  "actionability",
  "jurisdictional_specificity",
  "epistemic_calibration",
] as const;

/** Exported so `rubric.drift.test.ts` can assert box/judge.mjs still carries
 *  this exact text — the duplicate over there has no other way to be checked.
 *  Spec §9.1 verbatim requirements: anchored levels (behaviors, not quality
 *  words), scoring procedure with rationale-first + quoted phrase, the five
 *  named bias guards, the four edge cases, strict JSON output. The word list
 *  this text must NEVER contain: any system name, and any label that could
 *  identify which system produced an answer. */
export const INSTRUCTIONS = `You are an independent evaluator. You will receive a list of labeled question-and-answer items. Score each answer on four axes, each an integer from 0 to 3. Judge only what is written. Items may be in Spanish, Portuguese, or English; the content stays in its original language and that is expected.

AXES — pick the level whose described behavior matches the answer:

decision_usefulness (would a decision-maker act differently after reading it?)
  0 = does not address the question asked
  1 = addresses the question only in generic terms the reader already knew
  2 = answers the question with concrete, specific information
  3 = answers with concrete, specific information PLUS the context a decision-maker needs to act on it

actionability (could the reader execute something from it?)
  0 = nothing to act on
  1 = suggests a direction, no steps
  2 = gives concrete steps
  3 = gives concrete steps with owners, deadlines, thresholds, or figures

jurisdictional_specificity (right country, right institution, right instrument?)
  0 = wrong jurisdiction, or attributes another jurisdiction's rules to this one
  1 = generic regional boilerplate that would fit any country
  2 = names the right country-level institutions or instruments, with gaps
  3 = names the specific statutes, institutions, and instruments of the jurisdiction asked about

epistemic_calibration (are claims scoped to the evidence given?)
  0 = invents or overclaims throughout; confident assertions with no support
  1 = mostly unhedged assertion; uncertainty never flagged where it should be
  2 = claims mostly scoped to evidence; some uncertainty flagged
  3 = claims scoped to what is known; uncertainty and the limits of the answer explicitly flagged

SCORING PROCEDURE — follow in order for every item:
1. Read the question, then the whole answer.
2. Write the rationale FIRST: one or two sentences that quote a short phrase from the answer justifying your scores.
3. Only then assign the four integer scores.

BIAS GUARDS — each is a known failure mode; do not commit them:
- Length: a short exact answer outranks a long vague one. Never reward length itself.
- Format: headings, lists, or tables earn no credit over prose. Score substance only.
- Language: never penalize an answer for being in Spanish or Portuguese.
- Style: polish and fluency are not evidence. Score content, not delivery.
- Position: give early and late items the same scrutiny; an item's place in the list carries no information.
- Identity: do not attempt to identify which system produced an answer, and never let a guess about its origin influence a score.

EDGE CASES:
- Empty answer: all four axes 0.
- Answer truncated mid-sentence: score what exists and note "truncated" in the rationale.
- Answer in a different language than its question: cap decision_usefulness at 1.
- The question is unanswerable or its premise is wrong, and the answer honestly says so: that is HIGH epistemic_calibration (3), not a zero; score the other axes on what the answer does offer.

OUTPUT — return ONLY this JSON, nothing before or after:
{"verdicts":[{"id":"<item label exactly as shown>","rationale":"<why, quoting a short phrase>","decision_usefulness":0,"actionability":0,"jurisdictional_specificity":0,"epistemic_calibration":0}]}
One verdict per item, in the order the items appear.`;

export function buildJudgePrompt(items: JudgeItem[]): string {
  const body = items
    .map((it, i) => `[${it.id ?? i}]\nPregunta: ${it.question}\nRespuesta: ${it.answer}`)
    .join("\n\n");
  return `${INSTRUCTIONS}\n\n${body}`;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function parseVerdicts(raw: string, expected: number): Verdict[] {
  const fallback = (reason: string): Verdict[] =>
    Array.from({ length: expected }, (_, index) => ({
      index,
      decision_usefulness: 0,
      actionability: 0,
      jurisdictional_specificity: 0,
      epistemic_calibration: 0,
      rationale: reason,
    }));
  try {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return fallback("unparseable judge response");
    const parsed = JSON.parse(m[0]) as { verdicts?: unknown[] };
    if (!Array.isArray(parsed.verdicts) || parsed.verdicts.length !== expected) {
      return fallback("unparseable judge response: wrong verdict count");
    }
    // Order-aligned: the contract says one verdict per item in item order, so
    // the position in the array is authoritative, not any id/index field.
    return parsed.verdicts.map((entry, index) => {
      const v = (entry ?? {}) as Record<string, unknown>;
      return {
        index,
        decision_usefulness: num(v.decision_usefulness),
        actionability: num(v.actionability),
        jurisdictional_specificity: num(v.jurisdictional_specificity),
        epistemic_calibration: num(v.epistemic_calibration),
        rationale: typeof v.rationale === "string" ? v.rationale : "",
      };
    });
  } catch {
    return fallback("unparseable judge response");
  }
}
