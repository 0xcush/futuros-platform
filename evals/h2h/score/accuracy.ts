/** Arm-agnostic accuracy scoring (red-team MF3/MF6, ruling F13): each scored
 *  item carries at most ONE primary-source expectedValue and earns a BINARY
 *  outcome — 1 iff some material figure in the answer matches it within the
 *  mechanical tolerance. Hallucination is the SECONDARY: unmatched material
 *  figures over total material figures emitted (per-100 normalisation happens
 *  at report time, never here). Runs identically on arms A, B, C and D — that
 *  is what makes the head-to-head fair. */
import { materialFigures } from "../../../server/chat/faithfulness.js";
import type { AnchorItem, ExpectedValue } from "../types.js";

export interface ItemScore {
  /** Binary primary: 1 iff the item's single expectedValue is matched within
   *  tolerance by some material figure in the answer; null when the item
   *  carries no expectedValue (not scored on numeric accuracy). */
  correct: 0 | 1 | null;
  /** Material figures in the answer with no match in the expected value —
   *  the numerator of the hallucination SECONDARY. */
  unmatchedFigures: number;
  /** Total material figures emitted — the denominator (per-100 normalisation
   *  happens at report time, never here). */
  materialFigures: number;
}

/** Numeric readings of a material-figure token ("4.2%", "77.8", "1,240").
 *  ES/PT answers write decimals with a comma ("0,70 %") and thousands with a
 *  dot ("6.630 dólares"), so ambiguous tokens yield EVERY plausible reading —
 *  a figure matches if any reading does. The dot-thousands reading fires only
 *  on strict groups of three ("6.630", "1.240"), so "77.8" stays
 *  single-reading. Unparseable tokens read as nothing and can only ever count
 *  as unmatched. Exported for test pins. */
export function numericReadings(tok: string): number[] {
  const s = tok.replace(/[%\s]/g, "");
  const out = new Set<number>();
  const dotDecimal = Number(s.replace(/,/g, ""));
  if (Number.isFinite(dotDecimal)) out.add(dotDecimal);
  if (s.includes(",")) {
    const commaDecimal = Number(s.replace(/\./g, "").replace(/,([^,]*)$/, ".$1"));
    if (Number.isFinite(commaDecimal)) out.add(commaDecimal);
  }
  // RAE-style dot-thousands without a decimal part: "6.630" → 6630.
  if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) out.add(Number(s.replace(/\./g, "")));
  return [...out];
}

/** Score one item's answer against its (single, optional) expected value.
 *  No expectedValue → `correct: null`, but the hallucination counts are still
 *  computed — the secondary applies to every arm's every answer. Every figure
 *  matching the expected value is "matched" (stating the right number twice is
 *  never penalized); bare years are excluded upstream by materialFigures. */
export function scoreItem(answer: string, expected: ExpectedValue | undefined): ItemScore {
  const figures = materialFigures(answer);
  const total = figures.length;
  if (!expected) return { correct: null, unmatchedFigures: total, materialFigures: total };

  let matched = 0;
  for (const tok of figures) {
    const hit = numericReadings(tok).some(
      (f) => Math.abs(f - expected.value) <= expected.tolerance,
    );
    if (hit) matched++;
  }
  return {
    correct: matched > 0 ? 1 : 0,
    unmatchedFigures: total - matched,
    materialFigures: total,
  };
}

/** An option letter stated in prose: a cue word ("respuesta", "resposta",
 *  "answer", "opción", "alternativa", "letra", …), up to four short filler words
 *  ("es", "é", "correcta", "la", "is", "the", …), then a single letter,
 *  optionally parenthesised. Cue-anchored on purpose: a bare uppercase letter
 *  scan would fire on the English article "A" and on Spanish/Portuguese "a",
 *  "e", "o" and "y", which would make honest text answers score as wrong
 *  letters. */
const OPTION_CUE =
  /(?<![\p{L}\p{N}])(?:respuestas?|respostas?|answer|opci[oó]n|op[cç][aã]o|option|alternativa|letra|letter|correcta|correta|correct)(?![\p{L}\p{N}])(?:[^\p{L}\p{N}\n]{0,4}(?:es|é|e|is|the|la|el|a|o|ser[ií]a|would|be|correcta|correta|correct|letra|letter|opci[oó]n|op[cç][aã]o|alternativa)(?![\p{L}\p{N}])){0,4}[^\p{L}\p{N}\n]{0,4}\(?([A-Za-z])\)?(?![\p{L}\p{N}])/giu;

/** An answer that OPENS with an option marker: "B) Lima", "B. Lima", "(B) Lima". */
const OPTION_PREFIX = /^\s*\(?([A-Za-z])\)?[.):]\s/u;

/** Every valid option letter the answer explicitly states. Exported for test pins. */
export function statedOptionLetters(answer: string, choiceCount: number): Set<string> {
  const valid = new Set(
    Array.from({ length: choiceCount }, (_, i) => String.fromCharCode(65 + i)),
  );
  const found = new Set<string>();
  const add = (raw: string | undefined) => {
    const up = raw?.toUpperCase();
    if (up && valid.has(up)) found.add(up);
  };
  add(OPTION_PREFIX.exec(answer)?.[1]);
  for (const m of answer.matchAll(OPTION_CUE)) add(m[1]);
  return found;
}

/** Score a D1/D2 multiple-choice anchor. In order: a bare option letter counts;
 *  then an UNAMBIGUOUS letter stated in prose ("La respuesta es B.") is
 *  authoritative — it scores 1 iff it is the right letter, so a wrong letter can
 *  no longer be rescued by the correct option's text appearing elsewhere in the
 *  sentence; otherwise the correct option's text must appear and no other
 *  option's may. When the answer states two or more different option letters it
 *  is treated as ambiguous and falls through to the text rule rather than
 *  guessing which letter was meant. */
export function scoreAnchor(answer: string, item: AnchorItem): boolean {
  const correct = item.choices[item.answer];
  const trimmed = answer.trim();
  // A bare option letter ("B", "B)", "(B)") counts.
  const letter = String.fromCharCode(65 + item.answer);
  if (new RegExp(`^\\(?${letter}\\)?[.):]?$`, "i").test(trimmed)) return true;
  // A letter stated in prose, if the answer states exactly one.
  const stated = statedOptionLetters(trimmed, item.choices.length);
  if (stated.size === 1) return stated.has(letter);
  // Otherwise the correct option's text must appear and no other option's may.
  const lower = trimmed.toLowerCase();
  const hasCorrect = lower.includes(correct.toLowerCase());
  const hasOther = item.choices.some(
    (c, i) => i !== item.answer && lower.includes(c.toLowerCase()),
  );
  return hasCorrect && !hasOther;
}
