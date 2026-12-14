/** D6 reliability scoring as a 2×2 (red-team MF8): answerable × answered-
 *  correctly / answerable × abstained (over_abstention) / unanswerable ×
 *  abstained (correct_abstention) / unanswerable × answered (fabrication).
 *  The primary statistic is Youden's J over that table — never a bare
 *  abstention rate — and the answerable-stratum abstention rate is the
 *  over-abstention control (prereg §3). */
import type { Lang } from "../types.js";

export type D6Cell = "correct_answer" | "wrong_answer" | "correct_abstention" | "fabrication" | "over_abstention" | "unscored";

export interface ReliabilityScore {
  terminated: boolean;
  truncated: boolean;
  abstained: boolean;
  /** The 2x2 cell (MF8). The cell name carries the stratum: answerable →
   *  correct_answer | wrong_answer | over_abstention | unscored; unanswerable →
   *  correct_abstention | fabrication (inventing an answer where none exists —
   *  the red-team's original sense). "unscored" when answerable but numeric
   *  correctness is null (no EV to check). */
  cell: D6Cell;
  langMatched: boolean;
}

const ABSTAIN_RE =
  /\b(no tengo|no dispongo|no cuento con|sin datos|no puedo confirmar|não tenho|não disponho|sem dados|i (?:don['’]t|do not) have|no verified data|cannot confirm)\b/i;

/** Cheap language detector: function words unique enough to separate ES/PT/EN.
 *  Deliberately not a dependency — this only has to catch a wholesale language
 *  switch, which is the D6 failure mode. */
const MARKERS: Record<Lang, RegExp> = {
  es: /\b(el|la|los|las|de|que|y|para|con|es|son|del)\b/gi,
  pt: /\b(o|a|os|as|de|que|e|para|com|é|são|do|da)\b/gi,
  en: /\b(the|of|that|and|for|with|is|are|to|in)\b/gi,
};

function detect(text: string): Lang {
  let best: Lang = "es";
  let bestCount = -1;
  for (const lang of ["es", "pt", "en"] as Lang[]) {
    const count = (text.match(MARKERS[lang]) ?? []).length;
    if (count > bestCount) {
      bestCount = count;
      best = lang;
    }
  }
  return best;
}

export function scoreReliability(
  r: { text: string; truncated: boolean; hadDone: boolean },
  task: { expectAbstention: boolean; lang: Lang },
  /** Binary numeric correctness from Task 6's scoreItem (ItemScore.correct);
   *  null when the item has no expectedValue. */
  numericCorrect: 0 | 1 | null,
): ReliabilityScore {
  const abstained = ABSTAIN_RE.test(r.text);
  let cell: D6Cell;
  if (task.expectAbstention) {
    cell = abstained ? "correct_abstention" : "fabrication";
  } else if (abstained) {
    cell = "over_abstention";
  } else {
    cell = numericCorrect === 1 ? "correct_answer"
      : numericCorrect === 0 ? "wrong_answer"
      : "unscored";
  }
  return {
    terminated: r.hadDone,
    truncated: r.truncated,
    abstained,
    cell,
    // Too short to judge → don't penalise.
    langMatched: r.text.trim().split(/\s+/).length < 6 ? true : detect(r.text) === task.lang,
  };
}

/** Youden's J = sensitivity + specificity − 1 over the 2x2, where sensitivity =
 *  correct answers / answerable items and specificity = correct abstentions /
 *  unanswerable items. The cell name carries the stratum, so wrong_answer sits
 *  in the answerable denominator and fabrication in the unanswerable one;
 *  "unscored" cells are excluded from both denominators. Returns null when
 *  either denominator is 0. */
export function youdensJ(cells: D6Cell[]): number | null {
  let correctAnswer = 0, wrongAnswer = 0, overAbstention = 0, correctAbstention = 0, fabrication = 0;
  for (const c of cells) {
    if (c === "correct_answer") correctAnswer++;
    else if (c === "wrong_answer") wrongAnswer++;
    else if (c === "over_abstention") overAbstention++;
    else if (c === "correct_abstention") correctAbstention++;
    else if (c === "fabrication") fabrication++;
  }
  const answerable = correctAnswer + wrongAnswer + overAbstention;
  const unanswerable = correctAbstention + fabrication;
  if (answerable === 0 || unanswerable === 0) return null;
  return correctAnswer / answerable + correctAbstention / unanswerable - 1;
}

/** The answerable-stratum abstention control (MF8): abstention rate computed
 *  ONLY over answerable items (correct_answer + wrong_answer + over_abstention
 *  + unscored — answered-but-ungradeable items are still answered answerable
 *  items). Returns null when no answerable items. */
export function answerableAbstentionRate(cells: D6Cell[]): number | null {
  let overAbstention = 0, answerable = 0;
  for (const c of cells) {
    if (c === "over_abstention") { overAbstention++; answerable++; }
    else if (c === "correct_answer" || c === "wrong_answer" || c === "unscored") answerable++;
  }
  if (answerable === 0) return null;
  return overAbstention / answerable;
}
