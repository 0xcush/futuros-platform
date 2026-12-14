import { useEffect, type RefObject } from "react";

/** Selector for elements that can receive keyboard focus inside a dialog. */
const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

/**
 * Hand-rolled focus trap (no deps).
 *
 * While `active` is true and `ref` points at the dialog panel:
 * - records the element focused before the dialog opened;
 * - moves initial focus to the first focusable element (or the panel itself);
 * - cycles Tab / Shift-Tab within the panel so focus never escapes;
 * - restores focus to the previously-focused element when the dialog closes.
 *
 * Does NOT handle ESC or backdrop dismissal — callers keep their own close
 * handlers (so drag-to-close, ESC, backdrop click stay intact).
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const panel = ref.current;
    if (!panel) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    // Move initial focus into the panel. Prefer the first focusable child;
    // fall back to the panel itself (which gets tabIndex=-1 below).
    const initial = focusableWithin(panel)[0] ?? panel;
    // rAF so the element is laid out / not mid-transition before we focus it.
    const raf = requestAnimationFrame(() => initial.focus());

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const focusable = focusableWithin(panel);
      if (focusable.length === 0) {
        // Nothing tabbable — keep focus pinned on the panel.
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeEl = document.activeElement;
      if (e.shiftKey) {
        if (activeEl === first || activeEl === panel || !panel.contains(activeEl)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (activeEl === last || activeEl === panel || !panel.contains(activeEl)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", onKeyDown, true);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKeyDown, true);
      // Restore focus to where it was before the dialog opened.
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus();
      }
    };
  }, [ref, active]);
}
