// The ONE tour module whose correctness depends on the real chat store's exact
// field names. Every other tour test runs against fakes, so renaming
// `ChatTurn.error` or `ChatTurn.shadow` would leave the whole suite green while
// production silently reported failed answers as "answered". This file drives
// the REAL `useChatStore` to pin that contract.
//
// No DOM is needed: `chatStore` guards every `window` access behind
// `typeof window === "undefined"`, and `chat-client` is only reached through
// `send()`, which nothing here calls.

import { test, expect, beforeEach } from "bun:test";
import { useChatStore, type ChatTurn } from "@/store/chatStore";
import {
  makeTourDeps,
  resetLocalChatFiredGuard,
  __resetTourChatFiredStore,
  TOUR_CHAT_FIRED_KEY,
  type TourChatFiredStore,
} from "./deps";
import { openChatAndAsk, type ActionContext, type ChatObservation } from "./actions";

function deps() {
  return makeTourDeps({ navigate: () => {}, lang: "es", onCitations: () => {} });
}

/** A tab-scoped store that survives a simulated reload, like sessionStorage. */
function fakeTab(seed: Record<string, string> = {}): TourChatFiredStore {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

/**
 * A page reload: every module-level variable in the tour is gone, the tab's
 * storage is not. chatStore rehydrates its turns from the same tab-scoped
 * storage (`loadSession`), so the demo Q&A is restored alongside.
 */
function reload(tab: TourChatFiredStore, restoredTurns: ChatTurn[]) {
  __resetTourChatFiredStore(tab);
  useChatStore.setState({ turns: restoredTurns, streaming: false });
}

const ctx: ActionContext = {
  seedQuestion: "¿Qué frena la adopción de IA en Chile?",
  onCitations: () => {},
};

function observe(): ChatObservation {
  return deps().chat.observe();
}

/** Typed as ChatTurn on purpose: a renamed field fails to compile, not silently. */
function setTurns(turns: ChatTurn[], streaming = false) {
  useChatStore.setState({ turns, streaming });
}

const user: ChatTurn = {
  id: "t1",
  role: "user",
  content: "¿Qué frena la adopción de IA en Chile?",
};

beforeEach(() => {
  useChatStore.setState({ turns: [], streaming: false });
  __resetTourChatFiredStore(fakeTab());
});

test("an empty store reports nothing in flight and nothing answered", () => {
  expect(observe()).toEqual({ hasText: false, errored: false, streaming: false });
  expect(deps().chat.turnCount()).toBe(0);
});

test("a user turn plus an empty assistant turn is in flight, not answered", () => {
  // This is exactly the state runTurn writes before the first token lands.
  const assistant: ChatTurn = { id: "t2", role: "assistant", content: "", tools: [] };
  setTurns([user, assistant], true);
  expect(observe()).toEqual({ hasText: false, errored: false, streaming: true });
  expect(deps().chat.turnCount()).toBe(2);
});

test("whitespace-only assistant content does not count as an answer", () => {
  setTurns([user, { id: "t2", role: "assistant", content: "\n  \n" }], true);
  expect(observe().hasText).toBe(false);
});

test("an assistant turn with content reports hasText", () => {
  setTurns(
    [user, { id: "t2", role: "assistant", content: "La adopción se frena por" }],
    true,
  );
  expect(observe()).toEqual({ hasText: true, errored: false, streaming: true });
});

test("an assistant turn carrying only `shadow` still counts as answered", () => {
  // `shadow` holds a draft parked by a tool preamble or a provider failover:
  // text that streamed and then got moved is still text the visitor can see.
  setTurns(
    [user, { id: "t2", role: "assistant", content: "", shadow: "borrador visible" }],
    true,
  );
  expect(observe()).toEqual({ hasText: true, errored: false, streaming: true });
});

test("an assistant turn carrying an error reports errored", () => {
  setTurns(
    [
      user,
      {
        id: "t2",
        role: "assistant",
        content: "",
        error: "upstream",
        errorReason: "credits",
        errorStatus: 402,
      },
    ],
    false,
  );
  expect(observe()).toEqual({ hasText: false, errored: true, streaming: false });
});

test("a turn that streamed text and then errored reports BOTH", () => {
  // The action layer resolves this pair as a fallback; observeChat must not hide
  // the error behind the partial text.
  setTurns(
    [user, { id: "t2", role: "assistant", content: "tres palabras", error: "upstream" }],
    false,
  );
  expect(observe()).toEqual({ hasText: true, errored: true, streaming: false });
});

test("observation reads the LAST assistant turn, not the first", () => {
  setTurns([
    user,
    { id: "t2", role: "assistant", content: "respuesta anterior" },
    { id: "t3", role: "user", content: "otra pregunta" },
    { id: "t4", role: "assistant", content: "", error: "upstream" },
  ]);
  expect(observe()).toEqual({ hasText: false, errored: true, streaming: false });
});

test("a store holding only user turns has no assistant turn to observe", () => {
  setTurns([user], true);
  expect(observe()).toEqual({ hasText: false, errored: false, streaming: true });
});

test("`streaming` is read from the store root, not from the turn", () => {
  setTurns([user, { id: "t2", role: "assistant", content: "x" }], true);
  expect(observe().streaming).toBe(true);
  useChatStore.setState({ streaming: false });
  expect(observe().streaming).toBe(false);
});

test("subscribe notifies the tour on a store write and unsubscribing stops it", () => {
  const d = deps();
  let hits = 0;
  const off = d.chat.subscribe(() => {
    hits += 1;
  });
  setTurns([user], true);
  expect(hits).toBeGreaterThan(0);
  const seen = hits;
  off();
  setTurns([user, { id: "t2", role: "assistant", content: "x" }], true);
  expect(hits).toBe(seen);
});

test("openPanel opens the real chat panel", () => {
  useChatStore.setState({ open: false });
  deps().chat.openPanel();
  expect(useChatStore.getState().open).toBe(true);
});

test("the fallback fired-guard survives an emptied conversation", () => {
  const d = deps();
  expect(d.chat.hasFired()).toBe(false);
  d.chat.markFired();
  useChatStore.setState({ turns: [] });
  // A fresh deps object must see the same session-scoped guard.
  expect(deps().chat.hasFired()).toBe(true);
});

/**
 * Defects 4 and 14, reopened by persistence. `chatStore` writes its turns to
 * sessionStorage on every turn and rehydrates them at module load, so after a
 * reload the tour's OWN demo Q&A is back in `turns`. A guard that only lived in
 * module memory reset with the reload, the beat saw `turns > 0` and resolved
 * "existing_thread", and the card told the visitor we had left their
 * conversation alone while pointing at our own seeded question. The guard has to
 * be restored with the turns it describes.
 */
const demoThread: ChatTurn[] = [
  user,
  { id: "t2", role: "assistant", content: "La adopción se frena por tres cuellos de botella" },
];

test("the fired guard survives a reload, so our own restored thread is not misread", async () => {
  const tab = fakeTab();
  __resetTourChatFiredStore(tab);
  deps().chat.markFired();
  expect(tab.getItem(TOUR_CHAT_FIRED_KEY)).not.toBe(null);

  reload(tab, demoThread);

  expect(deps().chat.hasFired()).toBe(true);
  expect(deps().chat.turnCount()).toBe(2);
  expect(await openChatAndAsk(deps(), ctx)).toBe("already_asked");
});

test("a thread restored WITHOUT the guard is still the visitor's own conversation", async () => {
  // The control for the test above: an untouched tab (nothing ever fired) that
  // restores turns must keep reporting existing_thread.
  reload(fakeTab(), demoThread);
  expect(deps().chat.hasFired()).toBe(false);
  expect(await openChatAndAsk(deps(), ctx)).toBe("existing_thread");
});

test("a new tab starts clean: neither the guard nor the turns carry over", () => {
  const first = fakeTab();
  __resetTourChatFiredStore(first);
  deps().chat.markFired();
  // sessionStorage is per tab, so the second tab sees an empty store.
  reload(fakeTab(), []);
  expect(deps().chat.hasFired()).toBe(false);
});

test("a store that throws on every call never breaks the guard", () => {
  const hostile: TourChatFiredStore = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {
      throw new Error("SecurityError");
    },
  };
  __resetTourChatFiredStore(hostile);
  expect(deps().chat.hasFired()).toBe(false);
  expect(() => deps().chat.markFired()).not.toThrow();
  // Nothing could be persisted, but the in-memory mirror still holds this page
  // load together, so the demo is not fired twice.
  expect(deps().chat.hasFired()).toBe(true);
});

test("with no storage at all the guard still works for the page load", () => {
  __resetTourChatFiredStore(null);
  expect(deps().chat.hasFired()).toBe(false);
  deps().chat.markFired();
  expect(deps().chat.hasFired()).toBe(true);
});

test("resetting the fallback guard clears the persisted flag too", () => {
  const tab = fakeTab();
  __resetTourChatFiredStore(tab);
  deps().chat.markFired();
  resetLocalChatFiredGuard();
  expect(deps().chat.hasFired()).toBe(false);
  reload(tab, demoThread);
  expect(deps().chat.hasFired()).toBe(false);
});

test("an injected fired-guard overrides the module-local one", () => {
  let fired = false;
  const d = makeTourDeps({
    navigate: () => {},
    lang: "es",
    onCitations: () => {},
    chatFired: { get: () => fired, mark: () => void (fired = true) },
  });
  d.chat.markFired();
  expect(fired).toBe(true);
  expect(d.chat.hasFired()).toBe(true);
});
