// Pure exit/resume semantics. No DOM here by design: `progress.ts` takes a
// snapshot in and returns an effect, and `storage.ts` reads and writes through
// an injected key-value store, so all of this runs in plain bun:test.

import { test, expect } from "bun:test";
import {
  shouldAutoOpen,
  startIndexFor,
  exitEffect,
  closeEffect,
  ownsResumeState,
  startsFromFirstBeat,
  isTerminalStep,
  isTourStepId,
  parseTourParam,
  startEffect,
  type TourProgress,
} from "./progress";
import {
  __resetTourStorage,
  beginRun,
  markProgress,
  readProgress,
  writeProgress,
  type TourKeyValueStore,
} from "./storage";
import { firstIndexOfChapter, stepsFor } from "./steps";
import type { TourStepId } from "./types";

const fresh: TourProgress = { seen: false, resumeAt: null, softClosed: false };
const AUTO = { kind: "auto" } as const;

/** A working store, so storage tests exercise the real read/write round trip. */
function memoryStore(): TourKeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

/** Safari private mode: reads answer, writes throw. */
function blockedStore(): TourKeyValueStore {
  return {
    getItem: () => null,
    setItem: () => {
      throw new DOMException("QuotaExceededError");
    },
    removeItem: () => {
      throw new DOMException("QuotaExceededError");
    },
  };
}

const idAt = (idx: number, isMobile: boolean) => stepsFor(isMobile)[idx].id;

test("a first-time visitor gets the tour", () => {
  expect(shouldAutoOpen(fresh)).toBe(true);
});

test("someone who finished or skipped never sees it again", () => {
  expect(shouldAutoOpen({ seen: true, resumeAt: null, softClosed: false })).toBe(false);
  expect(shouldAutoOpen({ seen: true, resumeAt: "country", softClosed: true })).toBe(false);
});

test("someone who wandered off mid-tour is auto-opened again at their beat", () => {
  const p: TourProgress = { seen: false, resumeAt: "chat", softClosed: true };
  expect(shouldAutoOpen(p)).toBe(true);
  expect(idAt(startIndexFor(AUTO, p, false), false)).toBe("chat");
});

test("finishing marks seen and clears progress", () => {
  expect(exitEffect("finish", "finish", AUTO, fresh)).toEqual({
    markSeen: true,
    resumeAt: null,
    softClosed: false,
  });
});

test("skipping marks seen and clears progress", () => {
  expect(exitEffect("skip", "map", AUTO, fresh)).toEqual({
    markSeen: true,
    resumeAt: null,
    softClosed: false,
  });
});

test("a first implicit exit preserves the beat without marking seen", () => {
  expect(exitEffect("implicit", "country", AUTO, fresh)).toEqual({
    markSeen: false,
    resumeAt: "country",
    softClosed: true,
  });
});

test("a second implicit exit gives up and marks seen, so it never nags a third time", () => {
  const afterFirst: TourProgress = { seen: false, resumeAt: "country", softClosed: true };
  expect(exitEffect("implicit", "sovereign", AUTO, afterFirst)).toEqual({
    markSeen: true,
    resumeAt: null,
    softClosed: true,
  });
});

test("an explicit re-open always restarts at the beginning, ignoring resumeAt", () => {
  const p: TourProgress = { seen: false, resumeAt: "sovereign", softClosed: true };
  expect(startIndexFor({ kind: "manual" }, p, false)).toBe(0);
});

test("a deep link starts at that chapter's first beat", () => {
  expect(startIndexFor({ kind: "deeplink", chapter: "ia" }, fresh, false)).toBe(
    firstIndexOfChapter("ia", false),
  );
});

test("a deep link resolves against the mobile step list on mobile", () => {
  expect(startIndexFor({ kind: "deeplink", chapter: "pilotos" }, fresh, true)).toBe(
    firstIndexOfChapter("pilotos", true),
  );
});

test("a resume marker from an older tour version falls back to the start", () => {
  const p = { seen: false, resumeAt: "no-such-beat", softClosed: true } as unknown as TourProgress;
  expect(startIndexFor(AUTO, p, false)).toBe(0);
});

test("parseTourParam accepts known chapters and rejects anything else", () => {
  expect(parseTourParam("?tour=ia")).toBe("ia");
  expect(parseTourParam("?lang=en&tour=pilotos")).toBe("pilotos");
  expect(parseTourParam("?tour=nope")).toBeNull();
  expect(parseTourParam("?lang=en")).toBeNull();
  expect(parseTourParam("")).toBeNull();
});

// ---------------------------------------------------------------------------
// Regressions
// ---------------------------------------------------------------------------

// DEFECT 1 — progress used to be written only on an explicit exit, so a visitor
// who abandoned by reloading, closing the tab or following an external link
// persisted nothing and met the full 8-beat tour again forever.
test("defect 1: every beat change persists a resume marker without marking seen", () => {
  __resetTourStorage(memoryStore());

  markProgress("pillars", AUTO);
  markProgress("country", AUTO);
  markProgress("chat", AUTO);

  // Simulate the reload: a brand-new read of the same underlying store.
  const afterReload = readProgress();
  expect(afterReload.resumeAt).toBe("chat");
  expect(afterReload.seen).toBe(false);
  expect(shouldAutoOpen(afterReload)).toBe(true);
  expect(idAt(startIndexFor(AUTO, afterReload, false), false)).toBe("chat");
});

// STRENGTHENED (round 3): both arms now open the run through `beginRun`, as a
// real run does, and the whole state is compared instead of two of its three
// fields. The old version skipped the run start - which is exactly where the
// strike is paid - and ignored `softClosed`, so it could not see that the reload
// arm was leaving `softClosed: false` behind while the Back arm left `true`.
test("defect 1: a reload and a Back press leave the visitor in the same state", () => {
  __resetTourStorage(memoryStore());
  beginRun(AUTO, readProgress());
  markProgress("chat", AUTO);
  const afterReload = readProgress();

  __resetTourStorage(memoryStore());
  const snapshot = readProgress();
  beginRun(AUTO, snapshot);
  markProgress("chat", AUTO);
  writeProgress(exitEffect("implicit", "chat", AUTO, snapshot));
  const afterBack = readProgress();

  expect(afterReload).toEqual(afterBack);
  expect(afterReload).toEqual({ seen: false, resumeAt: "chat", softClosed: true });
});

// DEFECT 2 — exitEffect was blind to how the run started, so a new visitor who
// opened a shared /atlas?tour=ia link and left got resumeAt=4 persisted and
// their first organic tour began at the chat beat, skipping thesis and atlas.
test("defect 2: abandoning a deep-linked run leaves the first-run state untouched", () => {
  const deeplink = { kind: "deeplink", chapter: "ia" } as const;
  expect(ownsResumeState(deeplink)).toBe(false);
  // CONTRACT CHANGE (round 2, defect 1): the effect is now `null` - persist
  // nothing - where it used to echo the run-start snapshot back into storage.
  expect(exitEffect("implicit", "chat", deeplink, fresh)).toBeNull();

  __resetTourStorage(memoryStore());
  markProgress("chat", deeplink);
  markProgress("sovereign", deeplink);
  const p = readProgress();
  expect(p.resumeAt).toBeNull();
  expect(p.softClosed).toBe(false);
  // Their first organic tour still starts at the thesis.
  expect(startIndexFor(AUTO, p, false)).toBe(0);
});

test("defect 2: abandoning a manual re-open neither marks a beat nor burns a strike", () => {
  const manual = { kind: "manual" } as const;
  const p: TourProgress = { seen: false, resumeAt: "country", softClosed: true };
  expect(ownsResumeState(manual)).toBe(false);
  // The pending auto-run marker survives; nothing advances.
  // CONTRACT CHANGE (round 2, defect 1): "leave it alone" is now expressed as
  // `null` (write nothing) rather than as a copy of the run-start snapshot.
  expect(exitEffect("implicit", "pilots", manual, p)).toBeNull();

  __resetTourStorage(memoryStore());
  markProgress("pilots", manual);
  expect(readProgress().resumeAt).toBeNull();
});

test("defect 2: finishing or skipping marks seen for a run that started at beat 0", () => {
  // CONTRACT CHANGE (round 2, defect 2): this used to assert "every trigger
  // kind". A deep link into a later chapter no longer marks the tour seen, and
  // is covered by the round-2 defect 2 tests below.
  for (const trigger of [
    AUTO,
    { kind: "manual" } as const,
    { kind: "deeplink", chapter: "tesis" } as const,
  ]) {
    expect(startIndexFor(trigger, fresh, false)).toBe(0);
    expect(exitEffect("finish", "finish", trigger, fresh)?.markSeen).toBe(true);
    expect(exitEffect("skip", "chat", trigger, fresh)?.markSeen).toBe(true);
  }
});

// DEFECT 4 — resumeAt was a viewport-relative index. Leaving desktop at index 4
// ('chat') and returning on a phone resumed at index 4, which is 'sovereign'.
test("defect 4: a beat left on desktop resumes on the same beat on mobile", () => {
  const effect = exitEffect("implicit", "chat", AUTO, fresh);
  expect(effect?.resumeAt).toBe("chat");

  const p: TourProgress = { seen: false, resumeAt: effect?.resumeAt ?? null, softClosed: true };
  expect(idAt(startIndexFor(AUTO, p, false), false)).toBe("chat");
  expect(idAt(startIndexFor(AUTO, p, true), true)).toBe("chat");
  // The indices genuinely differ across viewports; the beat does not.
  expect(startIndexFor(AUTO, p, false)).not.toBe(startIndexFor(AUTO, p, true));
});

test("defect 4: a beat this viewport drops falls back to the start", () => {
  const p: TourProgress = { seen: false, resumeAt: "map", softClosed: true };
  expect(idAt(startIndexFor(AUTO, p, false), false)).toBe("map");
  expect(startIndexFor(AUTO, p, true)).toBe(0);
});

test("defect 4: only real step IDs survive the round trip through storage", () => {
  expect(isTourStepId("chat")).toBe(true);
  expect(isTourStepId("4")).toBe(false);
  expect(isTourStepId(null)).toBe(false);

  const s = memoryStore();
  s.setItem("futuros_atlas_tour_resume_7", "4");
  __resetTourStorage(s);
  expect(readProgress().resumeAt).toBeNull();
});

// DEFECT 3 — with localStorage blocked, writeProgress swallowed the error and
// nothing was remembered, so shouldAutoOpen stayed true and the tour re-opened
// on every return to /atlas (PageFade remounts AtlasPage on each route change).
test("defect 3: a skip sticks for the session even when storage is blocked", () => {
  __resetTourStorage(blockedStore());

  writeProgress(exitEffect("skip", "country", AUTO, readProgress()));

  // Every later remount of AtlasPage asks again, and must be told no.
  expect(readProgress().seen).toBe(true);
  expect(shouldAutoOpen(readProgress())).toBe(false);
  expect(shouldAutoOpen(readProgress())).toBe(false);
});

test("defect 3: with storage missing entirely, an implicit exit still resumes", () => {
  __resetTourStorage(null);

  writeProgress(exitEffect("implicit", "chat", AUTO, readProgress()));

  const p = readProgress();
  expect(p.seen).toBe(false);
  expect(p.resumeAt).toBe("chat");
  expect(p.softClosed).toBe(true);
  // The second strike now lands, instead of looping the first one forever.
  expect(exitEffect("implicit", "pilots", AUTO, p)?.markSeen).toBe(true);
});

test("defect 3: a blocked store does not fabricate progress for a fresh visitor", () => {
  __resetTourStorage(blockedStore());
  expect(shouldAutoOpen(readProgress())).toBe(true);
});

// DEFECT 5 — exitEffect('implicit') is a non-idempotent transition and close()
// had no `open` guard, so two Back presses in quick succession burned both
// strikes and the promised resume never happened.
test("defect 5: a duplicate close event is a no-op, so the resume survives", () => {
  const first = closeEffect({
    open: true,
    reason: "implicit",
    stepId: "chat",
    trigger: AUTO,
    progress: fresh,
  });
  expect(first).toEqual({ markSeen: false, resumeAt: "chat", softClosed: true });

  // The store applied that effect and set open=false. The second Back press
  // arrives against a closed tour and must change nothing.
  const second = closeEffect({
    open: false,
    reason: "implicit",
    stepId: "chat",
    trigger: AUTO,
    progress: { seen: false, resumeAt: "chat", softClosed: true },
  });
  expect(second).toBeNull();

  __resetTourStorage(memoryStore());
  writeProgress(first as NonNullable<typeof first>);
  if (second !== null) writeProgress(second);
  const p = readProgress();
  expect(p.seen).toBe(false);
  expect(p.resumeAt).toBe("chat");
  expect(shouldAutoOpen(p)).toBe(true);
});

test("defect 5: exitEffect is safe to call twice for the same exit", () => {
  const once = exitEffect("implicit", "chat", AUTO, fresh);
  const twice = exitEffect("implicit", "chat", AUTO, fresh);
  expect(twice).toEqual(once);

  // Applying the same effect twice is also a no-op at the storage layer.
  __resetTourStorage(memoryStore());
  writeProgress(once);
  const after1 = readProgress();
  writeProgress(twice);
  expect(readProgress()).toEqual(after1);
});

// ---------------------------------------------------------------------------
// Regressions, round 2 (defects found by re-reviewing the fixes above)
// ---------------------------------------------------------------------------

// R2 DEFECT 1 — the non-owning implicit exit echoed the run-start snapshot back
// into storage. That is a no-op only while the snapshot is still current, and it
// is not: the auto run's own exit has already written a newer marker.
test("round 2 defect 1: a manual re-open on the same mount cannot erase a pending resume", () => {
  __resetTourStorage(memoryStore());

  // The auto run walked to 'country'; the visitor pressed Back. Storage now
  // holds the pending marker and the first strike.
  writeProgress(exitEffect("implicit", "country", AUTO, fresh));
  expect(readProgress()).toEqual({ seen: false, resumeAt: "country", softClosed: true });

  // Same page mount, so the run-start snapshot is still the mount-time one and
  // is now stale. They click "recorrido" in the nav, watch a beat and leave.
  const staleSnapshot = fresh;
  const effect = exitEffect("implicit", "welcome", { kind: "manual" }, staleSnapshot);
  expect(effect).toBeNull();
  writeProgress(effect);

  // The pending resume and its strike survive untouched.
  expect(readProgress()).toEqual({ seen: false, resumeAt: "country", softClosed: true });
});

test("round 2 defect 1: a deep-linked side trip cannot erase a pending resume either", () => {
  __resetTourStorage(memoryStore());
  writeProgress(exitEffect("implicit", "country", AUTO, fresh));

  // A second tab, opened on a shared link, still holding its own stale snapshot.
  const deeplink = { kind: "deeplink", chapter: "pilotos" } as const;
  writeProgress(exitEffect("implicit", "pilots", deeplink, fresh));

  const p = readProgress();
  expect(p.resumeAt).toBe("country");
  expect(p.softClosed).toBe(true);
  expect(idAt(startIndexFor(AUTO, p, false), false)).toBe("country");
});

// R2 DEFECT 2 — finish/skip marked the whole tour seen however the run started,
// so sitting through a two-beat /atlas?tour=pilotos link permanently suppressed
// the visitor's organic first tour: no thesis, no atlas, no IA chapter, ever.
test("round 2 defect 2: finishing a mid-tour deep link does not consume the first tour", () => {
  const deeplink = { kind: "deeplink", chapter: "pilotos" } as const;
  expect(startsFromFirstBeat(deeplink)).toBe(false);
  expect(startIndexFor(deeplink, fresh, false)).toBeGreaterThan(0);
  expect(exitEffect("finish", "finish", deeplink, fresh)).toBeNull();
  expect(exitEffect("skip", "pilots", deeplink, fresh)).toBeNull();

  __resetTourStorage(memoryStore());
  writeProgress(exitEffect("finish", "finish", deeplink, fresh));

  const p = readProgress();
  expect(p.seen).toBe(false);
  expect(shouldAutoOpen(p)).toBe(true);
  // And the organic tour still opens at the thesis, not where the link left off.
  expect(idAt(startIndexFor(AUTO, p, false), false)).toBe("welcome");
});

test("round 2 defect 2: a deep link into the first chapter is a full run and marks seen", () => {
  const fromStart = { kind: "deeplink", chapter: "tesis" } as const;
  expect(startsFromFirstBeat(fromStart)).toBe(true);
  expect(startsFromFirstBeat(AUTO)).toBe(true);
  expect(startsFromFirstBeat({ kind: "manual" })).toBe(true);

  __resetTourStorage(memoryStore());
  writeProgress(exitEffect("finish", "finish", fromStart, fresh));
  expect(shouldAutoOpen(readProgress())).toBe(false);
});

test("round 2 defect 2: every mid-tour chapter is a side trip on both viewports", () => {
  for (const chapter of ["atlas", "ia", "pilotos"] as const) {
    const trigger = { kind: "deeplink", chapter } as const;
    expect(startsFromFirstBeat(trigger)).toBe(false);
    expect(startIndexFor(trigger, fresh, false)).toBeGreaterThan(0);
    expect(startIndexFor(trigger, fresh, true)).toBeGreaterThan(0);
  }
});

// R2 DEFECT 3 — the terminal beat was persisted as a resume marker, so leaving
// on the closing card auto-opened a one-card "tour" that was only the ending.
test("round 2 defect 3: reaching the closing card never persists it as a resume marker", () => {
  __resetTourStorage(memoryStore());
  markProgress("pilots", AUTO);
  markProgress("finish", AUTO);

  const p = readProgress();
  expect(isTerminalStep("finish")).toBe(true);
  expect(p.resumeAt).toBe("pilots");
  expect(idAt(startIndexFor(AUTO, p, false), false)).not.toBe("finish");
});

test("round 2 defect 3: abandoning on the closing card counts as having seen the tour", () => {
  __resetTourStorage(memoryStore());
  writeProgress(exitEffect("implicit", "finish", AUTO, fresh));

  const p = readProgress();
  expect(p.resumeAt).toBeNull();
  expect(p.seen).toBe(true);
  expect(shouldAutoOpen(p)).toBe(false);
});

test("round 2 defect 3: a terminal marker left by an older build restarts the tour", () => {
  const p: TourProgress = { seen: false, resumeAt: "finish", softClosed: true };
  expect(startIndexFor(AUTO, p, false)).toBe(0);
  expect(startIndexFor(AUTO, p, true)).toBe(0);
});

// ---------------------------------------------------------------------------
// Regressions, round 3
// ---------------------------------------------------------------------------

// R3 DEFECT 1 — `markProgress` persisted the resume marker but never the strike,
// so the two-strike rule only ever charged visitors who left via Back. A reload,
// a closed tab or a followed external link fires no close event, reaches no other
// write, and so left `{seen: false, softClosed: false}` behind: six consecutive
// load-then-reload visits ALL auto-opened, ending at
// `{seen: false, resumeAt: "country", softClosed: false}`. The strike is now
// charged by `beginRun` at the start of the run, where every departure pays it.

/**
 * One page load, driven through the real entry points in the order `beginRun`
 * documents. A load starts with empty module state and a surviving disk, which
 * is what `__resetTourStorage(disk)` reproduces.
 *
 * `end: "reload"` is the departure that reports nothing: reload, tab close,
 * external link. The others fire their close event.
 */
function pageLoad(
  disk: TourKeyValueStore,
  walk: TourStepId[],
  end: "reload" | "back" | "finish" | "skip",
): { opened: boolean; startedAt: TourStepId | null } {
  __resetTourStorage(disk);
  const snapshot = readProgress();
  if (!shouldAutoOpen(snapshot)) return { opened: false, startedAt: null };

  const startedAt = idAt(startIndexFor(AUTO, snapshot, false), false);
  beginRun(AUTO, snapshot);
  for (const id of walk) markProgress(id, AUTO);

  const last = walk.length > 0 ? (walk[walk.length - 1] as TourStepId) : startedAt;
  if (end === "back") {
    writeProgress(
      closeEffect({
        open: true,
        reason: "implicit",
        stepId: last,
        trigger: AUTO,
        progress: snapshot,
      }),
    );
  } else if (end === "finish") {
    writeProgress(exitEffect("finish", "finish", AUTO, snapshot));
  } else if (end === "skip") {
    writeProgress(exitEffect("skip", last, AUTO, snapshot));
  }
  return { opened: true, startedAt };
}

const readDisk = (disk: TourKeyValueStore): TourProgress => {
  __resetTourStorage(disk);
  return readProgress();
};

test("round 3 defect 1: a visitor who only ever reloads is auto-offered exactly twice", () => {
  const disk = memoryStore();
  const opens: boolean[] = [];
  const startedAt: (TourStepId | null)[] = [];

  // Six visits, every one of them abandoned with no close event whatsoever.
  for (let visit = 0; visit < 6; visit++) {
    const run = pageLoad(disk, ["country"], "reload");
    opens.push(run.opened);
    startedAt.push(run.startedAt);
  }

  // The sequence terminates. Before the fix this was [true x 6].
  expect(opens).toEqual([true, true, false, false, false, false]);
  // Offered once more, at their beat, and not from the top.
  expect(startedAt[0]).toBe("welcome");
  expect(startedAt[1]).toBe("country");
  expect(readDisk(disk)).toEqual({ seen: true, resumeAt: null, softClosed: true });
});

test("round 3 defect 1: reload and Back reach the same end state on both strikes", () => {
  const reloaded = memoryStore();
  const backed = memoryStore();

  pageLoad(reloaded, ["country"], "reload");
  pageLoad(backed, ["country"], "back");
  const afterFirst = readDisk(reloaded);
  expect(afterFirst).toEqual(readDisk(backed));
  expect(afterFirst).toEqual({ seen: false, resumeAt: "country", softClosed: true });
  expect(shouldAutoOpen(afterFirst)).toBe(true);

  pageLoad(reloaded, ["chat"], "reload");
  pageLoad(backed, ["chat"], "back");
  const afterSecond = readDisk(reloaded);
  expect(afterSecond).toEqual(readDisk(backed));
  expect(afterSecond).toEqual({ seen: true, resumeAt: null, softClosed: true });
  expect(shouldAutoOpen(afterSecond)).toBe(false);
});

test("round 3 defect 1: finishing the first run still marks seen immediately", () => {
  const disk = memoryStore();
  const run = pageLoad(disk, ["country", "pilots"], "finish");
  expect(run.opened).toBe(true);

  const p = readDisk(disk);
  expect(p.seen).toBe(true);
  expect(shouldAutoOpen(p)).toBe(false);
});

test("round 3 defect 1: skipping the resumed run marks seen and clears the beat", () => {
  const disk = memoryStore();
  pageLoad(disk, ["country"], "reload");

  const second = pageLoad(disk, [], "skip");
  expect(second.startedAt).toBe("country");

  const p = readDisk(disk);
  expect(p.seen).toBe(true);
  expect(p.resumeAt).toBeNull();
  expect(shouldAutoOpen(p)).toBe(false);
});

test("round 3 defect 1: only an auto run pays the strike", () => {
  expect(startEffect({ kind: "manual" }, fresh)).toBeNull();
  expect(startEffect({ kind: "deeplink", chapter: "ia" }, fresh)).toBeNull();
  expect(startEffect({ kind: "deeplink", chapter: "tesis" }, fresh)).toBeNull();
  // Nothing left to charge once the tour is done with them.
  expect(startEffect(AUTO, { seen: true, resumeAt: null, softClosed: true })).toBeNull();

  const disk = memoryStore();
  __resetTourStorage(disk);
  const p = readProgress();
  beginRun({ kind: "deeplink", chapter: "ia" }, p);
  beginRun({ kind: "manual" }, p);
  expect(readProgress()).toEqual(fresh);
  // And the strike an auto run has not yet paid is still theirs to pay.
  expect(startEffect(AUTO, p)).toEqual({
    markSeen: false,
    resumeAt: null,
    softClosed: true,
  });
});

test("round 3 defect 1: a remount inside one page load cannot charge a second strike", () => {
  // PageFade remounts AtlasPage on every route change and the tour changes route
  // itself, so the orchestrator's mount effect can run more than once per visit.
  const disk = memoryStore();
  __resetTourStorage(disk);
  const snapshot = readProgress();

  beginRun(AUTO, snapshot);
  beginRun(AUTO, snapshot);
  beginRun(AUTO, readProgress()); // even a snapshot re-read, which the contract forbids

  expect(readProgress()).toEqual({ seen: false, resumeAt: null, softClosed: true });
  expect(shouldAutoOpen(readProgress())).toBe(true);
});

test("round 3 defect 1: the resume marker freezes once the tour is seen", () => {
  const disk = memoryStore();
  __resetTourStorage(disk);
  writeProgress(exitEffect("skip", "country", AUTO, readProgress()));

  markProgress("chat", AUTO);
  expect(readProgress().resumeAt).toBeNull();
});
