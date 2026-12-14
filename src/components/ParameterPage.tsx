import { useEffect, useState } from "react";
import type { ParameterPayload } from "../types/parameter";
import { fetchParameter, type ParameterFetchResult } from "../lib/api";
import { useCitations } from "./citations/CitationDrawer";
import { useLang, useT } from "../i18n/I18nProvider";
import { countryName, paramName, pickLocalized } from "../lib/localize-geo";
import { staggerStyle } from "../lib/motion";
import { BlockErrorBoundary, BlockSkeleton } from "./blocks/Block";
import { OverviewBlock } from "./blocks/OverviewBlock";
import { IndicatorsBlock } from "./blocks/IndicatorsBlock";
import { HeatmapBlock } from "./blocks/HeatmapBlock";
import { ComparisonBlock } from "./blocks/ComparisonBlock";
import { TrendsBlock } from "./blocks/TrendsBlock";
import { GovernanceBlock } from "./blocks/GovernanceBlock";
import { RegulationBlock } from "./blocks/RegulationBlock";
import { CorrelationsBlock } from "./blocks/CorrelationsBlock";
import { SimulatorBlock } from "./blocks/SimulatorBlock";
import { SourcesBlock } from "./blocks/SourcesBlock";
import { NewsfeedBlock } from "./blocks/NewsfeedBlock";
import { SignalsBlock } from "./blocks/SignalsBlock";
import { PilotsForParam } from "./pilot/PilotsForParam";

/**
 * Parameter page — the 10-block layout for a (parameter_slug, geography_id).
 *
 *  Block order (top to bottom):
 *    1. Overview     — LLM summary + confidence + citation chips
 *    2. Indicators   — 8–15 sparkline tiles
 *    3. Heatmap      — geographic comparison (Mapbox, d3 fallback)
 *    4. Comparison   — bar strip (OECD / SEA / world / regional best & worst)
 *    5. Trends       — brushable time series with event markers
 *    6. Governance   — ministry / regulator / civil-society + capture-risk badge
 *    7. Correlations — radar of cross-parameter r, click-to-scatter
 *    8. Simulator    — sliders + Monte Carlo + Generate Narrative + pilot sidebar
 *    9. Sources      — deduplicated citations (last-verified)
 *   10. Newsfeed     — recent qualitative items, ES-only, auto-refresh 60s
 *
 *  Each block:
 *    - sits in its own ErrorBoundary (one block failing doesn't break the others)
 *    - fades in staggered (80ms) on initial mount, respects prefers-reduced-motion
 *    - renders skeleton while payload loads
 *
 *  Quarantine: when payload.quarantine === true, a yellow banner is shown above.
 */
export function ParameterPage({
  parameterSlug,
  geographyId,
}: {
  parameterSlug: string;
  geographyId: string;
}) {
  const t = useT();
  const { registerCitations } = useCitations();
  const [result, setResult] = useState<ParameterFetchResult | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setError(null);
    fetchParameter(parameterSlug, geographyId)
      .then((r) => {
        if (cancelled) return;
        setResult(r);
        registerCitations(r.payload.citations);
      })
      .catch((e) => !cancelled && setError(e));
    return () => { cancelled = true; };
  }, [parameterSlug, geographyId, reloadKey, registerCitations]);

  const payload: ParameterPayload | null = result?.payload ?? null;

  if (error) {
    return (
      <div className="px-4 sm:px-6 py-4 sm:py-6">
        <div className="panel p-4 sm:p-5 border-bad/40">
          <h2 className="text-sm text-bad mb-2">{t("block.error")}</h2>
          <pre className="text-xs text-ink-mute font-mono whitespace-pre-wrap">{error.message}</pre>
          <button
            className="mt-3 text-xs px-3 py-1 border border-line rounded hover:bg-bg-soft"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            {t("common.retry")}
          </button>
        </div>
      </div>
    );
  }

  if (!payload) {
    return <ParameterPageSkeleton />;
  }

  return (
    <div data-tour="parameter-block" className="px-4 sm:px-6 py-4 sm:py-6 max-w-[1280px] mx-auto" key={`${parameterSlug}|${geographyId}`}>
      <PageHeader payload={payload} />
      {result?.status === "not_generated" && result?.source === "mock" && <NotGeneratedBanner />}
      {result?.status === "quarantined" && <QuarantineBanner reason={result.quarantineReason} />}
      {result?.status === "ready" && payload.quarantine && <QuarantineBanner />}

      {/* Block grid. Use one CSS column on mobile; 12-col on desktop with explicit spans. */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <BlockSlot index={0} className="lg:col-span-12">
          <BlockErrorBoundary label="overview"><OverviewBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={1} className="lg:col-span-12">
          <BlockErrorBoundary label="indicators"><IndicatorsBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={2} className="lg:col-span-12">
          <BlockErrorBoundary label="heatmap"><HeatmapBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={3} className="lg:col-span-12">
          <BlockErrorBoundary label="comparison"><ComparisonBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={4} className="lg:col-span-12">
          <BlockErrorBoundary label="trends"><TrendsBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={5} className="lg:col-span-12">
          <BlockErrorBoundary label="governance"><GovernanceBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={6} className="lg:col-span-12">
          <BlockErrorBoundary label="regulation">
            <RegulationBlock parameterSlug={parameterSlug} geographyId={geographyId} />
          </BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={7} className="lg:col-span-12">
          <BlockErrorBoundary label="correlations"><CorrelationsBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={8} className="lg:col-span-12">
          <BlockErrorBoundary label="simulator"><SimulatorBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={9} className="lg:col-span-12">
          <BlockErrorBoundary label="pilots-for-param">
            <PilotsForParam
              parameterSlug={parameterSlug}
              countryIso3={geographyIso3FromId(geographyId)}
              limit={6}
            />
          </BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={10} className="lg:col-span-12">
          <BlockErrorBoundary label="signals"><SignalsBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={11} className="lg:col-span-12">
          <BlockErrorBoundary label="newsfeed"><NewsfeedBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>

        <BlockSlot index={12} className="lg:col-span-12">
          <BlockErrorBoundary label="sources"><SourcesBlock payload={payload} /></BlockErrorBoundary>
        </BlockSlot>
      </div>
    </div>
  );
}

/** Extract ISO3 from a geography_id like "BOL", "BOL-LP", or "LATAM". */
function geographyIso3FromId(id: string): string | undefined {
  if (!id || id === "LATAM") return undefined;
  const head = id.split("-")[0];
  if (head && /^[A-Z]{3}$/.test(head)) return head;
  return undefined;
}

/**
 * Localized page title.
 *
 * `payload.geography_label` / `payload.parameter_label` are ES-only in every one of the
 * 260 baked cells — no `_en` / `_pt` sibling exists to read — so this <h1> used to render
 * "Brasil · Educación" directly under a sticky header that atlas.tsx had already localized
 * to "Brazil · Education". Rebuild both names client-side from the same registries the
 * sticky header uses (countryName / paramName, ES fallback built in) instead of waiting on
 * a data re-bake; the payload strings stay as the last-resort fallback.
 */
function PageHeader({ payload }: { payload: ParameterPayload }) {
  const t = useT();
  const { lang } = useLang();

  const iso3 = /^[A-Z]{3}$/.test(payload.geography_id) ? payload.geography_id : "";
  // countryName() returns "" for a non-country id (LATAM has no ISO3 row), so the
  // region title and then the payload's own label back it up — never undefined/empty.
  const geographyLabel =
    (iso3 && countryName(iso3, lang)) ||
    (payload.geography_id === "LATAM" ? t("atlas.region_title") : "") ||
    payload.geography_label ||
    payload.geography_id;
  // The payload's ES string stays the base — it and the registry name agree for 9 of the 10
  // parameters, but `trabajo-economia` is baked as "Trabajo y Economía" where the registry
  // says "Economía", and the Spanish string is not changed here. EN/PT read the registry sibling.
  const parameterLabel = pickLocalized(
    {
      label: payload.parameter_label,
      label_en: paramName(payload.parameter, "en"),
      label_pt: paramName(payload.parameter, "pt"),
    },
    "label",
    lang,
  );

  return (
    <header className="mb-5 flex items-baseline justify-between flex-wrap gap-2">
      <div>
        <div className="text-xs text-ink-dim font-mono uppercase tracking-wide">
          {t(`page.geography_level.${payload.geography_level}`)} · {payload.geography_id}
        </div>
        <h1 className="text-2xl text-ink mt-1">
          {geographyLabel} · <span className="text-accent">{parameterLabel}</span>
        </h1>
      </div>
    </header>
  );
}

function QuarantineBanner({ reason }: { reason?: string } = {}) {
  const t = useT();
  return (
    <div className="mb-4 panel-soft border-warn/40 bg-warn-soft/40 px-4 py-3 text-xs text-warn flex items-center gap-3">
      <span aria-hidden>⚠</span>
      <span>
        {t("quarantine.banner")}
        {reason && <span className="text-ink-mute font-mono ml-2 text-[11px]">· {reason}</span>}
      </span>
    </div>
  );
}

function NotGeneratedBanner() {
  const t = useT();
  return (
    <div className="mb-4 panel-soft border-line bg-bg-soft px-4 py-3 text-xs text-ink-mute flex items-center gap-3">
      <span aria-hidden className="text-accent">◌</span>
      <span>
        {t("components-ParameterPage.not_generated_banner")}
      </span>
    </div>
  );
}

function BlockSlot({
  index,
  className,
  children,
}: {
  index: number;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`fade-stagger-item ${className ?? ""}`} style={staggerStyle(index)}>
      {children}
    </div>
  );
}

function ParameterPageSkeleton() {
  return (
    <div className="px-4 sm:px-6 py-4 sm:py-6 max-w-[1280px] mx-auto">
      <div className="skeleton w-64 h-8 mb-6" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-12"><BlockSkeleton height={120} /></div>
        <div className="lg:col-span-12"><BlockSkeleton height={220} /></div>
        <div className="lg:col-span-7"><BlockSkeleton height={260} /></div>
        <div className="lg:col-span-5"><BlockSkeleton height={260} /></div>
        <div className="lg:col-span-12"><BlockSkeleton height={260} /></div>
      </div>
    </div>
  );
}
