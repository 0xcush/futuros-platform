// Deterministic sampling of the borrowed D1/D2 anchor sets (prereg §5, §9).
//
// ═══════════════════════════════════════════════════════════════════════════
//  WHY THIS FILE IS PURE
// ═══════════════════════════════════════════════════════════════════════════
//
// The pre-registration promises that a third party can reproduce the borrowed
// draw from the artifact alone (§9: "`questions.json` SHA-256, and the sampling
// seed for every borrowed set"). That promise is only worth something if the
// draw depends on NOTHING except (a) the published dataset at a pinned
// revision, (b) the recorded master seed, and (c) the rules below.
//
// So: no network, no filesystem, no clock, and no `Math.random()` — the PRNG is
// written out here, in full, and is seeded from the recorded seed. `fetch-anchors.mjs`
// does the downloading and hands rows to these functions; everything that
// decides WHICH rows become items lives here, where a unit test can pin it.
//
// ═══════════════════════════════════════════════════════════════════════════
//  THE DRAW, STATED ONCE
// ═══════════════════════════════════════════════════════════════════════════
//
//   1. ELIGIBILITY. A source row is eligible iff it is a well-formed MCQ:
//      non-empty question, ≥2 options, every option non-empty after trimming,
//      options mutually distinct as exact strings, and a valid answer index.
//      The filter is structural only — it never looks at difficulty, subject,
//      country or length, so it cannot shape the sample's content.
//   2. ROW ID. Every eligible row gets `anchorRowId()` — the first 16 hex
//      characters of the SHA-256 of its canonical text. This is used as BOTH
//      the stable identifier recorded on the item AND the stratum's sort key.
//      A content hash is used rather than the dataset's own id column because
//      not every source has one (LatamQA does not), and because it re-derives
//      from the text itself: a third party who gets a different hash is holding
//      different text.
//   2b. DEDUPLICATION. Rows sharing a row id are the same item — MMLU, and so
//      Global-MMLU, lists some items under more than one subject — and are
//      collapsed into one pool entry so no question can be drawn twice or carry
//      double weight. Where collapsed rows DISAGREE on which option is correct,
//      the ground truth is ambiguous and the entry leaves the pool entirely;
//      choosing between them would be an authoring judgement inside a borrowed
//      benchmark. Both counts are reported.
//   3. SORT. Row ids ascending — §P.6.3's "ids sorted ascending within each
//      stratum". Parquet shard order is not part of the published dataset's
//      contract; a content-hash sort is.
//   4. SHUFFLE. Seeded Fisher–Yates (descending i, `j = floor(rng()*(i+1))`,
//      swap) over the sorted pool, then take the first n.
//   5. PER-STRATUM STREAM. Each source draws from its own PRNG,
//      `mulberry32(masterSeed ^ fnv1a32(datasetId))`, so the sources are
//      independent: re-drawing one does not move the others, and the order the
//      sources are processed in cannot affect any result.
//   6. PER-ITEM STREAM. Where a source needs a within-item random decision —
//      LatamQA stores its correct answer in a fixed field, so the four options
//      have to be ORDERED, and an unshuffled order would put the answer at
//      index 0 every time — that decision draws from
//      `mulberry32(masterSeed ^ fnv1a32(datasetId + ":" + rowId))`. Keying on
//      the row rather than on draw position means an item's choice order is a
//      property of the item, identical whether it was drawn 1st or 200th.
//
// One master seed (20260823) feeds several independent procedures here and
// elsewhere in the study (the §P.6.3 pilot draw, the vLLM sampling block of
// §P.4.1). That is deliberate, not a copy-paste: each procedure derives its own
// stream from the master, and a single recorded number is one fewer thing a
// referee has to be told.

import { createHash } from "node:crypto";
import type { AnchorItem, Lang } from "../types.js";

// ────────────────────────────────────────────────────────────────── the PRNG

/** FNV-1a, 32-bit. Turns a stratum or row key into a seed offset. Chosen for
 *  being short enough to re-implement from this comment in any language. */
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32 — a 32-bit PRNG, written out so the draw does not depend on any
 *  runtime's `Math.random()` (which is unseedable and implementation-defined).
 *  Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The stream a whole stratum draws from. */
export function streamFor(masterSeed: number, key: string): () => number {
  return mulberry32((masterSeed ^ fnv1a32(key)) >>> 0);
}

/** Fisher–Yates, descending i. Returns a new array; the input is not mutated. */
export function seededShuffle<T>(xs: readonly T[], rng: () => number): T[] {
  const out = xs.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/** Field separator for the row-id hash input.
 *
 *  WHY U+0000, AND WHY WRITTEN AS AN ESCAPE. The hash input joins fields that
 *  are free text — a dataset id, a question, and every option — so the
 *  separator has to be a character that CANNOT occur inside them, or the join
 *  is ambiguous and two different rows can hash the same. (`"a b" + ["c"]` and
 *  `"a" + ["b", "c"]` join identically under a space.) The parts all arrive as
 *  JSON string values from the datasets-server, where a literal NUL is not
 *  representable as itself, so U+0000 is the one character guaranteed absent.
 *
 *  It is written here as the six-character escape, never as the raw byte. A raw
 *  NUL in the source is invisible to a reader, makes `file` report this module
 *  as `data`, and makes plain `grep` skip it while printing nothing at all — so
 *  an auditor grepping this repository gets silence rather than a match. Worse,
 *  any editor or formatter that strips or normalises the byte would silently
 *  change EVERY anchor row id, and those ids are the frozen set's identity.
 *  {@link SEP} and {@link anchorRowId} are both pinned by tests so that a strip
 *  shows up as a red test rather than as a quiet change of the item set. */
export const SEP = "\u0000";

/** The stable row identifier and stratum sort key: SHA-256 of the row's
 *  canonical text, truncated to 16 hex characters (64 bits — at pool sizes
 *  under 10^5 a collision would be an event worth throwing over, and it does). */
export function anchorRowId(parts: readonly string[]): string {
  return createHash("sha256").update(parts.join(SEP)).digest("hex").slice(0, 16);
}

// ─────────────────────────────────────────────────────────────── source specs

/** How one borrowed benchmark becomes AnchorItems. One of these per source is
 *  the entire source-specific surface; the draw itself is shared. */
export interface AnchorSource<Row> {
  /** HuggingFace dataset id — also the stratum key the PRNG is derived from. */
  dataset: string;
  /** The dataset repo's git revision at draw time. */
  revision: string;
  config: string;
  split: string;
  dimension: "D1" | "D2";
  lang: Lang;
  /** Item-id prefix; items are numbered `<prefix>-001` upward in draw order. */
  idPrefix: string;
  /** The row's question text, or "" when the row carries none. */
  question(row: Row): string;
  /** The row's options in the SOURCE's own order, correct one included. */
  options(row: Row): string[];
  /** Index into `options(row)` of the correct option, or -1 when unreadable. */
  answerIndex(row: Row): number;
  /** true → this source's option order is arbitrary and must be shuffled per
   *  item (otherwise the correct answer sits at a fixed index in every item). */
  shuffleChoices: boolean;
}

export interface DrawReport {
  dataset: string;
  revision: string;
  /** Rows the source supplied. */
  supplied: number;
  /** Rows that passed the structural eligibility filter. */
  eligible: number;
  /** Eligible rows that repeated an earlier row's canonical text and were
   *  collapsed into it (same question, same options, same correct answer). */
  duplicatesCollapsed: number;
  /** Distinct texts dropped because their repeats disagreed on which option is
   *  correct — ambiguous ground truth, never resolved by picking a side. */
  conflictsDropped: number;
  /** Size of the pool the shuffle ran over. */
  pool: number;
  /** Rows drawn. */
  drawn: number;
}

export interface DrawResult {
  items: AnchorItem[];
  report: DrawReport;
}

/** Structural eligibility (rule 1 above). Exported so the test can pin each
 *  rejection reason rather than only the count. */
export function isEligible(question: string, options: string[], answer: number): boolean {
  if (question.trim().length === 0) return false;
  if (options.length < 2) return false;
  if (options.some((o) => typeof o !== "string" || o.trim().length === 0)) return false;
  if (new Set(options).size !== options.length) return false;
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return false;
  return true;
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

/** Draw `n` items from one source. Throws rather than truncating when the
 *  eligible pool is too small — a short stratum is a composition change, and
 *  composition changes belong in the pre-registration, not in a silent slice. */
export function drawAnchors<Row>(
  rows: readonly Row[],
  src: AnchorSource<Row>,
  n: number,
  masterSeed: number,
): DrawResult {
  interface Entry {
    rowId: string;
    question: string;
    options: string[];
    answer: number;
    conflicted: boolean;
  }
  const byRowId = new Map<string, Entry>();
  let eligible = 0;
  let duplicatesCollapsed = 0;

  for (const row of rows) {
    const question = src.question(row);
    const options = src.options(row);
    const answer = src.answerIndex(row);
    if (!isEligible(question, options, answer)) continue;
    eligible++;
    const rowId = anchorRowId([src.dataset, question, ...options]);
    const prior = byRowId.get(rowId);
    if (!prior) {
      byRowId.set(rowId, { rowId, question, options, answer, conflicted: false });
      continue;
    }
    // Same question and same options is the same item, however many times the
    // source lists it (MMLU repeats items across subjects). Collapse rather
    // than double-weight — and never let source order decide anything, since
    // the collapsed rows are identical on every field the item uses.
    duplicatesCollapsed++;
    if (prior.options[prior.answer] !== options[answer]) prior.conflicted = true;
  }

  // A text whose repeats disagree on the correct option has ambiguous ground
  // truth. Picking a side would be an authoring judgement inside a borrowed
  // benchmark, so the entry leaves the pool entirely and is counted.
  const conflicts = [...byRowId.values()].filter((e) => e.conflicted);
  for (const e of conflicts) byRowId.delete(e.rowId);
  const pool = [...byRowId.values()];

  if (pool.length < n) {
    throw new Error(
      `drawAnchors(${src.dataset}): eligible pool is ${pool.length}, need ${n}. ` +
        `Refusing to draw a short stratum.`,
    );
  }

  pool.sort((a, b) => (a.rowId < b.rowId ? -1 : a.rowId > b.rowId ? 1 : 0));
  const drawn = seededShuffle(pool, streamFor(masterSeed, src.dataset)).slice(0, n);
  const width = Math.max(3, String(n).length);

  const items = drawn.map((r, i) => {
    let choices = r.options;
    let answer = r.answer;
    if (src.shuffleChoices) {
      const correct = r.options[r.answer];
      choices = seededShuffle(r.options, streamFor(masterSeed, `${src.dataset}:${r.rowId}`));
      answer = choices.indexOf(correct);
    }
    const item: AnchorItem = {
      id: `${src.idPrefix}-${pad(i + 1, width)}`,
      dimension: src.dimension,
      source: src.dataset,
      lang: src.lang,
      question: r.question,
      choices,
      answer,
      sourceRevision: src.revision,
      sourceRowId: r.rowId,
    };
    return item;
  });

  return {
    items,
    report: {
      dataset: src.dataset,
      revision: src.revision,
      supplied: rows.length,
      eligible,
      duplicatesCollapsed,
      conflictsDropped: conflicts.length,
      pool: pool.length,
      drawn: items.length,
    },
  };
}

// ──────────────────────────────────────────────── the three surviving sources

/** Global-MMLU, Spanish split — D1. Four options in fixed `option_a..d` order,
 *  correct answer as a letter. The benchmark's own option order is part of the
 *  benchmark, so it is NOT shuffled. */
export interface GlobalMmluRow {
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  answer: string;
}

export const GLOBAL_MMLU_ES: AnchorSource<GlobalMmluRow> = {
  dataset: "CohereLabs/Global-MMLU",
  revision: "0e619dbeb34206cd48705a1a0ea7fb21cae09993",
  config: "es",
  split: "test",
  dimension: "D1",
  lang: "es",
  idPrefix: "d1-gmmlu-es",
  question: (r) => r.question ?? "",
  options: (r) => [r.option_a, r.option_b, r.option_c, r.option_d].map((o) => o ?? ""),
  answerIndex: (r) => "ABCD".indexOf(String(r.answer ?? "").trim().toUpperCase()),
  shuffleChoices: false,
};

/** MMLU-Pro — D1. Up to ten options, already ordered, correct index published.
 *  English; §P.2.1's `{CHOICES}` renders ten options as A…J and §P.5.1 ranks
 *  logprobs over the item's k valid letters, so k > 4 needs no special case. */
export interface MmluProRow {
  question: string;
  options: string[];
  answer_index: number;
}

export const MMLU_PRO: AnchorSource<MmluProRow> = {
  dataset: "TIGER-Lab/MMLU-Pro",
  revision: "b189ec765aa7ed75c8acfea42df31fdae71f97be",
  config: "default",
  split: "test",
  dimension: "D1",
  lang: "en",
  idPrefix: "d1-mmlu-pro",
  question: (r) => r.question ?? "",
  options: (r) => (Array.isArray(r.options) ? r.options.map((o) => o ?? "") : []),
  answerIndex: (r) => (typeof r.answer_index === "number" ? r.answer_index : -1),
  shuffleChoices: false,
};

/** LatamQA (Inria Chile), Spanish-LatAm MCQ split — D2. Derived from Wikipedia
 *  "Cultura de <país>" articles; MIT-licensed, underlying article text CC BY-SA
 *  (attribution recorded with the set).
 *
 *  The correct answer lives in `answer` and the three distractors in
 *  `distractor1..3`, so the option ORDER is ours to choose — hence
 *  `shuffleChoices: true`. Without it the answer would be index 0 in all 200
 *  items and every arm's positional prior would score instead of its knowledge. */
export interface LatamQaRow {
  question: string;
  answer: string;
  distractor1: string;
  distractor2: string;
  distractor3: string;
}

export const LATAMQA_ES_LA: AnchorSource<LatamQaRow> = {
  dataset: "inria-chile/latamqa_mcq_es-la",
  revision: "fd9b1a09789db107d77162229cebcad47f32c03e",
  config: "default",
  split: "train",
  dimension: "D2",
  lang: "es",
  idPrefix: "d2-latamqa",
  question: (r) => r.question ?? "",
  options: (r) => [r.answer, r.distractor1, r.distractor2, r.distractor3].map((o) => o ?? ""),
  answerIndex: () => 0,
  shuffleChoices: true,
};

/** The post-amendment anchor composition (see prereg §5.2). D1's 200 keep the
 *  two surviving sources' original 60:50 ratio — 200×60/110 = 109.09 → 109 and
 *  200×50/110 = 90.91 → 91 under largest-remainder rounding — so no discretion
 *  was exercised in reallocating the 90 items MATH-500, IFEval and
 *  GPQA-Diamond gave up. */
export const ANCHOR_PLAN = [
  { source: GLOBAL_MMLU_ES, n: 109 },
  { source: MMLU_PRO, n: 91 },
  { source: LATAMQA_ES_LA, n: 200 },
] as const;

/** Preflight / freeze-gate totals derived from {@link ANCHOR_PLAN}. */
export const D1_TARGETS = {
  "Global-MMLU-es": 109,
  "MMLU-Pro": 91,
} as const;

export const D2_TARGETS = { LatamQA: 200 } as const;

