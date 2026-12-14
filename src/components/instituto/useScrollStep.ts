import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";

/** A media query as React state. False on the server. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query).matches : false),
    () => false,
  );
}

/** Is the document visible? Loops pause on a hidden tab. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(
    (cb) => {
      if (typeof document === "undefined") return () => {};
      document.addEventListener("visibilitychange", cb);
      return () => document.removeEventListener("visibilitychange", cb);
    },
    () => (typeof document === "undefined" ? false : document.visibilityState !== "hidden"),
    () => false,
  );
}

/** Whether the element is on screen right now (re-reported on every crossing). */
export function useInView<T extends Element>(ref: RefObject<T | null>, rootMargin = "0px"): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last) setInView(last.isIntersecting);
    }, { rootMargin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, rootMargin]);
  return inView;
}

/**
 * Scroll-driven steps: the step whose element crosses the middle band of the
 * viewport is active. Disabled (below md), the active step is whatever the
 * step buttons last chose.
 */
export function useScrollStep(count: number, enabled: boolean, reduced: boolean) {
  const [active, setActive] = useState(0);
  const els = useRef<Array<HTMLElement | null>>([]);

  const register = useCallback(
    (i: number) => (el: HTMLElement | null) => {
      els.current[i] = el;
    },
    [],
  );

  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const i = Number((e.target as HTMLElement).dataset.step);
          if (Number.isInteger(i)) setActive(i);
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const el of els.current.slice(0, count)) if (el) io.observe(el);
    return () => io.disconnect();
  }, [enabled, count]);

  const jump = useCallback(
    (i: number) => {
      const next = Math.max(0, Math.min(count - 1, i));
      setActive(next);
      const el = els.current[next];
      if (enabled && el) el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    },
    [count, enabled, reduced],
  );

  return { active, register, jump } as const;
}
