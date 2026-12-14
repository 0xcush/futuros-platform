// evals/h2h/pilot.ts
/** claude-sonnet-4-6 list price, USD per million tokens. */
const IN_PER_M = 3.0;
const OUT_PER_M = 15.0;
/** Cache reads bill at ~0.1x the input rate. */
const CACHE_READ_MULT = 0.1;
/** The allocation from the spec, minus the phases this projection does not cover
 *  (box, judges, reserve, unallocated): 299.40 - 70 - 75 - 45 - 5 = 104.40
 *
 *  §5.2.a: this is AUTHORITATIVE and does not move. Affordability headroom is
 *  expressed as {@link AFFORDABILITY_MULTIPLIER} against it, never by inflating
 *  the allocation — inflating it would silently rewrite what the spec's budget
 *  table says phases 1–4 cost. */
export const MODEL_CALL_ALLOCATION_USD = 104.4;

/**
 * §5.2.a/b — the pre-registered affordability ceiling, as a multiplier on the
 * allocation.
 *
 * §5.2.a: "Phases 1–4 can absorb a ×1.431 cost multiplier against the $45
 * unallocated line before breaching."
 *
 * §5.2.b: "The $75 reserve funds phase 6, one full re-run of phases 1–5, and is
 * the study's only recovery from a bad run. Spending it on overrun destroys
 * what it exists for. The authoritative ceiling for pre-run affordability is
 * therefore the unallocated-only ×1.431, **not the ×2.149** that including the
 * reserve would appear to permit."
 *
 * DO NOT "fix" this to 2.149. That number is reachable only by spending the
 * re-run reserve, which §5.2.b rules out. The exact unallocated-only ratio is
 * ($104.40 + $45) / $104.40 = 1.43103448…; the pre-registration rounds it DOWN
 * to 1.431, which makes the gate marginally stricter — the conservative
 * direction, and the rounding the frozen document states.
 */
export const AFFORDABILITY_MULTIPLIER = 1.431;

/** §P.4.3.c: "a fixed cap of 2". Declared here rather than imported from
 *  r1-pilot.ts, which pulls the whole SDK into what must stay a pure cost
 *  module; `pilot.test.ts` asserts the two constants agree so they cannot
 *  drift. */
const RETRY_CAP = 2;

/** §5.2.c — the single observed transport-failure rate: one drop in twenty
 *  arm-A calls on 2026-08-24. A POINT ESTIMATE from a sample of one failure. */
export const OBSERVED_TRANSPORT_FAILURE_RATE = 1 / 20;

/** §5.2.c — the Wilson 95% upper bound on that 1-of-20: "so the defensible
 *  upper end is ×1.29, not ×1.05."
 *
 *  This is the DEFAULT for the affordability gate, deliberately, because the
 *  two errors are not symmetric: over-estimating the rate declines a run we
 *  could have afforded, which costs nothing but a re-projection, while
 *  under-estimating it starts a run that cannot finish — the partial dataset
 *  §5.2 exists to prevent. */
export const TRANSPORT_FAILURE_RATE_WILSON_HI = 0.2361;

/** Expected BILLED attempts per generation under §P.4.3.c: one attempt always,
 *  plus one more for each prior consecutive failure, up to the cap. With
 *  independent failures at rate p and cap 2 this is 1 + p + p². */
export function retryMultiplier(rate: number, cap: number = RETRY_CAP): number {
  if (!(rate >= 0 && rate <= 1)) {
    throw new Error(`retryMultiplier: failure rate must be in 0..1, got ${rate}`);
  }
  let m = 0;
  for (let k = 0; k <= cap; k++) m += rate ** k;
  return m;
}

export interface UsageSample {
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
}

/** Which §5.2.e decision point a projection is evaluating. Recorded so a
 *  phase-0 refusal is distinguishable in the record from a mid-run halt —
 *  they carry different consequences and different reporting duties. */
export type DecisionPoint = "phase-0" | "mid-run";

export interface CostOptions {
  /** Per-generation transport-failure rate. Defaults to §5.2.c's Wilson upper
   *  bound, not its point estimate — see {@link TRANSPORT_FAILURE_RATE_WILSON_HI}. */
  transportFailureRate?: number;
  /** Defaults to "phase-0": `projectCost` exists to serve §5.2.e.1. */
  decisionPoint?: DecisionPoint;
}

export interface CostProjection {
  perQuestionUsd: number;
  /** Billed cost with NO retries — the design-spec §10 line, kept separate so
   *  the retry contribution is visible rather than baked in. */
  baseUsd: number;
  /** `baseUsd × retryMultiplier` — what the run actually bills, and the number
   *  the affordability gate reads. */
  totalUsd: number;
  retryMultiplier: number;
  transportFailureRate: number;
  /** `MODEL_CALL_ALLOCATION_USD × AFFORDABILITY_MULTIPLIER` (§5.2.a/b). */
  ceilingUsd: number;
  /** Within the bare $104.40 allocation — i.e. drawing nothing from the $45
   *  unallocated line. Reported separately because drawing on unallocated funds
   *  is a real decision, not a rounding detail. */
  withinAllocation: boolean;
  /** §5.2.e.1: the gate. False → the run does not start. */
  withinBudget: boolean;
  cacheHitRate: number;
  decisionPoint: DecisionPoint;
  /** What §5.2.e prescribes given this projection, in words, for the record. */
  ruling: string;
}

export function projectCost(
  samples: UsageSample[],
  counts: { anchorAB: number; matchedAB: number; nativeAB: number },
  opts: CostOptions = {},
): CostProjection {
  if (!samples.length) throw new Error("projectCost: no samples");
  const n = samples.length;
  const avg = (pick: (s: UsageSample) => number) =>
    samples.reduce((a, s) => a + pick(s), 0) / n;

  const inTok = avg((s) => s.inputTokens);
  const cacheTok = avg((s) => s.cacheReadTokens);
  const outTok = avg((s) => s.outputTokens);

  const perQuestionUsd =
    (inTok * IN_PER_M + cacheTok * IN_PER_M * CACHE_READ_MULT + outTok * OUT_PER_M) / 1e6;

  // Anchor and matched calls are far cheaper than native; scale them by the
  // ratio the spec assumes ($19/400 and $13/320 against $72/320 native).
  const nativePer = perQuestionUsd;
  const anchorPer = nativePer * (19 / 400) / (72 / 320);
  const matchedPer = nativePer * (13 / 320) / (72 / 320);
  const baseUsd =
    counts.nativeAB * nativePer + counts.anchorAB * anchorPer + counts.matchedAB * matchedPer;

  // §5.2.e.1: "projectCost must apply the retry multiplier of §P.4.3.c — a
  // retry-blind affordability gate is not a gate." §5.2.c scopes it to arms A
  // and B: arms C/D retry on rented hardware, costing GPU wall-clock against
  // phase 5, not API tokens, so they never enter this figure.
  const transportFailureRate = opts.transportFailureRate ?? TRANSPORT_FAILURE_RATE_WILSON_HI;
  const multiplier = retryMultiplier(transportFailureRate);
  const totalUsd = baseUsd * multiplier;

  const ceilingUsd = MODEL_CALL_ALLOCATION_USD * AFFORDABILITY_MULTIPLIER;
  const withinBudget = totalUsd <= ceilingUsd;
  const withinAllocation = totalUsd <= MODEL_CALL_ALLOCATION_USD;
  const decisionPoint = opts.decisionPoint ?? "phase-0";

  const denom = inTok + cacheTok;
  return {
    perQuestionUsd,
    baseUsd,
    totalUsd,
    retryMultiplier: multiplier,
    transportFailureRate,
    ceilingUsd,
    withinAllocation,
    withinBudget,
    cacheHitRate: denom === 0 ? 0 : cacheTok / denom,
    decisionPoint,
    ruling: ruleFor(decisionPoint, withinBudget, withinAllocation),
  };
}

function usd(x: number): string {
  return `$${x.toFixed(2)}`;
}

/** §5.2.e, stated back in words so the projection is self-describing in a log
 *  or a provenance appendix. */
function ruleFor(point: DecisionPoint, withinBudget: boolean, withinAllocation: boolean): string {
  const ceiling = `${usd(MODEL_CALL_ALLOCATION_USD)} × ${AFFORDABILITY_MULTIPLIER} = ${usd(MODEL_CALL_ALLOCATION_USD * AFFORDABILITY_MULTIPLIER)}`;
  if (point === "phase-0") {
    if (!withinBudget) {
      return (
        `§5.2.e.1 — the retry-inclusive projection exceeds the ${ceiling} ceiling, so THE RUN DOES NOT START. ` +
        `Reduce scope by dropping WHOLE dimensions in the pre-declared order D1, then the D2 anchor, then D6 — ` +
        `never truncating a dimension partway and never dropping items within one, which would let spend select ` +
        `the item set. Report the reduction and its reason.`
      );
    }
    return withinAllocation
      ? `§5.2.e.1 — affordable within the ${usd(MODEL_CALL_ALLOCATION_USD)} allocation itself; the run starts, drawing nothing from the $45 unallocated line.`
      : `§5.2.e.1 — affordable only by drawing on the $45 unallocated line (still inside the ${ceiling} ceiling). The run starts; the draw is reported. The $75 reserve stays untouched (§5.2.b).`;
  }
  return withinBudget
    ? `§5.2.e.2 — spend is still inside the ${ceiling} ceiling; the run continues.`
    : `§5.2.e.2 — funds exhausted mid-run: HALT AT A PHASE BOUNDARY. Completed phases are reported in full with their denominators. NO partially completed phase enters any analysis — not as a reduced-n result, not as exploratory. Report the halt, the phase reached and the amount spent in the provenance appendix (§9).`;
}
