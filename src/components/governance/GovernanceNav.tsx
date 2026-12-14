import { useLayoutEffect, useRef } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";
import { pathMatches } from "@/components/TopNav";

type Tab = {
  to: string;
  labelKey: string;
  /** Overview tab: active on its own path only, not on the sibling tabs below it. */
  exact?: boolean;
  /** Routes registered via stream aggregator aren't in the static route tree,
   *  so Link's `to` is typed `any` for those entries via `dynamic: true`. */
  dynamic?: boolean;
};

// Matching goes through TopNav's `pathMatches`, the one matcher every nav
// surface shares: it folds the `/governance` alias and a trailing slash, and a
// tab is active on its own path and its descendants
// (`/gobernanza/propuestas/$id`, `/gobernanza/regulacion/instrumentos`).
const TABS: Tab[] = [
  { to: "/gobernanza", labelKey: "components-governance-GovernanceNav.tab_resumen", exact: true },
  { to: "/gobernanza/observatorio", labelKey: "components-governance-GovernanceNav.tab_observatorio", dynamic: true },
  { to: "/gobernanza/propuestas", labelKey: "components-governance-GovernanceNav.tab_propuestas" },
  { to: "/gobernanza/oracle", labelKey: "components-governance-GovernanceNav.tab_oracle" },
  { to: "/gobernanza/elecciones", labelKey: "components-governance-GovernanceNav.tab_elecciones", dynamic: true },
  { to: "/gobernanza/constitucional", labelKey: "components-governance-GovernanceNav.tab_constitucional", dynamic: true },
  { to: "/gobernanza/ia", labelKey: "components-governance-GovernanceNav.tab_ia", dynamic: true },
  { to: "/gobernanza/regulacion", labelKey: "components-governance-GovernanceNav.tab_regulacion", dynamic: true },
  { to: "/gobernanza/transparencia", labelKey: "components-governance-GovernanceNav.tab_transparencia" },
];

/**
 * Horizontal offset that brings `item` into view inside `scroller`, centred
 * when there is room, clamped to the scroll range. `null` when the row fits
 * (nothing to scroll) or the item is already fully visible.
 */
export function scrollLeftToReveal(
  scroller: { scrollLeft: number; scrollWidth: number; clientWidth: number },
  item: { offsetLeft: number; offsetWidth: number },
): number | null {
  const max = scroller.scrollWidth - scroller.clientWidth;
  if (max <= 0) return null;
  const visible =
    item.offsetLeft >= scroller.scrollLeft &&
    item.offsetLeft + item.offsetWidth <= scroller.scrollLeft + scroller.clientWidth;
  if (visible) return null;
  const centred = item.offsetLeft - (scroller.clientWidth - item.offsetWidth) / 2;
  return Math.max(0, Math.min(max, Math.round(centred)));
}

export function GovernanceNav() {
  const t = useT();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const scrollerRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);

  // At 390px the strip is ~2.6 screens wide, so a reader landing on
  // /gobernanza/regulacion saw "Resumen … Oracle" and no lit tab at all. Set the
  // scroller's own scrollLeft (not scrollIntoView, which would also move the
  // page vertically) before paint, on every route change.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const item = activeRef.current;
    if (!scroller || !item) return;
    const left = scrollLeftToReveal(scroller, item);
    if (left !== null) scroller.scrollLeft = left;
  }, [path]);

  return (
    <nav
      className="border-b border-[var(--hairline)] bg-[var(--bg)]"
      aria-label={t("components-governance-GovernanceNav.nav_aria_label")}
    >
      {/* One row at every width. The ten tabs measure 1012px, so on a phone the
          strip scrolls instead of widening the DOCUMENT (/governance/regulacion
          once reported a scrollWidth of 1066 at 390px). The scroller is the
          outer box (`relative`, so the tabs' offsetLeft is measured against it)
          and the gutter lives on the `w-max` row so the trailing padding
          survives a scroll to the end.

          Everything in the row is `whitespace-nowrap shrink-0`: the version
          badge used to be a shrinkable flex item beside the w-max list, so at
          390px it collapsed to its min-content width and wrapped onto a second
          line inside the fixed h-10 bar, which clipped it. It now rides at the
          end of the row; `min-w-full` + `ml-auto` keep it right-aligned when
          the row fits. */}
      <div
        ref={scrollerRef}
        className="relative max-w-[1400px] mx-auto h-10 overflow-x-auto overflow-y-hidden overscroll-x-contain"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        <div className="flex items-center h-10 w-max min-w-full px-6 gap-6">
          <ul className="flex items-center gap-0 shrink-0">
            {TABS.map((tab) => {
              const active = pathMatches(path, tab.to, tab.exact);
              const className = `px-3 h-10 inline-flex items-center whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.18em] border-b-2 transition-colors ${
                active
                  ? "border-[var(--accent)] text-[var(--ink)]"
                  : "border-transparent text-[var(--ink-3)] hover:text-[var(--ink)]"
              }`;
              const shared = {
                ref: active ? activeRef : undefined,
                className,
                "aria-current": active ? ("page" as const) : undefined,
              };
              if (tab.dynamic) {
                return (
                  <li key={tab.to} className="shrink-0">
                    <a href={tab.to} {...shared}>
                      {t(tab.labelKey)}
                    </a>
                  </li>
                );
              }
              return (
                <li key={tab.to} className="shrink-0">
                  <Link to={tab.to as "/gobernanza" | "/gobernanza/propuestas" | "/gobernanza/oracle" | "/gobernanza/transparencia"} {...shared}>
                    {t(tab.labelKey)}
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="ml-auto shrink-0 whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">
            {t("components-governance-GovernanceNav.version_badge")}
          </div>
        </div>
      </div>
    </nav>
  );
}
