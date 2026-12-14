// The tour, as data. Editing the story means editing this file; nothing here
// renders, positions, or navigates. Chapter order is the causal order of the
// thesis (trust -> model -> governance/atlas -> frontier/pilots), so it is fixed.

import type { Chapter, ChapterId, TourStep, TourStepId } from "./types";

/**
 * The single subject the tour investigates. Chapters 2, 3 and 4 all stay on this
 * country so the walkthrough reads as one investigation rather than four demos.
 *
 * The pilot is `compute-offtake-facility-pan` because its subject *is* sovereign
 * compute, so the pilots beat continues the sovereign-AI beat instead of
 * changing topic, and because its whole decision-maker roster is named, sourced
 * people rather than role placeholders. It is `designed`, not `real / scaling`;
 * the alternative, if a live pilot is ever preferred here, is `open-procurement-cl`
 * (CHL, real/scaled), at the cost of both the throughline and the axis.
 *
 * WHY THIS MOVED. It was `sovereign-cloud-chl-einno` (Chile) until the pilot
 * corpus collapse of 2026-08 deleted the 300 per-country clones; the
 * tour then navigated to a 404. Chile has no innovation-axis pilot left, so
 * holding `iso` fixed would have cost the axis instead. `copy.test.ts` now reads
 * the pinned record THROUGH this constant, so a future deletion fails a test
 * rather than a visitor.
 */
export const DEMO = {
  iso: "PAN",
  param: "innovacion-soberania-tecnologica",
  pilot: "compute-offtake-facility-pan",
} as const;

export const STEPS: TourStep[] = [
  { id: "welcome",   chapter: "tesis",    layout: "overlay",  bullets: 4, mobile: true },
  { id: "pillars",   chapter: "tesis",    layout: "overlay",  bullets: 4, mobile: true },
  // No `vacate`: the map pane is `flex-basis: 55%` in regional view and the
  // column is at most 34vw, so the anchor's right edge is always left of the
  // column and the atlas never moves. Measured pane right edge vs column left
  // edge at h900: 792 vs 964 @1440, 563 vs 676 @1024, 422 vs 432 @768 - the
  // last is the tightest, at 10px plus the card's own 18px margin.
  { id: "map",       chapter: "atlas",    layout: "anchored", route: "/atlas", target: "map",
    dock: "right", bullets: 4, action: "resetRegion", mobile: false },
  // `parameter-block` starts at 30% of the viewport and measures 10,715-19,495px
  // tall, so there is no free band beside, above or below it. The atlas gives
  // the column up through the pane split it already animates: a `min-width` of
  // `--tour-dock-w` on the map pane clamps its used size up, so the pane
  // resolves to `max(30%, column)` with the atlas's own flex-basis
  // untouched. Cost to the data column, measured: -44px @1440, -41px @1024,
  // -106px @768.
  { id: "country",   chapter: "atlas",    layout: "anchored", route: "/atlas", target: "parameter-block",
    dock: "left", vacate: "panes", bullets: 5, action: "openDemoParameter", mobile: true },
  { id: "chat",      chapter: "ia",       layout: "anchored", route: "/atlas", target: "chat-panel",
    dock: "left", vacate: "panel", bullets: 4, action: "openChatAndAsk", mobile: true },
  // Anchored on the same panel as the previous beat, for the reason the beat's
  // own title gives: "de dónde salió esa respuesta". As an overlay it painted a
  // `bg-black/82` sheet over the whole viewport and its 1100px card covered 76%
  // of the panel at 1440 and 83% at 1024 - a beat about an answer, on top of
  // that answer. No card POSITION fixes an overlay; only leaving the overlay
  // does. It keeps its `AnchorVisual` for the two paths that have no panel to
  // anchor on: a phone, where `effectiveLayout` degrades every beat to an
  // OverlayCard, and a walk BACKWARD out of `pilots`, which closed the panel -
  // the orchestrator degrades the beat there rather than docking against a
  // surface that is not on screen.
  //
  // No `route`, deliberately: the beat has no entry verb, and `steps.test.ts`
  // requires every routed beat to carry one that gets the app there. It inherits
  // the previous beat's /atlas the way it always has.
  { id: "sovereign", chapter: "ia",       layout: "anchored", target: "chat-panel",
    dock: "left", vacate: "panel", bullets: 4, mobile: true },
  // `pilot-hero`, not the page root: the root is `min-h-[100svh]`, so its rect
  // covers the viewport and the spotlight's 9999px dim paints entirely
  // off-screen - a beat with no visible spotlight at all. The hero band carries
  // the pilot's identity, its investment tier and the maturity declaration that
  // bullet 5 is about, and it is on the page at first paint.
  //
  // No `vacate`: the hero is a BOUNDED anchor (175px tall @1440, 194 @1024, 250
  // @768) at the top of the page, so `placeCard` clears it by pushing the card
  // to `rect.bottom + 18` instead of reflowing the page. Insetting the page
  // instead would reflow a 15,517px document (@1440) and, measured by padding
  // `#main-content` by the column width, GROW the flex-wrap hero itself: 175 ->
  // 226px @1440, 194 -> 322px @1024, 250 -> 474px @768. That reshapes the beat's
  // own subject to buy back a 39px overlap.
  { id: "pilots",    chapter: "pilotos",  layout: "anchored", route: `/pilotos/${DEMO.pilot}`,
    target: "pilot-hero", dock: "right", bullets: 5, action: "gotoDemoPilot", mobile: true },
  // The preceding beat leaves the visitor on the pilot detail page. "empezar a
  // explorar" must release them onto the regional atlas instead, which is both
  // what finish.lede promises and what the design (§3, row 4.2) specifies - so
  // this beat navigates back and clears any country selection the tour made.
  { id: "finish",    chapter: "pilotos",  layout: "overlay",  route: "/atlas",
    bullets: 0, action: "resetRegion", mobile: true },
];

export const CHAPTERS: Chapter[] = [
  { id: "tesis",   steps: ["welcome", "pillars"] },
  { id: "atlas",   steps: ["map", "country"] },
  { id: "ia",      steps: ["chat", "sovereign"] },
  { id: "pilotos", steps: ["pilots", "finish"] },
];

/** The beats that actually run on this viewport. Mobile drops only `map`. */
export function stepsFor(isMobile: boolean): TourStep[] {
  return isMobile ? STEPS.filter((s) => s.mobile) : STEPS;
}

/**
 * The layout a beat ACTUALLY renders in, once the viewport has its say.
 *
 * Spec §7: anchored beats degrade to overlay cards on phones, "no spotlight
 * geometry, because the mobile atlas is a bottom sheet with different anchors".
 * `step.layout` alone is the desktop intention; every consumer has to ask for
 * the resolved value instead, and there must be exactly ONE resolver - the bug
 * this replaces was the orchestrator measuring an anchor (`step.layout ===
 * "anchored"`) that it then never spotlighted, because the card it picked was
 * the mobile overlay.
 */
export function effectiveLayout(
  step: Pick<TourStep, "layout">,
  isMobile: boolean,
): TourStep["layout"] {
  return isMobile ? "overlay" : step.layout;
}

function clampIndex(idx: number, len: number): number {
  if (!Number.isFinite(idx)) return 0;
  return Math.max(0, Math.min(Math.trunc(idx), len - 1));
}

export function chapterOfIndex(idx: number, isMobile: boolean): ChapterId {
  const list = stepsFor(isMobile);
  return list[clampIndex(idx, list.length)].chapter;
}

/** -1 is impossible: every chapter keeps at least one beat on both viewports. */
export function firstIndexOfChapter(id: ChapterId, isMobile: boolean): number {
  return stepsFor(isMobile).findIndex((s) => s.chapter === id);
}

/** All tour copy lives under one namespace so check-i18n can gate it as a unit. */
export function copyKey(id: TourStepId, part: string): string {
  return `components-tour.step.${id}.${part}`;
}

/**
 * Which keyboard hint is TRUE, given whether the chat composer is reachable.
 *
 * The default line advertises the arrow keys, and the tour's window handler
 * yields every key but Escape to a focused field (`isEditableTarget`). So
 * wherever focus can be inside the chat composer the advertised keys are the
 * wrong ones: the arrows move the caret, Space types a space and Enter sends a
 * chat message.
 *
 * The predicate itself is `composerReachable` in `actions.ts`, beside the Tab
 * trap it shares a clause with; this function only turns that answer into a copy
 * key. Keeping it here keeps every `components-tour.*` key in the module that
 * owns them, and keeping the predicate there is what stopped the hint from
 * drifting away from the cycle - it used to key on the entry verb alone, which
 * stayed silent when `sovereign` became anchored and put the composer one Tab
 * away.
 *
 * What the field line adds is Tab, the key that does work there and that no hint
 * mentioned: pressing it moves focus off the textarea in both cycles
 * `trapReachesChatPanel` can produce (on to the panel's next control when the
 * panel is in the cycle, straight back into the card when it is not), after
 * which the arrows step the beat again.
 */
export function kbdHintKey(composerReachable: boolean): string {
  return composerReachable
    ? "components-tour.kbd_hint_field"
    : "components-tour.kbd_hint";
}
