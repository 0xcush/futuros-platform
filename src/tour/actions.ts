// What the tour DOES to the app. Everything arrives through TourDeps, so this
// layer has no store imports, no DOM and no real timers - which is why it can be
// tested at all in a runner with no browser.

import { DEMO } from "./steps";
import type { TourActionId, TourStep } from "./types";

/**
 * How long we wait for the FIRST STREAMED TOKEN before showing the fallback copy.
 *
 * This is deliberately not a completion budget. The server budget is 100s and the
 * depth contract makes a healthy answer take far longer than that to finish, so a
 * completion timeout would fire on essentially every healthy query. What the
 * visitor needs to see is that the machine is genuinely answering, and that is
 * the first token.
 *
 * The number is MEASURED against production, not assumed. This was 12s on the
 * assumption that a healthy first token lands quickly; it does not, because the
 * agent runs its retrieval before it says anything. Timing the live SSE stream
 * for the tour's own seeded question (`/api/chat`, es):
 *
 *     provider  0.2s · tool 4.4s · citations 4.5s · text 14.8s · done 100.9s
 *
 * So 12s expired ~3s BEFORE the first token on a perfectly healthy answer, and
 * the chat beat showed "the answer is taking longer than normal" every time in
 * production - on the one beat whose whole promise is that the answer is live.
 * 30s clears the measured 14.8s with roughly 2x headroom while still catching a
 * genuinely dead stream well inside the server's 100s budget.
 *
 * A stream that opens and then dies is NOT waiting on this timer: `check()`
 * settles that case as soon as `streaming` goes false without text.
 */
export const CHAT_TIMEOUT_MS = 30_000;

/**
 * What the chat card is allowed to claim.
 *
 * The three no-send outcomes are kept apart on purpose: a single "skipped" made
 * the card assert "we did not touch your conversation" in two situations where
 * that is visibly false - re-entering the beat with our own demo answer still on
 * screen, and re-entering it after the visitor pressed the panel's reset button
 * (which empties `turns`, so the panel is plainly EMPTY).
 *
 *  - "existing_thread"  the visitor's own conversation was already open; nothing
 *                       was sent and nothing was destroyed.
 *  - "already_asked"    our demo query ran earlier this session, so it is not
 *                       billed again - whether or not the answer is still there.
 *  - "cancelled"        the tour was closed mid-beat.
 */
export type ChatDemoState =
  | "idle"
  | "asking"
  | "answered"
  | "fallback"
  | "existing_thread"
  | "already_asked"
  | "cancelled";

/** Snapshot of the demo turn, read from the chat store on every notification. */
export interface ChatObservation {
  /** True once the first streamed token has landed in the assistant turn. */
  hasText: boolean;
  /** True when the turn ended in an error instead of an answer. */
  errored: boolean;
  /** True while a turn is in flight. */
  streaming: boolean;
}

export interface TourDeps {
  atlas: {
    resetToRegion: () => void;
    selectCountry: (iso3: string) => void;
    toggleParameter: (slug: string) => void;
    /** Currently open parameter slug, or null. */
    openParameter: () => string | null;
  };
  chat: {
    openPanel: () => void;
    /**
     * Dismisses the panel. The tour calls this when it enters a beat that needs
     * the viewport behind it, whoever opened the panel: it is a full-viewport
     * surface (backdrop z-[60], aside z-[61], inset-x-[6vw]), so leaving it up
     * buries the anchor that beat spotlights or the page it just navigated to.
     * Dismissing is not destroying - see `shouldCloseChatPanel`.
     */
    closePanel: () => void;
    /**
     * Whether the panel is open right now. The orchestrator reads it to avoid a
     * pointless store write on the beats where the panel is already down.
     */
    isPanelOpen: () => boolean;
    /** Number of turns already in the conversation. */
    turnCount: () => number;
    /**
     * Fires the query. NOTE: the real store never rejects and only resolves once
     * the whole answer has finished streaming, so this promise is not the signal
     * the tour reacts to - `observe` + `subscribe` are. It is still caught, so a
     * future rejecting implementation cannot leak an unhandled rejection.
     */
    send: (text: string) => Promise<void>;
    /** Snapshot of the demo turn. hasText goes true on the FIRST streamed token. */
    observe: () => ChatObservation;
    /** Store subscription; returns an unsubscribe fn. */
    subscribe: (fn: () => void) => () => void;
    /** Once-per-session guard, backed by the tour store. */
    hasFired: () => boolean;
    markFired: () => void;
  };
  navigate: (to: string) => void;
  setTimer: (fn: () => void, ms: number) => number;
  clearTimer: (id: number) => void;
}

export interface ActionContext {
  /** Localized demo question, from the copy dictionary. */
  seedQuestion: string;
  onCitations: () => void;
  /**
   * Later state changes for a beat that has ALREADY resolved. `openChatAndAsk`
   * resolves on the first streamed token so the tour is never blocked, but the
   * turn can still fail after that token (the client writes the error onto the
   * turn mid-stream), and a card left claiming "cited answer" beside an error
   * bubble is a lie. Push whatever arrives here into the store.
   */
  onUpdate?: (s: ChatDemoState) => void;
  /**
   * True once the tour has been closed. REQUIRED from the orchestrator (task 8):
   * without it the store subscription and the first-token timer outlive a tour closed
   * mid-beat, and the promise resolves into a dead orchestrator. It is optional
   * only so the pure action layer stays constructible in tests.
   */
  isCancelled?: () => boolean;
}

/**
 * Opens the chat and fires one real query, so the visitor watches a genuinely
 * cited answer arrive rather than reading a claim that one would.
 *
 * Resolves:
 *  - "already_asked"   the demo query already ran this session, so it is never
 *                      billed twice. Checked FIRST, because the panel's own reset
 *                      button empties `turns`: after a reset the panel is visibly
 *                      empty, and "you already had a conversation open" would be
 *                      plainly false.
 *  - "existing_thread" the visitor's own conversation was open (turns > 0 and our
 *                      query never fired). Nothing is sent, nothing is destroyed.
 *  - "answered"        the moment the first token lands.
 *  - "fallback"        the turn errored, ended without producing anything, or no
 *                      token arrived inside CHAT_TIMEOUT_MS.
 *  - "cancelled"       the tour was closed while the beat was still in flight.
 *
 * After resolving "answered" the store subscription DELIBERATELY stays alive
 * until the stream ends: an error can arrive after the first token, and that has
 * to reach the card. Late states are delivered through `ctx.onUpdate`.
 *
 * Every exit path clears the timer and unsubscribes. The send promise is caught
 * rather than awaited: the tour must not block on a 25-60s answer.
 */
export async function openChatAndAsk(
  deps: TourDeps,
  ctx: ActionContext,
): Promise<ChatDemoState> {
  deps.chat.openPanel();
  if (deps.chat.hasFired()) return "already_asked";
  if (deps.chat.turnCount() > 0) return "existing_thread";

  return new Promise<ChatDemoState>((resolve) => {
    let settled = false;
    let torndown = false;
    let timer: number | null = null;
    let unsubscribe: (() => void) | null = null;
    // Only treat "not streaming" as terminal once we have actually seen a turn in
    // flight; before that it just means the request has not started yet.
    let sawStreaming = false;
    let reported: ChatDemoState | null = null;

    const teardown = () => {
      torndown = true;
      if (timer !== null) {
        deps.clearTimer(timer);
        timer = null;
      }
      unsubscribe?.();
      unsubscribe = null;
    };

    /** First call resolves the promise; every later one is a downgrade notice. */
    const report = (state: ChatDemoState) => {
      if (state === reported) return;
      reported = state;
      if (!settled) {
        settled = true;
        resolve(state);
      } else {
        ctx.onUpdate?.(state);
      }
    };

    const finish = (state: ChatDemoState) => {
      if (torndown) return;
      teardown();
      report(state);
    };

    /**
     * Tour closed mid-beat: stop everything. A tour that already got its answer
     * gets no late notice - the orchestrator listening for it is gone.
     */
    const bail = () => {
      if (torndown) return;
      teardown();
      if (!settled) {
        settled = true;
        reported = "cancelled";
        resolve("cancelled");
      }
    };

    const check = () => {
      if (torndown) return;
      if (ctx.isCancelled?.()) return bail();
      const s = deps.chat.observe();
      if (s.streaming) sawStreaming = true;

      // Error wins over text. A stream that emits three words and then dies
      // upstream must not leave the card asserting a full cited answer next to
      // an error bubble - even if "answered" already went out.
      if (s.errored) return finish("fallback");
      if (s.hasText) {
        if (!settled) {
          // The first-token budget is met; the timer has nothing left to guard.
          if (timer !== null) {
            deps.clearTimer(timer);
            timer = null;
          }
          report("answered");
        }
        // Keep watching until the stream ends, then let go.
        if (sawStreaming && !s.streaming) teardown();
        return;
      }
      if (sawStreaming && !s.streaming) return finish("fallback");
    };

    timer = deps.setTimer(() => {
      if (torndown) return;
      if (ctx.isCancelled?.()) return bail();
      finish("fallback");
    }, CHAT_TIMEOUT_MS);
    // Subscribe before sending so a token that lands immediately is never missed.
    unsubscribe = deps.chat.subscribe(check);
    // Bill the guard at the moment we commit to the query, before any awaiting.
    deps.chat.markFired();
    void deps.chat.send(ctx.seedQuestion).catch(() => finish("fallback"));
    // A synchronous store update during send() would not have notified us yet.
    check();
  });
}

/**
 * Performs one step's entry verb. Returns the resolved chat state for the chat
 * beat, null for every other verb.
 *
 * IMPORTANT for the orchestrator: do NOT await this in a render path. The chat
 * beat resolves on the first token (up to CHAT_TIMEOUT_MS away), so awaiting it would stall
 * the step transition. Fire it, and push the resolved ChatDemoState into the
 * store when it settles.
 */
export async function runAction(
  id: TourActionId,
  deps: TourDeps,
  ctx: ActionContext,
): Promise<ChatDemoState | null> {
  switch (id) {
    case "resetRegion":
      deps.atlas.resetToRegion();
      return null;
    case "selectDemoCountry":
      deps.atlas.selectCountry(DEMO.iso);
      return null;
    case "openDemoParameter":
      deps.atlas.selectCountry(DEMO.iso);
      // toggleParameter is a toggle: calling it on an already-open parameter
      // would close the very block this beat is about to spotlight.
      if (deps.atlas.openParameter() !== DEMO.param) {
        deps.atlas.toggleParameter(DEMO.param);
      }
      return null;
    case "openChatAndAsk":
      return await openChatAndAsk(deps, ctx);
    case "gotoDemoPilot":
      deps.navigate(`/pilotos/${DEMO.pilot}`);
      return null;
  }
}

/* ─── Beat-entry rules the orchestrator applies (pure, so they are testable) ─ */

/**
 * Should the tour dismiss the chat panel as it ENTERS a beat?
 *
 * Keyed on the INCOMING BEAT'S OWN DATA, not on its chapter. The question the
 * panel poses is purely spatial - it is a full-viewport surface (backdrop
 * z-[60], aside z-[61], inset-x-[6vw]), so it hides whatever is behind it - and
 * the step table already records, per beat, whether there IS anything behind it
 * that matters: a beat with a `target` spotlights an element the visitor has to
 * see, a beat with a `route` has just moved the platform to a page it is
 * describing. Those beats cannot share the screen with the panel. `welcome` and
 * `pillars` have neither: they are full-bleed overlay cards that own the whole
 * viewport, so nothing behind them is being pointed at and there is no reason to
 * dismiss a conversation the visitor left open.
 *
 * Two earlier versions of this rule were both wrong, in opposite directions:
 *
 *  1. Conditioned on the tour having opened the panel itself, sparing a panel
 *     the VISITOR opened. That left a full-viewport surface parked on top of the
 *     pilot page the pilots beat spotlights, and the beat described a page
 *     nobody could see.
 *  2. `chapter !== "ia"`. Wider than the decision it implemented ("close on
 *     leaving `ia`") and wider than the need: a visitor mid-conversation who
 *     clicks the "recorrido" link re-enters at idx 0 / `welcome`, and the
 *     beat-entry effect shut their live conversation four beats before any copy
 *     mentions the panel - on a beat whose own card covers the whole screen
 *     anyway.
 *
 * Stating it over the destination beat keeps the property that made the chapter
 * rule work: nothing here knows where the visitor came from, so a ChapterRail
 * jump, a walk BACKWARD out of `chat` into `country`, and a deep link straight
 * to `?tour=pilotos` (which never passes through `ia` at all) are all covered by
 * the same evaluation, and re-running it on a beat that already closed the panel
 * is a no-op.
 *
 * The exception is keyed on the TARGET, not on the entry verb: a beat that
 * spotlights `chat-panel` is a beat ABOUT the panel, so dismissing it would
 * erase the beat's own subject. That covers `chat`, whose verb opens the panel
 * milliseconds later, and `sovereign`, which now spotlights the same panel to
 * point at the answer inside it. Keying on the verb named only the first of the
 * two and was strictly narrower than the property that matters; `chat.target` is
 * already `chat-panel`, so this rule subsumes the old one rather than widening
 * it. The `closes` set is unchanged: map, country, pilots, finish.
 *
 * Closing costs the visitor nothing either way: `chatStore.closePanel` is
 * `set({ open: false })` and no more - `turns`, `citations`, `context` and the
 * per-turn feedback all stay, `saveSession` has already mirrored them into
 * sessionStorage, an in-flight stream is not aborted (only `reset`/`stop` touch
 * the AbortController), and ChatLauncher renders the reopen button whenever
 * `!open`. Reopening restores the thread as it was.
 */
export function shouldCloseChatPanel(step: Pick<TourStep, "target" | "route">): boolean {
  // Never close the surface this beat is pointing at.
  if (step.target === "chat-panel") return false;
  return Boolean(step.target || step.route);
}

/* ─── The focus trap, pure half ──────────────────────────────────────────── */

/**
 * Where does the tour's Tab cycle END, given the beat it is on?
 *
 * The cards render `role="dialog" aria-modal="true"`, which promises assistive
 * tech that everything OUTSIDE the dialog is hidden. Tab has to keep that
 * promise or the promise is a lie: without a trap, tabbing past the card's last
 * button walked into whatever the tour is painted over - in practice ChatPanel,
 * which installs its own Tab trap, so focus went in and could not come back out.
 *
 * `shouldCloseChatPanel` returns false on FOUR of the eight beats, so all four
 * can have a panel up behind the card: `welcome` and `pillars` (no target, no
 * route), and `chat` + `sovereign`, which both spotlight the panel itself.
 * `welcome` and `pillars` are the case this trap exists to close - a
 * full-screen overlay card over a panel a ChapterRail jump left open, with Tab
 * falling into it.
 *
 * The chat panel is the one surface the cycle may legitimately extend into,
 * because the tour puts it there on purpose and the copy invites the visitor to
 * use it: `chat.already_asked` says "escribe la tuya cuando quieras" and
 * `chat.fallback` says "pregunta cuando quieras". That invitation is real and
 * not merely aspirational - ChatPanel focuses its composer on open, so at the
 * chat beat focus is ALREADY there, and its textarea sends on Enter. Locking the
 * composer out would contradict the card the visitor is reading. So the panel
 * joins the cycle when, and only when, all three hold:
 *
 *  1. it is actually open;
 *  2. this beat is not one that wants it gone (`shouldCloseChatPanel`), because
 *     extending the cycle into a surface we are about to dismiss is pointless;
 *  3. the tour is rendering an ANCHORED card. This is the condition that is easy
 *     to get wrong. An overlay card is `fixed inset-0` over a
 *     `bg-black/82 backdrop-blur-sm` sheet, and the whole tour subtree sits in a
 *     `z-[62]` stacking context above the panel's `z-[61]`, so on an overlay
 *     beat the panel is behind 82% opaque black. That covers `chat` and
 *     `sovereign` on phones, where `effectiveLayout` degrades both to overlays,
 *     and every other path back to an overlay card: the orchestrator passes the
 *     RESOLVED layout, which folds in both a `placeCard` that found no usable
 *     box and an anchor that is not on screen at all (`sovereign` reached
 *     backward out of `pilots`, which closed the panel).
 *     An anchored card dims through a spotlight cutout instead, and on these two
 *     beats the cutout is the panel itself - though only once `useAnchor` has
 *     measured it. `Spotlight` paints a full `bg-black/82` sheet whenever `rect`
 *     is null, and on the path where the chat beat OPENS the panel it is null
 *     for that beat's first frames: useAnchor's layout effect runs before the
 *     passive beat-entry effect that calls `openPanel`, so
 *     `[data-tour="chat-panel"]` is not in the DOM to measure yet, and the rect
 *     only arrives once the MutationObserver sees it mount. (Re-entering the
 *     beat with the panel already up measures it straight away.) So "fully
 *     legible" is true for the rest of the beat, not from its first frame.
 *
 * Against the shipped step table that resolves to two beats on desktop: `chat`
 * and `sovereign`, on both of which the panel docks beside the card instead of
 * being painted over - measured at 54% of the viewport width at 768 and 57% at
 * 1440, fully legible through the spotlight cutout. Excluding `sovereign` would
 * make the first Tab a one-way door out of the very surface that beat is about.
 *
 * Note what this does NOT restore: both cards' `role="dialog"` root is
 * `fixed inset-0` with default pointer events, so the mouse cannot reach the
 * panel on any beat, chat included. That is the tour's existing posture (it owns
 * the viewport and drives the app itself) and this rule does not change it - but
 * it does mean Tab is the ONLY way back into the composer once focus leaves,
 * which is the argument for including the panel rather than against it. A cycle
 * that excluded it would make the first Tab a one-way door out of a field the
 * card had just invited the visitor to type in.
 */
export function trapReachesChatPanel(
  step: Pick<TourStep, "target" | "route">,
  layout: TourStep["layout"],
  panelOpen: boolean,
): boolean {
  if (!panelOpen) return false;
  if (shouldCloseChatPanel(step)) return false;
  return layout === "anchored";
}

/**
 * Can the visitor's focus be sitting in the chat composer on this beat?
 *
 * This is the question the on-screen keyboard hint has to answer, and it is not
 * the question "does this beat open the panel". The tour's key handler yields
 * every key but Escape to a focused field (`isEditableTarget`), so wherever the
 * composer is reachable the default line - "← → para navegar" - is false.
 *
 * Two ways in, and the hint owes the truth about both:
 *
 *  - the beat's own verb puts focus there. `openChatAndAsk` calls
 *    `chat.openPanel()`, ChatPanel's `[open]` effect focuses its composer, and
 *    nothing in the tour takes it back (the focus reclaim runs only behind a
 *    panel CLOSE, which `shouldCloseChatPanel` declines for this beat). That
 *    holds on both layouts, phones included.
 *  - the beat puts the panel in the TAB CYCLE. Making `sovereign` anchored on
 *    `chat-panel` did exactly that, and the hint did not notice: on beat 6/8 you
 *    could Tab into the composer and press ArrowRight to no effect while the
 *    footer advertised the arrows. Deriving the second clause from
 *    `trapReachesChatPanel` rather than restating it is what stops the hint and
 *    the cycle drifting apart again.
 *
 * The union is required, not belt-and-braces: on a phone `chat` degrades to an
 * overlay, so the panel is NOT in the cycle - but its verb has still parked
 * focus in the composer behind the 82% sheet, and Tab is still the way out.
 */
export function composerReachable(
  step: Pick<TourStep, "target" | "route" | "action">,
  layout: TourStep["layout"],
  panelOpen: boolean,
): boolean {
  return step.action === "openChatAndAsk" || trapReachesChatPanel(step, layout, panelOpen);
}

/**
 * Which element a Tab press must move focus to, so the cycle never leaves the
 * list. `null` only when there is nothing focusable to move to at all.
 *
 * Deliberately total - it never answers "let the browser's native order
 * proceed", the way `nextTrapIndex` in the chat panel's own trap does. Two
 * reasons, both structural:
 *
 *  - The list can be a CONCATENATION of two subtrees (the tour card and, on the
 *    chat beat, the panel). They are siblings under the root component rather
 *    than nested, so nothing guarantees that the browser's next stop after the
 *    card's last button is the panel's first; only an explicit move lands on the
 *    element we mean.
 *  - ChatPanel's trap is a React `onKeyDown` on its `<aside>`, and React's
 *    listener sits on the `#root` container - inside `window`, so it fires
 *    first. By the time the tour sees the keydown the panel may already have
 *    preventDefaulted it and moved focus; "native order" is not a state the tour
 *    can hand back to.
 *
 * `active` is compared by identity against the list, so the caller must pass the
 * KEYDOWN TARGET rather than `document.activeElement`: the latter has already
 * been changed by the panel's trap in exactly the case that matters. An `active`
 * that is not in the list (focus escaped, or sits on `<body>`) re-enters at the
 * edge matching the direction, which is what makes the trap self-healing.
 *
 * Generic rather than typed against `HTMLElement`, for the same reason
 * `isEditableTarget` is duck-typed: it stays assertable in a runner with no DOM.
 */
export function nextFocusTarget<T>(
  focusables: readonly T[],
  active: unknown,
  shiftKey: boolean,
): T | null {
  const n = focusables.length;
  if (n === 0) return null;
  const at = focusables.indexOf(active as T);
  if (at < 0) return shiftKey ? focusables[n - 1] : focusables[0];
  return focusables[(at + (shiftKey ? -1 : 1) + n) % n];
}

/**
 * The class every citation marker carries. `CiteRef` builds its `markerClass`
 * as `cite-ref` plus optional `--external` / `--unresolved` / `--dangling`
 * modifiers, and `.cite-ref` is the selector global.css styles it through, so
 * the base token is the stable hook. Chat answers reach it through
 * `CiteRef`, which underlines the cited span and never emits a [SOURCE] chip.
 */
const CITATION_MARKER_CLASS = "cite-ref";

/**
 * Is this element a citation marker, which the tour's Tab cycle must SKIP?
 *
 * On the two desktop beats that spotlight the panel - `chat` and `sovereign` -
 * the cycle deliberately extends into ChatPanel, and by the second of them the
 * answer has finished streaming, so there are MORE markers there, not fewer.
 * The markers are `<a tabIndex={0}>`, so they match
 * FOCUSABLE_SELECTOR and became tab stops inside the tour. Activating one is a
 * stop worth having, and one variant of it is destructive. Measured in a real
 * browser rather than reasoned about, because an earlier draft of this comment
 * got it wrong:
 *
 *  - a marker WITH an external URL is a plain `target="_blank"` anchor, so Enter
 *    hands the visitor to a new tab mid-beat. This is the destructive one.
 *  - a marker with no external URL (`drawerOnly`) is an `<a>` with NO href,
 *    `role="button"` and no onKeyDown. `ownsActivationKey` stands aside for it
 *    (role="button" is in ACTIVATABLE_ROLES), but an href-less anchor has no
 *    native activation, so neither Enter nor Space dispatches a click: verified
 *    in Chromium, both fire nothing. The result is a tab stop where every key
 *    is dead, including the ones the card's own hint advertises.
 *
 * So the exclusion buys a cycle in which every stop does something. What it
 * COSTS, and this is a real loss rather than a no-op: `.cite-card`, the
 * provenance card CiteRef shows on focus, is `position: fixed; z-index: 70`
 * (global.css) and is therefore one of the few surfaces that WOULD paint above
 * the tour's `z-[62]` wrapper. Excluding the markers removes the only keyboard
 * route to it while the tour is running. That is judged the better trade because
 * the mouse cannot reach the markers either - both cards' `role="dialog"` root is
 * `fixed inset-0` with default pointer events - so the keyboard now matches the
 * pointer, and every marker behaves normally again the moment the tour closes.
 *
 * Duck-typed on `classList.contains`, like `isEditableTarget` is on `tagName`,
 * so it stays assertable in a runner with no DOM.
 */
export function isCitationMarker(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const list = (target as { classList?: { contains?: unknown } }).classList;
  if (!list || typeof list.contains !== "function") return false;
  return Boolean((list.contains as (c: string) => unknown).call(list, CITATION_MARKER_CLASS));
}

/**
 * Tag names that own their keystrokes. `contenteditable` is handled separately
 * because it can sit on any element.
 */
const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Is this keydown target a field the visitor is typing into?
 *
 * The tour's window-level handler preventDefaults Space, Enter and the arrow
 * keys. The tour ALSO opens a chat panel whose composer autofocuses itself, so
 * from the chat beat onward every keystroke has a focused textarea underneath
 * it: without this guard the tour eats the space bar and the Enter key of a
 * field the visitor can see and is aimed at.
 *
 * This is the wider of the two keyboard guards: a field owns every key the tour
 * would otherwise take, arrows included. `ownsActivationKey` below handles the
 * narrower case of a control that owns only the key that activates it.
 *
 * Duck-typed rather than typed against `Element` so it stays assertable in a
 * runner with no DOM. Escape is deliberately NOT routed through this predicate:
 * it must close the tour from anywhere, including from inside the composer.
 */
export function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as { tagName?: unknown; isContentEditable?: unknown };
  if (el.isContentEditable === true) return true;
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  return EDITABLE_TAGS.has(tag);
}

/** Tags that activate on BOTH Enter and Space: `<button>` presses, `<summary>` toggles. */
const ACTIVATABLE_TAGS = new Set(["BUTTON", "SUMMARY"]);

/**
 * ARIA roles whose authored contract is "Enter or Space acts on me". Included so
 * the rule holds for a control that is not a `<button>` element: the tour's own
 * rail happens to use real buttons, but this handler fires over the whole page
 * and a div-with-a-role elsewhere has the same claim on the keystroke.
 */
const ACTIVATABLE_ROLES = new Set([
  "button",
  "tab",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "checkbox",
  "radio",
  "switch",
]);

/** First token of the role list; `role="tab button"` declares tab with a fallback. */
function readRole(el: { role?: unknown; getAttribute?: unknown }): string {
  // `Element.role` reflects the attribute in current engines; `getAttribute` is
  // the fallback, and is also the shape a DOM-free test can hand us.
  const raw =
    typeof el.role === "string"
      ? el.role
      : typeof el.getAttribute === "function"
        ? (el.getAttribute as (n: string) => unknown).call(el, "role")
        : null;
  if (typeof raw !== "string") return "";
  return raw.trim().split(/\s+/)[0].toLowerCase();
}

/**
 * Does this keydown target activate ITSELF on THIS key, so the tour must not
 * preventDefault it?
 *
 * The window-level handler used to preventDefault Enter and Space for every
 * non-editable target, which included the tour's own controls: tabbing to
 * "saltar" and pressing Enter suppressed the button's activation and advanced
 * the beat instead. The tour could not be skipped from the keyboard, and the
 * ChapterRail tabs could not be activated at all.
 *
 * There is no "let it activate, then preventDefault" ordering to exploit: the
 * browser derives the click from THIS keydown (Enter on the keydown itself,
 * Space on the matching keyup, which a keydown preventDefault also cancels). So
 * the only correct move is to stand aside, exactly as `isEditableTarget` does
 * for a field.
 *
 * Keyed on the KEY as well as the target, because the two are not separable: a
 * link takes Enter but not Space (Space scrolls a document, it does not follow a
 * link), so treating "activatable" as a property of the element alone would burn
 * the space bar on every focused anchor for nothing.
 *
 * Deliberately NOT consulted for the arrow keys. A button has no native arrow
 * behaviour and the rail implements no roving-tabindex navigation, so yielding
 * arrows would turn them into dead keys instead of stepping the beat. That is
 * also the safety net for this whole predicate: whatever has focus, the arrows
 * still drive the tour.
 *
 * Duck-typed, like `isEditableTarget`, so it stays assertable with no DOM.
 */
export function ownsActivationKey(target: unknown, key: string): boolean {
  // The tour only ever preventDefaults these two on a non-field target, so any
  // other key is a caller mistake rather than a yield.
  if (key !== "Enter" && key !== " ") return false;
  if (!target || typeof target !== "object") return false;
  const el = target as { tagName?: unknown; href?: unknown; role?: unknown; getAttribute?: unknown };
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  const role = readRole(el);
  if (ACTIVATABLE_TAGS.has(tag) || ACTIVATABLE_ROLES.has(role)) return true;
  if (key !== "Enter") return false;
  // An anchor with no href is neither focusable nor activatable, so it can never
  // be the target of a keystroke the visitor aimed.
  return role === "link" || (tag === "A" && typeof el.href === "string" && el.href.length > 0);
}
