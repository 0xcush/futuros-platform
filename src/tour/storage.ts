// The single localStorage seam for the tour. Every read and write is wrapped:
// Safari private mode throws on setItem, and a throwing onboarding tour would
// take the whole atlas page down.
//
// Wrapping alone is not enough, though. When storage is blocked (Safari private
// mode, Chrome "block all cookies") a swallowed write means nothing is
// remembered, `shouldAutoOpen` stays true, and because PageFade remounts
// AtlasPage on every route change the tour re-opens on every single return to
// /atlas. No number of skips could stop it. So every write also lands in a
// module-level in-memory mirror, and reads prefer the mirror once storage has
// proved unwritable: a skip then sticks for the rest of the session.

import { isTerminalStep, ownsResumeState, isTourStepId, startEffect } from "./progress";
import type { ExitEffect, TourProgress, TourTrigger } from "./progress";
import type { TourStepId } from "./types";

export const TOUR_SEEN_KEY = "futuros_atlas_tour_seen";
/** Bumped 6 -> 7 for tour v2, so returning visitors are shown it once. */
export const TOUR_VERSION = "7";
const RESUME_KEY = "futuros_atlas_tour_resume";
const SOFT_KEY = "futuros_atlas_tour_soft";

const resumeKey = () => `${RESUME_KEY}_${TOUR_VERSION}`;
const softKey = () => `${SOFT_KEY}_${TOUR_VERSION}`;

/** The slice of the Storage API the tour uses. Injected so tests stay DOM-free. */
export interface TourKeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const EMPTY: TourProgress = { seen: false, resumeAt: null, softClosed: false };

let backend: TourKeyValueStore | null | undefined;
let mirror: TourProgress = { ...EMPTY };
let hydrated = false;
/** Set once a read or write throws. From then on the mirror is the truth. */
let storageBroken = false;
/** See `beginRun`. Reset by a real page load, and by `__resetTourStorage`. */
let runBegun = false;

function store(): TourKeyValueStore | null {
  if (backend !== undefined) return backend;
  try {
    backend = typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    backend = null;
  }
  return backend;
}

/**
 * Test seam. Injects a fake store (or `null` for "no storage at all") and wipes
 * the in-memory mirror, so each test starts from a clean visitor.
 */
export function __resetTourStorage(injected: TourKeyValueStore | null): void {
  backend = injected;
  mirror = { ...EMPTY };
  hydrated = false;
  storageBroken = false;
  runBegun = false;
}

export function readProgress(): TourProgress {
  hydrated = true;
  const s = store();
  if (s === null || storageBroken) return { ...mirror };
  try {
    const next: TourProgress = {
      seen: s.getItem(TOUR_SEEN_KEY) === TOUR_VERSION,
      resumeAt: toStepId(s.getItem(resumeKey())),
      softClosed: s.getItem(softKey()) === "1",
    };
    mirror = next;
    return { ...next };
  } catch {
    storageBroken = true;
    return { ...mirror };
  }
}

function toStepId(raw: string | null): TourStepId | null {
  return isTourStepId(raw) ? raw : null;
}

function hydrate(): void {
  if (!hydrated) readProgress();
}

/**
 * Applies an exit effect. `null` writes nothing at all - the run had no claim on
 * the stored state, and echoing a stale run-start snapshot back into storage
 * would erase a newer resume marker. See the snapshot note in `progress.ts`.
 */
export function writeProgress(e: ExitEffect | null): void {
  if (e === null) return;
  hydrate();
  // `markSeen` is one-way: nothing in the tour un-sees a completed run.
  mirror = {
    seen: mirror.seen || e.markSeen,
    resumeAt: e.resumeAt,
    softClosed: e.softClosed,
  };
  const s = store();
  if (s === null || storageBroken) return;
  try {
    if (e.markSeen) s.setItem(TOUR_SEEN_KEY, TOUR_VERSION);
    if (e.resumeAt === null) s.removeItem(resumeKey());
    else s.setItem(resumeKey(), e.resumeAt);
    s.setItem(softKey(), e.softClosed ? "1" : "0");
  } catch {
    // Storage unavailable. The mirror above still holds this session together.
    storageBroken = true;
  }
}

/**
 * Charge this run's strike, at the moment the run starts. `p` is the pre-start
 * snapshot, so the caller's order is fixed and matters:
 *
 *   const p = readProgress();            // the ONE read of the run
 *   if (!shouldAutoOpen(p)) return;
 *   const i = startIndexFor(trigger, p, isMobile);   // resume at their beat
 *   beginRun(trigger, p);                // only now does storage move
 *
 * Reading `p` after this call would show the strike this run just paid and count
 * it as a previous departure. See the SNAPSHOT CONTRACT in `progress.ts` for why
 * that read must not happen at all.
 *
 * Idempotent for the life of the page. `AtlasPage` is remounted by `PageFade` on
 * every route change, and the tour itself changes route (the pilots beat), so an
 * orchestrator that re-runs its mount effect must not be able to charge a second
 * strike for the same visit. The guard fails in the safe direction: at worst the
 * visitor is offered the tour once more, never robbed of it.
 */
export function beginRun(trigger: TourTrigger, p: TourProgress): void {
  if (!ownsResumeState(trigger)) return;
  if (runBegun) return;
  const effect = startEffect(trigger, p);
  if (effect === null) return;
  runBegun = true;
  writeProgress(effect);
}

/**
 * Persist the resume marker on every beat change. Without this, progress was
 * written only on an explicit exit (skip / finish / popstate), so a visitor who
 * abandoned the tour by reloading, closing the tab or following an external
 * link persisted nothing and got the full 8-beat tour again forever.
 *
 * It writes the marker and NOTHING else: no `seen`, no strike. That is why the
 * strike has to be charged by `beginRun` at the start of the run - a departure
 * with no close event never reaches any other write, so for a while every reload
 * left `{seen: false, softClosed: false}` behind and the tour re-offered itself
 * forever. `beginRun` is what makes reload, tab-close and Back land identically.
 *
 * Once the tour is `seen` there is nothing left to resume to, so the marker
 * freezes. That keeps the two departures byte-identical on the second run too:
 * Back clears the marker via `exitEffect`, and a reload would otherwise leave
 * behind whatever beat the visitor happened to reach.
 *
 * Manual re-opens and deep-linked runs write nothing at all: they are not the
 * first-run experience and must not move it. See `ownsResumeState`.
 *
 * The closing card is never marked either: resuming to it would auto-open a tour
 * consisting of its own ending. The previous beat stays as the marker, so a
 * visitor who reloads on the closing card gets the last chapter again, not a
 * single card. An implicit exit ON that card is handled by `exitEffect`, which
 * records the tour as seen.
 */
export function markProgress(stepId: TourStepId, trigger: TourTrigger): void {
  if (!ownsResumeState(trigger)) return;
  if (isTerminalStep(stepId)) return;
  hydrate();
  if (mirror.seen) return;
  if (mirror.resumeAt === stepId) return;
  mirror = { ...mirror, resumeAt: stepId };
  const s = store();
  if (s === null || storageBroken) return;
  try {
    s.setItem(resumeKey(), stepId);
  } catch {
    storageBroken = true;
  }
}

/** Kept for the existing import surface in atlas.tsx. */
export function hasSeenTour(): boolean {
  return readProgress().seen;
}
