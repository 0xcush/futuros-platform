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
 * CountryHeadlineStrip — the per-country analogue of RegionalHeadlineStrip.
 *
 * A compact, data-forward row of cited headline figures for the focused
 * country, surfaced at the top of the country overview (resumen section). It
 * answers the "data-forward, no data buried in prose" rule: instead of leaving
 * the country's real numbers one click deep on the parameter page, it pulls six
 * lead indicators — spanning the Futuros pillars, including the newly-deepened
 * seguridad (homicidios) and cohesión (desigualdad) — into scannable callouts.
 *
 * Every value is read from an already-cited baked cell
 * (/data/parameter-cache/<slug>__<iso>.json) and rendered through <Traced/>, so
 * each carries its citation_id anchor (source chip + click-to-trace deep link)
 * and nothing is hardcoded — the check:traced gate stays green by construction.
 * Indicators absent for a given country are dropped, never faked.
 *
 * Each tile also prints the as-of year of its own figure (<VintageBadge/>),
 * amber past the platform's two-year rule. Before that, the strip published a
 * 2014 R&D observation for Ecuador flush against 2025 GDP with no way to tell
 * them apart.
 */

interface FeaturedStat {
  /** parameter-cache slug (file is `<slug>__<iso>.json`) */
  slug: string;
  /** indicator id within that cell's payload.indicators[] */
  indicatorId: string;
  /** short uppercase mono label override (kept terse for the strip) */
  labelKey: string;
}

// Six high-signal country figures spanning the Futuros pillars. Each maps to the
// lead indicator of its cell; ids are stable in the baked data and present for
// (nearly) all 25 countries — the strip filters any that are missing.
//
// Where the same observation is baked from several providers, the headline slot
// takes the FRESHEST one that still measures the same thing:
//   · homicidios  — `unsdg_homicide` (UNODC, 2024 for 22 of 25) instead of the
//     World Bank mirror `vc_ihr_psrc_p5`, frozen at 2023. Same definition, same
//     unit; for Ecuador the difference is 45.7 → 39.0.
//   · renovables  — `ember_renewables_pct_generation` (2024/2025, all 25)
//     instead of `eg_fec_rnew_zs`, whose World Bank series stops in 2020/2021
//     and is marked `source_not_updated`. NB the two are NOT the same measure:
//     Ember is share of ELECTRICITY GENERATION, the WB code is share of final
//     energy consumption — hence the separate `renew_elec` label.
//   · innovación  — `openalex_ai_works` (2025, all 25) instead of R&D-%-GDP,
//     which for Ecuador and Venezuela is a 2014 UNESCO figure with no newer
//     filing in WB, UIS or CEPALSTAT, and is missing entirely for five
//     countries. AI output is both fresher and closer to the initiative's
//     subject; R&D intensity stays available one click deep on the pillar page.
const FEATURED: FeaturedStat[] = [
  { slug: "trabajo-economia", indicatorId: "ny_gdp_pcap_cd", labelKey: "atlas_ui.headline.stat.gdp" },
  { slug: "salud", indicatorId: "sp_dyn_le00_in", labelKey: "atlas_ui.headline.stat.life" },
  { slug: "seguridad", indicatorId: "unsdg_homicide", labelKey: "atlas_ui.headline.stat.homicide" },
  { slug: "cohesion-social-inclusion", indicatorId: "wid_top10_pretax_income_share", labelKey: "atlas_ui.headline.stat.inequality" },
  { slug: "medio-ambiente-clima", indicatorId: "ember_renewables_pct_generation", labelKey: "atlas_ui.headline.stat.renew_elec" },
  { slug: "innovacion-soberania-tecnologica", indicatorId: "openalex_ai_works", labelKey: "atlas_ui.headline.stat.ai_pubs" },
];

interface CacheEnvelope {
  status?: string;
  payload?: ParameterPayload;
}

async function fetchCell(slug: string, iso: string): Promise<CacheEnvelope | null> {
  try {
    const r = await fetch(
      `/data/parameter-cache/${encodeURIComponent(slug)}__${encodeURIComponent(iso)}.json`,
    );
    if (!r.ok) return null;
    return (await r.json()) as CacheEnvelope;
  } catch {
    return null;
  }
}

export function CountryHeadlineStrip({ iso, className = "" }: { iso: string; className?: string }) {
  const t = useT();
  const { lang } = useLang();
  const { registerCitations } = useCitations();
  // Cache cells carry ES label/unit only; the baked metrics registry supplies
  // label_en/label_pt + unit_en/unit_pt, so "76.4 años" reads "76.4 years" in
  // EN and "76,4 anos" in PT. ES fallback when a metric is unregistered.
  const l10n = useMetricL10n();

  const results = useQueries({
    queries: FEATURED.map((f) => ({
      queryKey: ["parameter-cache", f.slug, iso] as const,
      queryFn: () => fetchCell(f.slug, iso),
      staleTime: Infinity,
      gcTime: Infinity,
      retry: false,
    })),
  });

  // Country overview does not preload these pillar cells into the citation
  // registry — register them here so every strip figure resolves to a corpus
  // (solid blue) deep-link instead of a dangling dotted underline.
  const loadedKey = results.map((r) => r.dataUpdatedAt).join("|");
  const cites = useMemo(
    () => results.flatMap((r) => r.data?.payload?.citations ?? []),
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
  // shell, so the overview never shows dead space.
  if (stats.length === 0) return null;

  return (
    <div
      className={`border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] ${className}`}
      aria-label={t("atlas_ui.headline.country_kicker")}
    >
      <div className="flex items-stretch divide-x divide-[var(--hairline)] overflow-x-auto">
        {stats.map(({ f, ind }) => {
          const { label, unit } = l10n(ind.id, ind.label, ind.unit);
          return (
            <div key={f.slug} className="flex-1 min-w-[7.5rem] px-2.5 py-2">
              <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono truncate">
                {t(f.labelKey)}
              </div>
              <div className="text-[var(--ink)] text-xs font-mono mt-0.5 flex items-baseline gap-1.5">
                <Traced
                  cite={ind.citation_id}
                  display={fmtNumber(ind.value, unit, lang)}
                  unit={unit}
                  geography={iso}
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
