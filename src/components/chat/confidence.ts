// Deterministic answer-confidence rollup. This is NOT the model's self-reported
// confidence — it is computed purely from the runtime grounding signals already
// verified server-side (traceability, value-level match, source count, source
// vintage, uncited figures). A skeptical decision-maker gets one glanceable
// verdict — Alta / Media / Baja — with a transparent rationale, instead of
// having to read five separate micro-badges. Pure + side-effect-free so it is
// unit-testable and never depends on wall-clock inside the scorer.

import type { SseVerifyEvent } from "@server/chat/types";

export type ConfidenceLevel = "alta" | "media" | "baja";

/** Reason codes the UI maps to localized rationale text. `good` drives tone. */
export type ConfidenceFactorCode =
  | "all-traceable"
  | "unverified-citations"
  | "values-confirmed"
  | "values-mismatch"
  | "values-unconfirmed"
  | "multi-source"
  | "single-source"
  | "no-grounding"
  | "uncited-figures"
  | "recent-sources"
  | "aging-sources"
  | "not-verified";

export interface ConfidenceFactor {
  code: ConfidenceFactorCode;
  good: boolean;
}

export interface ConfidenceResult {
  level: ConfidenceLevel;
  factors: ConfidenceFactor[];
}

export interface ConfidenceInput {
  /** The deterministic server grounding check for this answer, if present. */
  verification?: SseVerifyEvent | null;
  /** Distinct CORPUS citations the answer actually uses (web-… excluded). */
  corpusCiteCount: number;
  /** Newest cited-source year (0 when the answer cites no dated source). */
  maxYear: number;
  /** Current year, injected so the scorer stays pure/testable. */
  nowYear: number;
}

/**
 * Roll the grounding signals into a single calibrated verdict.
 *
 * Returns `null` when there is nothing quantitative to assess (a purely
 * qualitative persona/news/pilot answer with no cited figures) — the caller
 * simply renders no chip rather than a misleading "Alta".
 */
export function scoreConfidence(input: ConfidenceInput): ConfidenceResult | null {
  const { verification: v, corpusCiteCount, maxYear, nowYear } = input;

  const claims = v?.claims ?? 0;
  // Nothing cited and no verified claims → not a data answer; don't opine.
  if (claims === 0 && corpusCiteCount === 0) return null;

  const unverified = v?.unverified_ids?.length ?? 0;
  const traceable = v?.traceable ?? corpusCiteCount;
  const traceRatio = claims > 0 ? traceable / claims : 1;
  const uncited = v?.uncited_figures ?? 0;
  const valuesChecked = v?.values_checked ?? 0;
  const valuesConfirmed = v?.values_confirmed ?? 0;
  const valueRatio = valuesChecked > 0 ? valuesConfirmed / valuesChecked : 1;
  // The value-match signal is only trustworthy with a real sample: 0/1 or 1/2 is
  // noise (a fuzzy prose figure the nearest-cite heuristic mis-associated, or a
  // locale-parsing miss) and must NOT drag a fully-traceable, multi-source answer
  // down to Baja. Require ≥3 checked figures before a low ratio counts against it.
  const valueSignalBad = valuesChecked >= 3 && valueRatio < 0.5;
  const sources = v?.sources ?? corpusCiteCount;
  const noGrounding = claims > 0 && traceable === 0;

  // A stated financing term — a rate, spread, tenor, grace period, concessionality
  // grade or credit rating — is unsourceable BY CONSTRUCTION: the financing
  // catalog carries no such field, so no tool could have returned it and no
  // correction round could re-source it. It is also the most consequential class
  // of figure the product emits (it is what gets lifted into a term sheet), so it
  // caps confidence at the bottom tier outright.
  const fabricatedTerms = v?.fabricated_terms?.length ?? 0;

  // ── Level ────────────────────────────────────────────────────────────────
  // Baja: a hallucinated citation, most claims untraceable, a value that
  // contradicts its own source (with a real sample), an unsourceable financing
  // term, or cited claims yet no grounding.
  let level: ConfidenceLevel;
  if (noGrounding || unverified > 0 || traceRatio < 0.6 || valueSignalBad || fabricatedTerms > 0) {
    level = "baja";
  } else if (traceRatio >= 0.999 && uncited === 0 && valueRatio >= 0.8 && sources >= 2) {
    // Alta: everything cited traces, no free-floating figures, values that were
    // checkable matched their source, and it rests on more than one source.
    level = "alta";
  } else {
    level = "media";
  }
  // No verify event at all (aborted / severed stream, or a turn predating the
  // verification pipeline): every ratio above defaulted to its PERFECT value, so
  // without this cap a never-checked answer with 2+ cite tokens would read Alta.
  // Absence of verification is absence of evidence, not high confidence.
  if (!v && level === "alta") level = "media";

  // ── Rationale (ordered, deduped) ──────────────────────────────────────────
  const factors: ConfidenceFactor[] = [];
  if (!v) factors.push({ code: "not-verified", good: false });
  if (unverified > 0) factors.push({ code: "unverified-citations", good: false });
  if (noGrounding) factors.push({ code: "no-grounding", good: false });
  if (uncited > 0) factors.push({ code: "uncited-figures", good: false });
  if (claims > 0 && traceRatio >= 0.999) factors.push({ code: "all-traceable", good: true });
  if (valuesChecked > 0 && valueRatio >= 0.8) factors.push({ code: "values-confirmed", good: true });
  else if (valueSignalBad) factors.push({ code: "values-mismatch", good: false });
  // Value-ratio held it below Alta but isn't a hard mismatch (0.5–0.8, or a <3-sample
  // low ratio we don't trust enough to force Baja): still SAY so, so a value-driven
  // Media is never an all-positive, unexplained verdict.
  else if (valuesChecked > 0) factors.push({ code: "values-unconfirmed", good: false });
  if (sources >= 2) factors.push({ code: "multi-source", good: true });
  else if (sources === 1) factors.push({ code: "single-source", good: false });

  // Source vintage nudges an otherwise-Alta answer down to Media when the
  // freshest cited source is old, and always annotates the rationale.
  if (maxYear > 0) {
    const age = nowYear - maxYear;
    if (age <= 3) factors.push({ code: "recent-sources", good: true });
    else if (age >= 6) {
      factors.push({ code: "aging-sources", good: false });
      if (level === "alta") level = "media";
    }
  }

  return { level, factors };
}

/**
 * Whether a turn may carry the confidence chip at all. An interrupted answer
 * (user pressed Detener, or the stream was cut short) is a partial: the text on
 * screen is not the answer any verify event described, so stamping a verdict on
 * it would be a wrong trust signal. The stopped/truncated affordances render
 * instead.
 */
export function confidenceEligible(turn: { stopped?: boolean; truncated?: boolean }): boolean {
  return !turn.stopped && !turn.truncated;
}
