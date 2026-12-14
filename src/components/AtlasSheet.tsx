import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  motion,
  useDragControls,
  useMotionValue,
  useMotionValueEvent,
  type PanInfo,
} from "framer-motion";
import { useAtlasStore, type SheetSnap } from "@/store/atlasStore";
import { haptic } from "@/lib/haptics";
import { useT } from "@/i18n/I18nProvider";

/**
 * AtlasSheet — multi-snap bottom sheet for /atlas on mobile.
 *
 * Snap points (svh):
 *   peek = 18  · just the kicker + title bar above the tab nav
 *   half = 58  · comfortable reading without losing the map
 *   full = 92  · content takes over (map still behind, tappable on close)
 *
 * Implementation:
 *   The sheet is rendered at its maximum height (fullVh) and slid DOWN via a
 *   `y` motion value. y=0 is the 'full' snap; larger y values reveal less of
 *   the sheet. This avoids re-laying out content on snap change and keeps
 *   live drag cheap (one transform, no layout thrash).
 *
 *   Drag math:
 *     yFor(snap) = fullPx - heightPx(snap)
 *     constraints: top = yFor('full'), bottom = yFor('peek')
 *     dragEnd:    pick nearest snap, biased by velocity (>400 jumps a snap).
 *
 *   Drag region:
 *     The drag listener is on the handle/header strip only — the body scrolls
 *     natively at 'half' and 'full'. We use `useDragControls` with
 *     `dragListener={false}` so a touch on the body never starts the drag.
 *
 *   Resting position above the MobileNav (h-12 = 3rem):
 *     bottom = calc(3rem + env(safe-area-inset-bottom, 0px))
 */

const TRANSITION = {
  type: "tween" as const,
  duration: 0.24,
  ease: [0.4, 0, 0.2, 1] as [number, number, number, number],
};

// Exported so the page can frame the map into the band ABOVE the sheet (see
// `frameInsets` on MapPane) from the same numbers the sheet snaps to.
export const SNAP_VH: Record<SheetSnap, number> = {
  peek: 18,
  half: 58,
  full: 92,
};
const SNAP_ORDER: SheetSnap[] = ["peek", "half", "full"];

// Velocity threshold (px/s on the y-axis) above which a flick jumps the
// neighboring snap rather than honoring nearest-distance.
const VELOCITY_JUMP = 400;

interface AtlasSheetProps {
  /** Optional kicker label rendered above the title at the sheet head. */
  kicker?: string;
  /** Title shown next to the drag-handle area. Visible at every snap. */
  title?: string;
  /** Optional right-aligned slot in the header (close button etc). */
  headerRight?: React.ReactNode;
  /** Sheet body. */
  children: React.ReactNode;
  /** ARIA label for the dialog. Defaults to title. */
  ariaLabel?: string;
}

export function AtlasSheet({
  kicker,
  title,
  headerRight,
  children,
  ariaLabel,
}: AtlasSheetProps) {
  const t = useT();
  const snap = useAtlasStore((s) => s.sheetSnap);
  const setSnap = useAtlasStore((s) => s.setSheetSnap);

  // Compute pixel heights from the live viewport. Refresh on resize so
  // rotation and on-screen-keyboard changes don't desync the snap math.
  const [vhPx, setVhPx] = useState<number>(() =>
    typeof window === "undefined" ? 800 : window.innerHeight,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setVhPx(window.innerHeight);
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  const heights = useMemo(
    () => ({
      peek: (SNAP_VH.peek / 100) * vhPx,
      half: (SNAP_VH.half / 100) * vhPx,
      full: (SNAP_VH.full / 100) * vhPx,
    }),
    [vhPx],
  );

  // y for each snap: how far the sheet is pushed DOWN from its full extent.
  const yFor = useCallback(
    (s: SheetSnap) => heights.full - heights[s],
    [heights],
  );

  // The motion value is created once; subsequent snap changes are driven by
  // the `animate` prop on the motion.div which tweens this same value.
  const y = useMotionValue(yFor(snap));

  // Haptic tick when crossing into a different snap during drag (debounced
  // to once per snap region — useMotionValueEvent fires on every change).
  const lastZoneRef = useRef<SheetSnap>(snap);
  useMotionValueEvent(y, "change", (latest) => {
    const zone = nearestSnap(latest, yFor);
    if (zone !== lastZoneRef.current) {
      lastZoneRef.current = zone;
      try {
        haptic.tick();
      } catch {}
    }
  });

  const dragControls = useDragControls();

  const onDragEnd = useCallback(
    (_e: unknown, info: PanInfo) => {
      const current = y.get();
      const v = info.velocity.y;
      const next = pickSnap(current, v, yFor);
      if (next !== snap) {
        setSnap(next);
      } else {
        // Same snap — re-pin the motion value to the snap's resting y.
        y.set(yFor(next));
      }
    },
    [snap, setSnap, y, yFor],
  );

  // Tap the handle strip (no drag occurred) to toggle peek <-> half.
  const onHandleTap = useCallback(() => {
    if (snap === "peek") setSnap("half");
    else if (snap === "half") setSnap("peek");
    else setSnap("half");
  }, [snap, setSnap]);

  const bodyScrollable = snap !== "peek";

  return (
    <motion.div
      // The coachmark measures this node to place its labels against the
      // sheet's real top edge rather than a guessed svh offset.
      data-atlas-sheet=""
      role="dialog"
      aria-modal="false"
      aria-label={ariaLabel ?? title ?? "Atlas content"}
      drag="y"
      dragControls={dragControls}
      dragListener={false}
      dragConstraints={{ top: yFor("full"), bottom: yFor("peek") }}
      dragElastic={0.04}
      dragMomentum={false}
      onDragEnd={onDragEnd}
      style={{
        y,
        height: heights.full,
        // Sit ABOVE the MobileNav (h-12 = 3rem) plus the home-indicator safe
        // area. The sheet's resting bottom edge meets the top of the nav.
        bottom: "calc(3rem + env(safe-area-inset-bottom, 0px))",
      }}
      animate={{ y: yFor(snap) }}
      transition={TRANSITION}
      className="fixed inset-x-0 z-30 flex flex-col bg-[var(--paper)] border-t border-[var(--hairline)] rounded-[2px]"
    >
      {/* Handle + header strip. Drag listener is bound here only — touches
          on the body never start the sheet drag. Tap (no drag) toggles
          peek <-> half. */}
      <div
        onPointerDown={(e) => dragControls.start(e)}
        onClick={onHandleTap}
        role="button"
        tabIndex={0}
        aria-label={
          snap === "peek"
            ? t("a11y.sheet.expand")
            : snap === "half"
              ? t("a11y.sheet.collapse")
              : t("a11y.sheet.toggle")
        }
        className="pt-2 cursor-grab active:cursor-grabbing select-none touch-none"
      >
        <div className="sheet-handle" aria-hidden />
        {(kicker || title || headerRight) && (
          <div className="px-5 pb-3 pt-1 flex items-center justify-between gap-3 border-b border-[var(--hairline)]">
            <div className="min-w-0">
              {kicker && <div className="kicker truncate">{kicker}</div>}
              {title && (
                <div className="text-sm text-[var(--ink)] tracking-tight truncate mt-0.5">
                  {title}
                </div>
              )}
            </div>
            {headerRight && (
              <div className="shrink-0 flex items-center gap-2">{headerRight}</div>
            )}
          </div>
        )}
      </div>

      {/* Body — scrollable at half/full, locked at peek (so a pull from
          inside doesn't fight the sheet drag at the smallest snap). */}
      <div
        className={`flex-1 min-h-0 ${
          bodyScrollable
            ? "overflow-y-auto overscroll-contain"
            : "overflow-hidden"
        }`}
        style={{
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)",
          WebkitOverflowScrolling: "touch",
        }}
      >
        {children}
      </div>
    </motion.div>
  );
}

/**
 * Pick the snap to settle on after a drag ends.
 *
 *  - If |velocity| > VELOCITY_JUMP, jump one snap in the velocity direction
 *    from the snap currently nearest the cursor.
 *  - Otherwise return the nearest snap by absolute distance.
 *
 *  Sign convention: positive y means the sheet is pushed DOWN (toward
 *  'peek'), so positive velocity should collapse and negative velocity
 *  should expand.
 */
function pickSnap(
  currentY: number,
  velocityY: number,
  yFor: (s: SheetSnap) => number,
): SheetSnap {
  const nearest = nearestSnap(currentY, yFor);
  if (Math.abs(velocityY) <= VELOCITY_JUMP) return nearest;
  const idx = SNAP_ORDER.indexOf(nearest);
  // velocityY > 0 → moving down → smaller snap (toward 'peek', idx 0)
  // velocityY < 0 → moving up   → larger  snap (toward 'full', idx 2)
  const dir = velocityY > 0 ? -1 : 1;
  const nextIdx = Math.max(0, Math.min(SNAP_ORDER.length - 1, idx + dir));
  return SNAP_ORDER[nextIdx]!;
}

function nearestSnap(
  currentY: number,
  yFor: (s: SheetSnap) => number,
): SheetSnap {
  let best: SheetSnap = "half";
  let bestD = Infinity;
  for (const s of SNAP_ORDER) {
    const d = Math.abs(currentY - yFor(s));
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

export default AtlasSheet;
