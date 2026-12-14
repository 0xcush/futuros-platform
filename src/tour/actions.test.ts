// The action layer against fake dependencies. No stores, no DOM, no real timers.

import { test, expect } from "bun:test";
import {
  composerReachable,
  isCitationMarker,
  isEditableTarget,
  nextFocusTarget,
  openChatAndAsk,
  ownsActivationKey,
  runAction,
  shouldCloseChatPanel,
  trapReachesChatPanel,
  CHAT_TIMEOUT_MS,
  type ActionContext,
  type ChatDemoState,
  type ChatObservation,
  type TourDeps,
} from "./actions";
import { DEMO, STEPS, effectiveLayout, stepsFor } from "./steps";
import type { TourStep, TourStepId } from "./types";

interface Recorder {
  deps: TourDeps;
  calls: string[];
  /** Mutable snapshot the fake store hands back to observe(). */
  obs: ChatObservation;
  /** Mutate the snapshot and notify subscribers, like a real store write. */
  emit: (patch: Partial<ChatObservation>) => void;
  fireTimer: () => void;
  timerSet: boolean;
  timerCleared: () => boolean;
  subscriberCount: () => number;
  resolveSend: () => void;
  rejectSend: (e: Error) => void;
}

function recorder(opts: { turns?: number; fired?: boolean; panelOpen?: boolean } = {}): Recorder {
  const calls: string[] = [];
  let panelOpen = opts.panelOpen ?? false;
  const listeners = new Set<() => void>();
  let timerFn: (() => void) | null = null;
  let cleared = false;
  let fired = opts.fired ?? false;
  let resolveSend!: () => void;
  let rejectSend!: (e: Error) => void;
  const sendPromise = new Promise<void>((res, rej) => {
    resolveSend = res;
    rejectSend = rej;
  });
  const obs: ChatObservation = { hasText: false, errored: false, streaming: false };

  const deps: TourDeps = {
    atlas: {
      resetToRegion: () => void calls.push("resetToRegion"),
      selectCountry: (iso) => void calls.push(`selectCountry:${iso}`),
      toggleParameter: (slug) => void calls.push(`toggleParameter:${slug}`),
      openParameter: () => null,
    },
    chat: {
      openPanel: () => {
        calls.push("openPanel");
        panelOpen = true;
      },
      closePanel: () => {
        calls.push("closePanel");
        panelOpen = false;
      },
      isPanelOpen: () => panelOpen,
      turnCount: () => opts.turns ?? 0,
      send: (text) => {
        calls.push(`send:${text}`);
        return sendPromise;
      },
      observe: () => ({ ...obs }),
      subscribe: (fn) => {
        calls.push("subscribe");
        listeners.add(fn);
        return () => {
          calls.push("unsubscribe");
          listeners.delete(fn);
        };
      },
      hasFired: () => fired,
      markFired: () => {
        calls.push("markFired");
        fired = true;
      },
    },
    navigate: (to) => void calls.push(`navigate:${to}`),
    setTimer: (fn) => {
      timerFn = fn;
      return 1;
    },
    clearTimer: () => {
      cleared = true;
      calls.push("clearTimer");
    },
  };

  const rec: Recorder = {
    deps,
    calls,
    obs,
    emit: (patch) => {
      Object.assign(obs, patch);
      for (const fn of [...listeners]) fn();
    },
    fireTimer: () => timerFn?.(),
    get timerSet() {
      return timerFn !== null;
    },
    timerCleared: () => cleared,
    subscriberCount: () => listeners.size,
    resolveSend,
    rejectSend,
  };
  return rec;
}

const SEED = "¿Qué frena la adopción de IA en Chile?";

const ctx: ActionContext = {
  seedQuestion: SEED,
  onCitations: () => {},
};

/** A context that records late downgrades and can be cancelled mid-beat. */
function makeCtx(): ActionContext & { updates: ChatDemoState[]; cancel: () => void } {
  const updates: ChatDemoState[] = [];
  let cancelled = false;
  return {
    seedQuestion: SEED,
    onCitations: () => {},
    onUpdate: (s) => void updates.push(s),
    isCancelled: () => cancelled,
    updates,
    cancel: () => {
      cancelled = true;
    },
  };
}

/* ── non-chat verbs ───────────────────────────────────────────────────── */

test("resetRegion resets the atlas to the regional view", async () => {
  const r = recorder();
  expect(await runAction("resetRegion", r.deps, ctx)).toBeNull();
  expect(r.calls).toEqual(["resetToRegion"]);
});

test("openDemoParameter selects the demo country and opens the demo parameter", async () => {
  const r = recorder();
  expect(await runAction("openDemoParameter", r.deps, ctx)).toBeNull();
  expect(r.calls).toEqual([
    `selectCountry:${DEMO.iso}`,
    `toggleParameter:${DEMO.param}`,
  ]);
});

test("openDemoParameter does not toggle a parameter that is already open", async () => {
  const r = recorder();
  r.deps.atlas.openParameter = () => DEMO.param;
  expect(await runAction("openDemoParameter", r.deps, ctx)).toBeNull();
  expect(r.calls).toEqual([`selectCountry:${DEMO.iso}`]);
});

test("gotoDemoPilot navigates to the demo pilot route", async () => {
  const r = recorder();
  expect(await runAction("gotoDemoPilot", r.deps, ctx)).toBeNull();
  expect(r.calls).toEqual([`navigate:/pilotos/${DEMO.pilot}`]);
});

/* ── the chat beat ────────────────────────────────────────────────────── */

test("the chat beat opens the panel and fires the seeded question", async () => {
  const r = recorder();
  const p = openChatAndAsk(r.deps, ctx);
  expect(r.calls.slice(0, 2)).toEqual(["openPanel", "subscribe"]);
  expect(r.calls).toContain(`send:${ctx.seedQuestion}`);
  r.emit({ streaming: true, hasText: true });
  expect(await p).toBe("answered");
});

test("the first streamed token answers - it does not wait for completion", async () => {
  const r = recorder();
  const p = openChatAndAsk(r.deps, ctx);
  // A healthy answer streams for 25-60s. Only the first token has landed here,
  // and send() has NOT resolved: the beat must already read as answered.
  r.emit({ streaming: true });
  r.emit({ hasText: true });
  expect(await p).toBe("answered");
  // The first-token budget is met, so the timer is released immediately...
  expect(r.timerCleared()).toBe(true);
  // ...but the subscription stays: the turn can still fail mid-stream.
  expect(r.subscriberCount()).toBe(1);
});

test("runAction surfaces the resolved chat state so the card can swap copy", async () => {
  const r = recorder();
  const p = runAction("openChatAndAsk", r.deps, ctx);
  r.emit({ streaming: true, hasText: true });
  expect(await p).toBe("answered");
});

test("an errored turn with no text degrades to the fallback state", async () => {
  const r = recorder();
  const p = openChatAndAsk(r.deps, ctx);
  // The real client never rejects send(); it writes an error onto the turn.
  r.emit({ streaming: true });
  r.emit({ streaming: false, errored: true });
  expect(await p).toBe("fallback");
  expect(r.timerCleared()).toBe(true);
  expect(r.subscriberCount()).toBe(0);
});

test("a stream that ends without ever producing text degrades to fallback", async () => {
  const r = recorder();
  const p = openChatAndAsk(r.deps, ctx);
  r.emit({ streaming: true });
  r.emit({ streaming: false });
  expect(await p).toBe("fallback");
});

test("no first token before the timeout degrades to the fallback state", async () => {
  const r = recorder();
  const p = openChatAndAsk(r.deps, ctx);
  expect(r.timerSet).toBe(true);
  r.fireTimer();
  expect(await p).toBe("fallback");
  expect(r.subscriberCount()).toBe(0);
});

test("the first-token budget clears the measured production first-token latency", () => {
  // Timed against the live /api/chat SSE stream for the tour's own seeded
  // question: provider 0.2s · tool 4.4s · citations 4.5s · text 14.8s. The
  // retrieval runs before the model says anything, so the budget has to clear
  // ~15s or the fallback fires on every healthy answer, which is what 12s did.
  expect(CHAT_TIMEOUT_MS).toBe(30_000);
  expect(CHAT_TIMEOUT_MS).toBeGreaterThan(15_000);
  // Still well inside the server's own 100s budget, so a dead stream is caught.
  expect(CHAT_TIMEOUT_MS).toBeLessThan(100_000);
});

test("the chat beat never clobbers an existing conversation", async () => {
  const r = recorder({ turns: 2 });
  expect(await openChatAndAsk(r.deps, ctx)).toBe("existing_thread");
  expect(r.calls).toEqual(["openPanel"]);
  expect(r.timerSet).toBe(false);
  expect(r.subscriberCount()).toBe(0);
});

test("a query already fired this session is never billed twice", async () => {
  // The chat panel's reset button empties `turns`, so turnCount is 0 again here.
  const r = recorder({ turns: 0, fired: true });
  expect(await openChatAndAsk(r.deps, ctx)).toBe("already_asked");
  expect(r.calls).toEqual(["openPanel"]);
  expect(r.calls).not.toContain(`send:${ctx.seedQuestion}`);
  expect(r.timerSet).toBe(false);
});

test("re-entering the chapter after a chat reset does not send a second query", async () => {
  const r = recorder();
  const first = openChatAndAsk(r.deps, ctx);
  r.emit({ streaming: true, hasText: true });
  expect(await first).toBe("answered");

  // Visitor hits the panel's reset button (turns: []) and re-enters the beat.
  const second = await openChatAndAsk(r.deps, ctx);
  expect(second).toBe("already_asked");
  expect(r.calls.filter((c) => c === `send:${ctx.seedQuestion}`)).toHaveLength(1);
  expect(r.calls.filter((c) => c === "markFired")).toHaveLength(1);
});

/* ── the three no-send causes stay apart (defects 4 + 14) ─────────────── */

test("a pre-existing conversation and our own spent query are different states", async () => {
  const visitorThread = recorder({ turns: 2, fired: false });
  const ourQuerySpent = recorder({ turns: 0, fired: true });
  expect(await openChatAndAsk(visitorThread.deps, ctx)).toBe("existing_thread");
  expect(await openChatAndAsk(ourQuerySpent.deps, ctx)).toBe("already_asked");
});

test("our demo answer still on screen reads as already_asked, not existing_thread", async () => {
  // Re-entering the beat with OUR answer still in `turns`: claiming the visitor
  // had a conversation open would contradict what they can see.
  const r = recorder({ turns: 2, fired: true });
  expect(await openChatAndAsk(r.deps, ctx)).toBe("already_asked");
});

test("re-entering after our answer was reset reads as already_asked, not existing_thread", async () => {
  // The panel is visibly EMPTY here (reset emptied `turns`), so "you already had
  // a conversation open" would be plainly false.
  const r = recorder({ turns: 0, fired: true });
  expect(await openChatAndAsk(r.deps, ctx)).toBe("already_asked");
});

/* ── a turn that fails AFTER the first token (defect 5) ───────────────── */

test("an error arriving after the first token downgrades the card to fallback", async () => {
  const c = makeCtx();
  const r = recorder();
  const p = openChatAndAsk(r.deps, c);
  r.emit({ streaming: true, hasText: true });
  expect(await p).toBe("answered");
  // Three words streamed, then the stream died upstream.
  r.emit({ streaming: false, errored: true });
  expect(c.updates).toEqual(["fallback"]);
  expect(r.subscriberCount()).toBe(0);
});

test("the subscription survives the first token and is released when streaming ends", async () => {
  const c = makeCtx();
  const r = recorder();
  const p = openChatAndAsk(r.deps, c);
  r.emit({ streaming: true, hasText: true });
  await p;
  expect(r.subscriberCount()).toBe(1);
  r.emit({ streaming: false });
  expect(r.subscriberCount()).toBe(0);
  // A clean completion is not a state change: the card already says "answered".
  expect(c.updates).toEqual([]);
});

test("onUpdate is never called for the state the promise already resolved with", async () => {
  const c = makeCtx();
  const r = recorder();
  const p = openChatAndAsk(r.deps, c);
  r.emit({ streaming: true, hasText: true });
  await p;
  r.emit({ hasText: true });
  r.emit({ streaming: false, hasText: true });
  expect(c.updates).toEqual([]);
});

test("a late error after teardown cannot reach the card", async () => {
  const c = makeCtx();
  const r = recorder();
  const p = openChatAndAsk(r.deps, c);
  r.emit({ streaming: true, hasText: true });
  await p;
  r.emit({ streaming: false });
  expect(r.subscriberCount()).toBe(0);
  r.emit({ errored: true });
  expect(c.updates).toEqual([]);
});

/* ── cancellation seam (defect 6) ─────────────────────────────────────── */

test("a tour closed mid-beat resolves cancelled and tears everything down", async () => {
  const c = makeCtx();
  const r = recorder();
  const p = openChatAndAsk(r.deps, c);
  c.cancel();
  r.emit({ streaming: true });
  expect(await p).toBe("cancelled");
  expect(r.subscriberCount()).toBe(0);
  expect(r.calls).toContain("clearTimer");
  expect(r.calls).toContain("unsubscribe");
});

test("the timeout honours cancellation instead of resolving fallback", async () => {
  const c = makeCtx();
  const r = recorder();
  const p = openChatAndAsk(r.deps, c);
  c.cancel();
  r.fireTimer();
  expect(await p).toBe("cancelled");
  expect(r.subscriberCount()).toBe(0);
});

test("cancelling after the answer landed tears down without notifying a dead orchestrator", async () => {
  const c = makeCtx();
  const r = recorder();
  const p = openChatAndAsk(r.deps, c);
  r.emit({ streaming: true, hasText: true });
  expect(await p).toBe("answered");
  c.cancel();
  r.emit({ errored: true });
  expect(r.subscriberCount()).toBe(0);
  expect(c.updates).toEqual([]);
});

test("an uncancelled beat still behaves exactly as before", async () => {
  const c = makeCtx();
  const r = recorder();
  const p = openChatAndAsk(r.deps, c);
  r.emit({ streaming: true });
  r.emit({ streaming: false });
  expect(await p).toBe("fallback");
});

test("markFired is called exactly once, before anything is awaited", async () => {
  const r = recorder();
  const p = openChatAndAsk(r.deps, ctx);
  // Synchronously after the call, the guard is already set and the send is out.
  expect(r.calls.filter((c) => c === "markFired")).toHaveLength(1);
  expect(r.calls.indexOf("markFired")).toBeLessThan(
    r.calls.indexOf(`send:${ctx.seedQuestion}`),
  );
  r.emit({ streaming: true, hasText: true });
  await p;
  expect(r.calls.filter((c) => c === "markFired")).toHaveLength(1);
});

test("the subscription and the timer are torn down once the answer finishes streaming", async () => {
  const r = recorder();
  const p = openChatAndAsk(r.deps, ctx);
  r.emit({ streaming: true, hasText: true });
  await p;
  // The timer goes at the first token; the subscription goes at end of stream.
  expect(r.calls).toContain("clearTimer");
  expect(r.calls).not.toContain("unsubscribe");
  r.emit({ streaming: false });
  expect(r.subscriberCount()).toBe(0);
  expect(r.calls).toContain("unsubscribe");
});

test("the subscription and the timer are torn down on the timeout path", async () => {
  const r = recorder();
  const p = openChatAndAsk(r.deps, ctx);
  r.fireTimer();
  await p;
  expect(r.subscriberCount()).toBe(0);
  expect(r.calls).toContain("unsubscribe");
  expect(r.calls).toContain("clearTimer");
});

test("late store notifications after settling are inert", async () => {
  const r = recorder();
  const p = openChatAndAsk(r.deps, ctx);
  r.fireTimer();
  expect(await p).toBe("fallback");
  const before = r.calls.length;
  r.emit({ streaming: true, hasText: true });
  expect(r.calls.length).toBe(before);
});

test("a rejecting send yields fallback and leaves no unhandled rejection", async () => {
  const r = recorder();
  const rejections: unknown[] = [];
  const onUnhandled = (e: unknown) => rejections.push(e);
  process.on("unhandledRejection", onUnhandled);
  try {
    const p = openChatAndAsk(r.deps, ctx);
    r.rejectSend(new Error("network"));
    expect(await p).toBe("fallback");
    expect(r.subscriberCount()).toBe(0);
    expect(r.calls).toContain("clearTimer");
    // Give the microtask queue and one macrotask a chance to report a leak.
    await new Promise((res) => setTimeout(res, 5));
    expect(rejections).toEqual([]);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

/* ── chat panel lifecycle ─────────────────────────────────────────────── */

/** The shipped beat, by id, so these assertions track the real step table. */
function beat(id: TourStepId): TourStep {
  const s = STEPS.find((x) => x.id === id);
  if (!s) throw new Error(`no such beat: ${id}`);
  return s;
}

test("the panel comes down on exactly the beats that need the viewport behind them", () => {
  // Read off the shipped table rather than restated, so a new beat carrying a
  // target or a route cannot quietly acquire the wrong panel behaviour.
  const closes = STEPS.filter((s) => shouldCloseChatPanel(s)).map((s) => s.id);
  expect(closes).toEqual(["map", "country", "pilots", "finish"]);
});

test("a beat with neither target nor route leaves the visitor's conversation alone", () => {
  // welcome and pillars are full-bleed overlay cards: nothing behind them is
  // being pointed at. This is the re-open path - a visitor mid-conversation
  // clicks the "recorrido" link, the tour opens at idx 0, and the beat-entry
  // effect must not shut their live thread four beats before any copy mentions
  // the panel.
  expect(shouldCloseChatPanel(beat("welcome"))).toBe(false);
  expect(shouldCloseChatPanel(beat("pillars"))).toBe(false);
  expect([beat("welcome").target, beat("welcome").route]).toEqual([undefined, undefined]);
  expect([beat("pillars").target, beat("pillars").route]).toEqual([undefined, undefined]);
});

test("the chat beat never closes the panel its own verb is about to open", () => {
  // The single beat that has BOTH a target and a route and must still not
  // close: its target IS the panel.
  const chat = beat("chat");
  expect(chat.action).toBe("openChatAndAsk");
  expect(chat.target).toBe("chat-panel");
  expect(shouldCloseChatPanel(chat)).toBe(false);
});

test("the sovereign beat keeps the panel up, because that is what the ia chapter is for", () => {
  expect(shouldCloseChatPanel(beat("sovereign"))).toBe(false);
});

test("a panel the visitor opened comes down too, because closing it destroys nothing", () => {
  // The rule used to take an `openedByTour` flag and spare a visitor-opened
  // panel. That left a full-viewport surface parked on top of the pilot page the
  // pilots beat spotlights. `chatStore.closePanel` is `set({ open: false })`:
  // turns, citations and an in-flight stream all survive, so the beat wins.
  // Nothing in the signature can express who opened it, which is the point.
  expect(shouldCloseChatPanel(beat("pilots"))).toBe(true);
});

test("a deep link straight to the pilots beat closes the panel, having never entered ia", () => {
  // `?tour=pilotos` opens at the pilots beat directly. A rule stated over the
  // `ia` chapter would never have fired on that path; this one reads the
  // destination beat, so it does.
  const pilots = beat("pilots");
  expect(pilots.chapter).not.toBe("ia");
  expect(shouldCloseChatPanel(pilots)).toBe(true);
});

test("the rule is keyed on the destination, so a ChapterRail jump and a backward step behave alike", () => {
  // Stepping BACKWARD chat -> country and jumping ia -> atlas both arrive at a
  // beat that spotlights something, and both must take the panel down. Nothing
  // here knows where the visitor came from, which is what makes that true.
  expect(shouldCloseChatPanel(beat("country"))).toBe(true);
  expect(shouldCloseChatPanel(beat("map"))).toBe(true);
});

test("a route with no anchor still closes it: the beat navigated to a page it describes", () => {
  // The finish beat has route "/atlas" and no target. Leaving a full-viewport
  // panel over the atlas it just released the visitor onto is the same failure.
  expect(beat("finish").target).toBeUndefined();
  expect(shouldCloseChatPanel(beat("finish"))).toBe(true);
  // Either half is sufficient on its own; neither means the beat owns the screen.
  expect(shouldCloseChatPanel({ route: "/atlas" })).toBe(true);
  expect(shouldCloseChatPanel({ target: "map" })).toBe(true);
  expect(shouldCloseChatPanel({})).toBe(false);
});

test("the rule is idempotent, so re-entering a beat that already closed the panel is harmless", () => {
  expect(shouldCloseChatPanel(beat("pilots"))).toBe(shouldCloseChatPanel(beat("pilots")));
});

test("the chat beat opens the panel it will later be asked to close", async () => {
  const r = recorder();
  expect(r.deps.chat.isPanelOpen()).toBe(false);
  await runAction("openChatAndAsk", r.deps, { ...ctx, isCancelled: () => true });
  expect(r.deps.chat.isPanelOpen()).toBe(true);
  r.deps.chat.closePanel();
  expect(r.deps.chat.isPanelOpen()).toBe(false);
  expect(r.calls).toContain("closePanel");
});

/* ── keyboard: fields own their keystrokes ───────────────────────────────── */

test("form fields own their keystrokes", () => {
  for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
    expect(isEditableTarget({ tagName })).toBe(true);
  }
});

test("tag names are matched case-insensitively", () => {
  // `Element.tagName` is uppercase in HTML documents and lowercase in XML ones.
  for (const tagName of ["input", "textarea", "select", "TextArea"]) {
    expect(isEditableTarget({ tagName })).toBe(true);
  }
});

test("contenteditable elements own their keystrokes whatever their tag", () => {
  expect(isEditableTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
  expect(isEditableTarget({ tagName: "SPAN", isContentEditable: true })).toBe(true);
});

test("ordinary elements do not own their keystrokes, so the tour still advances", () => {
  for (const tagName of ["DIV", "BODY", "BUTTON", "A", "SVG", "HTML"]) {
    expect(isEditableTarget({ tagName, isContentEditable: false })).toBe(false);
  }
});

test("a missing or non-element target is not editable", () => {
  expect(isEditableTarget(null)).toBe(false);
  expect(isEditableTarget(undefined)).toBe(false);
  expect(isEditableTarget(globalThis)).toBe(false);
  expect(isEditableTarget("TEXTAREA")).toBe(false);
  expect(isEditableTarget({})).toBe(false);
  // `isContentEditable` is a boolean on real elements; the string "false" that
  // the contenteditable ATTRIBUTE would give us must not read as true.
  expect(isEditableTarget({ tagName: "DIV", isContentEditable: "false" })).toBe(false);
});

/* ── keyboard: controls own the key that activates them ──────────────────── */

/** The two keys the tour preventDefaults on a non-field target. */
const ACTIVATION_KEYS = ["Enter", " "] as const;

test("a button owns Enter and Space, so the tour's own skip/back/next stay operable", () => {
  // The regression this encodes: tabbing to "saltar" and pressing Enter ran
  // onNext() instead of the button's own onSkip, because the window handler
  // preventDefaulted the keydown the browser derives the click from.
  for (const key of ACTIVATION_KEYS) {
    expect(ownsActivationKey({ tagName: "BUTTON" }, key)).toBe(true);
    expect(ownsActivationKey({ tagName: "button" }, key)).toBe(true);
  }
});

test("the ChapterRail tabs own their activation keys", () => {
  // ChapterRail renders <button type="button" role="tab">, so either half of the
  // predicate would catch it. Both are asserted: the rail is the surface that was
  // wholly unreachable, and neither half may quietly stop matching.
  for (const key of ACTIVATION_KEYS) {
    expect(ownsActivationKey({ tagName: "BUTTON", role: "tab" }, key)).toBe(true);
    expect(ownsActivationKey({ tagName: "DIV", role: "tab" }, key)).toBe(true);
  }
});

test("a summary owns both keys, the way a disclosure triangle behaves", () => {
  for (const key of ACTIVATION_KEYS) {
    expect(ownsActivationKey({ tagName: "SUMMARY" }, key)).toBe(true);
  }
});

test("a link owns Enter but not Space, because Space scrolls rather than follows", () => {
  const link = { tagName: "A", href: "https://futuros.xyz/pilotos" };
  expect(ownsActivationKey(link, "Enter")).toBe(true);
  // Yielding Space here would burn the space bar on a focused link for nothing.
  expect(ownsActivationKey(link, " ")).toBe(false);
  expect(ownsActivationKey({ tagName: "DIV", role: "link" }, "Enter")).toBe(true);
  expect(ownsActivationKey({ tagName: "DIV", role: "link" }, " ")).toBe(false);
});

test("an anchor with no href owns nothing, because it is not activatable at all", () => {
  // `HTMLAnchorElement.href` is "" when the attribute is absent, and such an
  // anchor is not focusable, so it can never be a keystroke's real target.
  expect(ownsActivationKey({ tagName: "A", href: "" }, "Enter")).toBe(false);
  expect(ownsActivationKey({ tagName: "A" }, "Enter")).toBe(false);
});

test("ARIA activation roles are honoured on any tag", () => {
  for (const role of ["button", "menuitem", "option", "checkbox", "radio", "switch"]) {
    for (const key of ACTIVATION_KEYS) {
      expect(ownsActivationKey({ tagName: "DIV", role }, key)).toBe(true);
    }
  }
});

test("the role is read through getAttribute when the reflected property is absent", () => {
  // Older engines expose no `Element.role` IDL property; the attribute is still
  // there. Same duck-typing discipline as isEditableTarget: no DOM required.
  const el = { tagName: "DIV", getAttribute: (n: string) => (n === "role" ? "button" : null) };
  expect(ownsActivationKey(el, "Enter")).toBe(true);
});

test("a role list resolves on its first token, the way ARIA fallbacks are read", () => {
  expect(ownsActivationKey({ tagName: "DIV", role: "tab button" }, "Enter")).toBe(true);
  expect(ownsActivationKey({ tagName: "DIV", role: "presentation button" }, "Enter")).toBe(false);
  expect(ownsActivationKey({ tagName: "DIV", role: "  TAB  " }, "Enter")).toBe(true);
});

test("ordinary elements own nothing, so Enter and Space still advance the beat", () => {
  for (const tagName of ["DIV", "BODY", "SPAN", "SVG", "HTML", "P", "ARTICLE"]) {
    for (const key of ACTIVATION_KEYS) {
      expect(ownsActivationKey({ tagName }, key)).toBe(false);
    }
  }
  // The tour's own card is role="dialog" and the rail is role="tablist";
  // neither activates, so a keystroke aimed at them still steps the tour.
  expect(ownsActivationKey({ tagName: "DIV", role: "dialog" }, "Enter")).toBe(false);
  expect(ownsActivationKey({ tagName: "DIV", role: "tablist" }, "Enter")).toBe(false);
});

test("only the two activation keys can ever be yielded", () => {
  // The arrows drive the beat wherever focus sits: that is what guarantees the
  // tour stays steppable no matter what this predicate says about a target.
  for (const key of ["ArrowRight", "ArrowLeft", "Escape", "Tab", "a"]) {
    expect(ownsActivationKey({ tagName: "BUTTON" }, key)).toBe(false);
  }
});

test("a missing or non-element target owns nothing", () => {
  expect(ownsActivationKey(null, "Enter")).toBe(false);
  expect(ownsActivationKey(undefined, "Enter")).toBe(false);
  expect(ownsActivationKey("BUTTON", "Enter")).toBe(false);
  expect(ownsActivationKey({}, "Enter")).toBe(false);
  expect(ownsActivationKey({ tagName: 42, role: 7 }, "Enter")).toBe(false);
});

test("the two keyboard predicates answer different questions", () => {
  // A field owns EVERY non-Escape key, including the arrows; a control owns at
  // most Enter and Space. Nothing is required to be both, and the composer
  // textarea the chat beat focuses must stay on the editable side of that line.
  expect(isEditableTarget({ tagName: "TEXTAREA" })).toBe(true);
  expect(ownsActivationKey({ tagName: "TEXTAREA" }, "Enter")).toBe(false);
  expect(isEditableTarget({ tagName: "BUTTON" })).toBe(false);
  expect(ownsActivationKey({ tagName: "BUTTON" }, "Enter")).toBe(true);
});

/* ── the Tab trap: where the cycle goes next ─────────────────────────────── */

/** Stand-ins for focusable nodes. Identity is all the function looks at. */
const skip = { id: "skip" };
const prev = { id: "prev" };
const next = { id: "next" };
const CARD = [skip, prev, next];

test("Tab walks the list forward and Shift+Tab walks it backward", () => {
  expect(nextFocusTarget(CARD, skip, false)).toBe(prev);
  expect(nextFocusTarget(CARD, prev, false)).toBe(next);
  expect(nextFocusTarget(CARD, next, true)).toBe(prev);
  expect(nextFocusTarget(CARD, prev, true)).toBe(skip);
});

test("both ends wrap, which is the whole point of the trap", () => {
  // The escape route this closes: tabbing past the card's last button used to
  // land in a ChatPanel hidden under the tour's backdrop.
  expect(nextFocusTarget(CARD, next, false)).toBe(skip);
  expect(nextFocusTarget(CARD, skip, true)).toBe(next);
});

test("focus that is outside the list re-enters at the edge matching the direction", () => {
  // How the trap heals: the sovereign beat inherits focus in the chat composer,
  // which is not in that beat's cycle, and the first Tab pulls it into the card.
  expect(nextFocusTarget(CARD, { id: "composer" }, false)).toBe(skip);
  expect(nextFocusTarget(CARD, { id: "composer" }, true)).toBe(next);
  expect(nextFocusTarget(CARD, null, false)).toBe(skip);
  expect(nextFocusTarget(CARD, undefined, true)).toBe(next);
  // document.body is the target when nothing at all is focused.
  expect(nextFocusTarget(CARD, { tagName: "BODY" }, false)).toBe(skip);
});

test("a one-element cycle keeps focus on that element in both directions", () => {
  // No shipped beat is this small. The finish beat's OverlayCard, the sparsest
  // of them, holds SEVEN: the header "saltar", "atrás" (rendered `disabled` only
  // at idx 0, and finish is the last beat), "empezar a explorar", and the four
  // ChapterRail tabs, one per chapter. This is the degenerate case the modulo
  // arithmetic has to survive, not a beat.
  expect(nextFocusTarget([skip], skip, false)).toBe(skip);
  expect(nextFocusTarget([skip], skip, true)).toBe(skip);
});

test("an empty list is the only case that yields no target", () => {
  expect(nextFocusTarget([], skip, false)).toBeNull();
  expect(nextFocusTarget([], null, true)).toBeNull();
});

test("a non-empty cycle always answers, so the tour never hands Tab back to the page", () => {
  // Totality is the contract, not an accident: ChatPanel's trap runs first and
  // may already have preventDefaulted the keydown, so "let the native order
  // proceed" is not a state this function is allowed to return to.
  for (const shift of [false, true]) {
    for (const active of [...CARD, { id: "elsewhere" }, null]) {
      expect(nextFocusTarget(CARD, active, shift)).not.toBeNull();
    }
  }
});

test("membership is by identity, not by shape", () => {
  // Two chapter tabs render identical markup; the cycle must still distinguish
  // them, so a structural comparison would step to the wrong one.
  const twin = { id: "prev" };
  expect(nextFocusTarget(CARD, twin, false)).toBe(skip);
});

test("the cycle spans a concatenated list, so the card's last stop leads into the panel", () => {
  // The chat beat's real shape: the card's focusables followed by the panel's.
  const composer = { id: "composer" };
  const send = { id: "send" };
  const union = [...CARD, composer, send];
  expect(nextFocusTarget(union, next, false)).toBe(composer);
  expect(nextFocusTarget(union, composer, true)).toBe(next);
  // And the far end still comes back to the tour's own skip button.
  expect(nextFocusTarget(union, send, false)).toBe(skip);
});

/* ── the Tab trap: how far the cycle reaches ─────────────────────────────── */

test("a closed panel is never part of the cycle, whatever the beat", () => {
  for (const s of STEPS) {
    expect(trapReachesChatPanel(s, effectiveLayout(s, false), false)).toBe(false);
  }
});

test("on desktop the panel joins the cycle on the two beats that spotlight it", () => {
  // Read off the shipped table: `chat` and `sovereign` both target `chat-panel`,
  // both dock it beside the card instead of painting over it, and both carry
  // copy about what is inside it.
  const reaches = STEPS.filter((s) =>
    trapReachesChatPanel(s, effectiveLayout(s, false), true),
  ).map((s) => s.id);
  expect(reaches).toEqual(["chat", "sovereign"]);
});

test("on mobile no beat reaches the panel, because every card is a full backdrop", () => {
  // effectiveLayout degrades every beat to "overlay" on phones, and an overlay
  // card is fixed inset-0 over a bg-black/82 sheet at z-[62] - above the panel's
  // z-[61]. Tabbing into a surface under that sheet is the defect, not the fix.
  const reaches = stepsFor(true).filter((s) =>
    trapReachesChatPanel(s, effectiveLayout(s, true), true),
  );
  expect(reaches).toEqual([]);
});

test("the sovereign beat keeps the panel open AND in the cycle", () => {
  // This test previously asserted the opposite, and the opposite was the defect:
  // sovereign was a full-screen overlay card covering 76% of the panel at 1440
  // and 83% at 1024, on a beat titled "de dónde salió esa respuesta". It is now
  // anchored on the panel it is about, the panel docks beside the card, and a
  // cycle that excluded it would make the first Tab a one-way door out of the
  // beat's own subject - the mouse cannot reach it either (both dialog roots are
  // `fixed inset-0` with default pointer events).
  const sovereign = beat("sovereign");
  expect(shouldCloseChatPanel(sovereign)).toBe(false);
  expect(sovereign.layout).toBe("anchored");
  expect(sovereign.target).toBe("chat-panel");
  expect(trapReachesChatPanel(sovereign, "anchored", true)).toBe(true);
  // ...and on a phone, where it degrades to an overlay, it is out again.
  expect(trapReachesChatPanel(sovereign, "overlay", true)).toBe(false);
});

test("the composer is reachable wherever the cycle reaches it, and on the beat that opens it", () => {
  // The property the keyboard hint is derived from. It has to be a SUPERSET of
  // the trap's answer, or the footer advertises arrows that a focused textarea
  // is swallowing - measured on `sovereign` at 1440x900 before this existed:
  // Tab into the composer, press ArrowRight, nothing happens.
  for (const s of STEPS) {
    for (const layout of ["anchored", "overlay"] as const) {
      for (const panelOpen of [true, false]) {
        if (trapReachesChatPanel(s, layout, panelOpen)) {
          expect(composerReachable(s, layout, panelOpen)).toBe(true);
        }
      }
    }
  }
  // And it is strictly bigger in exactly one place: the beat whose own verb
  // parks focus in the composer, on a phone, where the panel is behind the 82%
  // sheet and out of the cycle but the composer is still focused.
  const chat = beat("chat");
  expect(trapReachesChatPanel(chat, "overlay", true)).toBe(false);
  expect(composerReachable(chat, "overlay", true)).toBe(true);
  // Nothing else in the table adds anything of its own.
  const extra = STEPS.filter(
    (s) =>
      composerReachable(s, effectiveLayout(s, false), true) &&
      !trapReachesChatPanel(s, effectiveLayout(s, false), true),
  ).map((s) => s.id);
  expect(extra).toEqual([]);
});

test("welcome and pillars leave a visitor's panel open, and still out of the cycle", () => {
  // The exact Finding-2 path: a ChapterRail jump from `ia` back to `tesis`
  // leaves the panel up under a full-screen card, and Tab used to fall into it.
  for (const id of ["welcome", "pillars"] as const) {
    const s = beat(id);
    expect(shouldCloseChatPanel(s)).toBe(false);
    expect(trapReachesChatPanel(s, effectiveLayout(s, false), true)).toBe(false);
  }
});

test("a beat that dismisses the panel never extends the cycle into it", () => {
  // Belt and braces against the close racing the keypress: `pilots` is anchored,
  // so the layout test alone would have let it through.
  const pilots = beat("pilots");
  expect(pilots.layout).toBe("anchored");
  expect(shouldCloseChatPanel(pilots)).toBe(true);
  expect(trapReachesChatPanel(pilots, "anchored", true)).toBe(false);
});

test("the three conditions are independent, and each one alone withholds the panel", () => {
  const chat = beat("chat");
  expect(trapReachesChatPanel(chat, "anchored", true)).toBe(true);
  expect(trapReachesChatPanel(chat, "anchored", false)).toBe(false);
  expect(trapReachesChatPanel(chat, "overlay", true)).toBe(false);
  expect(trapReachesChatPanel({ route: "/atlas" }, "anchored", true)).toBe(false);
});

/* ── the Tab trap: citation markers are not tab stops mid-tour ───────────── */

/** The class list of a real element, reduced to what the predicate reads. */
const classList = (...classes: string[]) => ({
  classList: { contains: (c: string) => classes.includes(c) },
});

test("a citation marker is excluded from the cycle, in every variant CiteRef renders", () => {
  // markerClass is `cite-ref` plus optional modifiers, so the base token is the
  // hook. Extending the cycle into the chat panel made these tab stops: an
  // external marker is a `target="_blank"` anchor that Enter follows out of the
  // run, and a drawer-only marker is an href-less `<a role="button">` with no
  // onKeyDown, on which neither Enter nor Space dispatches anything (measured in
  // Chromium). See `isCitationMarker` for what the exclusion costs.
  expect(isCitationMarker(classList("cite-ref"))).toBe(true);
  expect(isCitationMarker(classList("cite-ref", "cite-ref--external"))).toBe(true);
  expect(isCitationMarker(classList("cite-ref", "cite-ref--unresolved"))).toBe(true);
  expect(isCitationMarker(classList("cite-ref", "cite-ref--dangling"))).toBe(true);
});

test("the controls the beat actually invites the visitor to use stay in the cycle", () => {
  // `chat.already_asked` tells the visitor "Escribe la tuya cuando quieras", so
  // the composer and the panel's own buttons have to survive this filter. Stand-
  // in class names: what is asserted is that only the `cite-ref` token excludes,
  // and a modifier on its own does not.
  expect(isCitationMarker(classList())).toBe(false);
  expect(isCitationMarker(classList("flex", "w-full"))).toBe(false);
  expect(isCitationMarker(classList("cite-card__title"))).toBe(false);
  expect(isCitationMarker(classList("cite-ref--external"))).toBe(false);
});

test("a missing or non-element target is not a citation marker", () => {
  // Same duck-typing discipline as the two keyboard predicates: no DOM required,
  // and anything that cannot answer the question answers no.
  expect(isCitationMarker(null)).toBe(false);
  expect(isCitationMarker(undefined)).toBe(false);
  expect(isCitationMarker("cite-ref")).toBe(false);
  expect(isCitationMarker({})).toBe(false);
  expect(isCitationMarker({ classList: "cite-ref" })).toBe(false);
  expect(isCitationMarker({ classList: {} })).toBe(false);
});
