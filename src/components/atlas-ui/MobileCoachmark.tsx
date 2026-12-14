import { useEffect, useState } from "react";
import { usePreference } from "@/auth/usePreference";
import type { TourPreference } from "@/auth/workspace-types";
import { useT } from "@/i18n/I18nProvider";

/**
 * MobileCoachmark — one-shot first-visit orientation overlay for /atlas on
 * mobile (MOBILE_AUDIT #9).
 *
 * A translucent scrim with three terse labels pointing at the affordances a
 * cold mobile visitor won't otherwise discover: the sheet drag handle, the
 * country list inside the sheet, and the bottom navigation. Dismissed on any
 * tap and persisted on the account (user_preference `tour`) so it shows exactly once.
 *
 * Rendered from AtlasOnboarding (already mounted globally in __tree.tsx) so the
 * mount contract there is untouched. It self-gates on: mobile viewport +
 * /atlas route + not-yet-seen.
 */

export const COACH_VERSION = "1";

export function MobileCoachmark() {
  const t = useT();
  // user_preference(key=tour).coach_seen_version on the account; `isLoaded`
  // keeps the overlay from flashing for someone who already dismissed it.
  const [tour, setTour, { isLoaded }] = usePreference<TourPreference>("tour", {});
  const seen = tour.coach_seen_version === COACH_VERSION;
  const [show, setShow] = useState(false);
  // Measured when the overlay opens (the sheet has settled by then), not on
  // every render: reading layout during render is not something React promises
  // to keep in step with what is painted.
  const [sheetTop, setSheetTop] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !isLoaded || seen) return;
    // Mobile only — match the same breakpoint the atlas uses (< md = 768).
    if (window.innerWidth > 767) return;
    // Let the sheet settle into its first snap before pointing at it.
    const id = window.setTimeout(() => {
      if (window.innerWidth <= 767) {
        setSheetTop(sheetTopPx());
        setShow(true);
      }
    }, 600);
    return () => window.clearTimeout(id);
  }, [isLoaded, seen]);

  if (!show) return null;

  const dismiss = () => {
    setTour({ ...tour, coach_seen_version: COACH_VERSION });
    setShow(false);
  };

  // Every label sits in the map band ABOVE the sheet, measured off the sheet's
  // real top edge. They used to be pinned at guessed svh offsets: "drag" landed
  // on the sheet's "Vista regional" kicker, "tap a country" on the stat strip's
  // labels, and the dismiss line printed straight through the map's
  // "Geografía · activa" kicker. Above the sheet there is only map (the region
  // view has no geography chip on phones), and the country line points at that
  // map, which is a country picker too.
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("atlas_ui.coach.aria")}
      onPointerDown={dismiss}
      onClick={dismiss}
      // z-[56], one above the chat FAB (ChatLauncher, z-[55], later in the
      // DOM): at an equal z the FAB painted over the scrim and over the tab-bar
      // label. A scrim is modal; everything behind it dims, the FAB included.
      className="md:hidden fixed inset-0 z-[56] bg-black/55 backdrop-blur-[1px]"
    >
      {/* Dismiss hint, pinned top-center under the TopNav. A label box like the
          others, so it never prints bare over whatever is beneath the scrim. */}
      <div
        className="absolute left-1/2 -translate-x-1/2 kicker text-[var(--ink-2)] bg-[var(--bg-3)] border border-[var(--hairline)] rounded-[2px] px-2 py-1 whitespace-nowrap"
        style={{ top: "calc(3rem + env(safe-area-inset-top, 0px) + 0.75rem)" }}
      >
        {t("atlas_ui.coach.dismiss")}
      </div>

      {/* Country picker — over the map, in the middle of the band. */}
      <CoachLabel
        text={t("atlas_ui.coach.list")}
        style={
          sheetTop != null
            ? { top: `calc((3rem + env(safe-area-inset-top, 0px) + ${sheetTop}px) / 2 - 1rem)`, left: "50%", transform: "translateX(-50%)" }
            : { top: "22svh", left: "50%", transform: "translateX(-50%)" }
        }
      />

      {/* Drag handle — rests just above the sheet's top edge, pointing down
          at the handle. */}
      <CoachLabel
        glyph="▾"
        glyphBelow
        text={t("atlas_ui.coach.handle")}
        style={
          sheetTop != null
            ? { bottom: `calc(100% - ${sheetTop}px + 0.25rem)`, left: "50%", transform: "translateX(-50%)" }
            : { top: "calc(42svh - 4.5rem)", left: "50%", transform: "translateX(-50%)" }
        }
      />

      {/* Bottom nav — a full-width strip docked on the tab bar. Whatever list
          row is behind it is covered edge to edge by a straight hairline, not
          half-hidden behind a floating box with its kicker peeking out. */}
      <div
        className="absolute inset-x-0 flex items-center justify-center gap-2 bg-[var(--bg-3)] border-t border-[var(--hairline)] px-4 py-2"
        style={{ bottom: "calc(3rem + env(safe-area-inset-bottom, 0px))" }}
      >
        <span className="text-[12px] text-[var(--ink)]">{t("atlas_ui.coach.nav")}</span>
        <span aria-hidden="true" className="font-mono text-[var(--accent)] text-base leading-none">▾</span>
      </div>
    </div>
  );
}

/** Top edge of the atlas bottom sheet in viewport px, or null if it is absent. */
function sheetTopPx(): number | null {
  if (typeof document === "undefined") return null;
  const el = document.querySelector("[data-atlas-sheet]");
  if (!el) return null;
  const top = el.getBoundingClientRect().top;
  return Number.isFinite(top) && top > 0 ? Math.round(top) : null;
}

function CoachLabel({
  glyph,
  text,
  style,
  glyphBelow = false,
}: {
  glyph?: string;
  text: string;
  style: React.CSSProperties;
  glyphBelow?: boolean;
}) {
  return (
    <div className="absolute flex flex-col items-center gap-1 px-2" style={style}>
      {glyph && !glyphBelow && <span className="font-mono text-[var(--accent)] text-base leading-none">{glyph}</span>}
      <span className="bg-[var(--bg-3)] border border-[var(--hairline)] rounded-[2px] px-2.5 py-1.5 text-[12px] text-[var(--ink)] text-center max-w-[16rem]">
        {text}
      </span>
      {glyph && glyphBelow && <span className="font-mono text-[var(--accent)] text-base leading-none">{glyph}</span>}
    </div>
  );
}
