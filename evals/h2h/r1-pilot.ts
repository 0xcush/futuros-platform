// R1 — the arm-A difficulty-floor pilot (prereg §5.1 rule R1).
//
// ═══════════════════════════════════════════════════════════════════════════
//  WHY THIS FILE DOES **NOT** CALL assertGatesBeforeGeneration()
// ═══════════════════════════════════════════════════════════════════════════
//
// `orchestrate.assertGatesBeforeGeneration()` refuses ANY generation while the
// pre-registration is unlocked. R1 is the one thing in the protocol that MUST
// generate before the lock, because R1 is an *item-authoring* check whose whole
// job is to decide whether the item set may be frozen at all:
//
//   prereg §5.1 R1 — "On a 20-item pilot **scored before the lock**, arm A
//   (Claude bare) must answer correctly on ≥40% of D3 items and ≥40% of D4
//   items. A set below the floor is rejected and re-authored. The pilot scores
//   are published with the lock."
//
//   prereg §P.6.3 — "Overlap with the R1 arm-A difficulty pilot is permitted
//   and disclosed."
//
// So the exemption is real, narrow and pre-registered — not a shortcut. It is
// also BOUNDED, and {@link assertR1PreLockWindow} enforces the boundary: R1 may
// only run while PREREGISTRATION.md §5 still carries the `<TO BE WRITTEN AT
// FREEZE>` placeholder. The moment a real 64-hex questions.json hash is written
// into §5, the freeze has happened, R1's window has CLOSED, and any further
// generation is scored generation that must go through the normal gate. Running
// this driver after the freeze is refused loudly rather than waved through.
//
// R1 produces NO study result. Nothing here enters the 17-test primary family.
// Its only output is a PASS/FAIL on the item set, published with the lock.
//
// ═══════════════════════════════════════════════════════════════════════════
//
// Usage:
//   bun evals/h2h/r1-pilot.ts                 # DRY RUN — zero network calls
//   bun evals/h2h/r1-pilot.ts --live          # spends money
//   bun evals/h2h/r1-pilot.ts --rescore       # re-derive the verdict from the
//                                             # artifact on disk; never networks
//   bun evals/h2h/r1-pilot.ts --seed=20260823 --pool=scorable

import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runArm, type RunArmOpts } from "./arms/ab.js";
import { scoreItem } from "./score/accuracy.js";
import { activeProviderInfo, chatApiKey } from "../../server/chat/provider.js";
import type { Dimension, JobTask, Lang, QuestionSet } from "./types.js";

// ───────────────────────────────────────────────────────────────── constants

/** The two dimensions R1 measures. D6 (abstention) is out of scope: its
 *  outcome is a fabrication cell, not a numeric-accuracy hit, so a 40% "correct"
 *  floor is not defined for it. */
export const R1_DIMENSIONS = ["D3", "D4"] as const;
export type R1Dimension = (typeof R1_DIMENSIONS)[number];

/** 10 per dimension → the 20-item pilot §5.1 specifies. */
export const R1_PER_DIMENSION = 10;

/** Band edges from prereg §5.1 R1.b. Not adjustable at the CLI on purpose.
 *
 *    rate <  R1_FLOOR                → FAIL          (set rejected, re-author)
 *    R1_FLOOR ≤ rate ≤ R1_CLEAR      → INCONCLUSIVE  (set NOT cleared)
 *    rate >  R1_CLEAR                → CLEAR         (set cleared for the lock)
 *
 *  Both edges are INCLUSIVE to the middle band: R1.b bands `0.40 – 0.50` as
 *  "inclusive", so an exact 0.40 and an exact 0.50 are both INCONCLUSIVE. The
 *  band exists because R1 generates under conditions MORE PERMISSIVE than the
 *  study (no §P template, 8192-token ceiling — see R1.b), which biases arm A's
 *  measured rate upward; a rate that only just clears the old floor is
 *  therefore not evidence the study's stricter framing will clear it. */
export const R1_FLOOR = 0.4;
export const R1_CLEAR = 0.5;

/** The three-state per-dimension outcome. Replaces the boolean R1 shipped
 *  with: a boolean cannot distinguish "arm A is too weak, re-author" from
 *  "arm A is in the band where this pilot cannot tell". */
export type R1Band = "FAIL" | "INCONCLUSIVE" | "CLEAR";

/** Worst-to-best, so an overall verdict is the minimum over dimensions. */
const BAND_RANK: Record<R1Band, number> = { FAIL: 0, INCONCLUSIVE: 1, CLEAR: 2 };

/**
 * Map a measured rate onto the §5.1 R1.b bands.
 *
 * `null` (nothing scorable) maps to INCONCLUSIVE, not FAIL. The R1.b table is
 * defined over RATES, so a dimension with an empty denominator falls outside
 * it entirely and has to be placed by its consequence: FAIL means "re-author
 * the items", and a dimension where every call errored says nothing whatever
 * about item difficulty — the fix is to re-run, which is precisely
 * INCONCLUSIVE's consequence. Either way the dimension is NOT cleared.
 */
export function bandFor(rate: number | null): R1Band {
  if (rate === null) return "INCONCLUSIVE";
  if (rate < R1_FLOOR) return "FAIL";
  return rate > R1_CLEAR ? "CLEAR" : "INCONCLUSIVE";
}

/** The seed §P.6.3 records for the pre-lock stratified draws. */
export const R1_DEFAULT_SEED = 20260823;

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_QUESTIONS = resolve(HERE, "questions/seed.json");
const DEFAULT_PREREG = resolve(HERE, "prereg/PREREGISTRATION.md");
const DEFAULT_OUT = resolve(HERE, "manifest/r1-pilot-result.json");

// ───────────────────────────────────────────────────── the pre-lock window gate

/** Mirrors lock.ts's FREEZE_LINE_RE (not exported there; duplicated rather than
 *  widening lock.ts's surface for a pre-lock-only caller). */
const FREEZE_LINE_RE = /`?questions\.json`?\s+SHA-256\s*=\s*`?([^`\r\n]+?)`?(?:\s|$)/;

export class R1WindowClosed extends Error {
  constructor(message: string) {
    super(message);
    this.name = "R1WindowClosed";
  }
}

/**
 * The bounded form of R1's §11 exemption from {@link
 * import("./orchestrate.js").assertGatesBeforeGeneration}.
 *
 * R1 generates BEFORE the lock by design, so the normal "refuse without a lock"
 * gate cannot apply. What replaces it is the dual condition: refuse ONCE THE
 * FREEZE HAS HAPPENED. §5's freeze line still holding a placeholder is the
 * machine-checkable definition of "pre-lock" that lock.ts itself uses.
 *
 * @throws {R1WindowClosed} when §5 embeds a real 64-hex questions.json hash.
 */
export function assertR1PreLockWindow(preregText: string): void {
  const embedded = FREEZE_LINE_RE.exec(preregText)?.[1]?.trim();
  if (embedded && /^[0-9a-f]{64}$/.test(embedded)) {
    throw new R1WindowClosed(
      `refusing to run the R1 pilot: PREREGISTRATION.md §5 already embeds a frozen ` +
        `questions.json hash (${embedded.slice(0, 12)}…), so the question set is FROZEN and ` +
        `R1's pre-lock window has closed. R1 exists to decide whether the set may be frozen; ` +
        `running it after the freeze would be scored generation against a locked instrument, ` +
        `which must go through assertGatesBeforeGeneration(), not through R1's §5.1/§P.6.3 exemption.`,
    );
  }
}

// ──────────────────────────────────────────────────────────────────── the PRNG

/** mulberry32 — 32-bit, seedable, no dependencies, identical output on every
 *  platform and every run. Written out here rather than pulled from a package
 *  because the draw has to be reproducible by a third party from this file
 *  alone. `Math.random()` is unusable: an unreproducible draw is not a
 *  pre-registered draw. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates over a COPY, driven by {@link mulberry32}. The caller sorts the
 *  input first, so the result depends only on the item ids and the seed — never
 *  on the order rows happen to sit in the JSON file. */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  const rand = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Derive an independent per-dimension seed from the recorded run seed, so the
 *  D3 draw cannot shift when the D4 pool changes (and vice versa). */
export function dimensionSeed(seed: number, dimension: string): number {
  let h = seed >>> 0;
  for (const ch of dimension) h = (Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0);
  return h >>> 0;
}

/** ISO3 country slug carried by every item id: `d3-reg-bra-001` → `bra`,
 *  `ht-d4-bra-019` → `bra`. It is the segment before the trailing ordinal.
 *  Ids that do not fit the convention fall back to the whole id, which makes
 *  them their own "country" — spread-neutral, never silently merged. */
export function countryOf(id: string): string {
  const parts = id.split("-");
  const candidate = parts.length >= 2 ? parts[parts.length - 2] : "";
  return /^[a-z]{3}$/i.test(candidate) ? candidate.toLowerCase() : id;
}

// ─────────────────────────────────────────────────────────────────── sampling

/** Which items are eligible for the draw.
 *
 *  `"scorable"` (DEFAULT) — only items carrying an `expectedValue`. This is the
 *  load-bearing choice in this file and the one a reviewer should challenge
 *  first. `scoreItem` returns `correct: null` for an item with no
 *  `expectedValue`, and prereg §6 says such an item "is not scored on numeric
 *  accuracy" at all. In the authored set only 28 of 75 D3 items and 17 of 44 D4
 *  items carry one, so an unrestricted draw would yield roughly 4 scorable
 *  items per dimension out of 10 — an R1 verdict resting on a denominator of ~4
 *  is not a difficulty floor, it is noise. Restricting the pool makes R1
 *  measure the thing R1 names: whether arm A can hit the ground-truth figure.
 *
 *  `"all"` — draw from every item of the dimension. Kept because it is the
 *  literal reading of "10 D3 items and 10 D4 items", and because the drop
 *  accounting must be exercised on real nulls, not only on generation errors.
 */
export type R1PoolRule = "scorable" | "all";

export interface R1SampleOptions {
  poolRule?: R1PoolRule;
  perDimension?: number;
}

export interface R1Sample {
  seed: number;
  poolRule: R1PoolRule;
  perDimension: number;
  /** All selected items, D3 block then D4 block, each in draw order. */
  items: JobTask[];
  byDimension: Record<R1Dimension, JobTask[]>;
  /** Eligible-pool size per dimension, recorded so the draw is auditable. */
  poolSizes: Record<R1Dimension, number>;
}

/** The subset of a QuestionSet this file needs (keeps fixtures cheap). */
export interface R1QuestionSource {
  jobTasks: JobTask[];
}

/**
 * Why a D3/D4 row looks like a multiple-choice item. Empty → it is free-text.
 *
 * CONTRACT NOTE. `box/runner.mjs`'s `validateQuestions` now requires every row
 * of the FLAT BOX PAYLOAD (`questions.json`, arms C/D) to declare
 * `type: "mcq" | "open"`, with `choices`/`optionLetters` on the MCQ rows. That
 * contract governs the rendered box payload, NOT the `QuestionSet` this file
 * reads: R1 loads `questions/seed.json` directly and never calls
 * `validateQuestions`, and `types.ts` puts no `type` on `JobTask`. So R1 does
 * not require the field, and an ABSENT `type` is treated as "open" — which is
 * what every D3/D4 job-task is.
 *
 * What R1 does refuse is an EXPLICIT MCQ row in D3/D4. `runPilot` scores with
 * `scoreItem`, the §P.5.3 free-text numeric rule; an MCQ item scored that way
 * emits no matching material figure, silently scores 0, and drags the arm-A
 * rate down — and that rate now decides FAIL vs INCONCLUSIVE vs CLEAR. An MCQ
 * needs §P.5.1 letter/logprob ranking (`scoreAnchor`, or the box's ranking
 * path), which this driver does not implement. Refusing loudly is the only
 * honest option; silently skipping would change the pool without saying so.
 */
export function mcqMarkersOn(task: JobTask): string[] {
  const row = task as JobTask & { type?: unknown; choices?: unknown; optionLetters?: unknown };
  const markers: string[] = [];
  if (row.type !== undefined && row.type !== "open") {
    markers.push(`type=${JSON.stringify(row.type)}`);
  }
  // An MCQ smuggled in without the tag: the options are the giveaway.
  if (row.choices !== undefined) markers.push("carries `choices`");
  if (row.optionLetters !== undefined) markers.push("carries `optionLetters`");
  return markers;
}

/** Refuse a dimension whose rows are not all free-text. */
export function assertFreeTextRows(tasks: readonly JobTask[], dimension: string): void {
  const bad = tasks
    .map((t) => ({ id: t.id, markers: mcqMarkersOn(t) }))
    .filter((r) => r.markers.length > 0);
  if (!bad.length) return;
  throw new Error(
    `sampleR1Items: ${bad.length} ${dimension} row(s) are multiple-choice, not free-text ` +
      `(${bad.map((b) => `${b.id}: ${b.markers.join(", ")}`).join("; ")}). R1 scores with scoreItem, ` +
      `the §P.5.3 free-text numeric rule; an MCQ scored that way emits no matching figure and silently ` +
      `scores 0, which would drag arm A's rate across a §5.1 R1.b band edge. MCQ items need §P.5.1 ` +
      `letter/logprob ranking, which this driver does not implement — move them out of D3/D4, or extend ` +
      `the driver deliberately.`,
  );
}

/**
 * STRATIFICATION RULE, stated in full because R3 is checkable ex post:
 *
 *   1. Eligible pool = items of the dimension, filtered by {@link R1PoolRule}.
 *   2. Sort the pool by id ascending — a total order independent of file layout.
 *   3. Seeded Fisher–Yates shuffle at `dimensionSeed(seed, dimension)`.
 *   4. Group the shuffled pool by language; order the groups by descending pool
 *      size, ties broken by language code ascending (a total order).
 *   5. Round-robin one item from each language group in that order until the
 *      quota is filled, skipping exhausted groups. Within a group take the
 *      first item whose COUNTRY has not been used yet; if every remaining item
 *      repeats a country, take the first remaining item.
 *
 * Step 5 is the whole of "respect R3's spirit where cheap": round-robin
 * guarantees every language present in the pool appears before any language
 * repeats, and the country preference spreads the draw across jurisdictions
 * instead of clustering. It deliberately does NOT reproduce R3's exact
 * ES 60 / PT 20 / EN 20 mix — R3 constrains the FULL AUTHORED SET, not this
 * 20-item pilot, and the scorable D4 pool contains zero PT items, so the exact
 * mix is unreachable there. Approximating it would mean silently reweighting a
 * pre-registered quota; spreading instead is honest and reproducible.
 *
 * Throws when a dimension's pool cannot fill the quota — a short pilot would
 * change R1's denominator without saying so.
 */
export function sampleR1Items(
  source: R1QuestionSource,
  seed: number = R1_DEFAULT_SEED,
  opts: R1SampleOptions = {},
): R1Sample {
  if (!Number.isInteger(seed)) throw new Error(`sampleR1Items: seed must be an integer, got ${seed}`);
  const poolRule = opts.poolRule ?? "scorable";
  const perDimension = opts.perDimension ?? R1_PER_DIMENSION;

  const byDimension = {} as Record<R1Dimension, JobTask[]>;
  const poolSizes = {} as Record<R1Dimension, number>;

  for (const dimension of R1_DIMENSIONS) {
    const ofDimension = source.jobTasks.filter((t) => t.dimension === dimension);
    // Checked on the WHOLE dimension, not just the eligible pool: an MCQ row
    // sitting in D3/D4 breaks R1's premise whether or not it was drawable.
    assertFreeTextRows(ofDimension, dimension);

    const pool = ofDimension
      .filter((t) => poolRule === "all" || t.expectedValues.length > 0)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    poolSizes[dimension] = pool.length;

    if (pool.length < perDimension) {
      throw new Error(
        `sampleR1Items: ${dimension} pool holds ${pool.length} eligible item(s) under poolRule ` +
          `"${poolRule}" but R1 needs ${perDimension}. Re-author the set or run with ` +
          `poolRule "all" — never silently shorten the pilot.`,
      );
    }

    byDimension[dimension] = drawSpread(
      seededShuffle(pool, dimensionSeed(seed, dimension)),
      perDimension,
    );
  }

  return {
    seed,
    poolRule,
    perDimension,
    items: R1_DIMENSIONS.flatMap((d) => byDimension[d]),
    byDimension,
    poolSizes,
  };
}

/** Steps 4–5 of the stratification rule. `shuffled` is already in draw order. */
function drawSpread(shuffled: readonly JobTask[], quota: number): JobTask[] {
  const groups = new Map<Lang, JobTask[]>();
  for (const item of shuffled) {
    const g = groups.get(item.lang);
    if (g) g.push(item);
    else groups.set(item.lang, [item]);
  }
  const order = [...groups.keys()].sort((a, b) => {
    const d = groups.get(b)!.length - groups.get(a)!.length;
    return d !== 0 ? d : a < b ? -1 : 1;
  });

  const picked: JobTask[] = [];
  const usedCountries = new Set<string>();
  while (picked.length < quota) {
    let progressed = false;
    for (const lang of order) {
      if (picked.length >= quota) break;
      const group = groups.get(lang)!;
      if (!group.length) continue;
      let idx = group.findIndex((t) => !usedCountries.has(countryOf(t.id)));
      if (idx === -1) idx = 0;
      const [item] = group.splice(idx, 1);
      usedCountries.add(countryOf(item.id));
      picked.push(item);
      progressed = true;
    }
    // Unreachable while pool >= quota (sampleR1Items guarantees it), but a
    // silent infinite loop is a worse failure than a loud one.
    if (!progressed) break;
  }
  return picked;
}

// ──────────────────────────────────────────────────────────────────── scoring

// ────────────────────────────────────────────── retry policy (prereg §P.4.3.c)

/** §P.4.3.c: "a fixed cap of 2". Three attempts total. */
export const R1_RETRY_CAP = 2;

/** §P.4.3.c: "exponential backoff of 1s then 4s", deliberately identical to the
 *  arms-A/B policy in the run manifest's `retryPolicies`, so R1 introduces no
 *  second undisclosed policy. Indexed by retry number (0-based). */
export const R1_RETRY_BACKOFF_MS: readonly number[] = [1_000, 4_000];

/** §P.4.3.c, verbatim enough to publish inside the artifact. */
export const R1_RETRY_POLICY_NOTE =
  "prereg §P.4.3.c: transport failures only (timeout, connection error, HTTP 5xx, HTTP 429), " +
  `fixed cap of ${R1_RETRY_CAP}, exponential backoff 1s then 4s — identical to the arms-A/B policy ` +
  "in the run manifest's retryPolicies. Never retried: any completed generation however poor, " +
  "prompt_too_long, and any 4xx other than 429. The drop rule is unchanged: an item still failing " +
  "after the cap is dropped and counted, never zero-filled; retries only reduce how often that fires.";

/** §P.4.3.b: the SDK retries below us and does not report how often. */
export const R1_SDK_RETRY_NOTE =
  "prereg §P.4.3.b: arms/ab.ts sets the Anthropic SDK's own maxRetries: 2 via CLIENT_OPTS, so some " +
  "transient failures are retried BELOW this driver. The SDK exposes no retry count, so the number " +
  "of SDK-level retries is NOT OBSERVABLE here and is recorded as null rather than folded into the " +
  "driver count — a single conflated number would misstate both. Note also that the 20s CLIENT_OPTS " +
  "timeout bounds connect plus time-to-first-token only, so a slow-first-token abort reaches this " +
  "driver WITHOUT the SDK having classified it as retryable.";

export interface RetryDecision {
  retryable: boolean;
  /** Why, in words — copied into the artifact when an item is finally dropped. */
  reason: string;
}

/**
 * Classify a thrown generation failure under §P.4.3.c.
 *
 * Only reached when `runArm` THROWS. A completed generation never throws, so
 * "never retry a completed generation however poor" holds structurally rather
 * than by a check here.
 */
export function classifyFailure(err: unknown): RetryDecision {
  const e = err as { status?: unknown; name?: unknown; message?: unknown } | null;
  const message = typeof e?.message === "string" ? e.message : String(err);
  const name = typeof e?.name === "string" ? e.name : "";

  // `prompt_too_long` is deterministic — the same request fails identically
  // every time, so a retry only burns money. Named explicitly (rather than
  // left to the 4xx rule) because it is the one the prereg calls out.
  if (/prompt is too long|prompt_too_long/i.test(message)) {
    return { retryable: false, reason: "prompt_too_long — deterministic, never retried (§P.4.3.c)" };
  }

  const status = typeof e?.status === "number" ? e.status : undefined;
  if (status !== undefined) {
    if (status === 429) return { retryable: true, reason: `HTTP 429 rate limit` };
    if (status >= 500) return { retryable: true, reason: `HTTP ${status} server error` };
    if (status >= 400) {
      return { retryable: false, reason: `HTTP ${status} — a 4xx other than 429 is never retried (§P.4.3.c)` };
    }
  }

  // Transport, by SDK error class or by message. The 2026-08-24 drop arrived as
  // a bare "The operation timed out." — a slow-first-token abort, which per
  // §P.4.3.b the SDK does NOT treat as retryable, so it must be caught here.
  if (/^APIConnection(Timeout)?Error$/.test(name) || /TimeoutError|AbortError|FetchError/.test(name)) {
    return { retryable: true, reason: `transport failure (${name})` };
  }
  if (/timed out|timeout|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|socket hang up|network|fetch failed/i.test(message)) {
    return { retryable: true, reason: `transport failure (${message})` };
  }

  // Anything unrecognised is NOT retried. Retrying an unknown failure is how a
  // deterministic bug turns into three times the spend and a denominator that
  // nobody can explain.
  return { retryable: false, reason: `unrecognised failure, not retried (${message})` };
}

/** Per-item retry accounting. The two layers are reported SEPARATELY, never
 *  summed — see {@link R1_SDK_RETRY_NOTE}. */
export interface R1Retries {
  /** Retries this driver performed under §P.4.3.c. */
  driver: number;
  /** Always null: the SDK exposes no count (§P.4.3.b). Present so a reader sees
   *  the layer exists and is unmeasured, rather than assuming `driver` is all. */
  sdk: null;
}

/** Why an item carries no usable score. Both are DROPPED FROM THE DENOMINATOR
 *  and counted here — never zero-filled. Zero-filling an unscorable item would
 *  credit R1 with a wrong answer arm A never gave, which is the exact failure
 *  mode this rule exists to prevent (orchestrate.ts, prereg §6). */
export type R1DropReason = "no-expected-value" | "generation-error";

export interface R1ItemRecord {
  id: string;
  dimension: R1Dimension;
  lang: Lang;
  country: string;
  /** 0 | 1 from `scoreItem`; null when unscorable. */
  correct: 0 | 1 | null;
  dropReason: R1DropReason | null;
  /** Present only when `dropReason` is "generation-error". */
  error?: string;
  /** Retry accounting (§P.4.3.c). Absent on runs that predate the policy. */
  retries?: R1Retries;
  /** Disclosure: a truncated answer is still SCORED, never dropped. */
  truncated?: boolean;
  answerChars?: number;
  materialFigures?: number;
}

export interface R1DimensionVerdict {
  dimension: R1Dimension;
  sampled: number;
  /** The denominator: items with a non-null `correct`. */
  scorable: number;
  correct: number;
  dropped: number;
  dropsByReason: Record<R1DropReason, number>;
  /** correct / scorable; null when scorable is 0 — a rate over an empty
   *  denominator is not 0, it is undefined, and printing 0 would read as a
   *  measured failure rather than as no measurement. */
  rate: number | null;
  /** §5.1 R1.b. Only "CLEAR" clears the dimension. */
  band: R1Band;
  /** Present only when the band was not decided by a measured rate. */
  reason?: string;
}

export interface R1Verdict {
  bands: { failBelow: number; clearAbove: number };
  dimensions: R1DimensionVerdict[];
  /** The minimum band across dimensions — CLEAR only when EVERY dimension is
   *  CLEAR (§5.1 R1.b: "Both dimensions must reach CLEAR independently"). */
  band: R1Band;
  /** What the operator must do next, in words, for the published artifact. */
  action: string;
}

export function verdictForDimension(
  records: readonly R1ItemRecord[],
  dimension: R1Dimension,
): R1DimensionVerdict {
  const rows = records.filter((r) => r.dimension === dimension);
  const scorableRows = rows.filter((r) => r.correct !== null);
  const correct = scorableRows.reduce((n, r) => n + (r.correct === 1 ? 1 : 0), 0);
  const dropsByReason: Record<R1DropReason, number> = {
    "no-expected-value": 0,
    "generation-error": 0,
  };
  for (const r of rows) if (r.dropReason) dropsByReason[r.dropReason] += 1;

  const scorable = scorableRows.length;
  const rate = scorable === 0 ? null : correct / scorable;
  return {
    dimension,
    sampled: rows.length,
    scorable,
    correct,
    dropped: rows.length - scorable,
    dropsByReason,
    rate,
    band: bandFor(rate),
    ...(rate === null
      ? { reason: `no scorable items in ${dimension} — every call was dropped, so nothing about item difficulty was measured` }
      : {}),
  };
}

export function computeVerdict(records: readonly R1ItemRecord[]): R1Verdict {
  const dimensions = R1_DIMENSIONS.map((d) => verdictForDimension(records, d));
  const band = dimensions.reduce<R1Band>(
    (worst, d) => (BAND_RANK[d.band] < BAND_RANK[worst] ? d.band : worst),
    "CLEAR",
  );
  const named = (b: R1Band) => dimensions.filter((d) => d.band === b).map((d) => d.dimension);
  const failed = named("FAIL");
  const inconclusive = named("INCONCLUSIVE");

  const parts: string[] = [];
  if (failed.length) {
    parts.push(
      `${failed.join(" and ")} ${failed.length > 1 ? "are" : "is"} below the ${pct(R1_FLOOR)} floor — FAIL: ` +
        `those items are REJECTED and MUST BE RE-AUTHORED before the lock`,
    );
  }
  if (inconclusive.length) {
    parts.push(
      `${inconclusive.join(" and ")} ${inconclusive.length > 1 ? "land" : "lands"} in the ` +
        `${pct(R1_FLOOR)}–${pct(R1_CLEAR)} INCONCLUSIVE band — NOT cleared: R1 generates under conditions more ` +
        `permissive than the study (§5.1 R1.b), so clearing requires re-running R1 under the study's matched ` +
        `framing once a §P template builder exists, or re-authoring`,
    );
  }

  return {
    bands: { failBelow: R1_FLOOR, clearAbove: R1_CLEAR },
    dimensions,
    band,
    action:
      band === "CLEAR"
        ? `R1 CLEAR: both dimensions exceed ${pct(R1_CLEAR)}. The item set is cleared for the lock (prereg §5.1 R1.b).`
        : `R1 ${band}: ${parts.join("; ")}. Do not freeze this set (prereg §5.1 R1.b).`,
  };
}

// ────────────────────────────────────────────────────────── provider identity

export interface R1Provider {
  /** "sovereign" | "openrouter" | "anthropic" — from activeProviderInfo(). */
  id: string;
  label: string;
  /** The model string `answerModel()` actually resolves to for this provider. */
  model: string;
  sovereign: boolean;
}

/**
 * The provider that WOULD serve (dry run) or DID serve (live) this pilot.
 *
 * Returns `null` when no key is configured. That is deliberate and it is the
 * whole point: `activeProviderInfo()` falls back to `{id:"anthropic"}` with no
 * key set, so reporting its output unconditionally would stamp the artifact
 * with a provider that never ran anything. R1's artifact is published with the
 * lock — a guessed provider in it is a false provenance claim.
 */
export function resolveProvider(): R1Provider | null {
  if (!chatApiKey()) return null;
  const info = activeProviderInfo();
  return { id: info.id, label: info.label, model: info.model, sovereign: info.sovereign };
}

/** Live-run precondition. */
export function requireProvider(): R1Provider {
  const p = resolveProvider();
  if (!p) {
    throw new Error(
      "refusing to run --live: no inference key is configured, so the provider that served the " +
        "run cannot be determined and the published artifact would carry a guessed provenance. " +
        "Set SOVEREIGN_INFERENCE_URL+SOVEREIGN_INFERENCE_KEY, OPENROUTER_API_KEY, or " +
        "ANTHROPIC_API_KEY and re-run.",
    );
  }
  return p;
}

// ─────────────────────────────────────────────────────────── cost projection

/** claude-sonnet-4-6 list price, USD per million tokens — the same basis
 *  `pilot.ts` projects the full run at. OpenRouter passes Anthropic's own
 *  pricing through for `anthropic/*` slugs, so one basis covers both routes;
 *  a sovereign endpoint bills nothing to us and is reported as such. */
const IN_PER_M = 3.0;
const OUT_PER_M = 15.0;

/** [ASSUMPTION] ~3.5 chars per token for ES/PT prose; ~4 for EN. 3.5 is the
 *  conservative (higher-token) reading and the set is ES-dominant. */
const CHARS_PER_TOKEN = 3.5;

/** [ASSUMPTION] arm A runs at ab.ts's default 8,192-token ceiling (see
 *  `runPilot`), but a bare job-task answer lands nowhere near it. 900 output
 *  tokens is the per-answer budget §P.4 uses for the NATIVE framing, which is
 *  the closest matched observation available pre-run. */
const ASSUMED_OUTPUT_TOKENS = 900;

export interface R1CostEstimate {
  items: number;
  inputTokens: number;
  outputTokens: number;
  usd: number;
  basis: string;
}

export function estimateCost(items: readonly JobTask[], provider: R1Provider | null): R1CostEstimate {
  const inputTokens = items.reduce((n, t) => n + Math.ceil(t.question.length / CHARS_PER_TOKEN), 0);
  const outputTokens = items.length * ASSUMED_OUTPUT_TOKENS;
  const billed = provider?.sovereign !== true;
  return {
    items: items.length,
    inputTokens,
    outputTokens,
    usd: billed ? (inputTokens * IN_PER_M + outputTokens * OUT_PER_M) / 1e6 : 0,
    basis: billed
      ? `claude-sonnet-4-6 list price ($${IN_PER_M}/$${OUT_PER_M} per Mtok), ${ASSUMED_OUTPUT_TOKENS} assumed output tokens/item`
      : "sovereign endpoint — no per-token billing to us",
  };
}

// ───────────────────────────────────────────────────────────────── the artifact

/** /1 → /2 when §5.1 R1.b replaced the boolean pass with the three-state band
 *  (a /1 reader would see `verdict.pass` missing and read the verdict as
 *  falsy). /2 → /3 when §P.4.3.c added per-item `retries`. */
export const R1_SCHEMA = "futuros-h2h-r1-pilot/3" as const;

/** Published inside the artifact so the record is self-contained about how its
 *  denominator was produced. */
export interface R1RetryPolicy {
  policy: string;
  cap: number;
  backoffMs: readonly number[];
  /** §P.4.3.b — the SDK layer exists and is unmeasured. */
  sdkRetriesObservable: false;
  sdkNote: string;
  /** false for a run that predates §P.4.3.c: its items carry no `retries`. */
  appliedToThisRun: boolean;
}

function retryPolicyFor(items: readonly R1ItemRecord[]): R1RetryPolicy {
  return {
    policy: R1_RETRY_POLICY_NOTE,
    cap: R1_RETRY_CAP,
    backoffMs: R1_RETRY_BACKOFF_MS,
    sdkRetriesObservable: false,
    sdkNote: R1_SDK_RETRY_NOTE,
    // Derived from the data, never asserted: a re-scored pre-policy run must
    // not claim a policy that was not in force when it generated.
    appliedToThisRun: items.some((i) => i.retries !== undefined),
  };
}

export interface R1Artifact {
  schema: typeof R1_SCHEMA;
  /** The §5.1/§P.6.3 exemption, restated in the published record so a reader of
   *  the artifact alone knows why this generation predates the lock. */
  preLockExemption: string;
  seed: number;
  poolRule: R1PoolRule;
  poolSizes: Record<string, number>;
  arm: "A";
  /** The 20 drawn ids, D3 block then D4 block, in draw order. */
  itemIds: string[];
  items: R1ItemRecord[];
  verdict: R1Verdict;
  /** How transport failures were handled, and what is unmeasured (§P.4.3). */
  retryPolicy: R1RetryPolicy;
  /** What actually served the run — never inferred. */
  model: string;
  provider: { id: string; label: string; sovereign: boolean };
  /** Disclosure: arm A's output ceiling, and the fact that the question was
   *  sent verbatim with no §P template wrapper. */
  generation: { maxTokens: number; promptTemplate: "none (verbatim question)" };
  /** When the GENERATION ran — never rewritten by a re-score. */
  generatedAt: string;
  /** Set when the verdict was re-derived from stored per-item results rather
   *  than from a fresh run. The per-item scores are untouched; only the
   *  verdict is recomputed under the current bands. */
  rescoredAt?: string;
  rescoredFrom?: string;
}

export const R1_EXEMPTION_NOTE =
  "Generated BEFORE the pre-registration lock, as prereg §5.1 rule R1 requires " +
  "(\"a 20-item pilot scored before the lock\") and §P.6.3 discloses. " +
  "orchestrate.assertGatesBeforeGeneration() is therefore NOT applicable to this run; " +
  "assertR1PreLockWindow() enforces the dual bound instead — R1 is refused once " +
  "PREREGISTRATION.md §5 carries a frozen questions.json hash. No output of this run " +
  "enters any study result.";

export function buildArtifact(input: {
  sample: R1Sample;
  records: R1ItemRecord[];
  verdict: R1Verdict;
  provider: R1Provider;
  maxTokens: number;
  now?: Date;
}): R1Artifact {
  return {
    schema: R1_SCHEMA,
    preLockExemption: R1_EXEMPTION_NOTE,
    seed: input.sample.seed,
    poolRule: input.sample.poolRule,
    poolSizes: { ...input.sample.poolSizes },
    arm: "A",
    itemIds: input.records.map((r) => r.id),
    items: input.records,
    verdict: input.verdict,
    retryPolicy: retryPolicyFor(input.records),
    model: input.provider.model,
    provider: {
      id: input.provider.id,
      label: input.provider.label,
      sovereign: input.provider.sovereign,
    },
    generation: { maxTokens: input.maxTokens, promptTemplate: "none (verbatim question)" },
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
}

/** Every artifact version this file can re-score. A file whose schema is not
 *  listed is refused rather than coerced — silently reinterpreting an unknown
 *  record is how a published artifact acquires a wrong verdict. */
const RESCORABLE_SCHEMAS = new Set([
  "futuros-h2h-r1-pilot/1",
  "futuros-h2h-r1-pilot/2",
  R1_SCHEMA,
]);

/**
 * Re-derive the verdict from an artifact's STORED per-item results.
 *
 * The per-item `correct` values are the raw generation output and are copied
 * through untouched — this recomputes only the verdict, under whatever bands
 * §5.1 R1.b currently defines. That is the whole point: when the banding rule
 * changes, the existing run is re-scored offline instead of re-generated,
 * which costs nothing and (unlike a re-run) cannot draw different samples from
 * the model and quietly change the numbers being reported.
 */
export function rescoreArtifact(stored: unknown, now: Date = new Date()): R1Artifact {
  const a = stored as Partial<R1Artifact> & { schema?: string; floor?: number };
  if (!a || typeof a !== "object" || !a.schema || !RESCORABLE_SCHEMAS.has(a.schema)) {
    throw new Error(
      `rescoreArtifact: unrecognised schema "${a?.schema}" — expected one of ` +
        `${[...RESCORABLE_SCHEMAS].join(", ")}. Refusing to reinterpret an unknown record.`,
    );
  }
  if (!Array.isArray(a.items) || a.items.length === 0) {
    throw new Error("rescoreArtifact: the artifact carries no per-item results to re-score.");
  }
  for (const item of a.items) {
    if (!(item.correct === 0 || item.correct === 1 || item.correct === null)) {
      throw new Error(
        `rescoreArtifact: item ${item.id} has correct=${JSON.stringify(item.correct)}; ` +
          `only 0, 1 and null are scorable states.`,
      );
    }
  }
  if (!a.provider?.id || !a.model) {
    throw new Error(
      "rescoreArtifact: the artifact does not record the provider and model that served the run — " +
        "re-scoring it would publish a record with unknown provenance.",
    );
  }

  return {
    schema: R1_SCHEMA,
    preLockExemption: R1_EXEMPTION_NOTE,
    seed: a.seed!,
    poolRule: a.poolRule!,
    poolSizes: { ...(a.poolSizes ?? {}) },
    arm: "A",
    itemIds: a.items.map((i) => i.id),
    // Copied through untouched — including the ABSENCE of `retries` on a run
    // that predates §P.4.3.c. Back-filling a zero there would claim the policy
    // ran and found nothing to retry, when in fact it did not exist yet.
    items: a.items,
    verdict: computeVerdict(a.items),
    retryPolicy: retryPolicyFor(a.items),
    model: a.model,
    provider: a.provider,
    generation: a.generation!,
    // The generation timestamp is provenance and is never rewritten.
    generatedAt: a.generatedAt!,
    rescoredAt: now.toISOString(),
    rescoredFrom: a.schema,
  };
}

// ────────────────────────────────────────────────────────────── the live pass

/** Injected in tests; the real thing is `runArm` from arms/ab.ts. */
export type RunArmFn = typeof runArm;

/**
 * Run every sampled item through arm A and score it.
 *
 * The call path is `runArm({ arm: "A", ... })` — arm A as ab.ts defines it: a
 * single bare Messages call, no tools, no system prompt, `answerModel()` and
 * `createChatClient()` resolving the provider exactly as production does. No
 * §P prompt template is applied: the templates are selected by the §P.6 sweep,
 * which happens separately, and R1 predates that selection.
 *
 * Sequential on purpose — 20 calls, and a concurrency bug that reordered or
 * dropped a record would corrupt a published artifact to save a few seconds.
 */
export async function runPilot(
  sample: R1Sample,
  opts: {
    apiKey: string;
    maxTokens?: number;
    runArmFn?: RunArmFn;
    onItem?: (r: R1ItemRecord) => void;
    /** Observer for each retry, so the CLI can narrate the wait. */
    onRetry?: (ev: { id: string; attempt: number; delayMs: number; reason: string }) => void;
    /** Test seam — the real thing sleeps. */
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<R1ItemRecord[]> {
  const run = opts.runArmFn ?? runArm;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const records: R1ItemRecord[] = [];

  for (const task of sample.items) {
    const base = {
      id: task.id,
      dimension: task.dimension as R1Dimension,
      lang: task.lang,
      country: countryOf(task.id),
    };
    let record: R1ItemRecord | undefined;
    let driverRetries = 0;

    // Up to 1 + R1_RETRY_CAP attempts (§P.4.3.c).
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await run({
          arm: "A",
          framing: "matched",
          question: task.question,
          lang: task.lang,
          apiKey: opts.apiKey,
          // Arm A never reads `data` (runArmA makes one bare Messages call); arm B
          // does, which is why RunArmOpts requires it. Loading the corpus here
          // would only make it possible to accidentally route R1 through arm B.
          data: null as unknown as RunArmOpts["data"],
          ...(opts.maxTokens === undefined ? {} : { maxTokens: opts.maxTokens }),
        });
        const scored = scoreItem(result.text, task.expectedValues[0]);
        // A COMPLETED generation is never retried, however poor the answer
        // (§P.4.3.c) — a wrong answer is data, not a transport failure.
        record = {
          ...base,
          correct: scored.correct,
          dropReason: scored.correct === null ? "no-expected-value" : null,
          truncated: result.truncated,
          answerChars: result.text.length,
          materialFigures: scored.materialFigures,
          retries: { driver: driverRetries, sdk: null },
        };
        break;
      } catch (err) {
        const decision = classifyFailure(err);
        const message = err instanceof Error ? err.message : String(err);
        if (decision.retryable && attempt < R1_RETRY_CAP) {
          const delayMs = R1_RETRY_BACKOFF_MS[attempt] ?? R1_RETRY_BACKOFF_MS[R1_RETRY_BACKOFF_MS.length - 1];
          driverRetries += 1;
          opts.onRetry?.({ id: task.id, attempt: attempt + 1, delayMs, reason: decision.reason });
          await sleep(delayMs);
          continue;
        }
        // Cap reached, or not a transport failure. The drop rule is unchanged:
        // dropped and counted, never zero-filled (§P.4.3.c).
        record = {
          ...base,
          correct: null,
          dropReason: "generation-error",
          error: decision.retryable
            ? `${message} — still failing after ${driverRetries} retr${driverRetries === 1 ? "y" : "ies"} (cap ${R1_RETRY_CAP}, §P.4.3.c)`
            : `${message} — not retried: ${decision.reason}`,
          retries: { driver: driverRetries, sdk: null },
        };
        break;
      }
    }

    records.push(record);
    opts.onItem?.(record);
  }
  return records;
}

// ───────────────────────────────────────────────────────────────────────── CLI

export interface R1Args {
  live: boolean;
  /** Re-derive the verdict from the artifact already on disk. Never networks. */
  rescore: boolean;
  seed: number;
  poolRule: R1PoolRule;
  questionsPath: string;
  preregPath: string;
  outPath: string;
}

export function parseArgs(argv: readonly string[]): R1Args {
  const args: R1Args = {
    live: false,
    rescore: false,
    seed: R1_DEFAULT_SEED,
    poolRule: "scorable",
    questionsPath: DEFAULT_QUESTIONS,
    preregPath: DEFAULT_PREREG,
    outPath: DEFAULT_OUT,
  };
  for (const raw of argv) {
    const [flag, value] = raw.includes("=") ? [raw.slice(0, raw.indexOf("=")), raw.slice(raw.indexOf("=") + 1)] : [raw, ""];
    switch (flag) {
      case "--live":
        args.live = true;
        break;
      case "--rescore":
        args.rescore = true;
        break;
      case "--seed": {
        const n = Number(value);
        if (!Number.isInteger(n)) throw new Error(`--seed must be an integer, got "${value}"`);
        args.seed = n;
        break;
      }
      case "--pool":
        if (value !== "scorable" && value !== "all") {
          throw new Error(`--pool must be "scorable" or "all", got "${value}"`);
        }
        args.poolRule = value;
        break;
      case "--questions":
        args.questionsPath = resolve(value);
        break;
      case "--prereg":
        args.preregPath = resolve(value);
        break;
      case "--out":
        args.outPath = resolve(value);
        break;
      default:
        throw new Error(`unknown argument "${raw}" (accepted: --live --rescore --seed=N --pool=scorable|all --questions=PATH --prereg=PATH --out=PATH)`);
    }
  }
  if (args.live && args.rescore) {
    throw new Error("--live and --rescore are mutually exclusive: --rescore re-derives the verdict from results already on disk and must never generate.");
  }
  return args;
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

export function formatVerdict(v: R1Verdict): string[] {
  const lines: string[] = [
    `  bands (§5.1 R1.b):  FAIL < ${pct(v.bands.failBelow)}  ·  ` +
      `INCONCLUSIVE ${pct(v.bands.failBelow)}–${pct(v.bands.clearAbove)} incl.  ·  ` +
      `CLEAR > ${pct(v.bands.clearAbove)}`,
    "",
  ];
  for (const d of v.dimensions) {
    const rate = d.rate === null ? "n/a (nothing scorable)" : pct(d.rate);
    lines.push(
      `  ${d.dimension}  ${d.band.padEnd(12)} ${d.correct}/${d.scorable} = ${rate}  ` +
        `(${d.dropped} of ${d.sampled} dropped, never zero-filled` +
        (d.dropped
          ? `: ${Object.entries(d.dropsByReason).filter(([, n]) => n).map(([r, n]) => `${n} ${r}`).join(", ")}`
          : "") +
        ")",
    );
    if (d.reason) lines.push(`        ${d.reason}`);
  }
  lines.push("");
  lines.push(`  R1 VERDICT: ${v.band}${v.band === "CLEAR" ? "" : "  — the item set is NOT cleared"}`);
  lines.push(`  ${v.action}`);
  return lines;
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  const args = parseArgs(argv);

  const preregText = await readFile(args.preregPath, "utf8");
  assertR1PreLockWindow(preregText);

  console.log("═".repeat(78));
  console.log("R1 — arm-A difficulty-floor pilot (prereg §5.1)");
  console.log("═".repeat(78));
  console.log("PRE-LOCK GENERATION, BY DESIGN — NOT a silent skip of the freeze gate.");
  console.log(R1_EXEMPTION_NOTE.replace(/(.{1,76})(\s|$)/g, "$1\n").trimEnd());
  console.log("═".repeat(78));

  if (args.rescore) {
    const stored = JSON.parse(await readFile(args.outPath, "utf8"));
    const rescored = rescoreArtifact(stored);
    await writeFile(args.outPath, `${JSON.stringify(rescored, null, 2)}\n`, "utf8");
    console.log(
      `\nRE-SCORE — verdict re-derived from ${rescored.items.length} stored per-item results.` +
        `\nZero network calls, no money spent. Per-item scores copied through untouched;` +
        `\nonly the verdict was recomputed under the current §5.1 R1.b bands.` +
        `\n  schema:    ${rescored.rescoredFrom} → ${rescored.schema}` +
        `\n  generated: ${rescored.generatedAt} (unchanged)` +
        `\n  served by: ${rescored.provider.label} / ${rescored.model}\n`,
    );
    console.log("─".repeat(78));
    for (const line of formatVerdict(rescored.verdict)) console.log(line);
    console.log(`${"─".repeat(78)}\nartifact: ${args.outPath}`);
    return rescored.verdict.band === "CLEAR" ? 0 : 1;
  }

  const set = JSON.parse(await readFile(args.questionsPath, "utf8")) as QuestionSet;
  const sample = sampleR1Items(set, args.seed, { poolRule: args.poolRule });
  const provider = resolveProvider();
  const cost = estimateCost(sample.items, provider);

  console.log(`\nseed ${sample.seed} · pool "${sample.poolRule}" · ${sample.items.length} items` +
    ` (D3 ${sample.byDimension.D3.length}/${sample.poolSizes.D3} eligible, D4 ${sample.byDimension.D4.length}/${sample.poolSizes.D4} eligible)\n`);
  for (const [i, t] of sample.items.entries()) {
    console.log(`  ${String(i + 1).padStart(2)}. ${t.id.padEnd(20)} ${t.dimension}  ${t.lang}  ${countryOf(t.id)}`);
  }

  console.log(
    `\nprovider: ${provider ? `${provider.label} (${provider.id})` : "UNRESOLVED — no inference key configured"}`,
  );
  console.log(`model:    ${provider ? provider.model : "UNRESOLVED — resolveProvider() refuses to guess"}`);
  console.log(
    `\nestimated cost: $${cost.usd.toFixed(4)} ` +
      `(~${cost.inputTokens} in / ~${cost.outputTokens} out tokens; ${cost.basis})` +
      `\n  cost note: a transport retry re-bills the item (§P.4.3.c, cap ${R1_RETRY_CAP}), so the ` +
      `worst case is ${1 + R1_RETRY_CAP}× this.`,
  );
  console.log(`\nretry policy: ${R1_RETRY_POLICY_NOTE}`);
  console.log(`SDK layer:    ${R1_SDK_RETRY_NOTE}`);

  if (!args.live) {
    console.log(
      "\nDRY RUN — zero network calls made, no money spent, no artifact written.\n" +
        "Re-run with --live to execute the pilot and write the published artifact.",
    );
    return 0;
  }

  const live = requireProvider();
  const apiKey = chatApiKey();
  if (!apiKey) throw new Error("refusing to run --live: chatApiKey() returned null after provider resolution.");

  console.log(`\nLIVE RUN — ${sample.items.length} arm-A calls via ${live.label} / ${live.model}\n`);
  const records = await runPilot(sample, {
    apiKey,
    onRetry: ({ id, attempt, delayMs, reason }) =>
      console.log(`  ${id.padEnd(20)} retry ${attempt}/${R1_RETRY_CAP} in ${delayMs}ms — ${reason}`),
    onItem: (r) =>
      console.log(
        `  ${r.id.padEnd(20)} ${r.dimension} ${r.lang}  ` +
          (r.correct === null ? `DROPPED (${r.dropReason})` : r.correct === 1 ? "correct" : "wrong") +
          (r.retries?.driver ? `  [${r.retries.driver} retr${r.retries.driver === 1 ? "y" : "ies"}]` : ""),
      ),
  });

  const verdict = computeVerdict(records);
  // ab.ts's own default; recorded because the artifact must be self-contained.
  const artifact = buildArtifact({ sample, records, verdict, provider: live, maxTokens: 8192 });
  await writeFile(args.outPath, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");

  console.log(`\n${"─".repeat(78)}`);
  for (const line of formatVerdict(verdict)) console.log(line);
  console.log(`${"─".repeat(78)}\nartifact: ${args.outPath}`);

  return verdict.band === "CLEAR" ? 0 : 1;
}

const invokedDirectly =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (invokedDirectly) process.exit(await main());

/** Compat alias for freeze preflight: 20-item R1 draw from job-tasks alone. */
export function drawR1(tasks: readonly JobTask[], seed: number = R1_DEFAULT_SEED): JobTask[] {
  return sampleR1Items({ jobTasks: [...tasks] }, seed).items;
}

