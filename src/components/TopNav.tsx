import { useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { AccountMenu, AccountSheetSection } from "@/auth/AccountMenu";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { OrgSwitcher } from "@/components/OrgSwitcher";
import { ShareLinkButton } from "@/components/ShareLinkButton";
import { MobileSheet } from "@/components/ui/MobileSheet";
import { useCommandPalette } from "@/components/palette/CommandPalette";
import { haptic } from "@/lib/haptics";

interface NavItem {
  to: string;
  labelKey: string;
}

interface Props {
  /** Optional custom breadcrumb / page label rendered next to the brand. */
  crumb?: React.ReactNode;
  /** Hide the live-indicator dot (e.g. on demo/print views). */
  hideLive?: boolean;
  /** Hide the primary nav links (e.g. mobile splash). */
  hideNav?: boolean;
  /** Hide tools (share + lang). */
  hideTools?: boolean;
  /** Inject extra items (e.g. atlas's intro reset). Renders left of LIVE. */
  extras?: React.ReactNode;
}

const PRIMARY_NAV: NavItem[] = [
  { to: "/atlas", labelKey: "nav.atlas" },
  { to: "/pilotos", labelKey: "nav.pilots" },
  { to: "/personas", labelKey: "nav.personas" },
  { to: "/comparar", labelKey: "nav.comparar" },
  { to: "/inteligencia", labelKey: "nav.inteligencia" },
  { to: "/gobernanza", labelKey: "nav.governance" },
  { to: "/metodologia", labelKey: "nav.metodologia" },
];

const SECONDARY_NAV: { to: string; labelKey: string; glyph: string; sublabelKey: string }[] = [
  { to: "/colombia", labelKey: "nav.colombia", glyph: "◭", sublabelKey: "nav.kicker.colombia" },
  { to: "/pilares", labelKey: "nav.pilares", glyph: "⟳", sublabelKey: "nav.kicker.pilares" },
  { to: "/mercados", labelKey: "nav.mercados", glyph: "▦", sublabelKey: "nav.kicker.mercados" },
  { to: "/explorar", labelKey: "nav.explorar", glyph: "⊹", sublabelKey: "nav.kicker.explorar" },
  { to: "/indice", labelKey: "nav.indice", glyph: "∑", sublabelKey: "nav.kicker.indice" },
  { to: "/correlaciones", labelKey: "nav.correlaciones", glyph: "∝", sublabelKey: "nav.kicker.correlaciones" },
  { to: "/similares", labelKey: "nav.similares", glyph: "❉", sublabelKey: "nav.kicker.similares" },
  { to: "/indices", labelKey: "nav.indices", glyph: "⌗", sublabelKey: "nav.kicker.indices" },
  { to: "/movimientos", labelKey: "nav.movimientos", glyph: "↯", sublabelKey: "nav.kicker.movimientos" },
  { to: "/calendario", labelKey: "nav.calendario", glyph: "▦", sublabelKey: "nav.kicker.calendario" },
  { to: "/briefing", labelKey: "nav.briefing", glyph: "▤", sublabelKey: "nav.kicker.briefing" },
  { to: "/sala", labelKey: "nav.sala", glyph: "◫", sublabelKey: "nav.kicker.sala" },
  { to: "/linaje", labelKey: "nav.linaje", glyph: "⋔", sublabelKey: "nav.kicker.linaje" },
  { to: "/incertidumbre", labelKey: "nav.incertidumbre", glyph: "≈", sublabelKey: "nav.kicker.incertidumbre" },
  { to: "/diccionario", labelKey: "nav.diccionario", glyph: "≡", sublabelKey: "nav.kicker.diccionario" },
  { to: "/personas/red", labelKey: "nav.personas_red", glyph: "⇄", sublabelKey: "nav.kicker.personas_red" },
  { to: "/pilotos/portfolio", labelKey: "nav.pilots_portfolio", glyph: "▸", sublabelKey: "nav.kicker.pilots_portfolio" },
  { to: "/foresight", labelKey: "nav.foresight", glyph: "↗", sublabelKey: "nav.kicker.foresight" },
  { to: "/economia-agi", labelKey: "nav.economia_agi", glyph: "⊘", sublabelKey: "nav.kicker.economia_agi" },
  { to: "/prioridades", labelKey: "nav.prioridades", glyph: "⚖", sublabelKey: "nav.kicker.prioridades" },
  { to: "/percepcion", labelKey: "nav.percepcion", glyph: "?", sublabelKey: "nav.kicker.percepcion" },
  { to: "/horizonte-2035", labelKey: "nav.horizonte_2035", glyph: "◷", sublabelKey: "nav.kicker.horizonte_2035" },
  { to: "/casos", labelKey: "nav.casos", glyph: "◇", sublabelKey: "nav.kicker.casos" },
  { to: "/incrustar", labelKey: "nav.incrustar", glyph: "⧉", sublabelKey: "nav.kicker.incrustar" },
  { to: "/coaliciones", labelKey: "nav.coaliciones", glyph: "⬡", sublabelKey: "nav.kicker.coaliciones" },
  { to: "/estrategia", labelKey: "nav.estrategia", glyph: "▾", sublabelKey: "nav.kicker.estrategia" },
  { to: "/instrumentos", labelKey: "nav.instrumentos", glyph: "$", sublabelKey: "nav.kicker.instrumentos" },
  { to: "/simulaciones", labelKey: "nav.simulaciones", glyph: "≈", sublabelKey: "nav.kicker.simulaciones" },
  { to: "/convergencia", labelKey: "nav.convergencia", glyph: "⋔", sublabelKey: "nav.kicker.convergencia" },
  { to: "/soberania-computo", labelKey: "nav.soberania", glyph: "⚡", sublabelKey: "nav.kicker.soberania" },
  { to: "/frontera", labelKey: "nav.frontera", glyph: "▚", sublabelKey: "nav.kicker.frontera" },
  { to: "/dependencia", labelKey: "nav.dependencia", glyph: "⇌", sublabelKey: "nav.kicker.dependencia" },
  { to: "/consenso", labelKey: "nav.consenso", glyph: "⊜", sublabelKey: "nav.kicker.consenso" },
  { to: "/accion-climatica", labelKey: "nav.accion_climatica", glyph: "✦", sublabelKey: "nav.kicker.accion_climatica" },
  { to: "/instituciones", labelKey: "nav.instituciones", glyph: "◉", sublabelKey: "nav.kicker.instituciones" },
  { to: "/datos-abiertos", labelKey: "nav.datos_abiertos", glyph: "⤓", sublabelKey: "nav.kicker.datos_abiertos" },
  { to: "/contribuir", labelKey: "nav.contribuir", glyph: "⊕", sublabelKey: "nav.kicker.contribuir" },
  { to: "/como-funciona", labelKey: "nav.como_funciona", glyph: "⚙", sublabelKey: "nav.kicker.como_funciona" },
  { to: "/investigacion/biblioteca", labelKey: "nav.investigacion_biblioteca", glyph: "¶", sublabelKey: "nav.kicker.investigacion_biblioteca" },
  { to: "/biblioteca", labelKey: "nav.biblioteca", glyph: "☰", sublabelKey: "nav.kicker.biblioteca" },
  { to: "/enviar-piloto", labelKey: "nav.send_pilot", glyph: "✚", sublabelKey: "nav.kicker.send_pilot" },
];

const PRIMARY_NAV_GLYPHS: Record<string, string> = {
  "/atlas": "◌",
  "/pilotos": "✚",
  "/personas": "◐",
  "/comparar": "⇄",
  "/inteligencia": "◈",
  "/gobernanza": "▣",
  "/metodologia": "§",
};

const PRIMARY_NAV_KICKERS: Record<string, string> = {
  "/atlas": "nav.kicker.atlas",
  "/pilotos": "nav.kicker.pilots",
  "/personas": "nav.kicker.personas",
  "/comparar": "nav.kicker.comparar",
  "/inteligencia": "nav.kicker.inteligencia",
  "/gobernanza": "nav.kicker.governance",
  "/metodologia": "nav.kicker.metodologia",
};

/**
 * `/gobernanza` is canonical. `/governance` is the English alias:
 * the same pages answer on both prefixes, so nav highlighting folds the alias
 * onto the Spanish path or a reader who followed an old URL watches the tab go dark.
 */
export function canonicalPath(pathname: string): string {
  return pathname.replace(/^\/governance(?=\/|$)/, "/gobernanza");
}

/**
 * The one route matcher for every nav surface (desktop primary nav, hamburger
 * sheet, MobileNav tabs + "more" sheet, GovernanceNav tabs). A target matches
 * itself and its descendants (`/pilotos` is active on `/pilotos/$slug`) but
 * never a sibling that merely shares a prefix (`/gobernanza/ia` is not active
 * on `/gobernanza/iax`). `exact` limits it to the target itself, for an
 * overview tab whose children have tabs of their own. A trailing slash and the
 * `/governance` alias are folded away first.
 */
export function pathMatches(active: string, target: string, exact = false): boolean {
  const canonical = canonicalPath(active);
  const path = canonical.length > 1 && canonical.endsWith("/") ? canonical.slice(0, -1) : canonical;
  if (path === target) return true;
  return !exact && path.startsWith(`${target}/`);
}

/**
 * Active vs inactive primary-nav link. Colour alone did not read: `--accent`
 * against the inactive `--ink-2` is 1.26:1 in light and 1.24:1 in dark, so at
 * 10px the current route looked exactly like its neighbours. The active link
 * keeps the accent colour and adds a thin accent underline (the §3 language-
 * switcher treatment): text decoration, not a fill or a border, so the bar
 * keeps its height and nothing shifts when the route changes.
 */
export function primaryNavLinkClass(active: boolean): string {
  // The `!` (important) is load-bearing. global.css carries an UNLAYERED
  // `a { color: var(--ink); text-decoration: none }`, and Tailwind v4 emits
  // every utility inside `@layer utilities`; an unlayered normal declaration
  // beats any layered one regardless of specificity, so without `!` these
  // links rendered --ink with no underline and the current route was
  // indistinguishable. An important declaration in a layer beats an unlayered
  // normal one, so these win without touching the global reset.
  return `font-mono text-[10px] tracking-[0.18em] uppercase leading-none transition-colors ${
    active
      ? "text-[var(--accent)]! underline! decoration-[var(--accent)]! decoration-1! underline-offset-[6px]!"
      : "text-[var(--ink-2)]! hover:text-[var(--ink)]!"
  }`;
}

export { PRIMARY_NAV };

/**
 * 1px vertical hairline between clusters in the bar.
 *
 * `shrink-0` pins it at exactly 1px. Flex shrinkage is weighted by base size,
 * so a 1px item never collapses outright — but it does take its proportional
 * slice of any deficit, and a sub-pixel rule renders as a faint smear rather
 * than a clean hairline. Measured on the widest crumb in the app
 * (/governance/regulacion, 289px of content in 132px of room, at a 1024px
 * viewport): 1px with `shrink-0`, 0.45px without.
 *
 * Every hairline in this bar goes through this component so the rule is
 * applied uniformly; `className` carries the per-instance breakpoint only.
 */
function Divider({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`w-px h-4 shrink-0 bg-[var(--hairline)] ${className}`} />;
}

export function TopNav({ crumb, hideLive = false, hideNav = false, hideTools = false, extras }: Props) {
  const t = useT();
  const { lang } = useLang();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [menuOpen, setMenuOpen] = useState(false);
  const palette = useCommandPalette();

  const closeMenu = () => setMenuOpen(false);
  // Docs site is trilingual with ES at the root locale — deep-link the reader
  // into their current language.
  const docsUrl = lang === "es" ? "https://docs.futuros.xyz/" : `https://docs.futuros.xyz/${lang}/`;

  return (
    // The bar is one flex row and it is top-level chrome, so anything it
    // overflows widens the DOCUMENT — index.html pins initial-scale=1, so the
    // browser will not shrink-to-fit that away; the page just drags sideways
    // and every full-bleed band below stops short of the scroll width. Before
    // this pass header.scrollWidth was 506 at a 390px viewport on /pilotos, 725
    // on /pilotos/$slug, and 1324-1558 at 768/900/1024/1280 depending on how
    // long the crumb was. It did NOT overflow everywhere: at 1440 five of the
    // seven audited routes already fit, and only /pilotos/$slug (1543) and
    // /governance/regulacion (1558) ran over.
    //
    // The row does not fit because it holds more than it can carry, not
    // because the shrink factors are wrong, so the fix is progressive
    // disclosure. Measured in ES with everything shown: primary nav 458px
    // (incl. its 4px margin), right tools 520px, wordmark + rules 101px,
    // gutters + inter-cluster gaps 77px — 1156px of fixed content before the
    // crumb gets anything, which fits 1280 and nothing narrower.
    // Four tiers, each one strictly additive as the viewport grows:
    //
    //   base  ≡ hamburger · wordmark+crumb · § search glyph · language
    //   md    full "buscar ⌘K" replaces the glyph · share
    //   lg    primary nav joins (its 458px do not fit below 1024 next to a
    //         crumb); the hamburger STAYS — see the note on the button
    //   2xl   submit-pilot CTA · docs · LIVE
    //
    // The last tier is 2xl and not xl because at 1280 those three cost more
    // than the row has left: they took the /governance/regulacion crumb from
    // 289px of 289 down to 124, and the /pilotos/$slug crumb from 274 to 124 —
    // a sawtooth where a WIDER viewport showed LESS breadcrumb. At 2xl the row
    // has the room and every crumb renders in full.
    //
    // Below lg, the six primary destinations are not stranded behind the
    // hamburger: MobileNav's bottom tab bar is `lg:hidden`, so it covers
    // exactly the band where this nav is absent. The hamburger is the path to
    // the SECONDARY destinations and, below 2xl, to the docs link and the
    // submit-pilot CTA.
    //
    // The command palette (⌘K / §) is in the bar at every width, but it does
    // NOT index every route: `usePaletteItems` holds 38 static entries and 29
    // route files have none, /coaliciones and /governance/regulacion among
    // them. It does index /enviar-piloto. That is why the hamburger sheet, not
    // the palette, is what the demoted tiers fall back to.
    //
    // The crumb is still the row's shrink sink — its cluster and the span
    // itself are the only boxes in the bar whose automatic minimum size is
    // zeroed, so they are where the row gives way — but the tiers above stop
    // it being asked to absorb more than it has.
    <header className="h-12 flex items-center px-4 sm:px-5 border-b border-[var(--hairline)] bg-[var(--bg)] safe-top sticky top-0 z-30 gap-3 md:gap-4">
      {/* Hamburger — opens the left sheet with primary + secondary nav. Shown
          at EVERY width: the sheet is the only surface that reaches the
          SECONDARY destinations (/foresight, /sala, /pilares, /economia-agi,
          …), and the palette does not index them all (29 route files have no
          palette entry), so hiding this button at lg+ — as #416 briefly did —
          left those routes unreachable from the chrome on desktop. Its 44px +
          gap are priced into the tier math above; below lg it is additionally
          the fallback for the demoted docs link and submit-pilot CTA. */}
      {!hideNav && (
        <button
          type="button"
          onClick={() => {
            haptic.tick();
            setMenuOpen(true);
          }}
          aria-label={t("nav.menu")}
          aria-expanded={menuOpen}
          className="tap-target font-mono text-[15px] leading-none text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors"
        >
          <span aria-hidden>≡</span>
        </button>
      )}

      {/* Brand + crumb. `min-w-0` in place of the old `shrink-0` is what lets
          the row give way at all, and it takes both halves: dropping shrink-0
          restores the default shrink factor, and min-width:0 overrides the
          min-width:auto every flex item starts with, which would otherwise
          floor this cluster at its content width anyway. The wordmark is
          pinned (shrink-0) so it is never the thing that gets clipped; the
          crumb is the sink. */}
      <div className="flex items-center gap-3 min-w-0">
        {/* Below sm the wordmark yields to the crumb on routes that have one.
            At 390px the fixed parts (hamburger 44, search glyph 44, language
            72, gutters 34, the three inter-item gaps 38) leave this cluster
            157px; the wordmark, its rule and their two gaps cost 101 of that,
            which leaves the crumb 56 — measured, and not enough for the
            "← pilotos" back link alone, which needs 71. On a crumb-bearing
            route the crumb is navigation (a back link, or on /atlas the
            LATAM/country/state zoom buttons) while the wordmark is a duplicate
            home link: /atlas is also the first tab of the bottom MobileNav and
            the first row of the hamburger sheet, and on /atlas itself the
            wordmark points at the page you are already on. */}
        <Link
          to="/atlas"
          className={`font-mono text-[var(--accent)] text-[13px] tracking-[0.22em] uppercase leading-none shrink-0${
            crumb ? " hidden sm:block" : ""
          }`}
        >
          Futuros
        </Link>
        {crumb && (
          <>
            <Divider className="hidden sm:block" />
            {/* `truncate` = overflow-hidden + ellipsis + nowrap. The overflow is
                the load-bearing half: it zeroes this span's automatic minimum
                size (so it can shrink) and it keeps the clipped remainder out of
                the document's scroll width. A string crumb — most routes, and
                every route that goes through PageShell — gets its ellipsis from
                this span directly.

                Eight route files pass an ELEMENT crumb instead: atlas.tsx,
                casos.$slug.tsx, personas.$id.tsx, personas.compare.tsx,
                personas.red.tsx, pilotos.$slug.tsx, pilotos.compare.tsx and
                pilotos.portfolio.tsx — eleven call sites between them. Six of
                the files wrap a flex row led by a `.tap-target` back link;
                atlas.tsx wraps <Breadcrumb /> plus an optional close button;
                personas.$id.tsx and two of pilotos.$slug.tsx's three crumbs are
                a bare `.tap-target` link with no wrapper. They need two things
                this span cannot get from `truncate` alone:

                  [&_a]:shrink-0 — `.tap-target` replaces the automatic
                  min-width with an explicit 44px floor, so a back link left at
                  the default shrink factor is squeezed under its own text and
                  the glyphs pile up. Pinning the back affordance means the
                  label beside it is what gives way, which is the right order:
                  the back link is the only way out of a detail page, the slug
                  is already the page title.

                  Deliberately NOT `[&_nav]:shrink-0`. Pinning atlas's
                  <Breadcrumb/> nav made `truncate` on this span unable to fire,
                  so the nav overflowed and `overflow:hidden` cut it with no
                  ellipsis - and its country/state ZOOM BUTTONS were clipped
                  outside the box while still occupying layout, so at 1024 and
                  1280 the `Brasil` button was invisible and a click at its
                  centre landed on the primary-nav link painted over it. Those
                  buttons are navigation (`resetToRegion` / `setZoom`), so the
                  nav has to stay shrinkable and clip inside its own box.

                  [&>*>*]:truncate — the labels that then absorb the shrink are
                  plain spans whose automatic minimum size is their longest
                  word, so they would wrap to a second line inside an h-12 bar.
                  Three of the eight already carry `truncate` themselves; this
                  applies it to all of them. */}
            <span className="kicker text-[var(--ink-2)] min-w-0 truncate [&_a]:shrink-0 [&_nav]:min-w-0 [&>*>*]:truncate">
              {crumb}
            </span>
          </>
        )}
      </div>

      {/* Primary nav. `lg` and not `md`: the six ES labels, their gaps and this
          nav's own left margin measure 458px. Add the wordmark cluster (101),
          the gutters and inter-cluster gaps (77) and the narrowest usable tool
          set (search glyph 44 + gap 13 + language 72) and a 768px bar is at 765
          before the crumb gets a single pixel. Below lg the same six links are
          the first section of the hamburger sheet. */}
      {!hideNav && (
        <nav
          data-tour="nav"
          className="hidden lg:flex items-center gap-3 ml-1"
          aria-label={t("a11y.nav.primary")}
        >
          {PRIMARY_NAV.map((item) => {
            const active = pathMatches(path, item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={primaryNavLinkClass(active)}
              >
                {t(item.labelKey)}
              </Link>
            );
          })}
        </nav>
      )}

      {/* Right tools. `ml-auto` replaces what used to be an empty `flex-1`
          spacer div: it parks this cluster against the right edge exactly the
          same way, minus a phantom child that measured 0 wide and still cost a
          gap on each side — 25.5px of a 390px bar at the phone gap. Stays
          shrink-0: these controls have no slack left to give. */}
      <div className="flex items-center gap-3 shrink-0 ml-auto">
        {!hideTools && (
          <>
            {/* Command palette trigger — quiet on desktop, glyph on mobile */}
            <button
              type="button"
              onClick={() => palette.open()}
              aria-haspopup="dialog"
              aria-label={t("nav.search")}
              className="hidden md:inline-flex items-center gap-1.5 font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors leading-none"
            >
              <span>{t("palette.trigger")}</span>
              <kbd className="font-mono text-[9px] tracking-[0.1em] text-[var(--ink-3)] border border-[var(--hairline)] rounded-[2px] px-1 py-0.5 leading-none">
                ⌘K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => palette.open()}
              aria-haspopup="dialog"
              aria-label={t("nav.search")}
              className="md:hidden tap-target font-mono text-[15px] leading-none text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors"
            >
              <span aria-hidden>§</span>
            </button>
            {/* Submit-pilot CTA and docs are the two widest items in this
                cluster — 113px and 101px, 253px with their rule and gaps — and
                they are the pair that has to go for the primary nav to fit
                between lg and xl. Both keep a path at every width below xl:
                the sheet lists them, and /enviar-piloto is in the command
                palette index as well. */}
            <Divider className="hidden 2xl:block" />
            <Link
              to="/enviar-piloto"
              className="hidden 2xl:inline-flex items-center gap-1 font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors leading-none"
            >
              <span aria-hidden="true">+</span>
              <span>{t("nav.send_pilot")}</span>
            </Link>
            <a
              href={docsUrl}
              target="_blank"
              rel="noopener"
              className="hidden 2xl:inline-flex font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors leading-none"
            >
              {t("nav.docs")}
            </a>
            {/* Share is hidden on phones, not dropped: the hamburger sheet
                below carries its own share row, so the only thing lost is a
                duplicate. The glyph measures 8px, but with its rule and the two
                gaps that stop existing once both are display:none it is worth
                34px of crumb at 390. */}
            <Divider className="hidden md:block" />
            <ShareLinkButton variant="icon" className="hidden md:inline-flex" />
            <OrgSwitcher variant="compact" />
            <LanguageSwitcher variant="compact" />
            {/* Account avatar + menu from sm up: below that the bar has no room
                (the crumb is already at 56px of 157), so the same two actions
                live at the top of the hamburger sheet. Renders nothing signed out. */}
            <AccountMenu className="hidden sm:block" />
          </>
        )}
        {extras && (
          <>
            <Divider />
            {extras}
          </>
        )}
        {/* LIVE is ambience, not navigation — the only item here that leads
            nowhere — so it is the first thing dropped and the last restored.
            It measures 44px, 71px with its rule and gaps. (It is not the widest
            thing left in this cluster on a phone: the language switcher is
            72px, and that one stays at every width.) */}
        {!hideLive && (
          <>
            <Divider className="hidden 2xl:block" />
            <span className="hidden 2xl:flex font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--accent)] items-center gap-1.5 leading-none">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-pulse" />
              {t("atlas.chrome.live")}
            </span>
          </>
        )}
      </div>

      {/* Mobile hamburger sheet — primary + secondary nav (left side) */}
      {!hideNav && (
        <MobileSheet open={menuOpen} onClose={closeMenu} side="left" title={t("nav.menu")}>
          <div className="flex flex-col gap-3">
            <AccountSheetSection onNavigate={closeMenu} />
            <div className="kicker text-[var(--ink-3)] mt-2">{t("nav.section.primary")}</div>
            <div className="flex flex-col gap-1.5">
              {PRIMARY_NAV.map((item) => {
                const active = pathMatches(path, item.to);
                const glyph = PRIMARY_NAV_GLYPHS[item.to] ?? "·";
                const subKey = PRIMARY_NAV_KICKERS[item.to];
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      haptic.tick();
                      closeMenu();
                    }}
                    className={`text-left border ${active ? "border-[var(--accent)]" : "border-[var(--hairline)]"} hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 rounded-[2px] group block`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className={`text-[13px] ${active ? "text-[var(--accent)]" : "text-[var(--ink)]"} group-hover:text-[var(--accent)] transition-colors truncate`}>
                        {t(item.labelKey)}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0" aria-hidden>
                        {glyph}
                      </span>
                    </div>
                    {subKey && (
                      <div className="kicker mt-0.5 text-[var(--ink-3)] truncate">{t(subKey)}</div>
                    )}
                  </Link>
                );
              })}
            </div>

            <div className="kicker text-[var(--ink-3)] mt-2">{t("nav.section.more")}</div>
            <div className="flex flex-col gap-1.5">
              {SECONDARY_NAV.map((item) => {
                const active = pathMatches(path, item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      haptic.tick();
                      closeMenu();
                    }}
                    className={`text-left border ${active ? "border-[var(--accent)]" : "border-[var(--hairline)]"} hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 rounded-[2px] group block`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className={`text-[13px] ${active ? "text-[var(--accent)]" : "text-[var(--ink)]"} group-hover:text-[var(--accent)] transition-colors truncate`}>
                        {t(item.labelKey)}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0" aria-hidden>
                        {item.glyph}
                      </span>
                    </div>
                    <div className="kicker mt-0.5 text-[var(--ink-3)] truncate">{t(item.sublabelKey)}</div>
                  </Link>
                );
              })}
              <a
                href={docsUrl}
                target="_blank"
                rel="noopener"
                onClick={() => {
                  haptic.tick();
                  closeMenu();
                }}
                className="text-left border border-[var(--hairline)] hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 rounded-[2px] group block"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[13px] text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
                    {t("nav.docs")}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0" aria-hidden>
                    ↗
                  </span>
                </div>
                <div className="kicker mt-0.5 text-[var(--ink-3)] truncate">{t("nav.kicker.docs")}</div>
              </a>
            </div>

            <div className="border-t border-[var(--hairline)] mt-3 pt-3 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="kicker text-[var(--ink-3)]">{t("nav.share")}</div>
                <ShareLinkButton variant="icon" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="kicker text-[var(--ink-3)]">{t("routes-org.switcher_label")}</div>
                <OrgSwitcher variant="sheet" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="kicker text-[var(--ink-3)]">{t("nav.language")}</div>
                <LanguageSwitcher variant="compact" />
              </div>
            </div>
          </div>
        </MobileSheet>
      )}
    </header>
  );
}
