import { useRouterState } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";
import { isDeckPath } from "@/lib/deck-path";
import { isInvestigacionLandingPath } from "@/lib/instituto-path";

/**
 * SkipLink — visually-hidden-until-focused "skip to content" anchor. Rendered
 * as the first focusable element on the page (mounted at the root, before any
 * chrome). On focus it surfaces as a small accent-bordered chip in the
 * top-left and, when activated, moves focus to the `#main-content` landmark.
 *
 * Token styles only, rounded-[2px], no shadow — per STYLE_GUIDE.md.
 */
export function SkipLink() {
  const t = useT();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // The invitation landing has no chrome to skip: the gate field is the first stop.
  if (isInvestigacionLandingPath(pathname)) return null;
  const label = isDeckPath(pathname) ? "Skip to content" : t("nav.skip_to_content");
  return (
    <a
      href="#main-content"
      lang={isDeckPath(pathname) ? "en" : undefined}
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[110] focus:inline-flex focus:items-center focus:font-mono focus:text-[10px] focus:tracking-[0.18em] focus:uppercase focus:leading-none focus:px-2.5 focus:py-2 focus:rounded-[2px] focus:border focus:border-[var(--accent)] focus:bg-[var(--bg-2)] focus:text-[var(--accent)] focus:no-underline focus:outline-none"
    >
      {label}
    </a>
  );
}

export default SkipLink;
