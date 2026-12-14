import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import { haptic } from "@/lib/haptics";
import { useT } from "@/i18n/I18nProvider";
import { useFocusTrap } from "./useFocusTrap";

type Side = "bottom" | "right" | "left";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Optional sticky kicker label at top. */
  title?: string;
  children: React.ReactNode;
  /** Default 'bottom'. */
  side?: Side;
  /** Default 85. Only applied when side='bottom'. */
  maxHeightVh?: number;
};

const SHEET_TRANSITION = {
  type: "tween" as const,
  duration: 0.24,
  ease: [0.4, 0, 0.2, 1] as [number, number, number, number],
};

/**
 * MobileSheet — bottom (or side) drawer with drag-to-dismiss.
 *
 * Renders a portal into <body>; backdrop click, ESC, or drag-fling all close.
 * Body scroll is locked while open. Reduced-motion is honored automatically by
 * Framer Motion.
 */
export function MobileSheet({
  open,
  onClose,
  title,
  children,
  side = "bottom",
  maxHeightVh = 85,
}: Props) {
  const t = useT();
  const panelRef = useRef<HTMLDivElement | null>(null);

  // ESC closes
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Trap Tab inside the panel + restore focus on close. Hand-rolled, no deps.
  useFocusTrap(panelRef, open);

  // Lock body scroll + fire haptic on open / close transitions only.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      haptic.tick();
    } else if (!open && wasOpen.current) {
      haptic.tick();
    }
    wasOpen.current = open;
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (typeof document === "undefined") return null;

  const isBottom = side === "bottom";

  // Per-side animation + drag config
  const motionConfig = isBottom
    ? {
        initial: { y: "100%" },
        animate: { y: 0 },
        exit: { y: "100%" },
        drag: "y" as const,
        dragConstraints: { top: 0, bottom: 0 },
      }
    : side === "right"
      ? {
          initial: { x: "100%" },
          animate: { x: 0 },
          exit: { x: "100%" },
          drag: "x" as const,
          dragConstraints: { left: 0, right: 0 },
        }
      : {
          initial: { x: "-100%" },
          animate: { x: 0 },
          exit: { x: "-100%" },
          drag: "x" as const,
          dragConstraints: { left: 0, right: 0 },
        };

  const onDragEnd = (_e: unknown, info: PanInfo) => {
    const distance = isBottom
      ? info.offset.y
      : side === "right"
        ? info.offset.x
        : -info.offset.x;
    const velocity = isBottom
      ? info.velocity.y
      : side === "right"
        ? info.velocity.x
        : -info.velocity.x;
    if (velocity > 400 || distance > 120) onClose();
  };

  // Sheet positioning + sizing per side
  const sheetClassName = isBottom
    ? "fixed inset-x-0 bottom-0 flex flex-col bg-[var(--paper)] border-t border-[var(--hairline)] rounded-[2px] z-[81]"
    : side === "right"
      ? "fixed top-0 bottom-0 right-0 w-full sm:max-w-[640px] flex flex-col bg-[var(--paper)] border-l border-[var(--hairline)] rounded-[2px] z-[81]"
      : "fixed top-0 bottom-0 left-0 w-full sm:max-w-[640px] flex flex-col bg-[var(--paper)] border-r border-[var(--hairline)] rounded-[2px] z-[81]";

  const sheetStyle = isBottom ? { maxHeight: `${maxHeightVh}vh` } : undefined;

  const sheet = (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={SHEET_TRANSITION}
            onClick={onClose}
            className="fixed inset-0 bg-[var(--bg)]/80 backdrop-blur-sm z-[80]"
            aria-hidden
          />
          <motion.div
            key="sheet"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={title ?? "Panel"}
            tabIndex={-1}
            {...motionConfig}
            transition={SHEET_TRANSITION}
            dragElastic={0.2}
            dragMomentum={false}
            onDragEnd={onDragEnd}
            className={`${sheetClassName} outline-none`}
            style={sheetStyle}
          >
            {isBottom && <div className="sheet-handle" aria-hidden />}
            {title && (
              <div className="kicker px-5 py-3 border-b border-[var(--hairline)] flex items-center justify-between">
                <span>{title}</span>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t("a11y.close")}
                  className="tap-target text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors"
                >
                  <span aria-hidden>{isBottom ? "×" : "←"}</span>
                </button>
              </div>
            )}
            <div
              className="overflow-y-auto overscroll-contain px-5 py-4 flex-1"
              style={{ WebkitOverflowScrolling: "touch" }}
            >
              {children}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );

  return createPortal(sheet, document.body);
}

export default MobileSheet;
