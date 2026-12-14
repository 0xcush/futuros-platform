// Fit fixes for the atlas tour cards, applied from the atlas side.
//
// The tour cards (`src/components/tour/{OverlayCard,AnchoredCard}.tsx`) are
// presentational components in the tour. They never read layout state, so
// the three faults the 2026-11-01 design review found on them (finding 10) are
// fixed here, on the wrapper AtlasOnboarding puts around them, keyed on the
// cards' own `data-tour-card` hook and a pair of `data-atlas-*` attributes that
// only this file writes:
//
//   1. SEGUIR clipped on desktop. The two-up overlay card is a grid whose single
//      row sized to its content, so the copy column could not shrink, its scroll
//      region never engaged, and the article's `overflow-hidden` cut the nav row
//      in half (1280×800: button bottom 704px against a card bottom of 687px).
//      `grid-rows-[minmax(0,1fr)]` caps the row at the card, the copy column
//      takes the scroll, and the nav row stays inside the card.
//   2. Copy cut mid-line with no cue. Every phone beat but the last overflows
//      its scroll region (390×844: 612-787px of copy in 488px), and the region
//      ended on a half-visible line with nothing saying there was more. While a
//      region has more below, it gets `data-atlas-more` and a sticky fade with
//      an accent arrow at its bottom edge; scrolled to the end, both go.
//   3. A keyboard hint on a touch screen. "← → para navegar · ESC para saltar"
//      advertises keys a phone does not have, and on a 390px footer it wrapped
//      beside the chapter rail and took two lines from the copy. The hint gets
//      `data-atlas-kbd-hint` and is hidden under `(hover: none) and (pointer:
//      coarse)`. A bluetooth keyboard on a tablet still works; the arrows and
//      ESC are bound either way, only the advert goes.

import { useLayoutEffect, type RefObject } from "react";

/** Primary input is a finger: no hover, coarse pointer. */
export const TOUCH_QUERY = "(hover: none) and (pointer: coarse)";

/** Attribute on the card's scroll region while copy remains below the fold. */
export const MORE_ATTR = "data-atlas-more";
/** Attribute on the card's keyboard-hint line. */
export const KBD_HINT_ATTR = "data-atlas-kbd-hint";

/**
 * Classes for the wrapper around the tour card. Every selector is scoped to
 * `[data-tour-card]` or to an attribute `useTourCardFit` sets, so nothing else
 * under the wrapper is touched.
 */
export const TOUR_FIT_CLASSES = [
  // 1. Cap the two-up card's grid row at the card height (desktop only: the
  //    phone card is a flex column and `grid-template-rows` is inert on it).
  "md:[&_[data-tour-card]_article]:grid-rows-[minmax(0,1fr)]",
  // 2. Overflow cue: a sticky band pinned to the region's bottom edge. The
  //    negative margin equal to its height means it adds no scroll length; it
  //    lies over the last 2.25rem of visible copy, fading it into the card
  //    (`--bg`, both themes), with the arrow in the accent at the right edge.
  "[&_[data-atlas-more]]:after:content-['↓']",
  "[&_[data-atlas-more]]:after:sticky",
  // Sticky insets count from inside the scroll container's padding, so on
  // the anchored card (`py-5` region) a `bottom: 0` band floated a padding's
  // height above the edge with two unfaded lines below it. The hook publishes
  // the region's own bottom padding and the band sinks by exactly that much.
  "[&_[data-atlas-more]]:after:bottom-[calc(var(--atlas-more-pb,0px)*-1)]",
  "[&_[data-atlas-more]]:after:flex",
  "[&_[data-atlas-more]]:after:shrink-0",
  "[&_[data-atlas-more]]:after:items-end",
  "[&_[data-atlas-more]]:after:justify-end",
  "[&_[data-atlas-more]]:after:h-9",
  "[&_[data-atlas-more]]:after:-mt-9",
  "[&_[data-atlas-more]]:after:pointer-events-none",
  "[&_[data-atlas-more]]:after:font-mono",
  "[&_[data-atlas-more]]:after:text-[13px]",
  "[&_[data-atlas-more]]:after:leading-none",
  "[&_[data-atlas-more]]:after:text-[var(--accent)]",
  "[&_[data-atlas-more]]:after:[background:linear-gradient(to_bottom,transparent,var(--bg)_75%)]",
  // 3. No keyboard hint when the primary pointer is a finger.
  "[@media(hover:none)_and_(pointer:coarse)]:[&_[data-atlas-kbd-hint]]:hidden",
].join(" ");

interface ScrollBox {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

/**
 * True while a scroll box has copy below its visible area. The 2px slack
 * absorbs sub-pixel layout so a region scrolled to the end does not keep its
 * cue on a rounding error.
 */
export function hasMoreBelow({ scrollTop, clientHeight, scrollHeight }: ScrollBox): boolean {
  return scrollTop + clientHeight < scrollHeight - 2;
}

/**
 * The card's copy scroll region: the first descendant that scrolls on the
 * block axis. Found by computed style rather than by a class name so a restyle
 * of the card cannot silently orphan the cue.
 */
export function findScrollRegion(card: HTMLElement): HTMLElement | null {
  for (const el of card.querySelectorAll<HTMLElement>("*")) {
    const oy = getComputedStyle(el).overflowY;
    if (oy === "auto" || oy === "scroll") return el;
  }
  return null;
}

/** The kicker line whose text is the keyboard hint, if the card renders one. */
export function findHint(card: HTMLElement, hintText: string): HTMLElement | null {
  const want = hintText.trim();
  if (!want) return null;
  for (const el of card.querySelectorAll<HTMLElement>(".kicker")) {
    if (el.textContent?.trim() === want) return el;
  }
  return null;
}

/**
 * Keeps `MORE_ATTR` on the card's scroll region in step with its scroll
 * position and content size, and tags the keyboard hint with `KBD_HINT_ATTR`.
 * Re-runs per beat (`beatKey`): the overlay card remounts its article per beat,
 * so the region is a new node each time.
 */
export function useTourCardFit(
  cardRef: RefObject<HTMLElement | null>,
  beatKey: string,
  hintText: string,
): void {
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;

    const hint = findHint(card, hintText);
    hint?.setAttribute(KBD_HINT_ATTR, "");

    const region = findScrollRegion(card);
    if (!region) return;
    region.style.setProperty("--atlas-more-pb", getComputedStyle(region).paddingBottom);
    const sync = () => {
      if (hasMoreBelow(region)) region.setAttribute(MORE_ATTR, "");
      else region.removeAttribute(MORE_ATTR);
    };
    sync();
    region.addEventListener("scroll", sync, { passive: true });
    // The region's own box changes on resize; its content height changes when
    // web fonts land or the chat beat's slot copy updates. Watch both.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
    if (ro) {
      ro.observe(region);
      for (const child of region.children) ro.observe(child);
    }
    return () => {
      region.removeEventListener("scroll", sync);
      ro?.disconnect();
      region.removeAttribute(MORE_ATTR);
      region.style.removeProperty("--atlas-more-pb");
    };
  }, [cardRef, beatKey, hintText]);
}
