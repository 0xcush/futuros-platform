import { useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useT } from "@/i18n/I18nProvider";
import { pathMatches } from "@/components/TopNav";
import { MobileSheet } from "@/components/ui/MobileSheet";
import { ShareLinkButton } from "@/components/ShareLinkButton";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { haptic } from "@/lib/haptics";
import { isDeckPath } from "@/lib/deck-path";
import { isInvestigacionLandingPath } from "@/lib/instituto-path";

interface TabItem {
  to?: string;
  glyph: string;
  labelKey: string;
  isMore?: boolean;
}

const TABS: TabItem[] = [
  { to: "/atlas", glyph: "◌", labelKey: "nav.atlas" },
  { to: "/pilotos", glyph: "✚", labelKey: "nav.pilots" },
  { to: "/personas", glyph: "◐", labelKey: "nav.personas" },
  { to: "/gobernanza", glyph: "▣", labelKey: "nav.governance" },
  { glyph: "…", labelKey: "nav.more", isMore: true },
];

interface SecondaryItem {
  to: string;
  labelKey: string;
  sublabelKey: string;
  glyph: string;
}

// `/foresight` is intentionally omitted. It is not in `src/routes/__tree.tsx`
// yet. Add when that route ships.
const SECONDARY: SecondaryItem[] = [
  { to: "/colombia", labelKey: "nav.colombia", sublabelKey: "nav.kicker.colombia", glyph: "◭" },
  { to: "/casos", labelKey: "nav.casos", sublabelKey: "nav.kicker.casos", glyph: "◇" },
  { to: "/simulaciones", labelKey: "nav.simulaciones", sublabelKey: "nav.kicker.simulaciones", glyph: "≈" },
  { to: "/convergencia", labelKey: "nav.convergencia", sublabelKey: "nav.kicker.convergencia", glyph: "⋔" },
  { to: "/soberania-computo", labelKey: "nav.soberania", sublabelKey: "nav.kicker.soberania", glyph: "⚡" },
  { to: "/frontera", labelKey: "nav.frontera", sublabelKey: "nav.kicker.frontera", glyph: "▚" },
  { to: "/accion-climatica", labelKey: "nav.accion_climatica", sublabelKey: "nav.kicker.accion_climatica", glyph: "✦" },
  { to: "/biblioteca", labelKey: "nav.biblioteca", sublabelKey: "nav.kicker.biblioteca", glyph: "☰" },
  { to: "/metodologia", labelKey: "nav.metodologia", sublabelKey: "nav.kicker.metodologia", glyph: "§" },
  { to: "/incrustar", labelKey: "nav.incrustar", sublabelKey: "nav.kicker.incrustar", glyph: "⧉" },
  { to: "/enviar-piloto", labelKey: "nav.send_pilot", sublabelKey: "nav.kicker.send_pilot", glyph: "+" },
];

/**
 * MobileNav — fixed bottom tab bar (mobile only). Five tabs: 4 primary routes
 * + a "more" sheet for secondary destinations and tools (share, language).
 *
 * Active state is color-only per STYLE_GUIDE.md §3 / §6 (no fill, no border,
 * no pill). Tap-targets honor the `safe-bottom` env on the parent <nav>.
 */
export function MobileNav() {
  const t = useT();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [moreOpen, setMoreOpen] = useState(false);

  const closeMore = () => setMoreOpen(false);
  const moreActive = SECONDARY.some((item) => pathMatches(path, item.to));

  // Embeds are chrome-free: never render the bottom nav inside an /embed iframe.
  if (path.startsWith("/embed") || isDeckPath(path) || isInvestigacionLandingPath(path)) return null;

  return (
    <>
      <nav
        // `lg:hidden`, not `md:hidden`. TopNav's primary nav needs 458px for its
        // six ES labels and so cannot render below `lg`; if this bar stopped at
        // `md`, the 768-1023 band would have NEITHER, putting every primary
        // destination two clicks deep behind the hamburger while a phone and a
        // desktop each reach it in one. This bar now covers exactly the widths
        // where the primary nav is absent.
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 bg-[var(--bg)] border-t border-[var(--hairline)] safe-bottom safe-x"
        aria-label={t("a11y.nav.primary_mobile")}
      >
        <div className="flex items-stretch h-12">
          {TABS.map((tab) => {
            // The "more" tab owns the routes in its sheet: on /metodologia,
            // /casos, … it is the tab that is lit, so the bar always says
            // where you are instead of going dark on half the app.
            const active = tab.isMore
              ? moreActive
              : tab.to
                ? pathMatches(path, tab.to)
                : false;
            const glyphCls = `font-mono text-[13px] leading-none ${
              active ? "text-[var(--accent)]" : "text-[var(--ink-2)]"
            }`;
            const labelCls = `font-mono text-[9px] tracking-[0.14em] uppercase leading-none ${
              active ? "text-[var(--accent)]" : "text-[var(--ink-2)]"
            }`;
            const baseCls =
              "relative flex-1 tap-target tap-bounce flex flex-col items-center justify-center gap-0.5 transition-colors";
            const activeStrip = active ? " bottom-nav-active" : "";

            if (tab.isMore) {
              return (
                <button
                  key="more"
                  type="button"
                  onClick={() => {
                    haptic.tick();
                    setMoreOpen(true);
                  }}
                  aria-label={t(tab.labelKey)}
                  aria-expanded={moreOpen}
                  className={baseCls + activeStrip}
                >
                  <span aria-hidden className={glyphCls}>
                    {tab.glyph}
                  </span>
                  <span className={labelCls}>{t(tab.labelKey)}</span>
                </button>
              );
            }

            return (
              <Link
                key={tab.to}
                to={tab.to!}
                onClick={() => haptic.tick()}
                aria-current={active ? "page" : undefined}
                className={baseCls + activeStrip}
              >
                <span aria-hidden className={glyphCls}>
                  {tab.glyph}
                </span>
                <span className={labelCls}>{t(tab.labelKey)}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <MobileSheet
        open={moreOpen}
        onClose={closeMore}
        title={t("nav.more")}
      >
        <div className="flex flex-col gap-1.5">
          {SECONDARY.map((item) => {
            const active = pathMatches(path, item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  haptic.tick();
                  closeMore();
                }}
                className={`text-left border ${active ? "border-[var(--accent)]" : "border-[var(--hairline)]"} hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 rounded-[2px] group block`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-[13px] ${active ? "text-[var(--accent)]" : "text-[var(--ink)]"} group-hover:text-[var(--accent)] transition-colors truncate`}
                  >
                    {t(item.labelKey)}
                  </span>
                  <span
                    className="font-mono text-[10px] text-[var(--ink-3)] shrink-0"
                    aria-hidden
                  >
                    {item.glyph}
                  </span>
                </div>
                <div className="kicker mt-0.5 text-[var(--ink-3)] truncate">
                  {t(item.sublabelKey)}
                </div>
              </Link>
            );
          })}
        </div>

        <div className="border-t border-[var(--hairline)] mt-4 pt-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="kicker text-[var(--ink-3)]">
              {t("nav.share")}
            </div>
            <ShareLinkButton variant="icon" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="kicker text-[var(--ink-3)]">
              {t("nav.language")}
            </div>
            <LanguageSwitcher variant="compact" />
          </div>
        </div>
      </MobileSheet>
    </>
  );
}

export default MobileNav;
