// Pure progress logic: given a snapshot of what we know about this visitor,
// decide whether to open the tour, where to start it, and what to persist when
// it closes. Deliberately free of localStorage so it is testable.
//
// SNAPSHOT CONTRACT (unchanged, and now load-bearing at both ends of a run): the
// `TourProgress` passed to the functions below is the snapshot read when the run
// STARTED (one `readProgress()` at mount), never a value re-read mid-run. A run
// writes to storage twice over:
//   - at the start, `startEffect()` burns this run's strike;
//   - on every beat change, `markProgress()` rewrites the resume marker.
// So from beat one onwards storage already holds this run's own footprints, and a
// mid-run re-read would let the two-strike rule misread them as a previous
// departure - burning a second strike the visitor never earned.
//
// The corollary is that the snapshot goes stale the moment anything else writes:
// an auto run that ends on 'country' leaves {resumeAt:'country', softClosed:true}
// in storage while the mount-time snapshot still says "fresh visitor". So a code
// path that means "change nothing" must WRITE NOTHING - echoing the snapshot back
// would silently restore those stale values over the newer ones. That is why
// `exitEffect()` returns `null` instead of a copy of the snapshot, and why
// `writeProgress(null)` is a genuine no-op.
//
// STORE GUARD (defect 5): `src/store/tourStore.ts` is still the v1 store and has
// not yet been rewritten for the v2 tour. When it is, its `close()` MUST be a
// no-op while `open === false`. Two Back presses in quick succession fire two
// close events; without the guard the first burns strike one and the second
// burns strike two, so the resume this rule promises never happens. Use
// `closeEffect()` below and skip the write when it returns `null` - that is the
// guard in pure form, so the store stays a one-liner and stays testable.

import { CHAPTERS, STEPS, firstIndexOfChapter, stepsFor } from "./steps";
import type { ChapterId, TourStepId } from "./types";

export interface TourProgress {
  /** The visitor finished or explicitly skipped. Never auto-open again. */
  seen: boolean;
  /**
   * The beat the visitor was on when they last left implicitly, as a step ID.
   * Deliberately NOT an index: `stepsFor(false)` has 8 beats and `stepsFor(true)`
   * has 7 (mobile drops `map`), so an index recorded on desktop resolves to a
   * different beat on a phone.
   */
  resumeAt: TourStepId | null;
  /** They have already wandered off once. A second time, stop asking. */
  softClosed: boolean;
}

export type TourTrigger =
  | { kind: "auto" }
  | { kind: "manual" }
  | { kind: "deeplink"; chapter: ChapterId };

export type ExitReason = "finish" | "skip" | "implicit";

export interface ExitEffect {
  markSeen: boolean;
  resumeAt: TourStepId | null;
  softClosed: boolean;
}

export function shouldAutoOpen(p: TourProgress): boolean {
  return !p.seen;
}

/**
 * Only the automatic first-run experience owns the resume marker and the
 * two-strike counter. A manual re-open ("recorrido" in the nav) and a deep link
 * (`/atlas?tour=ia`, typically a link someone was sent) are side trips: a
 * visitor who follows a shared deep link and leaves must not have their first
 * organic tour start at the chat beat, three beats past the thesis.
 */
export function ownsResumeState(trigger: TourTrigger): boolean {
  return trigger.kind === "auto";
}

/**
 * Did this run cover the tour from its first beat? Only such a run may mark the
 * tour `seen`. `auto` and `manual` both start at beat 0. A deep link starts at
 * its chapter, so `/atlas?tour=pilotos` is a two-beat run: letting it mark the
 * whole tour seen would cost that visitor the thesis, atlas and IA chapters they
 * never saw. A deep link into the FIRST chapter is a full run and does count.
 *
 * Checked against both viewports, so a chapter that is first on desktop but not
 * on a phone (impossible today - mobile drops only `map`) fails closed: worst
 * case the visitor is offered the tour once more, never robbed of it.
 */
export function startsFromFirstBeat(trigger: TourTrigger): boolean {
  if (trigger.kind !== "deeplink") return true;
  return (
    firstIndexOfChapter(trigger.chapter, false) === 0 &&
    firstIndexOfChapter(trigger.chapter, true) === 0
  );
}

const TERMINAL_STEP_ID: TourStepId = STEPS[STEPS.length - 1].id;

/**
 * The closing card. It is never worth resuming to: a resume marker pointing at
 * it re-opens a one-card "tour" that is nothing but the ending.
 */
export function isTerminalStep(stepId: TourStepId): boolean {
  return stepId === TERMINAL_STEP_ID;
}

const STEP_INDEX_OF: ReadonlyMap<TourStepId, number> = new Map(
  STEPS.map((s, i) => [s.id, i] as const),
);

export function isTourStepId(value: string | null | undefined): value is TourStepId {
  return value != null && STEP_INDEX_OF.has(value as TourStepId);
}

export function startIndexFor(
  trigger: TourTrigger,
  p: TourProgress,
  isMobile: boolean,
): number {
  if (trigger.kind === "deeplink") {
    const i = firstIndexOfChapter(trigger.chapter, isMobile);
    return i < 0 ? 0 : i;
  }
  if (trigger.kind === "manual") return 0;
  if (p.resumeAt === null) return 0;
  // A marker on the closing card (one written by an earlier build, since nothing
  // writes it now) restarts rather than opening a tour of only its ending.
  if (isTerminalStep(p.resumeAt)) return 0;
  // Resolve the stored ID against THIS viewport's beat list. An unknown ID (an
  // older tour version) or one this viewport drops (`map` on mobile) restarts,
  // which beats crashing or silently finishing.
  const i = stepsFor(isMobile).findIndex((s) => s.id === p.resumeAt);
  return i < 0 ? 0 : i;
}

/**
 * What to persist when an auto run STARTS, given the pre-start snapshot.
 *
 * The strike is burned here, at the start, rather than on the way out. A run can
 * end in two ways and only one of them tells us about it: Back fires a close
 * event, while a reload, a tab close and a followed external link fire nothing at
 * all. Charging the strike on exit therefore only ever charged the visitors who
 * left politely; everyone else looped the first offer forever, because
 * `markProgress()` writes the resume marker but deliberately never the strike.
 * Charging it up front costs the same strike no matter how the run ends, so all
 * four departures converge on one state:
 *
 *   fresh          -> offered, strike 1 -> abandon -> {resumeAt: beat, softClosed}
 *   softClosed     -> offered once more at that beat, strike 2 -> {seen}
 *   seen           -> never offered again
 *
 * A run that is finished or skipped instead of abandoned overwrites all of this
 * with `seen` on its way out, so paying the strike in advance costs a completing
 * visitor nothing.
 *
 * `null` means persist NOTHING: `manual` and `deeplink` runs are side trips that
 * do not own first-run state (see `ownsResumeState`), and a visitor who is
 * already `seen` has no strike left to burn.
 *
 * Echoing `p.resumeAt` back is safe here and only here: at run start the snapshot
 * is the value that was just read, so it cannot be the stale copy the note at the
 * top of this file warns about.
 */
export function startEffect(trigger: TourTrigger, p: TourProgress): ExitEffect | null {
  if (!ownsResumeState(trigger)) return null;
  if (p.seen) return null;
  // Second offering. However this run ends, stop asking after it.
  if (p.softClosed) return { markSeen: true, resumeAt: null, softClosed: true };
  // First offering. Keep the beat they are resuming to; charge strike one.
  return { markSeen: false, resumeAt: p.resumeAt, softClosed: true };
}

/**
 * What to persist when a run ends. `null` means persist NOTHING - see the
 * snapshot note at the top of this file: writing the snapshot back is not a
 * no-op once something newer is in storage.
 */
export function exitEffect(
  reason: ExitReason,
  stepId: TourStepId,
  trigger: TourTrigger,
  p: TourProgress,
): ExitEffect | null {
  // Finishing or skipping means seen - but only for a run that started at the
  // first beat. A deep link dropped into chapter 3 covers two of eight beats.
  if (reason === "finish" || reason === "skip") {
    if (!startsFromFirstBeat(trigger)) return null;
    return { markSeen: true, resumeAt: null, softClosed: false };
  }
  // Implicit exit from a side trip: the first-run state is not this run's to
  // move, and it may already hold a marker this run never saw.
  if (!ownsResumeState(trigger)) return null;
  // Implicit exit from the auto run. Offer the tour once more, then stop.
  if (p.softClosed) return { markSeen: true, resumeAt: null, softClosed: true };
  // They walked all the way to the closing card. Nothing is left to resume to,
  // so record the tour as seen rather than a marker that reopens its ending.
  if (isTerminalStep(stepId)) return { markSeen: true, resumeAt: null, softClosed: true };
  return { markSeen: false, resumeAt: stepId, softClosed: true };
}

export interface CloseInput {
  /** The store's current `open`. False means this close already happened. */
  open: boolean;
  reason: ExitReason;
  stepId: TourStepId;
  trigger: TourTrigger;
  /** The run-start snapshot. See SNAPSHOT CONTRACT at the top of this file. */
  progress: TourProgress;
}

/**
 * The guarded form of `exitEffect`. `null` means "nothing to persist": either
 * this close already happened (`open === false`, two fast Back presses, which
 * must not consume a second strike) or the run does not own first-run state.
 * Either way the store must not write and must not re-enter the state machine;
 * dismissing the UI is a separate concern the store handles itself.
 */
export function closeEffect(input: CloseInput): ExitEffect | null {
  if (!input.open) return null;
  return exitEffect(input.reason, input.stepId, input.trigger, input.progress);
}

const CHAPTER_IDS = new Set<string>(CHAPTERS.map((c) => c.id));

/** Reads `?tour=<chapter>` from a location search string. */
export function parseTourParam(search: string): ChapterId | null {
  if (!search) return null;
  const value = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  ).get("tour");
  if (!value) return null;
  return CHAPTER_IDS.has(value) ? (value as ChapterId) : null;
}
