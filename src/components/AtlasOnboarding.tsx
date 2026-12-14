// The tour orchestrator. It owns exactly three things: which beat is current,
// what that beat does to the app on entry, and how the run ends. The story is
// data (`src/tour/steps.ts`), the rules are pure functions (`src/tour/*.ts`),
// the pixels are presentational components (`src/components/tour/*`), and the
// state is the store. Nothing in this file decides copy or layout.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import type { ChatCitation } from "@server/chat/types";
import type { Citation } from "@/types/parameter";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useCitations } from "@/components/citations/CitationDrawer";
import { HeroGlobe } from "@/components/HeroGlobe";
import { MobileCoachmark } from "@/components/atlas-ui/MobileCoachmark";
import { TOUR_FIT_CLASSES, useTourCardFit } from "@/components/atlas-ui/tour-fit";
import { OverlayCard } from "@/components/tour/OverlayCard";
import { AnchoredCard } from "@/components/tour/AnchoredCard";
import { useTourStore } from "@/store/tourStore";
// Borrowed from the chat panel's own trap rather than restated. On the chat beat
// the tour's cycle runs over the panel's elements too, so a second, drifting
// definition of "focusable" would show up as the tour silently skipping a
// control the panel does hand focus to. Read-only import; the chat module owns it.
import { FOCUSABLE_SELECTOR } from "@/components/chat/a11y";
// Read-only, and only for `open`: the keyboard hint has to say something true
// about a panel the tour docks beside, and "is the panel up" is that panel's
// own state rather than anything the step table knows. Same posture as the
// import above — the chat module owns the store, the tour subscribes to it.
import { useChatStore } from "@/store/chatStore";
import {
  composerReachable,
  isCitationMarker,
  isEditableTarget,
  nextFocusTarget,
  ownsActivationKey,
  runAction,
  shouldCloseChatPanel,
  trapReachesChatPanel,
  type ActionContext,
  type ChatDemoState,
  type TourDeps,
} from "@/tour/actions";
import { makeTourDeps } from "@/tour/deps";
import { dockWidth, placeCard, type Viewport } from "@/tour/placement";
import { effectiveLayout, kbdHintKey, stepsFor } from "@/tour/steps";
import { useAnchor } from "@/tour/useAnchor";
import { isInvestigacionLandingPath } from "@/lib/instituto-path";
// The other half of the reserved column. This component publishes
// `data-tour-vacate` and `--tour-dock-w` on <html>; those rules are the two
// surfaces answering. Imported here rather than appended to `global.css`: they
// are inert unless the tour is running, and a surface-owned stylesheet is the
// shipped precedent (`colombia/briefing/briefing-print.css`).
import "@/styles/tour.css";

export { TOUR_SEEN_KEY, TOUR_VERSION, hasSeenTour } from "@/store/tourStore";
export type { TourStepId } from "@/tour/types";

/** ChatCitation → registry Citation, exactly as `ChatPanel.tsx` does it. */
function registerInto(register: (cs: Citation[]) => void, items: ChatCitation[]) {
  register(
    items.map((c) => ({
      id: c.id,
      source: c.source,
      title: c.title,
      url: c.url || undefined,
      retrieved_at: c.retrieved_at ?? "",
      year: c.year,
    })),
  );
}

/**
 * The viewport, as ONE value per render.
 *
 * Both halves of the reserved column are a function of the viewport width: the
 * card's box through `placeCard`, and the column the surface gives up through
 * `--tour-dock-w`. Reading `window.innerWidth` at each of those two sites made
 * them independent — the card recomputes on every render, and `useAnchor`'s own
 * resize listener supplies those renders, while the CSS variable only moved when
 * its effect's dependencies changed. Enlarging the window mid-beat therefore
 * grew the card into a panel still docked at the old width. Holding the width in
 * state means both read the same number, and both commit in the same pre-paint
 * pass.
 *
 * This does NOT re-introduce the measure -> dock -> re-measure loop `dockWidth`
 * is written to avoid: the input is the window, which the dock cannot change.
 * Only the two docking surfaces resize, and neither is measured here.
 *
 * The `typeof window` fallback is defensive only. This app has no SSR pass (it
 * is a Vite SPA) and the tour renders nothing until the store opens it, which is
 * a client event; the fallback just keeps the arithmetic finite if this module
 * is ever imported outside a browser.
 */
function useViewport(active: boolean): Viewport {
  const read = (): Viewport =>
    typeof window === "undefined"
      ? { w: 1280, h: 800 }
      : { w: window.innerWidth, h: window.innerHeight };
  const [vp, setVp] = useState<Viewport>(read);
  useLayoutEffect(() => {
    if (!active) return;
    // Same identity when nothing moved, so a resize on the other axis — or a
    // scrollbar appearing and vanishing — cannot spin the render loop.
    const sync = () =>
      setVp((prev) => {
        const next = read();
        return prev.w === next.w && prev.h === next.h ? prev : next;
      });
    // Once on activation: the window may well have been resized while the tour
    // was closed, and this hook only listens while it is open.
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  return vp;
}

export function AtlasOnboarding() {
  const t = useT();
  const { lang } = useLang();
  const navigate = useNavigate();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { registerCitations } = useCitations();

  const open = useTourStore((s) => s.open);
  const idx = useTourStore((s) => s.idx);
  const isMobile = useTourStore((s) => s.isMobile);
  const chatState = useTourStore((s) => s.chatState);
  const close = useTourStore((s) => s.close);
  const goNext = useTourStore((s) => s.next);
  const goPrev = useTourStore((s) => s.prev);
  const jumpToChapter = useTourStore((s) => s.jumpToChapter);
  const setChatState = useTourStore((s) => s.setChatState);
  const panelOpen = useChatStore((s) => s.open);

  const steps = stepsFor(isMobile);
  const total = steps.length;
  const step = steps[Math.min(Math.max(idx, 0), total - 1)];
  const isLast = idx >= total - 1;

  // ONE resolution of the layout, used by both the measurement and the card
  // choice. Measuring an anchor the phone will never spotlight is exactly the
  // mismatch the tour must avoid.
  const layout = effectiveLayout(step, isMobile);

  // ONE viewport, read once per render and shared by both halves of the dock.
  // The card and the column have to agree at every width, and they only do if
  // they are computed from the same number in the same commit — see
  // `useViewport`.
  const vp = useViewport(open);

  // ── Is the surface this beat anchors on actually there? ────────────────────
  // A beat with a `route` or an entry verb STAGES its own surface: it navigates,
  // opens the panel, opens the parameter block. Its anchor may legitimately be
  // missing for the first frames, and `useAnchor` waits for it. A beat with
  // neither changes nothing about the app, so whatever is on screen when it
  // starts is all it will ever get — and `sovereign` is that beat. Walk forward
  // and the previous beat's panel is up, so it docks beside it. Reach it
  // BACKWARD out of `pilots`, which closed the panel, and there is no panel to
  // point at: before this it published `--tour-dock-w` and `data-tour-vacate`
  // against a surface that did not exist, drew a full dim with no cutout, and
  // dropped its `AnchorVisual` (an OverlayCard-only prop). Degrading to the
  // overlay card restores exactly what that path showed before the dock existed.
  //
  // A layout effect, so the answer is in state before the browser paints: React
  // flushes a `useLayoutEffect` setState synchronously, so the render that
  // published the dock never reaches the screen. It cannot be a render-time DOM
  // read — that is not reactive, and React may render without committing.
  const stagesOwnSurface = Boolean(step.route || step.action);
  const [anchorAbsent, setAnchorAbsent] = useState(false);
  useLayoutEffect(() => {
    if (!open || layout !== "anchored" || !step.target || stagesOwnSurface) {
      setAnchorAbsent(false);
      return;
    }
    setAnchorAbsent(!document.querySelector(`[data-tour="${step.target}"]`));
  }, [open, layout, step.target, stagesOwnSurface, idx, pathname]);

  // ── The reserved column, published to the two surfaces that give it up ─────
  // A LAYOUT effect, and registered ABOVE `useAnchor`, because hook order is
  // execution order: the surface is already inset by the time `useAnchor`'s own
  // layout effect calls `getBoundingClientRect()`, and — layout effects running
  // before passive ones — already inset before the beat-entry effect below
  // calls `openPanel()` / `navigate()`. So the panel MOUNTS docked; nothing on
  // the mainline path reflows after it is measured.
  //
  // Gated on the RESOLVED layout, not `step.layout`: that is what keeps phones
  // untouched, since `effectiveLayout` degrades every beat to "overlay" there.
  // Gated on the /embed path too, because the embed guard further down returns
  // null from RENDER, after all hooks have run — without this clause an iframe
  // with no tour in it would still get a docked chat panel. And gated on the
  // anchor being present, because a dock contract against a surface that is not
  // on screen is a promise nobody can keep.
  const vacate =
    open &&
    !pathname.startsWith("/embed") &&
    !isInvestigacionLandingPath(pathname) &&
    layout === "anchored" &&
    step.dock &&
    !anchorAbsent
      ? step.vacate
      : undefined;

  useLayoutEffect(() => {
    const de = document.documentElement;
    if (!vacate) return;
    // Published as a resolved px number, not as the `clamp()` expression.
    // `getComputedStyle(root).getPropertyValue()` on an UNREGISTERED custom
    // property hands back the token stream, not a used value — verified in
    // Chromium: setting `--probe: clamp(336px, 34vw, 476px)` reads back as the
    // literal string `"clamp(336px, 34vw, 476px)"`. So anything that needs the
    // number has to compute it, and `dockWidth` is that one place — the same
    // function `placeCard` uses.
    //
    // `vp.w` rather than `window.innerWidth`, and `vp.w` in the dependency list:
    // that is the whole of the fix for the two halves disagreeing. The card
    // recomputes on every render, so a resize that did not re-run this effect
    // grew the card into a panel still docked at the old width — measured at
    // 1024 -> 1440, which left the column at 348px against a 440px card and put
    // 10.2% of the panel back under the card. Reading the same state value in
    // the same render is what keeps them one decision instead of two.
    de.style.setProperty("--tour-dock-w", `${dockWidth(vp.w)}px`);
    de.dataset.tourVacate = `${vacate}-${step.dock}`;
    return () => {
      delete de.dataset.tourVacate;
      de.style.removeProperty("--tour-dock-w");
    };
  }, [vacate, step.dock, vp.w]);

  const rect = useAnchor(open && layout === "anchored" && !anchorAbsent, step.target, [
    idx,
    pathname,
    // Belt and braces. `useAnchor` already re-measures through a ResizeObserver,
    // and both vacating surfaces change SIZE rather than merely translating —
    // which is why the spotlight tracks the docked panel with no other change,
    // and is a standing rule for any future surface that opts in.
    vacate,
  ]);

  // The card's box, and the ONLY place it is decided. `placeCard` reads the rect
  // for one clause (a bounded anchor pushed clear vertically, which below a
  // short viewport also widens the card to the free band); everywhere else
  // `left` and `width` come from the viewport alone, so the card is in its final
  // horizontal position on the first frame of a beat, before the anchor has been
  // measured.
  const placement = placeCard(step, rect, vp);

  // What ACTUALLY renders, once placement has had its say. A beat whose anchor
  // is not on screen, or whose free band cannot hold a usable card, falls back
  // to a full-screen overlay, and the Tab trap has to agree: extending the cycle
  // into a panel buried under an 82% sheet is the exact Finding-2 defect
  // `trapReachesChatPanel` exists to prevent.
  const resolvedLayout =
    anchorAbsent || placement.mode === "overlay" ? "overlay" : layout;

  // Citations streamed back by the demo query land in the app-wide registry, so
  // the [[cite:id]] chips in the answer resolve to the same SourceTrace drawer
  // the rest of the platform uses. `registerCitations` is stable.
  const onCitations = useCallback(
    (items: ChatCitation[]) => registerInto(registerCitations, items),
    [registerCitations],
  );

  const deps = useMemo<TourDeps>(() => {
    const base = makeTourDeps({
      navigate: (to) => navigate({ to }),
      lang,
      onCitations,
    });
    // The store's `chatFired` flag makes the once-per-session guard visible to
    // React without DISPLACING the sessionStorage-backed guard `makeTourDeps`
    // installs by default. That one has to outlive a reload: chatStore
    // rehydrates our own demo turns from sessionStorage, and a guard that lived
    // only in module memory would then read them as the visitor's own
    // conversation and tell them we had left it untouched.
    return {
      ...base,
      chat: {
        ...base.chat,
        hasFired: () => base.chat.hasFired() || useTourStore.getState().chatFired,
        markFired: () => {
          base.chat.markFired();
          useTourStore.getState().markChatFired();
        },
      },
    };
  }, [navigate, lang, onCitations]);

  const seedQuestion = t("components-tour.chat.seed_question");
  // Effects below read these through a ref so a new `deps` identity or a
  // re-translated seed never re-runs a beat that already ran.
  const live = useRef({ deps, seedQuestion });
  live.current = { deps, seedQuestion };

  // Which beat index has already had its entry verb run, for the current run.
  // The verb must fire once per beat ENTRY, not once per effect invocation:
  // StrictMode runs every effect setup → cleanup → setup in development, and a
  // second invocation of the chat beat would find its own `markFired()` guard
  // already set and downgrade a perfectly healthy live answer to
  // "already_asked". Cleared whenever the tour closes, so a later run repeats
  // the verbs from the top.
  const ranBeat = useRef<number | null>(null);
  useEffect(() => {
    if (!open) ranBeat.current = null;
  }, [open]);

  // ── Focus, after the tour takes the chat panel down ───────────────────────
  // ChatPanel runs a modal focus contract: on open it saves `document.activeElement`
  // as `prior` and focuses its composer; its CLEANUP (deps `[open]`, so it fires
  // when `open` flips false) gives focus back to `prior` if it is still connected
  // and otherwise to `[data-chat-launcher]` - the chat FAB.
  //
  // The beat that triggers all this is `pilots`: the panel stays up through both
  // `ia` beats, which spotlight it, and `shouldCloseChatPanel` first says yes on
  // the beat after them. `prior` is captured while the tour's own effect calls
  // `openPanel()`, so on the mainline it is whatever the tour left focused rather
  // than anything the visitor picked - measured at 1440x900, focus at the pilots
  // beat lands on this component's `role="dialog"` root, both walking with the
  // mouse and walking with the arrows out of the composer.
  //
  // The FAB branch is still reachable, and is why the reclaim exists: `prior` is
  // disconnected whenever the node focused before the chat beat belonged to the
  // atlas page, which unmounts on the navigation to /pilotos. The FAB is a
  // <button>, so `ownsActivationKey` correctly declines to preventDefault
  // Enter/Space on it - and the next press of the key the on-screen hint
  // advertises as "advance" would CLICK the FAB and reopen the full-viewport
  // panel straight over the pilot hero the beat just spotlighted. While the tour
  // is open it owns focus.
  //
  // The ref goes on the card's own `role="dialog"` node (both cards take it as a
  // prop), NOT on the stacking wrapper below. `aria-modal="true"` tells assistive
  // tech that everything outside the dialog subtree is hidden, so focusing the
  // wrapper - the dialog's PARENT - parked focus on a node the screen reader
  // treats as hidden, announcing nothing, while the wrapper's `outline-none` left
  // a sighted keyboard user with no ring either. The same node is the root the
  // Tab trap below derives its cycle from.
  const cardRef = useRef<HTMLDivElement | null>(null);
  const reclaimRaf = useRef<number | null>(null);
  const cancelReclaim = useCallback(() => {
    if (reclaimRaf.current !== null) cancelAnimationFrame(reclaimRaf.current);
    reclaimRaf.current = null;
  }, []);
  const reclaimFocus = useCallback(() => {
    // Sequencing, not a fight: ChatPanel's cleanup is a PASSIVE effect of the
    // re-render our `closePanel()` just scheduled, so it runs in a later task
    // than this one and would overwrite any focus we set inline. Two frames put
    // us strictly after it - React flushes passive effects before the paint that
    // separates them - and the second rAF is what makes that ordering hold
    // rather than merely being likely.
    cancelReclaim();
    reclaimRaf.current = requestAnimationFrame(() => {
      reclaimRaf.current = requestAnimationFrame(() => {
        reclaimRaf.current = null;
        const root = cardRef.current;
        // The tour may have been closed inside those two frames; then focus is
        // the app's business again and the FAB is a fine place for it.
        if (!root || !useTourStore.getState().open) return;
        // Anything already inside the tour subtree is a deliberate focus (the
        // button the visitor tabbed to); only pull focus back from outside it.
        if (root.contains(document.activeElement)) return;
        root.focus({ preventScroll: true });
      });
    });
  }, [cancelReclaim]);
  // No unmount cleanup for the pending frames, deliberately. The one that used to
  // sit here was justified by a route change unmounting this component, and that
  // is not a thing: AtlasOnboarding is mounted in the ROOT component
  // (`src/routes/__tree.tsx`), which no route change tears down, and the /embed
  // guard further down returns null from RENDER, which is not an unmount either.
  // Where a teardown does happen (a dev Fast Refresh swap) the callback is
  // already safe: it runs a frame later, by which point React has detached the
  // ref, so `cardRef.current` reads null and the guard below returns.

  // Drive the platform when the BEAT changes: navigate to the beat's route,
  // then run its entry verb. Deliberately NOT dependent on `pathname` - a
  // user-initiated navigation mid-tour (clicking "Pilotos" in the nav) would
  // otherwise bounce them straight back to the tour's route.
  useEffect(() => {
    if (!open) return;
    const at = useTourStore.getState().idx;
    const s = stepsFor(useTourStore.getState().isMobile)[at];
    if (!s) return;
    // Only `gotoDemoPilot` navigates by itself; the finish beat's return to
    // /atlas is `step.route`, so the orchestrator has to honour it here.
    if (s.route) navigate({ to: s.route });

    // ── Chat panel lifecycle ────────────────────────────────────────────────
    // Runs BEFORE the `!s.action` bail-out and before the once-per-beat guard,
    // because a beat that needs the viewport is just as likely to have no verb
    // (a ChapterRail jump, the `finish` beat) as to have one, and because the
    // rule has to hold on every re-entry, not only the first.
    //
    // No ownership bookkeeping: the panel comes down whoever opened it, because
    // it is a full-viewport surface and this beat would otherwise spotlight an
    // anchor buried underneath it. Which beats those are is read off the step
    // itself - see the rationale on `shouldCloseChatPanel`. The `isPanelOpen`
    // read only spares the store a write on the beats where the panel is
    // already down, and keeps the focus reclaim to the one path that needs it:
    // a close we performed is the only way focus reaches the chat FAB.
    const chat = live.current.deps.chat;
    if (shouldCloseChatPanel(s) && chat.isPanelOpen()) {
      chat.closePanel();
      reclaimFocus();
    }

    if (!s.action) return;
    if (ranBeat.current === at) return;
    ranBeat.current = at;

    // Closing the tour, or moving off this beat, has to reach the action layer:
    // otherwise the first-token timer and the chat-store subscription both
    // outlive the run and resolve into an orchestrator that is no longer there.
    // Read from the store rather than an effect-cleanup flag, so a StrictMode
    // re-invocation does not read as a cancellation.
    const isCancelled = () => {
      const st = useTourStore.getState();
      return !st.open || st.idx !== at;
    };
    const ctx: ActionContext = {
      seedQuestion: live.current.seedQuestion,
      // Vestigial in the action layer: citations reach the registry through the
      // `onCitations` callback handed to makeTourDeps, which chatStore.send calls.
      onCitations: () => {},
      // A stream can fail AFTER its first token. Without this the card would go
      // on claiming a cited answer beside an error bubble.
      onUpdate: (next) => {
        if (!isCancelled()) setChatState(next);
      },
      isCancelled,
    };
    if (s.id === "chat") setChatState("asking");
    // NOT awaited: the chat beat resolves on the first token, which production
    // timing puts ~15s out, and the visitor must be able to press "seguir"
    // throughout rather than wait on it.
    void runAction(s.action, live.current.deps, ctx)
      .then((resolved) => {
        if (resolved && !isCancelled()) setChatState(resolved);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, idx, navigate, setChatState, reclaimFocus]);

  // Warm the lazy route chunks the tour hops to. TanStack only intent-preloads
  // on hover/focus, so a PROGRAMMATIC navigation to an unloaded chunk leaves the
  // visitor on the previous page while it loads - which is why, before this,
  // advancing to the pilotos beat showed the card over the old atlas page with
  // no spotlight. Of the two routes the tour visits, only `/pilotos/$slug` is
  // actually a chunk (`lazyRouteComponent` in `src/routes/__tree.tsx`);
  // `/atlas` is statically imported there, so warming it does nothing. Note that
  // `getMatchedRoutes` returns the whole matched BRANCH, root route included, so
  // the inner loop runs once per route in the branch, not once per path.
  //
  // Warming goes through `getMatchedRoutes` + `loadRouteChunk` rather than
  // `router.preloadRoute`, which logged a TypeError to the PRODUCTION console
  // ("Cannot read properties of undefined (reading '_nonReactive')") on any run
  // where a navigation committed while a preload was still fetching its chunk.
  // The cause is structural, not a bad argument shape: preloadRoute parks its
  // matches in the router's `cachedMatches` pool for the duration of the load,
  // and every navigation commit runs `clearExpiredCache`, whose filter drops
  // every cached match whose route declares no `loader` (router-core
  // `router.js`: `if (!route.options.loader) return true`). NO route in this
  // app declares a loader, so any commit empties that pool wholesale, and the
  // still-running load then re-reads its now-evicted match (`load-matches.js`:
  // `const match = inner.router.getMatch(matchId)` followed by an unguarded
  // `match._nonReactive...`) and dereferences undefined. The router prints that
  // itself - preloadRoute's own catch calls `console.error(err)` and then
  // RESOLVES - so the `.catch()` here never even ran, and no call-site catch
  // could have silenced it.
  //
  // `loadRouteChunk` is the piece this effect actually wants: it is what the
  // router's own loader calls to pull a lazy component, and it touches only the
  // route's memoized `_lazyPromise` / `_componentsPromise`, never the match
  // pool, so no navigation can invalidate it mid-flight. `getMatchedRoutes` is
  // a pure route-tree lookup, so a concrete path resolves onto its dynamic
  // route (`/pilotos/<slug>` -> `/pilotos/$slug`) exactly as the address bar
  // does.
  //
  // This removes ONE source of that log line, not the class. `src/main.tsx` sets
  // `defaultPreload: "intent"`, so every <Link> hover calls the same
  // `preloadRoute`, and hovering a link to a lazy route while a navigation
  // commits reproduces the identical TypeError with nothing to do with the tour.
  // Fixing it everywhere means changing the router's terms - give routes a
  // trivial `loader` so `clearExpiredCache` stops evicting them, set
  // `defaultPreloadGcTime`, or drop `defaultPreload` - which is a router-wide
  // decision, not this component's to make.
  useEffect(() => {
    if (!open) return;
    // Up to four beats point at `/atlas`, so dedupe: one warm-up per route.
    const warmed = new Set<string>();
    for (const s of stepsFor(useTourStore.getState().isMobile)) {
      if (!s.route || warmed.has(s.route)) continue;
      warmed.add(s.route);
      for (const route of router.getMatchedRoutes(s.route).matchedRoutes) {
        // Returns undefined when there was nothing left to load, hence `?.`.
        // The catch is defensive only, and deliberately makes no promise about
        // what it catches: the one failure worth naming, a chunk 404 after a
        // redeploy, never reaches it. `lazyRouteComponent`'s own loader catches
        // its import rejection, stores the error and RESOLVES, then turns a
        // module-not-found into a `window.location.reload()` at render time.
        router.loadRouteChunk(route)?.catch(() => {});
      }
    }
  }, [open, router]);

  // Leaving via the browser's Back button is an IMPLICIT exit: it is the one
  // departure that still fires an event, and the two-strike rule offers the
  // tour once more at the beat they left. `popstate` fires only for real
  // history navigation - TanStack drives the tour's own hops with pushState /
  // replaceState, which never emit it. (Watching `pathname` instead used to
  // slam the tour shut mid-navigation to a lazy route.)
  useEffect(() => {
    if (!open) return;
    const onPop = () => close("implicit");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open, close]);

  // Lock body scroll while the tour is open.
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const onSkip = useCallback(() => close("skip"), [close]);
  const onNext = useCallback(() => {
    if (isLast) close("finish");
    else goNext();
  }, [isLast, close, goNext]);

  // Keyboard: → / Space / Enter advance, ← goes back, Esc skips. Esc is
  // unconditional now that `mustComplete` is gone, and it maps to "skip" rather
  // than "implicit" because that is what the on-screen copy promises: the tour
  // counts as seen and is never offered again. Esc stays outside BOTH guards
  // below so it still closes the tour from inside the chat composer.
  //
  // Everything except Esc yields to a focused field. The chat beat opens a
  // panel whose composer autofocuses itself, so without the guard the tour
  // swallowed the space bar and the Enter key of a textarea the visitor was
  // actively typing into.
  //
  // Enter and Space additionally yield to a focused CONTROL that activates on
  // that key, which is what makes the tour operable from the keyboard at all:
  // preventDefault on this keydown is exactly what cancels a button's own
  // activation, so without the yield, tabbing to "saltar" and pressing Enter
  // advanced the beat instead of skipping, and the ChapterRail tabs could not be
  // reached. The arrows are never part of that yield - a button has no native
  // arrow behaviour - so they step the beat wherever focus sits.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onSkip();
      } else if (isEditableTarget(e.target)) {
        return;
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === " " || e.key === "Enter") {
        if (ownsActivationKey(e.target, e.key)) return;
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onSkip, onNext, goPrev]);

  // ── Tab trap ──────────────────────────────────────────────────────────────
  // The cards render `role="dialog" aria-modal="true"`, which is a promise that
  // nothing outside the dialog is reachable. Nothing was keeping it: tabbing past
  // the card's last button walked into whatever the tour is painted over, and the
  // surface most likely to be there is ChatPanel, which is rendered AFTER this
  // component in `__tree.tsx` (via `ChatLauncher`) and which `shouldCloseChatPanel`
  // leaves up on four beats: `welcome` and `pillars` (no target, no route), and
  // `chat` + `sovereign`, whose `target` IS the panel. The predicate keys on that
  // target, not on the entry verb. Its own Tab trap then held focus inside a panel
  // hidden under our backdrop, and `isEditableTarget` disabled the tour's arrow
  // keys the moment focus reached its composer - Escape was the only way out, and
  // Escape permanently skips the tour. Trapping here fixes that at the promise
  // rather than by widening the panel-close rule, which would still leave the hole
  // open for any other surface that happens to be behind the tour.
  //
  // Which roots the cycle spans is `trapReachesChatPanel`'s decision; on the
  // shipped step table it adds the panel on the two desktop beats that spotlight
  // it, `chat` and `sovereign`, where the card is a spotlight beside a docked
  // panel rather than a backdrop over it. Escape is untouched and still closes
  // from anywhere, composer included.
  useEffect(() => {
    if (!open) return;
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const root = cardRef.current;
      if (!root) return;
      const roots: Element[] = [root];
      if (
        trapReachesChatPanel(step, resolvedLayout, live.current.deps.chat.isPanelOpen())
      ) {
        const panel = document.querySelector('[data-tour="chat-panel"]');
        if (panel) roots.push(panel);
      }
      // Derived per keypress, never memoised, because the set genuinely changes
      // under us: OverlayCard renders "atrás" `disabled` at idx 0, which drops it
      // out of FOCUSABLE_SELECTOR entirely, the two cards expose different
      // controls, and ChatPanel swaps its send buttons for "stop" for as long as
      // a turn is streaming - which is precisely when the chat beat is on screen.
      const focusables = roots.flatMap((r) =>
        Array.from(r.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          // offsetParent null means display:none somewhere up the tree - a
          // control inside a collapsed <details>, say. It also reads null for a
          // position:fixed element, which would be a false positive; what rules
          // that out is that the filter only ever sees FOCUSABLE_SELECTOR
          // matches, and neither subtree currently puts a focusable node in a
          // fixed box. The fixed nodes that do exist are each disqualified for
          // their own reason: the two roots are excluded by querySelectorAll,
          // Spotlight's overlay is a descendant of the anchored card but an
          // aria-hidden <div> with no tabindex and no href, and ChatPanel's
          // backdrop is a SIBLING of the [data-tour="chat-panel"] aside rather
          // than a descendant. That is a standing property of these two
          // subtrees, not a structural guarantee - a fixed focusable added to
          // either would be dropped here.
          //
          // Citation markers are dropped on purpose, not as a side effect - see
          // `isCitationMarker` for the dead end that opens behind the tour.
          (el) => el.offsetParent !== null && !isCitationMarker(el),
        ),
      );
      // `e.target`, not `document.activeElement`: on the chat beat ChatPanel's
      // trap is a React onKeyDown on its <aside>, React's listener sits on the
      // #root container and so runs before this window one, and at the panel's
      // own edges it has already moved focus by the time we are called. The
      // keydown target is still the element the visitor pressed the key on.
      const next = nextFocusTarget(focusables, e.target, e.shiftKey);
      if (!next) return;
      e.preventDefault();
      next.focus();
    };
    window.addEventListener("keydown", onTab);
    return () => window.removeEventListener("keydown", onTab);
  }, [open, step, resolvedLayout]);

  // Fit fixes the cards need on this surface (finding 10 of the 2026-11-01
  // design review): an overflow cue on the copy, the keyboard hint tagged so
  // touch screens can drop it. See `atlas-ui/tour-fit.ts`. Keyed on everything
  // that swaps the card node: open/closed, beat, and overlay vs anchored.
  const hintKey = kbdHintKey(composerReachable(step, resolvedLayout, panelOpen));
  useTourCardFit(
    cardRef,
    `${open ? 1 : 0}:${step.id}:${resolvedLayout}:${placement.mode}`,
    open ? t(hintKey) : "",
  );

  // Embeds are chrome-free: neither the tour nor the coachmark may appear
  // inside an /embed iframe. Guard sits after all hooks (Rules-of-Hooks safe).
  if (pathname.startsWith("/embed") || pathname === "/deck" || pathname.startsWith("/deck/") || isInvestigacionLandingPath(pathname)) return null;

  // The mobile coachmark is a separate surface and is left exactly as it was;
  // it self-gates on mobile + first visit.
  if (!open) return pathname === "/atlas" ? <MobileCoachmark /> : null;

  const slot = step.id === "chat" ? chatSlotCopy(chatState, t) : null;

  const shared = {
    step,
    idx,
    total,
    onPrev: goPrev,
    onNext,
    onSkip,
    onJump: jumpToChapter,
    slot,
    // Decided here rather than in the cards, because whether the arrows the
    // default line advertises actually work depends on the RESOLVED layout and
    // on whether the panel is up — neither of which a presentational card knows.
    // `composerReachable` is the same predicate the Tab trap runs, so the hint
    // and the cycle can no longer disagree.
    hintKey,
  };

  // The cards paint at z-[60]; ChatPanel's surface is z-[61] and its backdrop is
  // z-[60]. The chat beat OPENS that panel and it stays up for the rest of the
  // `ia` chapter, so without this wrapper the tour card would be buried under
  // the very panel it is describing. A positioned wrapper gives the whole tour
  // subtree one stacking context that outranks the panel, without touching the
  // presentational components or the z-index any other surface relies on.
  // (Every later beat dismisses the panel - see the beat-entry effect - so this
  // only has to hold for the chat and sovereign beats.)
  //
  // Besides stacking it carries only TOUR_FIT_CLASSES (`atlas-ui/tour-fit.ts`),
  // descendant rules scoped to the card. It carries no tabIndex and no focus styling: the
  // focus target and the trap root are the card's own `role="dialog"` node,
  // handed up through `ref`, because this wrapper is that dialog's parent and
  // `aria-modal="true"` puts anything outside the dialog subtree beyond the reach
  // of assistive tech.
  return (
    <div className={`relative z-[62] ${TOUR_FIT_CLASSES}`}>
      {resolvedLayout === "overlay" || placement.mode !== "column" ? (
        // No visual on phones. Stacked above the copy, the panel took up to
        // 32svh (~270px at 390×844) for a decorative globe / flywheel, and the
        // copy column under it got what was left: on welcome, pillars and
        // sovereign the lede was cut mid-sentence above "seguir". Without the
        // panel the card is copy-first and the counter rides the kicker line
        // (OverlayCard's own no-visual branch). Desktop keeps the two-up card.
        <OverlayCard {...shared} visual={isMobile ? undefined : VISUALS[step.id]} ref={cardRef} />
      ) : (
        <AnchoredCard {...shared} rect={rect} placement={placement} ref={cardRef} />
      )}
    </div>
  );
}

/**
 * What the chat card says about a beat that fires a REAL query. The three
 * no-send outcomes read very differently to a visitor and are kept apart:
 * "we did not touch your conversation" is plainly false after the panel's own
 * reset button emptied it.
 */
function chatSlotCopy(state: ChatDemoState, t: (k: string) => string): string | null {
  switch (state) {
    case "fallback":
      return t("components-tour.chat.fallback");
    case "existing_thread":
      return t("components-tour.chat.existing_thread");
    case "already_asked":
      return t("components-tour.chat.already_asked");
    case "cancelled":
      return null;
    // "answered" keeps the waiting copy: the first token has landed but the
    // answer is still streaming, which is exactly what that line describes.
    default:
      return t("components-tour.chat.waiting");
  }
}

/* ─── Public hooks for the atlas page and the ↺ recorrido link ───────────── */

export function useStartTour() {
  // Return the store action directly so its identity stays stable across
  // renders: the atlas page uses it in an effect dependency list to schedule the
  // first-visit auto-open, and a fresh closure each render would re-run that
  // effect. React runs the previous cleanup and then the setup, so each re-run
  // clears the pending 450ms timer and arms a new one - the offer does not
  // vanish, it slips to 450ms after the renders stop, and any render storm on
  // the atlas page (a map hover, a resize) pushes it again. An offer whose timing
  // is decided by unrelated re-renders is not an offer we control.
  return useTourStore((s) => s.start);
}

/* ─── Visuals for the overlay beats ──────────────────────────────────────── */

const VISUALS: Partial<Record<string, ReactNode>> = {
  welcome: <HeroGlobe />,
  pillars: <FlywheelVisual />,
  sovereign: <AnchorVisual />,
  finish: <FinishVisual />,
};

/** Four pillars as a closed loop. Textless on purpose: the copy carries the names. */
function FlywheelVisual() {
  const r = 118;
  const nodes = Array.from({ length: 4 }, (_, i) => {
    const a = (i / 4) * Math.PI * 2 - Math.PI / 2;
    return { x: 200 + Math.cos(a) * r, y: 180 + Math.sin(a) * r, i };
  });
  return (
    <div className="w-full max-w-[420px]">
      <svg viewBox="0 0 400 360" className="w-full" aria-hidden="true">
        <circle cx="200" cy="180" r={r} fill="none" stroke="var(--accent)" strokeOpacity="0.28" strokeWidth="1" />
        <circle cx="200" cy="180" r={r - 44} fill="none" stroke="var(--accent)" strokeOpacity="0.14" strokeWidth="1" />
        {nodes.map((n) => (
          <g key={n.i}>
            <circle cx={n.x} cy={n.y} r="13" fill="var(--bg)" stroke="var(--accent)" strokeWidth="1.5" />
            <text
              x={n.x}
              y={n.y + 4}
              textAnchor="middle"
              fontFamily="JetBrains Mono"
              fontSize="11"
              fill="var(--accent)"
            >
              {n.i + 1}
            </text>
          </g>
        ))}
        {nodes.map((n) => {
          const a = Math.atan2(n.y - 180, n.x - 200) + Math.PI / 2.6;
          return (
            <circle
              key={`t${n.i}`}
              cx={200 + Math.cos(a) * r}
              cy={180 + Math.sin(a) * r}
              r="3"
              fill="var(--accent)"
            />
          );
        })}
      </svg>
    </div>
  );
}

/** The anchoring discipline: facts outside the weights, retrieved on demand. */
function AnchorVisual() {
  return (
    <div className="w-full max-w-[420px]">
      <svg viewBox="0 0 400 360" className="w-full" aria-hidden="true">
        <rect
          x="130"
          y="130"
          width="140"
          height="100"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="1.5"
          rx="2"
        />
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
          const x = 200 + Math.cos(a) * 148;
          const y = 180 + Math.sin(a) * 148;
          return (
            <g key={i}>
              <line
                x1={200 + Math.cos(a) * 92}
                y1={180 + Math.sin(a) * 62}
                x2={x}
                y2={y}
                stroke="var(--accent)"
                strokeOpacity="0.35"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
              <rect x={x - 14} y={y - 9} width="28" height="18" fill="none" stroke="var(--accent)" strokeOpacity="0.7" rx="1" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function FinishVisual() {
  const t = useT();
  return (
    <div className="w-full max-w-[420px]">
      <svg viewBox="0 0 400 360" className="w-full" aria-hidden="true">
        <defs>
          <radialGradient id="finishGlow" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="200" cy="180" r="160" fill="url(#finishGlow)" />
        {[150, 110, 70].map((r, i) => (
          <circle
            key={r}
            cx="200"
            cy="180"
            r={r}
            fill="none"
            stroke="var(--accent)"
            strokeOpacity={0.18 + i * 0.18}
            strokeWidth="1"
          />
        ))}
        {Array.from({ length: 25 }).map((_, i) => {
          const a = (i / 25) * Math.PI * 2 - Math.PI / 2;
          const x = 200 + Math.cos(a) * 150;
          const y = 180 + Math.sin(a) * 150;
          return <circle key={i} cx={x} cy={y} r={2.5} fill="var(--accent)" />;
        })}
        <text
          x="200"
          y="180"
          textAnchor="middle"
          fontFamily="JetBrains Mono"
          fontSize="13"
          fill="var(--ink)"
          letterSpacing="0.22em"
        >
          25 × 10
        </text>
        <text
          x="200"
          y="200"
          textAnchor="middle"
          fontFamily="JetBrains Mono"
          fontSize="10"
          fill="var(--ink-3)"
          letterSpacing="0.18em"
        >
          {t("components-AtlasOnboarding.finish_countries_dimensions")}
        </text>
        <text
          x="200"
          y="320"
          textAnchor="middle"
          fontFamily="JetBrains Mono"
          fontSize="10"
          fill="var(--accent)"
          letterSpacing="0.18em"
        >
          {t("components-AtlasOnboarding.finish_ready_start")}
        </text>
      </svg>
    </div>
  );
}
