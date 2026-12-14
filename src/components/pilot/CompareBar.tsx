import { Link } from "@tanstack/react-router";
import { usePilotCompareStore, PILOT_COMPARE_MAX } from "@/store/pilotCompareStore";
import { useT } from "@/i18n/I18nProvider";
import { useIsMobile } from "@/lib/use-media-query";

/**
 * Sticky tray at the bottom of /pilotos showing the user's compare selection
 * with a CTA to open /pilotos/compare. Hides when no pilots are selected.
 *
 * On mobile, the bar sits above the bottom tab bar (h-12 + safe-area inset)
 * so it never collides with the global mobile nav.
 */
export function CompareBar() {
  const t = useT();
  const slugs = usePilotCompareStore((s) => s.slugs);
  const clear = usePilotCompareStore((s) => s.clear);
  const isMobile = useIsMobile();

  if (slugs.length === 0) return null;

  // Mobile: sit above the bottom tab bar (h-12) with safe-area inset.
  // Desktop: classic fixed-bottom tray.
  const mobileStyle = isMobile
    ? { bottom: "calc(3rem + env(safe-area-inset-bottom, 0px))" }
    : undefined;

  return (
    <div
      style={mobileStyle}
      className="fixed left-0 right-0 z-30 border-t border-[var(--hairline)] bg-[var(--paper-2)]/95 backdrop-blur px-4 md:px-6 py-3 flex items-center justify-between gap-3 md:bottom-0"
    >
      <div className="flex items-center gap-2 md:gap-3 flex-wrap min-w-0">
        <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)]">
          {t("pilots.compare.bar", { n: slugs.length })} ({slugs.length}/{PILOT_COMPARE_MAX})
        </span>
        <div className="hidden sm:flex items-center gap-1 flex-wrap">
          {slugs.map((s) => (
            <code
              key={s}
              className="text-[10px] font-mono text-[var(--ink-2)] bg-[var(--paper)] border border-[var(--hairline)] px-1.5 py-0.5 rounded-[2px]"
            >
              {s}
            </code>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={clear}
          className="tap-bounce tap-target text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--accent-2)] px-2"
        >
          {t("pilots.compare.clear")}
        </button>
        <Link
          to="/pilotos/compare"
          search={{ slugs: slugs.join(",") }}
          className={`tap-bounce tap-target text-[10px] font-mono uppercase tracking-wider px-3 rounded-[2px] transition-colors ${
            slugs.length >= 2
              ? "bg-[var(--accent)] text-[var(--paper)] hover:bg-[var(--accent-2)]"
              : "border border-[var(--hairline)] text-[var(--ink-3)] cursor-not-allowed pointer-events-none"
          }`}
          aria-disabled={slugs.length < 2}
        >
          {t("pilots.compare.open")}
        </Link>
      </div>
    </div>
  );
}
