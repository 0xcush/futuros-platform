// Tour state. Every decision worth arguing about lives in `src/tour/progress.ts`
// as a pure function; this store is the thin, stateful shell that calls those
// functions in the right order and holds the two values they need.
//
// Two of those values are subtle enough to be worth naming here:
//
//   `trigger`  — the progress rules are trigger-aware. An automatic first run
//                owns the resume marker and the two-strike counter; a manual
//                re-open and a shared `?tour=ia` deep link are side trips that
//                must not move first-run state. The store therefore has to
//                remember HOW this run started, for as long as it lasts.
//
//   `progress` — the SNAPSHOT read once at `start()`. See the SNAPSHOT CONTRACT
//                at the top of `progress.ts`: from beat one onwards storage
//                already holds this run's own footprints (`beginRun` burned the
//                strike, `markProgress` wrote the marker), so re-reading it
//                mid-run would let the two-strike rule misread this run's own
//                writes as a previous departure and burn a strike the visitor
//                never earned. Read once, never again.
//
// `mustComplete` is gone, along with every branch that read it: the tour is
// always skippable.

import { create } from "zustand";
import {
  closeEffect,
  shouldAutoOpen,
  startIndexFor,
  type ExitReason,
  type TourProgress,
  type TourTrigger,
} from "@/tour/progress";
import { beginRun, markProgress, readProgress, writeProgress } from "@/tour/storage";
import { stepsFor } from "@/tour/steps";
import type { ChapterId, TourStepId } from "@/tour/types";
import type { ChatDemoState } from "@/tour/actions";

// One declaration site, re-exported. These constants used to be declared BOTH
// here ("6") and in `storage.ts` ("7"); `writeProgress` wrote the storage copy
// while `hasSeenTour` compared against this one, so the tour could never be
// marked seen and auto-opened on every single visit forever.
export { TOUR_SEEN_KEY, TOUR_VERSION, hasSeenTour } from "@/tour/storage";
export { shouldAutoOpen };

interface TourState {
  open: boolean;
  idx: number;
  /** Which step list is in play. Fixed at `start`; the run does not re-flow. */
  isMobile: boolean;
  /** How this run started. Drives every progress rule. */
  trigger: TourTrigger;
  /** The run-start snapshot. Never re-read mid-run. */
  progress: TourProgress;
  chatState: ChatDemoState;
  /**
   * Once-per-session guard for the demo query, made visible to React so the
   * chat card can render `already_asked` on a re-entry. It composes with the
   * sessionStorage-backed guard `makeTourDeps` installs by default rather than
   * replacing it - see the wiring note in `AtlasOnboarding.tsx`.
   */
  chatFired: boolean;

  start: (trigger: TourTrigger, isMobile: boolean) => void;
  close: (reason: ExitReason) => void;
  setIdx: (i: number) => void;
  next: () => void;
  prev: () => void;
  jumpToChapter: (id: ChapterId) => void;
  setChatState: (s: ChatDemoState) => void;
  markChatFired: () => void;
}

const NO_PROGRESS: TourProgress = { seen: false, resumeAt: null, softClosed: false };

function clampIdx(i: number, isMobile: boolean): number {
  const max = stepsFor(isMobile).length - 1;
  if (!Number.isFinite(i)) return 0;
  return Math.max(0, Math.min(Math.trunc(i), max));
}

function stepIdAt(idx: number, isMobile: boolean): TourStepId {
  return stepsFor(isMobile)[clampIdx(idx, isMobile)].id;
}

export const useTourStore = create<TourState>((set, get) => ({
  open: false,
  idx: 0,
  isMobile: false,
  trigger: { kind: "manual" },
  progress: NO_PROGRESS,
  chatState: "idle",
  chatFired: false,

  /**
   * The order below is the one `beginRun` documents and it is load-bearing:
   * read once, resolve the starting beat from that read, and only then let
   * storage move.
   */
  start: (trigger, isMobile) => {
    const progress = readProgress();
    const idx = startIndexFor(trigger, progress, isMobile);
    beginRun(trigger, progress);
    set({ open: true, isMobile, idx, trigger, progress, chatState: "idle" });
    // The opening beat is a step change like any other. Without this a visitor
    // who reloads on beat one persists nothing and is offered the tour again.
    markProgress(stepIdAt(idx, isMobile), trigger);
  },

  /**
   * `closeEffect` decides what, if anything, to persist. `null` means persist
   * NOTHING, and it means that in two different situations:
   *   - this close already happened (two fast Back presses). Burning a second
   *     strike there would cost the visitor the resume the rule promises, so
   *     the store must not re-enter the state machine at all.
   *   - the run is a side trip (manual re-open, deep link) with no claim on
   *     first-run state.
   * Only the WRITE is guarded. Dismissing the UI is the store's own business
   * and happens either way, or a manually re-opened tour could never be closed.
   */
  close: (reason) => {
    const s = get();
    const effect = closeEffect({
      open: s.open,
      reason,
      stepId: stepIdAt(s.idx, s.isMobile),
      trigger: s.trigger,
      progress: s.progress,
    });
    if (!s.open) return;
    writeProgress(effect);
    set({ open: false });
  },

  setIdx: (i) => {
    const { isMobile, trigger } = get();
    const idx = clampIdx(i, isMobile);
    set({ idx });
    // Persist on EVERY step change, not only on an explicit exit: a visitor who
    // abandons the tour by reloading, closing the tab or following an external
    // link fires no close event at all, and used to persist nothing.
    markProgress(stepIdAt(idx, isMobile), trigger);
  },

  next: () => get().setIdx(get().idx + 1),
  prev: () => get().setIdx(get().idx - 1),

  jumpToChapter: (id) => {
    const i = stepsFor(get().isMobile).findIndex((s) => s.chapter === id);
    if (i >= 0) get().setIdx(i);
  },

  setChatState: (s) => set({ chatState: s }),
  markChatFired: () => set({ chatFired: true }),
}));
