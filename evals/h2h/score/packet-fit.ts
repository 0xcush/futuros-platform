/** §8 F-C — the arm-D packet-fit rate.
 *
 *  The pre-registration commits, in §8 F-C, to reporting the interaction
 *  `(B−A) − (D−C)` **next to** the arm-D packet-fit rate: "fraction of D3/D4
 *  items whose evidence packet fit inside 4,096 tokens without truncation".
 *  Disclosure 10.2 repeats the commitment ("The arm-D packet-fit rate is
 *  reported so the reader can see how often the handicap bound"). Until this
 *  module existed the number had no producer anywhere in the harness: a
 *  pre-registered falsification condition with nothing behind it.
 *
 *  A row is judged from what `results-cd.json` actually records. Three things
 *  can stop a packet fitting, and only two of them are visible in a result row:
 *
 *    1. the server refused the prompt   → `failureClass === "prompt_too_long"`
 *    2. the prompt was accepted but left no room for the reserved answer
 *       budget                          → `usage.promptTokens + answerTokens > maxModelLen`
 *    3. the runner clipped the evidence string before sending it
 *       (`truncateEvidence`, 10,000 chars) → NOT recorded on the row
 *
 *  (3) is the "without truncation" half of the pre-registered definition and
 *  the box runner does not stamp it. {@link evidenceWasTruncated} computes it
 *  for a caller that holds `evidence.json`, and the summary reports whether any
 *  candidate carried the flag at all — an unmeasured half is declared, never
 *  assumed clean.
 *
 *  The study-wide rule applies here as everywhere: a row whose fit cannot be
 *  determined is dropped from the rate and counted in `indeterminate`. It is
 *  never counted as a fit (which would flatter the harness) and never counted
 *  as a miss (which would invent a handicap that was not observed).
 */
import type { Dimension, Framing } from "../types.js";

/** vLLM is launched with `--max-model-len 4096` (box/README.md, VAST-RUNBOOK).
 *  Duplicated here rather than imported because `box/runner.mjs` is a
 *  zero-dependency JS file and `tsconfig.scripts.json` sets `allowJs: false`;
 *  `packet-fit.test.ts` pins these three against the runner's own values so the
 *  copy cannot drift. */
export const MAX_MODEL_LEN = 4096;

/** `ANSWER_TOKENS` in box/runner.mjs — the `max_tokens` reserved per framing. */
export const ANSWER_TOKENS: Readonly<Record<Framing, number>> = { matched: 600, native: 900 };

/** `EVIDENCE_CHARS` in box/runner.mjs — where `truncateEvidence` clips. */
export const EVIDENCE_CHARS = 10_000;

/** Why a packet did not fit. Every value is an observation, not an inference. */
export type PacketMissReason = "prompt_too_long" | "context_overflow" | "evidence_truncated";

export type PacketFitVerdict = "fit" | PacketMissReason | "indeterminate";

/** The fields of a box result row this judgement reads. Deliberately structural:
 *  the caller filters to arm D / D3-D4 and hands over only what is needed. */
export interface PacketFitCandidate {
  id: string;
  framing: Framing;
  /** null on a successful generation. */
  failureClass: string | null;
  /** `usage.promptTokens` — null/undefined when the server reported none. */
  promptTokens?: number | null;
  /** True when the runner clipped the evidence before sending it. Undefined
   *  means "not recorded", which is not the same as false. */
  evidenceTruncated?: boolean;
}

export interface PacketFitOptions {
  maxModelLen?: number;
  answerTokens?: Readonly<Record<Framing, number>>;
}

/** Did `truncateEvidence` clip this item's packet? For a caller holding the
 *  evidence text the box was given — the box itself does not record it. */
export function evidenceWasTruncated(evidence: string, evidenceChars = EVIDENCE_CHARS): boolean {
  return evidence.length > evidenceChars;
}

/** One row's verdict. Order is load-bearing: a refusal by the server is the
 *  most specific observation available, and an unrecorded prompt-token count
 *  is indeterminate rather than a silent pass. */
export function classifyPacketFit(
  row: PacketFitCandidate,
  opts: PacketFitOptions = {},
): PacketFitVerdict {
  const maxModelLen = opts.maxModelLen ?? MAX_MODEL_LEN;
  const answerTokens = opts.answerTokens ?? ANSWER_TOKENS;

  if (row.failureClass === "prompt_too_long") return "prompt_too_long";
  // Any other failure produced no generation and therefore no measurement of
  // the packet's size. A connection reset says nothing about how long a prompt
  // was; calling it a miss would manufacture a context handicap.
  if (row.failureClass) return "indeterminate";
  if (row.evidenceTruncated === true) return "evidence_truncated";

  const promptTokens = row.promptTokens;
  if (typeof promptTokens !== "number" || !Number.isFinite(promptTokens)) return "indeterminate";
  const reserved = answerTokens[row.framing];
  if (typeof reserved !== "number") return "indeterminate";
  return promptTokens + reserved > maxModelLen ? "context_overflow" : "fit";
}

export interface PacketFitSummary {
  /** Candidates with a determinate verdict — the reported denominator. */
  n: number;
  fit: number;
  notFit: number;
  /** `fit / n`. **NaN when n === 0**: an unmeasured rate is never reported as
   *  1.0, which is what a bare `fit / (n || 1)` would print. */
  rate: number;
  /** Candidates whose fit could not be determined. Reported beside the rate. */
  indeterminate: number;
  indeterminateIds: string[];
  notFitIds: string[];
  byReason: Record<PacketMissReason, number>;
  /** True iff at least one candidate carried `evidenceTruncated`. When false,
   *  the "without truncation" half of the §8 F-C definition was NOT measured
   *  and the rate is an upper bound on true packet fit. */
  evidenceTruncationMeasured: boolean;
  /** The budget the verdicts were taken against — echoed for the appendix. */
  budget: { maxModelLen: number; answerTokens: Readonly<Record<Framing, number>> };
}

export function summarizePacketFit(
  candidates: readonly PacketFitCandidate[],
  opts: PacketFitOptions = {},
): PacketFitSummary {
  const budget = {
    maxModelLen: opts.maxModelLen ?? MAX_MODEL_LEN,
    answerTokens: opts.answerTokens ?? ANSWER_TOKENS,
  };
  const byReason: Record<PacketMissReason, number> = {
    prompt_too_long: 0,
    context_overflow: 0,
    evidence_truncated: 0,
  };
  const indeterminateIds: string[] = [];
  const notFitIds: string[] = [];
  let fit = 0;
  let evidenceTruncationMeasured = false;

  for (const row of candidates) {
    if (row.evidenceTruncated !== undefined) evidenceTruncationMeasured = true;
    const verdict = classifyPacketFit(row, budget);
    if (verdict === "fit") {
      fit += 1;
    } else if (verdict === "indeterminate") {
      indeterminateIds.push(row.id);
    } else {
      byReason[verdict] += 1;
      notFitIds.push(row.id);
    }
  }

  const notFit = notFitIds.length;
  const n = fit + notFit;
  return {
    n,
    fit,
    notFit,
    rate: n === 0 ? Number.NaN : fit / n,
    indeterminate: indeterminateIds.length,
    indeterminateIds,
    notFitIds,
    byReason,
    evidenceTruncationMeasured,
    budget,
  };
}

/** An empty summary — the honest value when arm D produced no D3/D4 rows at
 *  all. `rate` is NaN, never 1. */
export function emptyPacketFit(opts: PacketFitOptions = {}): PacketFitSummary {
  return summarizePacketFit([], opts);
}

// ─── Compat for harness callers that still use the pre-rewrite API ─────────
// analyze / packet-preflight / expand-generate / orchestrate import these names.
// The rewrite (§8 F-C row-level classifier) lives above; this block keeps the
// evidence-char estimate path that preflight and report accounting still call.

export const MATCHED_ANSWER_TOKENS = ANSWER_TOKENS.matched;
export const SERVED_CONTEXT_TOKENS = MAX_MODEL_LEN;
export const CHARS_PER_TOKEN = 4;

export interface PacketFitItem {
  id: string;
  dimension: Dimension;
  evidence: string;
  /** Already-rendered user message (P.2.1 / P.2.2). */
  renderedQuestion: string;
}

export interface PacketFitRow {
  id: string;
  fits: boolean;
  truncated: boolean;
  empty: boolean;
  promptTokens: number;
  totalTokens: number;
}

/** Shape consumed by `accountBoxRun` / `accountRun` (considered/fitted/rate). */
export interface PacketFit {
  considered: number;
  fitted: number;
  truncated: number;
  empty: number;
  /** fitted / considered; null when the denominator is 0. */
  rate: number | null;
  rows: PacketFitRow[];
}

function estimateTokens(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

function armDPrompt(evidence: string, renderedQuestion: string): string {
  return `Datos de referencia:\n${evidence}\n\nPregunta: ${renderedQuestion}`;
}

export function itemFits(item: PacketFitItem): PacketFitRow {
  const truncated = item.evidence.length > EVIDENCE_CHARS;
  const served = truncated ? item.evidence.slice(0, EVIDENCE_CHARS) : item.evidence;
  const promptTokens = estimateTokens(armDPrompt(served, item.renderedQuestion).length);
  const totalTokens = promptTokens + MATCHED_ANSWER_TOKENS;
  const empty = item.evidence.length === 0;
  const overflow = totalTokens > SERVED_CONTEXT_TOKENS;
  return {
    id: item.id,
    fits: !truncated && !overflow,
    truncated,
    empty,
    promptTokens,
    totalTokens,
  };
}

export function packetFit(items: readonly PacketFitItem[]): PacketFit {
  const considered = items.filter((i) => i.dimension === "D3" || i.dimension === "D4");
  const rows = considered.map(itemFits);
  const fitted = rows.filter((r) => r.fits).length;
  return {
    considered: rows.length,
    fitted,
    truncated: rows.filter((r) => r.truncated).length,
    empty: rows.filter((r) => r.empty).length,
    rate: rows.length === 0 ? null : fitted / rows.length,
    rows,
  };
}

