// Accessibility helpers for the chat modal. The wrap decision for the Tab trap
// is kept as a pure function so it is unit-testable without a DOM: given how
// many focusable elements the dialog holds and where focus currently sits,
// decide which element (by index) must receive focus, or null to let the
// browser's native Tab order proceed inside the dialog.

/** Selector for the elements a Tab press can land on inside the dialog. */
export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Index of the element to focus to keep Tab inside the dialog, or null when the
 * native order already stays inside. `activeIndex` is -1 when focus is outside
 * the dialog (or on a non-focusable node) — in that case, re-enter at the edge
 * matching the direction so the trap recovers instead of letting focus escape
 * into the occluded app behind the backdrop.
 */
export function nextTrapIndex(count: number, activeIndex: number, shiftKey: boolean): number | null {
  if (count === 0) return null;
  if (activeIndex < 0) return shiftKey ? count - 1 : 0;
  if (shiftKey) return activeIndex === 0 ? count - 1 : null;
  return activeIndex === count - 1 ? 0 : null;
}
