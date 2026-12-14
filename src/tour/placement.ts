// Where the anchored card goes. Pure, DOM-free, and the ONLY place that decides
// it — which is the whole point of the module existing.
//
// What it replaces: `pin` (a fixed screen corner) and `position` (a preferred
// side, searched against the anchor's rect). Both only ever moved the CARD, and
// the surfaces the tour points at are full-viewport ones — ChatPanel's `<aside>`
// is `fixed` and over-constrained on the inline axis at every desktop
// breakpoint (`sm:inset-4` from 640, `lg:inset-x-[6vw]` from 1024,
// `xl:inset-x-[10vw]` from 1280; `inset-x-0` below 640), and the atlas parameter
// block runs 30% of the width and tens of thousands of pixels tall. Two
// authorities placed two boxes and never spoke, so a corner-pinned 440px card
// sat on top of the very panel its copy was describing (measured: 23% of the
// panel at 1440, 50% at 768).
//
// The mechanism here is a RESERVED COLUMN. A beat declares the screen-edge
// column it wants (`dock`), and the column is guaranteed empty in one of two
// ways:
//
//   - the surface vacates it (`vacate`): the beat's anchor would otherwise fill
//     the viewport, so it is inset by exactly the column width. Both consumers
//     live in `src/styles/tour.css` — the chat panel's inline inset for
//     `panel`, and a `min-width` on the atlas map pane for `panes`;
//   - the anchor's own geometry already leaves it empty, either because the
//     anchor never reaches that edge (`map`), or because the card is pushed
//     clear of it vertically (`pilot-hero`, the one clause below that reads the
//     rect at all).

import type { TourStep } from "./types";

/** Card inset from the column's own edges, and from the viewport bottom. */
const M = 18;
/** Vertical gap between a bounded anchor and a card pushed below it. */
const GAP = 18;
/** Clears the `h-12` (48px) top nav; this is the old `TOP_OFFSET`, unchanged. */
const TOP_SAFE = 60;
/**
 * Both floors answer the same question at two widths: how short can the card be
 * and still show its header, its title, the first line of its lede and every
 * footer control, without the visitor scrolling for any of them? Measured by
 * squeezing the real card 1px at a time in Chromium, on the `pilots` beat, in
 * all three languages; each constant is the worst language's answer.
 *
 * `MIN_H` is that floor for the COLUMN card at the narrowest width `dockWidth`
 * produces (300px). There the `ChapterRail` wraps to two rows and the keyboard
 * hint to two lines, so header + footer alone were 245px in es/pt (229 in en),
 * and the whole card 326px (310 in en). Below this the card keeps its place
 * under the anchor and gives up the COLUMN instead, taking the full width of the
 * free band — see `placeCard`.
 *
 * +16 on the measured number, not a fresh measurement: the advance control is
 * now an accent block on every beat rather than on the last one alone (it was a
 * bare link the size of "atrás" beside it, which is why nobody could find
 * "seguir" on beat 2). `px-4 py-2` adds exactly 16px of vertical padding to the
 * tallest child of the footer's control row and nothing else moves, so the floor
 * rises by exactly that. Rounding UP is the safe direction here: it hands the
 * beat to the wide-band branch marginally earlier, never squeezes the card.
 */
const MIN_H = 342;
/**
 * The same floor for the WIDE card. Past ~340px of card width the rail and the
 * hint stop wrapping, header + footer come to 181px in all three languages, and
 * the whole card fitted in 242px — 84px less than the column card needed, which
 * is the entire reason the widening branch exists. Carries the same +16 as
 * `MIN_H`, and for the same one reason, so the 84px gap between them is
 * unchanged.
 *
 * Below THIS there is nothing left to trade and the beat degrades to a
 * full-screen overlay: the one case where the tour knowingly paints over its own
 * subject. With the `pilot-hero` rect as it measures in the running app that
 * boundary is a window shorter than 595px at 768 wide and shorter than 520px at
 * 1366 — below any window a desktop layout is served to, but not impossible, so
 * the branch exists rather than pretending it cannot happen. Both boundaries are
 * pinned in `placement.test.ts` against the same measured hero rects.
 */
const MIN_BAND = 258;

/**
 * Width of the reserved column, from the viewport width ALONE.
 *
 * Deliberately not derived from any measured surface. A dock width computed
 * from a rect oscillates on the first frame: measure -> dock -> the surface
 * shrinks -> a free band appears -> un-dock -> the surface re-expands. Being a
 * function of `vw` only is also what lets the card be in its final position on
 * frame 1, before `useAnchor` has measured anything.
 *
 * clamp(336, 34vw, 476) => 336 @768, 348 @1024, 435 @1280, 476 @1440, 476 @1600.
 * Card width is this minus 2*18: 300, 312, 399, 440, 440 at those widths.
 *
 * Both clamps bite at a computable viewport, and the card's two headline widths
 * are exactly those saturations: 336 (a 300px card) at every `vw <= 989`, and
 * 476 (a 440px card) at every `vw >= 1399`. Rounding is why the upper one is
 * 1399 rather than 1400 — `Math.round(1399 * 0.34)` is 476, `Math.round(1398 *
 * 0.34)` is 475.
 */
export function dockWidth(vw: number): number {
  return Math.min(476, Math.max(336, Math.round(vw * 0.34)));
}

export type Placement =
  | { mode: "column"; left: number; top: number; width: number; maxHeight: number }
  | { mode: "overlay" };

export interface Viewport {
  w: number;
  h: number;
}

/** Just the fields `placeCard` reads; DOMRect satisfies it structurally. */
export interface AnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Does the anchor reach into the reserved column? */
export function intersectsColumn(
  rect: AnchorRect,
  dock: "left" | "right",
  D: number,
  vw: number,
): boolean {
  return dock === "left" ? rect.left < D : rect.right > vw - D;
}

/**
 * The card's box for an anchored beat, or `{ mode: "overlay" }` when no box
 * clear of the anchor can hold a usable card — in which case the orchestrator
 * renders an OverlayCard and resolves the layout to "overlay" for the Tab trap
 * too.
 *
 * `rect` is read by exactly one clause: a bounded anchor that reaches into the
 * column is cleared VERTICALLY rather than by reflowing its page. That clause
 * owns both the `top` and — only when the band it leaves is shorter than
 * `MIN_H` — the horizontal pair. Outside it `left` and `width` come from the
 * viewport alone, so a beat whose anchor has not mounted yet still paints its
 * card in the final horizontal position; the beats that never enter it (`map`,
 * and every `vacate` beat) therefore never move sideways when their rect lands.
 *
 * Why the band gets the FULL WIDTH rather than the card getting an overlay: the
 * band starts at `rect.bottom + GAP`, so every pixel of it is already clear of
 * the anchor and widening the card cannot cover the subject by even a pixel.
 * What it buys is 84px of the card's own floor (`MIN_H` 326 -> `MIN_BAND` 242),
 * because at full width the rail and the keyboard hint stop wrapping. A 768x600
 * window has 259px below the pilot hero: too short for the column card,
 * comfortable for the wide one. Before this, that viewport fell through to an
 * OverlayCard whose `bg-black/82` sheet covered 69.8% of the hero the beat is
 * about — a worse outcome than the 26.3% this whole change exists to fix.
 */
export function placeCard(
  step: Pick<TourStep, "dock" | "vacate">,
  rect: AnchorRect | null,
  vp: Viewport,
): Placement {
  if (!step.dock) return { mode: "overlay" };
  const D = dockWidth(vp.w);
  let width = D - 2 * M;
  let left = step.dock === "left" ? M : vp.w - D + M;
  let top = TOP_SAFE;
  if (rect && !step.vacate && intersectsColumn(rect, step.dock, D, vp.w)) {
    top = rect.bottom + GAP;
    const band = vp.h - top - M;
    if (band < MIN_H) {
      if (band < MIN_BAND) return { mode: "overlay" };
      left = M;
      width = vp.w - 2 * M;
    }
  }
  return {
    mode: "column",
    left,
    top,
    width,
    maxHeight: Math.min(0.85 * vp.h, vp.h - top - M),
  };
}
