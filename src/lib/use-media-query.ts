import { useSyncExternalStore } from "react";

/**
 * SSR-safe media query hook backed by `useSyncExternalStore` for React 19
 * concurrent correctness. Returns `false` when `window` is undefined.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      if (typeof window === "undefined") return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener("change", notify);
      return () => mql.removeEventListener("change", notify);
    },
    () => {
      if (typeof window === "undefined") return false;
      return window.matchMedia(query).matches;
    },
    () => false,
  );
}

/** Convenience: true when viewport ≤ 767px (Tailwind `md` breakpoint - 1). */
export function useIsMobile(): boolean {
  return useMediaQuery("(max-width: 767px)");
}
