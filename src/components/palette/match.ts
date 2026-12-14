/**
 * Matching utilities for the ⌘K command palette.
 *
 * Diacritics-insensitive, case-insensitive substring matching with a
 * prefix bonus. Pure functions — no React, no DOM — so they're trivially
 * testable and cheap to run on every keystroke over a few hundred items.
 */

/** Strip diacritics (NFD → drop combining marks) and lowercase. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Score a single haystack token against a normalized query.
 * Returns 0 when there's no substring match. Higher is better.
 *  - exact match            → 100
 *  - prefix (starts-with)   → 70 + lengthRatio bonus
 *  - word-boundary prefix   → 55
 *  - substring              → 30 + lengthRatio bonus
 */
function scoreToken(haystack: string, q: string): number {
  if (!q) return 0;
  const h = normalize(haystack);
  if (!h) return 0;
  if (h === q) return 100;
  const idx = h.indexOf(q);
  if (idx === -1) return 0;
  const lengthRatio = q.length / h.length; // 0..1 — closer is better
  if (idx === 0) return 70 + lengthRatio * 20;
  // bonus when the match starts at a word boundary (after space/·/-/—)
  const prev = h[idx - 1];
  if (prev === " " || prev === "-" || prev === "·" || prev === "—" || prev === "/") {
    return 55 + lengthRatio * 15;
  }
  return 30 + lengthRatio * 15;
}

/**
 * Best score across all of an item's searchable tokens (multilingual labels,
 * ISO codes, slugs). Returns 0 when nothing matches.
 */
export function scoreItem(tokens: (string | undefined)[], rawQuery: string): number {
  const q = normalize(rawQuery);
  if (!q) return 0;
  let best = 0;
  for (const tok of tokens) {
    if (!tok) continue;
    const s = scoreToken(tok, q);
    if (s > best) best = s;
  }
  return best;
}
