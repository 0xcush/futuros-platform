// Wires the real Zustand stores into TourDeps. Thin by design: everything worth
// testing lives in actions.ts, behind this seam.

import type { ChatCitation } from "@server/chat/types";
import type { Lang } from "@/i18n/I18nProvider";
import { useAtlasStore } from "@/store/atlasStore";
import { useChatStore, type ChatTurn } from "@/store/chatStore";
import type { ChatObservation, TourDeps } from "./actions";

/**
 * Once-per-session guard for the demo query. Owned by the tour store once it
 * grows a `chatFired` flag (see the v2 plan, Task 6); until then the caller can
 * omit it and the fallback below stands in.
 *
 * Whoever supplies it, the guard MUST live exactly as long as the conversation
 * it describes. `chatStore` persists its turns to sessionStorage on every turn
 * (`saveSession`) and rehydrates them at module load (`loadSession`), so after a
 * reload our own demo Q&A is back in `turns`. A guard that only lived in module
 * memory reset with the reload, the beat then saw `turns > 0` with `hasFired()`
 * false, resolved "existing_thread", and the card told the visitor we had left
 * their conversation untouched while pointing at our own seeded question. That
 * is the misattribution defects 4 and 14 killed, brought back by persistence.
 */
export interface ChatFiredGuard {
  get: () => boolean;
  mark: () => void;
}

/** The slice of the Storage API the guard uses. Injected so tests stay DOM-free. */
export interface TourChatFiredStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const TOUR_CHAT_FIRED_KEY = "futuros_atlas_tour_chat_fired";

// sessionStorage, deliberately: same tab-scoped lifetime as the chat turns, so
// the guard and the thread it describes are restored together, and a brand new
// tab starts clean on both. Every access is wrapped - Safari private mode and
// "block all cookies" throw, and a throwing onboarding tour would take the whole
// atlas page down. A module-level mirror backs the persisted flag so a blocked
// store still can't fire the demo twice in one page load.
let backend: TourChatFiredStore | null | undefined;
let mirror = false;
/** Set once a read or write throws. From then on the mirror is the truth. */
let storageBroken = false;

function store(): TourChatFiredStore | null {
  if (backend !== undefined) return backend;
  try {
    backend = typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    backend = null;
  }
  return backend;
}

/** One-way: nothing un-fires the demo, so a `true` mirror short-circuits reads. */
function readFired(): boolean {
  if (mirror || storageBroken) return mirror;
  const s = store();
  if (s === null) return mirror;
  try {
    if (s.getItem(TOUR_CHAT_FIRED_KEY) === "1") mirror = true;
  } catch {
    storageBroken = true;
  }
  return mirror;
}

function markFired(): void {
  mirror = true;
  const s = store();
  if (s === null || storageBroken) return;
  try {
    s.setItem(TOUR_CHAT_FIRED_KEY, "1");
  } catch {
    storageBroken = true;
  }
}

const localGuard: ChatFiredGuard = { get: readFired, mark: markFired };

/**
 * Test seam. Injects a fake store (`null` for "no storage at all") and drops the
 * in-memory mirror WITHOUT touching what the store already holds, so a test can
 * simulate a reload: module state goes, the persisted flag stays.
 */
export function __resetTourChatFiredStore(injected: TourChatFiredStore | null): void {
  backend = injected;
  mirror = false;
  storageBroken = false;
}

/** Test-only: reset the fallback guard to a visitor who never fired the demo. */
export function resetLocalChatFiredGuard() {
  mirror = false;
  storageBroken = false;
  try {
    store()?.removeItem(TOUR_CHAT_FIRED_KEY);
  } catch {
    /* storage unavailable; the mirror above is already clean */
  }
}

/** The turn the demo query produced: the last assistant turn, if any. */
function lastAssistantTurn(turns: ChatTurn[]): ChatTurn | undefined {
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].role === "assistant") return turns[i];
  }
  return undefined;
}

function observeChat(): ChatObservation {
  const s = useChatStore.getState();
  const turn = lastAssistantTurn(s.turns);
  // `shadow` holds a draft parked by a tool preamble or a provider failover, so
  // text that streamed then got moved still counts as "the machine answered".
  const text = (turn?.content ?? "").trim() || (turn?.shadow ?? "").trim();
  return {
    hasText: text.length > 0,
    errored: Boolean(turn?.error),
    streaming: s.streaming,
  };
}

export function makeTourDeps(args: {
  navigate: (to: string) => void;
  lang: Lang;
  onCitations: (c: ChatCitation[]) => void;
  /** Supply the tour store's chatFired getter/setter once it exists. */
  chatFired?: ChatFiredGuard;
}): TourDeps {
  const fired = args.chatFired ?? localGuard;
  return {
    atlas: {
      resetToRegion: () => useAtlasStore.getState().resetToRegion(),
      selectCountry: (iso3) => useAtlasStore.getState().selectCountry(iso3),
      toggleParameter: (slug) => useAtlasStore.getState().toggleParameter(slug),
      openParameter: () => useAtlasStore.getState().openParameter,
    },
    chat: {
      openPanel: () => useChatStore.getState().openPanel(),
      closePanel: () => useChatStore.getState().closePanel(),
      isPanelOpen: () => useChatStore.getState().open,
      turnCount: () => useChatStore.getState().turns.length,
      send: (text) =>
        useChatStore.getState().send(text, args.lang, args.onCitations),
      observe: observeChat,
      subscribe: (fn) => useChatStore.subscribe(() => fn()),
      hasFired: () => fired.get(),
      markFired: () => fired.mark(),
    },
    navigate: args.navigate,
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (id) => window.clearTimeout(id),
  };
}
