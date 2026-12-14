import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * ScrollableX — horizontal-scroll container with edge-fade affordances.
 *
 * Wide data tables on a phone work fine as sticky-first-column horizontal
 * scrollers (the pattern NN/g endorses over card-linearization for comparison
 * data), but users miss that more columns exist off-screen. This wrapper shows
 * a soft gradient on whichever edge has hidden content, so "swipe for more" is
 * discoverable without adding chrome. The fades sit above the scroll area and
 * are pointer-events-none, so they never block touch.
 *
 * Momentum scroll + overscroll containment are included so a flick at the
 * horizontal extent doesn't chain to the page.
 */
export function ScrollableX({
  children,
  className = "",
  bleed = false,
}: {
  children: ReactNode;
  className?: string;
  /** Bleed to the viewport edges on mobile (matches the old -mx-4 table pattern). */
  bleed?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const max = scrollWidth - clientWidth;
    setEdges({
      left: scrollLeft > 1,
      right: scrollLeft < max - 1,
    });
  }, []);

  useLayoutEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [update]);

  return (
    <div className={`relative ${bleed ? "-mx-4 sm:mx-0" : ""}`}>
      <div
        ref={ref}
        className={`overflow-x-auto overscroll-x-contain ${bleed ? "px-4 sm:px-0" : ""} ${className}`}
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        {children}
      </div>
      {/* Edge fades — appear only when content is hidden in that direction. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 w-6 transition-opacity duration-200"
        style={{
          opacity: edges.left ? 1 : 0,
          background: "linear-gradient(to right, var(--bg), transparent)",
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 w-8 flex items-center justify-end pr-0.5 transition-opacity duration-200"
        style={{
          opacity: edges.right ? 1 : 0,
          background: "linear-gradient(to left, var(--bg), transparent)",
        }}
      >
        <span className="font-mono text-[var(--ink-3)] text-xs leading-none md:hidden">›</span>
      </div>
    </div>
  );
}
