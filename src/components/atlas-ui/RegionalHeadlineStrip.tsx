import { useEffect, useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { Traced } from "@/components/Traced";
import { VintageBadge } from "@/components/VintageBadge";
import { useCitations } from "@/components/citations/CitationDrawer";
import { fmtNumber } from "@/lib/format";
import { useLang, useT } from "@/i18n/I18nProvider";
import { useMetricL10n } from "@/lib/metric-l10n";
import type { ParameterPayload } from "@/types/parameter";

/**
 * RegionalHeadlineStrip — a compact, data-forward row of cited LATAM-level
 * figures, surfaced at the top of the atlas right pane (and the top of the
 * mobile sheet).
 *
 * Every number is read out of an already-cited baked cell in
 * /data/parameter-cache/<slug>__LATAM.json and rendered through <Traced/>, so
 * each value carries its citation_id anchor (source chip + click-to-trace) and
 * nothing is hardcoded — the check:traced gate stays green by construction.
 *
 * Layout follows the Stat primitive: 9px uppercase mono label + mono value,
 * one tight row, no dead space — plus the as-of year of each figure
 * (<VintageBadge/>), amber past the platform's two-year rule.
 */

interface FeaturedStat {
  /** parameter-cache slug (file is `<slug>__LATAM.json`) */
  slug: string;
  /** indicator id within that cell's payload.indicators[] */
  indicatorId: string;
  /** short uppercase mono label override (kept terse for the strip) */
  labelKey: string;
}

// Four high-signal regional figures spanning the Futuros pillars. Each maps to
// the lead indicator of its LATAM cell; ids are stable in the baked data.
//
// The renewables slot reads Ember's 2025 share of electricity generation
// (67.3%) instead of the World Bank's `eg_fec_rnew_zs`, which this landing
// published undated at 34.2% — a 2020 observation the WB has since marked
// `source_not_updated`, roughly half the current figure. The
// two measure different denominators (electricity generated vs final energy
// consumed), hence the separate `renew_elec` label.
//
// OpenAlex AI output (2025) replaces R&D-%-GDP (2023 LATAM mean). Same slot as
// the country strip — R&D intensity stays one click deep on the pillar page.
const FEATURED: FeaturedStat[] = [
  { slug: "trabajo-economia", indicatorId: "ny_gdp_pcap_cd", labelKey: "atlas_ui.headline.stat.gdp" },
  { slug: "salud", indicatorId: "sp_dyn_le00_in", labelKey: "atlas_ui.headline.stat.life" },
  { slug: "innovacion-soberania-tecnologica", indicatorId: "openalex_ai_works", labelKey: "atlas_ui.headline.stat.ai_pubs" },
  { slug: "medio-ambiente-clima", indicatorId: "ember_renewables_pct_generation", labelKey: "atlas_ui.headline.stat.renew_elec" },
];

interface CacheEnvelope {
  status?: string;
  payload?: ParameterPayload;
}

async function fetchCell(slug: string): Promise<CacheEnvelope | null> {
  try {
    const r = await fetch(`/data/parameter-cache/${encodeURIComponent(slug)}__LATAM.json`);
    if (!r.ok) return null;
    return (await r.json()) as CacheEnvelope;
  } catch {
    return null;
  }
}

export function RegionalHeadlineStrip({ className = "" }: { className?: string }) {
  const t = useT();
  const { lang } = useLang();
  const { registerCitations } = useCitations();
  // LATAM cells carry ES label/unit only; the baked metrics registry supplies
  // label_en/label_pt + unit_en/unit_pt, so "76.4 años" reads "76.4 years" in
  // EN and "76,4 anos" in PT. ES fallback when a metric is unregistered.
  const l10n = useMetricL10n();

  const results = useQueries({
    queries: FEATURED.map((f) => ({
      queryKey: ["parameter-cache", f.slug, "LATAM"] as const,
      queryFn: () => fetchCell(f.slug),
      staleTime: Infinity,
      gcTime: Infinity,
      retry: false,
    })),
  });

  // Atlas never loaded these cells into CitationRegistryProvider — without
  // registerCitations every <Traced/> here rendered as a dangling (dotted)
  // reference even when citations.json already held the record.
  const loadedKey = results.map((r) => r.dataUpdatedAt).join("|");
  const cites = useMemo(
    () => results.flatMap((r) => r.data?.payload?.citations ?? []),
    // loadedKey is the stable "cells arrived" signal; results churns identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loadedKey],
  );
  useEffect(() => {
    if (cites.length) registerCitations(cites);
  }, [cites, registerCitations]);

  const stats = FEATURED.map((f, i) => {
    const payload = results[i].data?.payload;
    const ind = payload?.indicators?.find((x) => x.id === f.indicatorId);
    if (!ind || ind.value == null) return null;
    return { f, ind };
  }).filter((x): x is NonNullable<typeof x> => x != null);

  // Nothing resolved (offline / pre-bake) — render nothing rather than an empty
  // shell, so the pane never shows dead space.
  if (stats.length === 0) return null;

  // Recomposed rows instead of one squeezed row. The strip used to be a single
  // `flex` row of `flex-1 min-w-[7.5rem]` cells inside `overflow-x-auto`: on a
  // 390px phone the third value ran off the edge with nothing saying the row
  // scrolled, and in the 45% desktop pane the value + vintage pair of one cell
  // ran into its neighbour. Now: a 2×2 hairline grid wherever the strip is
  // narrow (phone sheet, desktop pane up to ~1600px), one row of N only once
  // the strip's OWN width can hold it (a container query, so the pane's 45/70%
  // basis decides, not the viewport). Labels wrap rather than truncate, and the
  // value + year pair wraps inside its cell, so nothing can collide or clip.
  //
  // `gap-px` over a hairline fill draws the inner dividers at any column count;
  // an odd last cell spans the row in the 2-up layout so no empty slot shows.
  const odd = stats.length % 2 === 1;
  return (
    <div
      className={`@container border border-[var(--hairline)] rounded-[2px] bg-[var(--hairline)] overflow-hidden ${className}`}
      aria-label={t("atlas_ui.headline.kicker")}
    >
      <div
        className="grid grid-cols-2 @xl:grid-cols-[repeat(var(--strip-n),minmax(0,1fr))] gap-px"
        style={{ "--strip-n": stats.length } as React.CSSProperties}
      >
        {stats.map(({ f, ind }, i) => {
          const { label, unit } = l10n(ind.id, ind.label, ind.unit);
          const spanRow = odd && i === stats.length - 1;
          return (
            <div
              key={f.slug}
              className={`min-w-0 bg-[var(--paper)] px-2.5 py-2 ${spanRow ? "col-span-2 @xl:col-span-1" : ""}`}
            >
              <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono leading-snug">
                {t(f.labelKey)}
              </div>
              <div className="text-[var(--ink)] text-xs font-mono mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
                <Traced
                  cite={ind.citation_id}
                  display={fmtNumber(ind.value, unit, lang)}
                  unit={unit}
                  geography="LATAM"
                  label={label}
                />
                <VintageBadge cell={ind} className="text-[9px] text-[var(--ink-3)]" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
