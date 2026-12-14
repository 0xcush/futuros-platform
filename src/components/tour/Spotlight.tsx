// The spotlight cutout, lifted verbatim from the v1 component
// (`AtlasOnboarding.tsx`, ~lines 431-450).
//
// The trick is the 9999px spread box-shadow: the div itself stays transparent
// and the shadow paints everything around it, so the anchored element shows
// through at full contrast without any clip-path or SVG mask.

/**
 * @param rect  the anchor's viewport rect. `null` means the anchor never
 *              mounted (or this beat has none), and we dim the whole screen
 *              instead of breaking — the beat loses its spotlight, not the tour.
 */
export function Spotlight({ rect }: { rect: DOMRect | null }) {
  if (!rect) {
    return (
      <div aria-hidden="true" className="absolute inset-0 bg-black/82 backdrop-blur-sm" />
    );
  }

  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        top: rect.top - 8,
        left: rect.left - 8,
        width: rect.width + 16,
        height: rect.height + 16,
        boxShadow: "0 0 0 9999px rgba(0,0,0,0.78)",
        border: "1.5px solid var(--accent)",
        borderRadius: 2,
        pointerEvents: "none",
        transition: "all 280ms ease",
      }}
    />
  );
}
