/** §P.5.1 logprob ranking for arms C/D.
 *
 *  The arm's answer is argmax over the item's k option letters of the first
 *  generated position's logprob, taking for each letter the maximum of its
 *  bare and leading-space variants (`"A"`, `" A"`). A letter absent from the
 *  top-20 is −∞.
 *
 *  Read literally, an all-missing top-20 would tie every letter at −∞ and the
 *  earliest-letter tie rule would award "A" — a free 25% on a 4-way item.
 *  That is a silently wrong score. An all-missing (or otherwise non-finite)
 *  best is therefore **unscorable**, not letter A.
 */
export type McqLetter = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J";

export type TopLogprob = { token: string; logprob: number };

export type McqRank =
  | { unscorable: false; letter: McqLetter; logprob: number; tied: boolean }
  | { unscorable: true; reason: string };

export function optionLetters(choiceCount: number): McqLetter[] {
  if (!Number.isInteger(choiceCount) || choiceCount < 2 || choiceCount > 10) {
    throw new Error(`optionLetters: choiceCount ${choiceCount} is not in 2..10`);
  }
  return Array.from({ length: choiceCount }, (_, i) => String.fromCharCode(65 + i) as McqLetter);
}

/** Rank one first-position top-20 list. Pure. */
export function rankMcq(top20: readonly TopLogprob[], choiceCount: number): McqRank {
  const letters = optionLetters(choiceCount);
  const scores = new Map<McqLetter, number>();
  for (const letter of letters) {
    let best = Number.NEGATIVE_INFINITY;
    for (const row of top20) {
      if (row.token === letter || row.token === ` ${letter}`) {
        if (row.logprob > best) best = row.logprob;
      }
    }
    scores.set(letter, best);
  }

  let winner = letters[0];
  let bestScore = scores.get(winner)!;
  let tied = false;
  for (const letter of letters.slice(1)) {
    const score = scores.get(letter)!;
    if (score > bestScore) {
      winner = letter;
      bestScore = score;
      tied = false;
    } else if (score === bestScore) {
      tied = true;
    }
  }

  if (!Number.isFinite(bestScore)) {
    return { unscorable: true, reason: "no option letter in top-20 logprobs" };
  }
  return { unscorable: false, letter: winner, logprob: bestScore, tied };
}
