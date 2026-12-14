import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { track } from "@/lib/analytics";
import { unknownAtlasIso } from "@/lib/route-analytics";
import { MapPane } from "@/components/MapPane";
import { Breadcrumb } from "@/components/Breadcrumb";
import { ParameterAccordion } from "@/components/ParameterAccordion";
import { CountryOverviewSection } from "@/components/CountryOverviewSection";
import { StateOverviewSection } from "@/components/StateOverviewSection";
import { findAdminUnit } from "@/lib/state-adm1";
import { BlockSkeleton } from "@/components/blocks/Block";
// ParameterPage only renders on parameter drill-down (detailParam && country),
// never on first paint. Lazy-loading it keeps its heavy d3 chart blocks
// (Heatmap / Trends / Simulator) off the eager atlas chunk. defaultPreload:
// "intent" warms this chunk on accordion hover/focus, so the drill-down tap
// still feels instant.
const ParameterPage = lazy(() =>
  import("@/components/ParameterPage").then((m) => ({ default: m.ParameterPage })),
);
import { TopNav } from "@/components/TopNav";
import { AtlasSheet, SNAP_VH } from "@/components/AtlasSheet";
import { RegionalHeadlineStrip } from "@/components/atlas-ui/RegionalHeadlineStrip";
import { useStartTour } from "@/components/AtlasOnboarding";
import { useTourStore } from "@/store/tourStore";
import { parseTourParam, shouldAutoOpen, type TourTrigger } from "@/tour/progress";
import { readProgress } from "@/tour/storage";
import { PARAMETERS, paramBySlug } from "@/data/parameters";
import { COUNTRIES, countryByIso } from "@/data/geographies";
import { useAtlasStore } from "@/store/atlasStore";
import { useAtlasUrlSync } from "@/lib/atlas-url-sync";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { useIsMobile } from "@/lib/use-media-query";
import { compositeScore } from "@/lib/composite-score";
import { CountryBriefButton } from "@/components/export/CountryBriefButton";
import { CountrySurfaceStrip } from "@/components/CountrySurfaceStrip";

const REGION_GEO_ID = "LATAM";

/**
 * A tour run has already been OPENED in this page load — by ANY trigger.
 *
 * Module-level, and never reset: only a real page load clears it. It gates the
 * automatic offer alone; deep links and the manual `↺ recorrido` still open
 * whenever asked. But all three SET it, because the thing being prevented is a
 * second, unrequested open after the visitor has already dismissed a run.
 *
 * Without it, an implicit exit re-armed the offer inside the same load. The
 * sequence was: at the pilots beat the visitor is on /pilotos/...; they press
 * Back; `close("implicit")` fires; the router lands on /atlas; PageFade remounts
 * AtlasPage; the mount effect below reads `shouldAutoOpen()` as true (that is
 * exactly what the two-strike rule is FOR) and re-opened the tour 450ms later,
 * force-navigating them back to the page they had just left. The Back button
 * could not win.
 *
 * Setting it on every trigger — not just `auto` — is what closes the deep-link
 * hole: a shared `/atlas?tour=pilotos` (the live-meeting use case) opens at the
 * pilots beat, which pushes /pilotos/..., and the deep-link branch below returns
 * before the auto path ever ran, so a guard set only on the auto path stayed
 * false. Pressing Back then landed the visitor in the exact same re-arm loop.
 *
 * The two-strike resume itself is untouched: it is offered on the NEXT page
 * load, which is what it was always meant to mean.
 */
let tourOpenedThisLoad = false;

/**
 * Geography.region is a raw slug ("cono-sur"), and the countries list was
 * printing it verbatim — a defect in Spanish too, not just EN/PT. Resolve it
 * through the region label family that CountryHeroStat already defines; the
 * i18n dictionaries are flat-merged across namespace files, so reusing those
 * keys is exact and avoids a second, drift-prone copy of the same six labels.
 */
const REGION_LABEL_KEY: Record<string, string> = {
  mexico: "components-CountryHeroStat.region_mexico",
  centroamerica: "components-CountryHeroStat.region_centroamerica",
  caribe: "components-CountryHeroStat.region_caribe",
  andina: "components-CountryHeroStat.region_andina",
  "cono-sur": "components-CountryHeroStat.region_cono_sur",
  brasil: "components-CountryHeroStat.region_brasil",
};

export function AtlasPage() {
  const t = useT();
  const { lang } = useLang();
  useAtlasUrlSync();
  const paneEngaged = useAtlasStore((s) => s.paneEngaged);
  const zoomLevel = useAtlasStore((s) => s.zoomLevel);
  const countryIso = useAtlasStore((s) => s.countryIso);
  const stateCode = useAtlasStore((s) => s.stateCode);
  const openParameter = useAtlasStore((s) => s.openParameter);
  const selectCountry = useAtlasStore((s) => s.selectCountry);
  const resetToRegion = useAtlasStore((s) => s.resetToRegion);
  const closeParameter = useAtlasStore((s) => s.closeParameter);
  const sheetSnap = useAtlasStore((s) => s.sheetSnap);
  const isMobile = useIsMobile();
  const startTour = useStartTour();

  // Every path that opens a run funnels through here, so the once-per-load guard
  // cannot be forgotten by a call site — calling `startTour` directly is exactly
  // how the deep-link path used to leave the guard false.
  //
  // Memoised because the auto-open effect below takes it as a dependency: a
  // fresh identity on every render would re-run that effect, and each re-run
  // clears the pending 450ms timer and arms a new one (React runs the cleanup,
  // then the setup). The offer would not be lost, it would land 450ms after the
  // renders stop — so any render storm on this page silently reschedules it, and
  // the visitor's first-run experience is timed by whatever else re-rendered.
  // (Same reason `useStartTour` hands back the zustand action itself rather than
  // a wrapper — see its comment in AtlasOnboarding.tsx.) `startTour` is that
  // store action and is stable for the life of the store; `isMobile` is the dep
  // that can actually change, and only when the viewport crosses 767px —
  // restarting the timer there is correct, since the run has to open against the
  // step list for the new viewport.
  const openTour = useCallback(
    (trigger: TourTrigger) => {
      tourOpenedThisLoad = true;
      startTour(trigger, isMobile);
    },
    [startTour, isMobile],
  );

  // Two ways the tour can open on its own: a shared `?tour=<chapter>` deep link,
  // and the first-visit auto-open. The tour now runs on phones too (its own
  // 7-beat step list drops only the map beat), so there is no viewport gate.
  useEffect(() => {
    // Tour navigates between /atlas and /pilotos. PageFade remounts AtlasPage on
    // every route change, so guard against re-triggering an already-open tour
    // (which would reset the beat index and create a loop).
    if (useTourStore.getState().open) return;

    // Deep link first, and it deliberately IGNORES `seen`: somebody sent this
    // link on purpose, so a visitor who already took the tour still gets the
    // chapter they were pointed at.
    const chapter =
      typeof window === "undefined" ? null : parseTourParam(window.location.search);
    if (chapter) {
      // Strip the param so a refresh does not re-trigger the tour and whatever
      // the visitor shares onward is a clean URL. replaceState emits no
      // popstate, so this cannot trip the tour's own escape detection.
      const url = new URL(window.location.href);
      url.searchParams.delete("tour");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
      openTour({ kind: "deeplink", chapter });
      return;
    }

    // At most one run opened per page load, no matter how many times this page
    // remounts and no matter which trigger opened it. See `tourOpenedThisLoad`.
    if (tourOpenedThisLoad) return;

    // `shouldAutoOpen`, not `hasSeenTour`: a visitor who wandered off mid-tour
    // is offered it once more, resuming at the beat they left.
    if (!shouldAutoOpen(readProgress())) return;
    const tid = window.setTimeout(() => {
      // Re-checked inside the timer because a manual `↺ recorrido` can land in
      // the 450ms window: it opens through `openTour` without re-running this
      // effect, so the timer stays armed, and the visitor asking for the tour
      // means the automatic offer is no longer wanted. A deep link cannot land
      // here — `parseTourParam` is read once at the top of this effect, so a
      // link is only ever honoured by a fresh mount, and mounting runs the
      // previous effect's cleanup (`clearTimeout(tid)`) before anything else.
      if (tourOpenedThisLoad) return;
      if (!shouldAutoOpen(readProgress()) || useTourStore.getState().open) return;
      openTour({ kind: "auto" });
    }, 450);
    return () => window.clearTimeout(tid);
  }, [openTour]);

  const reopenTour = () => {
    resetToRegion();
    openTour({ kind: "manual" });
  };

  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    const iso = unknownAtlasIso(pathname);
    if (iso) track("route_error", { kind: "unknown_atlas_iso", path: pathname, iso, title: "Atlas" });
  }, [pathname]);

  const country = countryIso ? countryByIso(countryIso) ?? null : null;
  // A focused state resolves to its ADM1 unit; when set, the right pane shows
  // StateOverviewSection (parity with the country view) and "back" steps to the
  // country before LATAM. Falls back to country view if the code is unknown.
  const stateUnit = countryIso && stateCode ? findAdminUnit(countryIso, stateCode) ?? null : null;
  const selectCountryFn = selectCountry;
  const backOne = stateUnit && countryIso
    ? () => selectCountryFn(countryIso)
    : resetToRegion;

  // Opening a country has to land the reader at the TOP of that country's page.
  // The right pane is its own scroll container and now stays mounted across
  // country switches (both /atlas and /atlas/<iso> resolve to the same match, so
  // the map never rebuilds), which means without this the next profile opens at
  // whatever offset the previous one was left at — halfway down a stranger's
  // indicators.
  const contentPaneRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    contentPaneRef.current?.scrollTo({ top: 0 });
  }, [countryIso, stateCode, openParameter]);

  // Pane width (desktop only) — when a country is selected, map shrinks to
  // 30% so right panel (overview + news + grid) gets 70% of the screen.
  const mapBasis = country || paneEngaged ? "30%" : "55%";
  const contentBasis = country || paneEngaged ? "70%" : "45%";

  // Geography reference passed to ParameterPage. ISO3 / ISO 3166-2 / "LATAM".
  const geoRef = stateCode && countryIso
    ? `${countryIso}-${stateCode}`
    : countryIso ?? REGION_GEO_ID;

  const detailParam = openParameter ? paramBySlug(openParameter) : null;

  if (isMobile) {
    return (
      <MobileAtlas
        country={country}
        countryIso={countryIso}
        stateUnit={stateUnit}
        zoomLevel={zoomLevel}
        geoRef={geoRef}
        detailParam={detailParam}
        openParameter={openParameter}
        sheetSnap={sheetSnap}
        onSelectCountry={selectCountry}
        onResetRegion={resetToRegion}
        onBackOne={backOne}
        onCloseParameter={closeParameter}
        t={t}
        lang={lang}
      />
    );
  }

  return (
    <div className="h-[100svh] overflow-hidden flex flex-col">
      <TopNav
        crumb={
          <span className="flex items-center gap-2">
            <Breadcrumb />
            {detailParam && (
              <button
                onClick={closeParameter}
                className="font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
              >
                ← {country ? countryName(country.iso3, lang) : t("routes-atlas.profile_fallback")}
              </button>
            )}
          </span>
        }
        extras={
          <button
            type="button"
            onClick={reopenTour}
            className="font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors leading-none"
          >
            {t("components-tour.link")}
          </button>
        }
      />

      <main className="flex-1 flex flex-col md:flex-row min-h-0 md:h-[calc(100svh-3rem)]">
        {/* Map pane */}
        <section
          data-tour="map"
          className="pane-transition relative shrink-0 border-[var(--hairline)] h-full md:border-r"
          style={{ flexBasis: mapBasis, width: "100%" }}
        >
          <MapPane
            focusedIso={countryIso}
            onSelectCountry={(iso3) => selectCountry(iso3)}
            dimmed={!!country}
          />
          <div className="pointer-events-none absolute top-3 left-3 z-10 bg-[var(--bg)]/80 border border-[var(--hairline)] px-3 py-2 backdrop-blur-sm">
            <div className="kicker text-[var(--accent)]">{t("atlas.geo.label")}</div>
            <div className="font-mono text-sm text-[var(--ink)] mt-0.5">
              {zoomLevel === "region" && t("atlas.geo.region")}
              {zoomLevel === "country" && country && `${countryName(country.iso3, lang)} (${country.iso3})`}
              {zoomLevel === "state" && country && `${countryName(country.iso3, lang)} · ${stateUnit ? stateUnit.name : t("atlas.geo.country_drilldown")}`}
            </div>
          </div>
          {country && (
            <button
              onClick={backOne}
              aria-label={stateUnit ? t("atlas.back_to_country") : t("atlas.back_to_latam")}
              style={{
                position: "absolute",
                top: 12,
                right: 12,
                zIndex: 30,
                background: "rgba(255, 255, 255, 0.9)",
                border: "1px solid var(--accent)",
                color: "var(--accent)",
                padding: "8px 12px",
                fontFamily: "JetBrains Mono, monospace",
                fontSize: 11,
                letterSpacing: "0.18em",
                textTransform: "uppercase",
                cursor: "pointer",
                backdropFilter: "blur(4px)",
                WebkitBackdropFilter: "blur(4px)",
                boxShadow: "0 0 12px rgba(17, 69, 126, 0.35)",
                minHeight: 44,
              }}
            >
              {stateUnit ? t("atlas.back_to_country") : t("atlas.back_to_latam")}
            </button>
          )}
        </section>

        {/* Right pane — fills full viewport height; either overview-grid mode or detail mode */}
        <section
          ref={contentPaneRef}
          className="pane-transition flex-1 min-h-0 min-w-0 overflow-y-auto bg-[var(--bg)]"
          style={{ flexBasis: contentBasis }}
        >
          {/* DETAIL MODE: parameter open → full-width ParameterPage */}
          {detailParam && country && (
            // min-h-full (not h-full): the sticky header below can only stay
            // pinned within its containing block's bounds. h-full caps that
            // block at one pane-height, so the header detaches ~where the
            // Indicadores block starts. min-h-full lets the block grow with
            // the content so the header stays pinned the whole scroll.
            <div className="min-h-full">
              <div className="px-5 py-3 border-b border-[var(--hairline)] flex items-center justify-between sticky top-0 bg-[var(--bg)]/95 backdrop-blur z-10">
                <div className="flex items-baseline gap-3 min-w-0">
                  <span className="font-mono text-[var(--accent)] text-base shrink-0">{detailParam.icon}</span>
                  <h2 className="text-[var(--ink)] text-lg font-medium tracking-tight truncate">{paramName(detailParam.slug, lang)}</h2>
                  <span className="kicker hidden sm:inline">· {countryName(country.iso3, lang)}</span>
                </div>
                <button
                  onClick={closeParameter}
                  className="kicker hover:text-[var(--accent)] transition-colors shrink-0"
                >
                  {t("atlas.parameter_close")}
                </button>
              </div>
              <Suspense fallback={<div className="px-5 py-4"><BlockSkeleton /></div>}>
                <ParameterPage parameterSlug={openParameter!} geographyId={geoRef} />
              </Suspense>
            </div>
          )}

          {/* STATE MODE: a subnational unit selected → full state overview parity */}
          {!detailParam && country && stateUnit && (
            <StateOverviewPane
              iso={country.iso3}
              stateCode={stateUnit.code}
              stateName={stateUnit.name}
              countryName={countryName(country.iso3, lang)}
            />
          )}

          {/* OVERVIEW MODE: country selected, no state, no parameter open */}
          {!detailParam && country && !stateUnit && (
            <CountryOverviewPane iso={country.iso3} countryName={countryName(country.iso3, lang)} />
          )}

          {/* REGION MODE: no country selected → the countries list is the page.
              The "10 dimensiones · LATAM" accordion grid that used to sit below
              it was removed: the portada is a
              way into a country, and the ten ejes belong to the country page it
              opens. Rendered twice — this branch and the mobile sheet — so both
              had to go. `atlas.dimensions_open_hint` (country mode) stays. */}
          {!country && (
            <div className="px-4 sm:px-5 py-4">
              <div className="mb-4">
                <div className="kicker">{t("atlas.region_view")}</div>
                <h2 className="text-[var(--ink)] text-xl font-medium tracking-tight mt-1">
                  {t("atlas.region_title")}
                </h2>
                <div className="kicker mt-1 text-[var(--ink-3)]">
                  {t("atlas.region_hint")}
                </div>
              </div>
              <RegionalHeadlineStrip className="mb-2" />
              <p className="text-[10px] leading-relaxed text-[var(--ink-4)] max-w-[820px] mb-4">
                {t("atlas_ui.headline.method_note")}
              </p>
              <div data-tour="countries">
                <CountriesList onSelect={(iso3) => selectCountry(iso3)} t={t} lang={lang} />
              </div>
            </div>
          )}
        </section>
      </main>

    </div>
  );
}

/* ─── Mobile rendering ───────────────────────────────────────────────────
 *
 * Apple-Maps / Citymapper layout: the SVG map fills the entire viewport
 * and stays put; content rides as a draggable bottom-sheet that snaps to
 * peek / half / full above the MobileNav.
 *
 * Layering (top → bottom):
 *   - TopNav (sticky, z-50)
 *   - "Back to LATAM" floating chip (z-30, shown when a country is set
 *     AND the sheet is not at 'full')
 *   - AtlasSheet (z-30, fixed inset-x-0, bottom above MobileNav)
 *   - MapPane (fixed inset-0, behind everything; tappable behind the sheet
 *     at peek + half snaps because the sheet doesn't block the visible
 *     map area)
 *   - MobileNav (fixed bottom, z-40 — outside this component, lives in
 *     the root layout)
 */
function MobileAtlas({
  country,
  countryIso,
  stateUnit,
  zoomLevel,
  geoRef,
  detailParam,
  openParameter,
  sheetSnap,
  onSelectCountry,
  onResetRegion,
  onBackOne,
  onCloseParameter,
  t,
  lang,
}: {
  country: ReturnType<typeof countryByIso> | null;
  countryIso: string | null;
  stateUnit: ReturnType<typeof findAdminUnit> | null;
  zoomLevel: "region" | "country" | "state";
  geoRef: string;
  detailParam: ReturnType<typeof paramBySlug> | null;
  openParameter: string | null;
  sheetSnap: "peek" | "half" | "full";
  onSelectCountry: (iso3: string) => void;
  onResetRegion: () => void;
  onBackOne: () => void;
  onCloseParameter: () => void;
  t: (k: string, p?: Record<string, string | number>) => string;
  lang: Lang;
}) {
  // The geography readout only earns its corner once a country is open. In the
  // region view it repeated the sheet header ("Vista regional · América Latina
  // y el Caribe", "25 países" right under it) and sat on top of Mexico, the
  // first thing the fitted map draws in that corner.
  const showGeoChip = !!country;
  const { bandProbeRef, chipRef, backRef, insets } = useMapBandInsets(sheetSnap, showGeoChip);

  // Sheet header content depends on which mode the page is in.
  const sheetKicker =
    detailParam && country
      ? `${countryName(country.iso3, lang)} · ${t("routes-atlas.parameter_fallback")}`
      : stateUnit && country
        ? countryName(country.iso3, lang)
        : country
          ? t("atlas.geo.country_drilldown")
          : t("atlas.region_view");
  const sheetTitle = detailParam
    ? paramName(detailParam.slug, lang)
    : stateUnit
      ? stateUnit.name
      : country
        ? countryName(country.iso3, lang)
        : t("atlas.region_title");
  const sheetHeaderRight = detailParam ? (
    <button
      type="button"
      onClick={(e) => {
        // Don't let the tap reach the handle's onClick (peek<->half toggle).
        e.stopPropagation();
        onCloseParameter();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      aria-label={t("atlas.parameter_close")}
      className="kicker hover:text-[var(--accent)] transition-colors"
    >
      ← {country ? countryName(country.iso3, lang) : t("atlas.parameter_close")}
    </button>
  ) : null;

  return (
    <div className="relative h-[100svh] overflow-hidden">
      <TopNav
        crumb={
          <span className="flex items-center gap-2">
            <Breadcrumb />
            {detailParam && (
              <button
                onClick={onCloseParameter}
                className="font-mono text-[10px] tracking-[0.18em] uppercase text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
              >
                ← {country ? countryName(country.iso3, lang) : t("routes-atlas.profile_fallback")}
              </button>
            )}
          </span>
        }
      />

      {/* Map fills the whole viewport, behind everything else. Fixed so it
          never reflows while the sheet drags. It still paints behind the
          sheet, but its framing is fitted to the band the sheet leaves
          visible (`frameInsets`), so LATAM is whole above the sheet at every
          snap instead of centred behind it. */}
      <div className="fixed inset-0 z-0 bg-[var(--bg)]">
        <MapPane
          focusedIso={countryIso}
          onSelectCountry={(iso3) => onSelectCountry(iso3)}
          dimmed={!!country}
          frameInsets={insets}
        />
      </div>

      {/* The band between the TopNav and the tab bar, in CSS so rem and the
          safe-area insets resolve exactly as they do for those two bars. Never
          painted; `useMapBandInsets` reads its box. */}
      <div
        ref={bandProbeRef}
        aria-hidden="true"
        className="pointer-events-none invisible fixed inset-x-0 top-[calc(3rem+env(safe-area-inset-top,0px))] bottom-[calc(3rem+env(safe-area-inset-bottom,0px))]"
      />

      {/* Geography readout — top-left over the map. Doesn't intercept taps. */}
      {showGeoChip && (
        <div ref={chipRef} className="pointer-events-none fixed top-[calc(3rem+env(safe-area-inset-top,0px)+0.5rem)] left-3 z-20 bg-[var(--bg)]/80 border border-[var(--hairline)] px-3 py-2 backdrop-blur-sm">
          <div className="kicker text-[var(--accent)]">{t("atlas.geo.label")}</div>
          <div className="font-mono text-sm text-[var(--ink)] mt-0.5">
            {zoomLevel === "region" && t("atlas.geo.region")}
            {zoomLevel === "country" && country && `${countryName(country.iso3, lang)} (${country.iso3})`}
            {zoomLevel === "state" && country && `${countryName(country.iso3, lang)} · ${stateUnit ? stateUnit.name : t("atlas.geo.country_drilldown")}`}
          </div>
        </div>
      )}

      {/* Floating "Back" chip — steps state→country→LATAM. Hidden at the 'full'
          sheet snap (the map is behind the sheet there, so it'd be useless). */}
      {country && sheetSnap !== "full" && (
        <button
          ref={backRef}
          onClick={onBackOne}
          aria-label={stateUnit ? t("atlas.back_to_country") : t("atlas.back_to_latam")}
          // Not `.tap-target`: that global (unlayered) rule sets
          // `position: relative`, which beats the `fixed` utility, so the chip
          // fell into normal flow under the geography readout instead of
          // pinning top-right. Same 44px minimum, spelled out.
          className="fixed top-[calc(3rem+env(safe-area-inset-top,0px)+0.5rem)] right-3 z-20 inline-flex items-center justify-center min-h-[44px] min-w-[44px] touch-manipulation bg-[var(--bg)]/80 border border-[var(--hairline)] hover:opacity-70 transition-opacity"
        >
          <span
            style={{ color: "var(--ink)" }}
            className="px-2.5 py-1 font-mono text-[10.5px] uppercase tracking-[0.16em]"
          >
            {stateUnit ? t("atlas.back_to_country") : t("atlas.back_to_latam")}
          </span>
        </button>
      )}

      <AtlasSheet
        kicker={sheetKicker}
        title={sheetTitle}
        headerRight={sheetHeaderRight}
        ariaLabel={sheetTitle}
      >
        {/* DETAIL MODE: parameter open → ParameterPage */}
        {detailParam && country && openParameter && (
          <Suspense fallback={<div className="px-5 py-4"><BlockSkeleton /></div>}>
            <ParameterPage parameterSlug={openParameter} geographyId={geoRef} />
          </Suspense>
        )}

        {/* OVERVIEW MODE: country (or state) selected, no parameter open */}
        {!detailParam && country && (
          <div className="px-5 py-4 space-y-4">
            {stateUnit ? (
              <StateOverviewSection iso={country.iso3} stateCode={stateUnit.code} />
            ) : (
              <CountryOverviewSection iso={country.iso3} />
            )}
            <CountryActionsStrip iso={country.iso3} />
            <div>
              <div className="kicker mb-2 text-[var(--ink-3)]">{t("atlas.dimensions_open_hint")}</div>
              <div className="grid grid-cols-1 gap-3">
                {PARAMETERS.map((p) => (
                  <ParameterAccordion
                    key={p.slug}
                    parameterSlug={p.slug}
                    geographyId={geoRef}
                    label={paramName(p.slug, lang)}
                    icon={p.icon}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* REGION MODE: no country selected → the countries list is the page.
            The LATAM "10 dimensiones" accordion grid was removed here too — see
            the desktop branch; deleting only one viewport leaves it live on the
            other. */}
        {!country && (
          <div className="px-5 py-4">
            <div className="mb-4">
              <div className="kicker mt-1 text-[var(--ink-3)]">
                {t("atlas.region_hint")}
              </div>
            </div>
            <RegionalHeadlineStrip className="mb-2" />
            <p className="text-[10px] leading-relaxed text-[var(--ink-4)] max-w-[820px] mb-4">
              {t("atlas_ui.headline.method_note")}
            </p>
            <CountriesList onSelect={(iso3) => onSelectCountry(iso3)} t={t} lang={lang} />
          </div>
        )}
      </AtlasSheet>
    </div>
  );
}

/**
 * The px insets that frame the mobile map into the band the reader can see:
 * below the TopNav (and below the geography chip / back button when they are
 * up, so neither sits on the framed country), above the sheet at its current
 * snap plus the tab bar. At 'full' the sheet covers the map, so the 'half'
 * framing is kept and closing the sheet does not re-tween the map twice.
 *
 * The sheet's height is the same `SNAP_VH × innerHeight` AtlasSheet computes,
 * and the bars come from the CSS probe, so the band matches what is painted.
 */
const MAP_BAND_GAP_PX = 8;
function useMapBandInsets(sheetSnap: "peek" | "half" | "full", chipShown: boolean) {
  const bandProbeRef = useRef<HTMLDivElement | null>(null);
  const chipRef = useRef<HTMLDivElement | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
  const [insets, setInsets] = useState<{ top: number; bottom: number } | null>(null);

  useEffect(() => {
    const measure = () => {
      const probe = bandProbeRef.current;
      if (!probe) return;
      const band = probe.getBoundingClientRect();
      const vh = window.innerHeight;
      const snap = sheetSnap === "full" ? "half" : sheetSnap;
      const sheetPx = (SNAP_VH[snap] / 100) * vh;
      let top = band.top;
      for (const el of [chipRef.current, backRef.current]) {
        if (el) top = Math.max(top, el.getBoundingClientRect().bottom);
      }
      const next = {
        top: top + MAP_BAND_GAP_PX,
        bottom: vh - band.bottom + sheetPx + MAP_BAND_GAP_PX,
      };
      setInsets((prev) =>
        prev && Math.abs(prev.top - next.top) < 1 && Math.abs(prev.bottom - next.bottom) < 1
          ? prev
          : next,
      );
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
    };
  }, [sheetSnap, chipShown]);

  return { bandProbeRef, chipRef, backRef, insets };
}

/**
 * Desktop right-pane wrapper for country overview mode.
 *
 * Renders CountryOverviewSection and a thin sticky bar (country name +
 * composite score) that appears once the resumen anchor scrolls past 80px.
 * Detection uses IntersectionObserver (no scroll-event listeners to keep
 * scrolling cheap).
 */
function CountryOverviewPane({ iso, countryName }: { iso: string; countryName: string }) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [showSticky, setShowSticky] = useState(false);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => setShowSticky(!entry.isIntersecting),
      { rootMargin: "-80px 0px 0px 0px", threshold: 0 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [iso]);

  // Reset visibility when country changes (avoid flash of previous sticky state)
  useEffect(() => {
    setShowSticky(false);
  }, [iso]);

  const score = compositeScore(iso);

  return (
    <div className="relative">
      <div
        className={`sticky top-0 z-20 bg-[var(--bg)]/95 backdrop-blur border-b border-[var(--hairline)] transition-opacity duration-150 ${
          showSticky ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        aria-hidden={!showSticky}
      >
        <div className="px-5 py-2 flex items-baseline justify-between gap-3">
          <div className="flex items-baseline gap-3 min-w-0">
            <span className="font-mono text-[10px] tracking-[0.22em] uppercase text-[var(--ink-3)]">{iso}</span>
            <span className="text-[14px] text-[var(--ink)] tracking-tight truncate">{countryName}</span>
          </div>
          <span className="font-mono text-[13px] tabular-nums text-[var(--accent)]">{score}</span>
        </div>
      </div>
      <div ref={sentinelRef} aria-hidden="true" className="h-px w-px absolute top-[80px]" />
      <div data-tour="country-overview" className="px-4 sm:px-5 py-4">
        <CountryOverviewSection iso={iso} />
        <div className="mt-4">
          <CountryActionsStrip iso={iso} />
        </div>
      </div>
    </div>
  );
}

/**
 * Desktop right-pane wrapper for STATE overview mode. Mirrors
 * CountryOverviewPane: a thin sticky bar (country ISO · state name) appears once
 * the resumen anchor scrolls past 80px.
 */
function StateOverviewPane({
  iso,
  stateCode,
  stateName,
  countryName,
}: {
  iso: string;
  stateCode: string;
  stateName: string;
  countryName: string;
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [showSticky, setShowSticky] = useState(false);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => setShowSticky(!entry.isIntersecting),
      { rootMargin: "-80px 0px 0px 0px", threshold: 0 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [iso, stateCode]);

  useEffect(() => {
    setShowSticky(false);
  }, [iso, stateCode]);

  return (
    <div className="relative">
      <div
        className={`sticky top-0 z-20 bg-[var(--bg)]/95 backdrop-blur border-b border-[var(--hairline)] transition-opacity duration-150 ${
          showSticky ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        aria-hidden={!showSticky}
      >
        <div className="px-5 py-2 flex items-baseline justify-between gap-3">
          <div className="flex items-baseline gap-3 min-w-0">
            <span className="font-mono text-[10px] tracking-[0.22em] uppercase text-[var(--ink-3)]">{iso}·{stateCode}</span>
            <span className="text-[14px] text-[var(--ink)] tracking-tight truncate">{stateName}</span>
          </div>
          <span className="font-mono text-[10px] text-[var(--ink-3)] truncate">{countryName}</span>
        </div>
      </div>
      <div ref={sentinelRef} aria-hidden="true" className="h-px w-px absolute top-[80px]" />
      <div className="px-4 sm:px-5 py-4">
        <StateOverviewSection iso={iso} stateCode={stateCode} />
        <div className="mt-4">
          <CountryActionsStrip iso={iso} />
        </div>
      </div>
    </div>
  );
}

function CountryActionsStrip({ iso }: { iso: string }) {
  const t = useT();
  const params = useAtlasStore((s) => s.openParameter);
  const qs = (path: string) => {
    const u = new URLSearchParams();
    u.set("country", iso);
    if (params) u.set("parameter", params);
    return `${path}?${u.toString()}`;
  };
  return (
    <div className="space-y-2 -mt-1 mb-1">
      <CountrySurfaceStrip iso={iso} />
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/enviar-piloto"
          search={{ country: iso, parameter: params ?? undefined } as never}
          className="kicker border border-[var(--hairline)] px-2 py-1 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
        >
          ✚ {t("nav.send_pilot")}
        </Link>
        <a
          href={qs("/personas")}
          className="kicker border border-[var(--hairline)] px-2 py-1 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
        >
          ◌ {t("nav.region")} → {iso}
        </a>
        <Link
          to="/estrategia"
          search={{ country: iso } as never}
          className="kicker border border-[var(--hairline)] px-2 py-1 hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
        >
          ⇄ {t("nav.estrategia_pathway")}
        </Link>
        <CountryBriefButton iso={iso} />
      </div>
    </div>
  );
}

function CountriesList({ onSelect, t, lang }: { onSelect: (iso3: string) => void; t: (k: string, p?: Record<string, string | number>) => string; lang: Lang }) {
  return (
    <div>
      <div className="kicker mb-2">{t("atlas.countries_count", { n: COUNTRIES.length })}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
        {[...COUNTRIES]
          .sort((a, b) => countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang)))
          .map((c) => (
          <button
            key={c.iso3}
            onClick={() => onSelect(c.iso3)}
            className="text-left border border-[var(--hairline)] hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 group"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[13px] text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
                {countryName(c.iso3, lang)}
              </span>
              <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">{c.iso3}</span>
            </div>
            <div className="kicker mt-0.5 text-[var(--ink-3)] truncate">
              {REGION_LABEL_KEY[c.region] ? t(REGION_LABEL_KEY[c.region]) : c.region}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
