// Anchor measurement for the tour's spotlight, lifted verbatim from the v1
// component (`AtlasOnboarding.tsx`, the useLayoutEffect that used to live at
// ~lines 121-181). The behaviour is unchanged on purpose: every branch here was
// added to fix a real bug, and the comments record which one.
//
// Not covered by `bun test`: there is no DOM test environment in this repo, so
// this hook is deliberately the only place in `src/tour/` that touches
// `document` / `window`. Everything worth asserting on lives in the pure
// modules next to it.

import { useLayoutEffect, useState } from "react";

/**
 * Measures the element carrying `[data-tour="<target>"]` and keeps the rect
 * fresh while `active`.
 *
 * @param active  whether the tour is showing an anchored beat right now
 * @param target  the `data-tour` value to look for; `undefined` for overlay beats
 * @param deps    extra values that should force a re-measure (step index, route)
 * @returns the anchor's viewport rect, or `null` when there is nothing to
 *          spotlight — callers must degrade to a full dim rather than break.
 */
export function useAnchor(
  active: boolean,
  target: string | undefined,
  deps: unknown[] = [],
): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);

  // Measure the anchor for anchored steps. Route navigation re-mounts the page
  // and lazy route chunks + async data queries can land well after first
  // paint, so the anchor may not exist yet. Try immediately, then watch the
  // DOM until it appears (more reliable than a fixed retry schedule that can
  // expire before a slow query resolves — e.g. the pilotos grid).
  useLayoutEffect(() => {
    if (!active || !target) {
      setRect(null);
      return;
    }
    let cancelled = false;
    let ro: ResizeObserver | null = null;
    let mo: MutationObserver | null = null;
    let watchdog: number | undefined;
    let update: (() => void) | null = null;
    let settled: ((e: Event) => void) | null = null;
    let anchorEl: HTMLElement | null = null;

    const attach = () => {
      if (ro) return true; // already attached
      const el = document.querySelector(
        `[data-tour="${target}"]`,
      ) as HTMLElement | null;
      if (!el) return false;
      anchorEl = el;
      // Bring the anchor into view so its spotlight is actually visible even
      // when it sits below the fold (the body scroll is locked during the
      // tour). "nearest" is a no-op when the anchor is already on screen.
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      update = () => {
        if (!cancelled) setRect(el.getBoundingClientRect());
      };
      update();
      ro = new ResizeObserver(update);
      ro.observe(el);
      window.addEventListener("resize", update);
      window.addEventListener("scroll", update, true);
      // An anchor that ANIMATES IN is measured, at mount, part-way through its
      // own entry animation - and nothing corrects it afterwards, because a
      // transform changes neither the border-box size the ResizeObserver
      // watches nor the scroll position. `[data-tour="chat-panel"]` is exactly
      // that case: ChatPanel carries `.chat-slide`, which is
      // `translateX(24px) -> 0` above 640px, so the cutout sat 24px right of
      // the panel for the whole beat (measured: spotlight at 500..1320 over a
      // panel at 476..1296, i.e. ~2% of the panel dimmed on the beat that is
      // about reading it). Re-measuring when the animation or a transition
      // finishes closes that without polling.
      //
      // Both events BUBBLE, so the target check is load-bearing: without it the
      // chat panel's streaming content would re-measure the anchor on every
      // descendant fade, and each re-measure is a setState on a fresh DOMRect,
      // i.e. a re-render of the whole tour subtree.
      settled = (e: Event) => {
        if (e.target === el) update?.();
      };
      el.addEventListener("animationend", settled);
      el.addEventListener("transitionend", settled);
      return true;
    };

    if (!attach()) {
      setRect(null);
      // Anchor not mounted yet — watch for it (covers route change → page
      // mount → lazy chunk → async data). Capped so we never observe forever.
      mo = new MutationObserver(() => {
        if (cancelled) return;
        if (attach()) {
          mo?.disconnect();
          mo = null;
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
      watchdog = window.setTimeout(() => {
        mo?.disconnect();
        mo = null;
      }, 8000);
    }

    return () => {
      cancelled = true;
      mo?.disconnect();
      if (watchdog) window.clearTimeout(watchdog);
      ro?.disconnect();
      if (update) {
        window.removeEventListener("resize", update);
        window.removeEventListener("scroll", update, true);
      }
      if (settled) {
        anchorEl?.removeEventListener("animationend", settled);
        anchorEl?.removeEventListener("transitionend", settled);
      }
    };
    // `deps` is spread so the caller decides what forces a re-measure (beat
    // index, pathname). The lint rule cannot see through a spread.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, target, ...deps]);

  return rect;
}
