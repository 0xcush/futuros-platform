import { useEffect, useRef } from "react";
import { useReducedMotionSafe } from "@/components/colombia/shared/motion";
import { useMedia } from "./useScrollStep";

/**
 * The landing's cursor-masked grid (public/landing.html `.bg-grid`): hairline
 * squares revealed in an ellipse that follows the pointer. pointermove is
 * coalesced to one write per frame and only writes two CSS custom properties.
 * Off on touch screens and under reduced motion, where the mask simply rests
 * at its default centre.
 */
export function GridField({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotionSafe();
  const coarse = useMedia("(pointer: coarse)");
  const live = !reduced && !coarse;

  useEffect(() => {
    const el = ref.current;
    if (!live || !el) return;
    let frame = 0;
    let x = 0;
    let y = 0;
    let visible = true;
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver((e) => {
            visible = e[e.length - 1]?.isIntersecting ?? true;
          })
        : null;
    io?.observe(el);
    const paint = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      el.style.setProperty("--mx", `${(((x - r.left) / r.width) * 100).toFixed(1)}%`);
      el.style.setProperty("--my", `${(((y - r.top) / r.height) * 100).toFixed(1)}%`);
    };
    const onMove = (e: PointerEvent) => {
      if (!visible || e.pointerType === "touch") return;
      x = e.clientX;
      y = e.clientY;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (frame) cancelAnimationFrame(frame);
      io?.disconnect();
    };
  }, [live]);

  return <div ref={ref} aria-hidden className={`inst-grid-field ${className}`} />;
}
