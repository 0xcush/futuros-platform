/**
 * Slipbook-inspired staggered fade. Block index → CSS animation-delay.
 * 80ms staggered per spec. prefers-reduced-motion handled in CSS.
 */
export function staggerStyle(index: number): React.CSSProperties {
  return { animationDelay: `${index * 80}ms` };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
