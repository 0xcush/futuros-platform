import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PilotCard, TIER_STATUS_VAR } from "@/components/pilot/PilotCard";
import type { PilotIndexEntry } from "@/components/pilot/PilotCard";
import { PilotFilters, defaultFilters, type FilterState } from "@/components/pilot/Filters";
import { TopNav } from "@/components/TopNav";
import { CompareBar } from "@/components/pilot/CompareBar";
import { useT, useLang } from "@/i18n/I18nProvider";
import { pilotName, pilotPitch } from "@/lib/pilot-i18n";
import { usePilotsIndex } from "@/lib/queries";
import {
  investmentTier,
  tierMeta,
  tierCounts,
  TIER_ORDER,
  TIER_RANK,
  type InvestmentTier,
} from "@/lib/investment-stage";
import { inBand, ticketBandCounts } from "@/lib/ticket-bands";
import { useIsMobile } from "@/lib/use-media-query";
import { EmptyState } from "@/components/ui/EmptyState";
import { MobileSheet } from "@/components/ui/MobileSheet";
import { haptic } from "@/lib/haptics";

export function PilotosIndexPage() {
  const t = useT();
  const { lang } = useLang();
  const { data: entries, isPending, isError, error, refetch } = usePilotsIndex();
  const [filters, setFilters] = useState<FilterState>(defaultFilters());
  const isMobile = useIsMobile();
  const [sheetOpen, setSheetOpen] = useState(false);

  const filtered = useMemo(() => {
    if (!entries) return [];
    // Tier-ranked: investment-ready leads, then in-development, then concept.
    // Stable within a tier so the baked order is preserved.
    return entries
      .filter((p) => matches(p, filters, lang))
      .map((p, i) => ({ p, i }))
      .sort((a, b) => {
        const d = TIER_RANK[investmentTier(a.p)] - TIER_RANK[investmentTier(b.p)];
        return d !== 0 ? d : a.i - b.i;
      })
      .map((x) => x.p);
  }, [entries, filters, lang]);

  // Counted over the whole index, not the filtered set, so the ticket ladder
  // does not shrink as the reader narrows other filters.
  const ticketCounts = useMemo(() => ticketBandCounts(entries ?? []), [entries]);

  const activeFilterCount = countActiveFilters(filters);

  const handleFiltersChange = (next: FilterState) => {
    haptic.tick();
    setFilters(next);
  };

  return (
    <div className="min-h-[100svh] bg-[var(--paper)] text-[var(--ink)]">
      <TopNav crumb={t("nav.pilots")} />

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4 p-4 md:p-6 pb-32 md:pb-24">
        {/* Desktop filter sidebar */}
        <div className="hidden lg:block">
          {/* While the index loads, PilotFilters would print "0 de 0" and
              offer filters over nothing: draw its silhouette instead
              (design review #11). */}
          {isPending ? (
            <FiltersSkeleton />
          ) : (
            <PilotFilters
              filters={filters}
              onChange={handleFiltersChange}
              total={entries?.length ?? 0}
              shown={filtered.length}
              ticketCounts={ticketCounts}
            />
          )}
        </div>

        <main>
          {/* Mobile filter trigger bar (sticky) */}
          {isMobile && (
            <div className="sticky top-0 z-20 -mx-4 px-4 py-2 bg-[var(--bg)]/95 backdrop-blur border-b border-[var(--hairline)] mb-3">
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="tap-target-block w-full justify-between gap-2 px-3 py-2 text-[11px] font-mono uppercase tracking-wider border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/60 rounded-[2px] transition-colors"
              >
                <span>
                  {t("pilots.short")} ·{" "}
                  {/* Until the index arrives there is nothing to count: a "0"
                      here read as "0 active pilots" (design review #11). */}
                  {isPending ? (
                    <span className="text-[var(--ink-3)]" aria-hidden>—</span>
                  ) : (
                    <span className={activeFilterCount > 0 ? "text-[var(--accent)]" : "text-[var(--ink-3)]"}>
                      {activeFilterCount} {t("routes-pilotos.filters_active_label")}
                    </span>
                  )}
                </span>
                <span aria-hidden className="text-[var(--ink-3)]">≡</span>
              </button>
            </div>
          )}

          {/* Catalog summary — leads with the investment-ready tier so the flat
              catalog reads as a funnel an IC can screen, not undifferentiated
              volume. Each chip toggles the stage filter. */}
          {entries && entries.length > 0 && (
            <CatalogSummary
              entries={entries}
              activeTier={filters.tier}
              onTier={(tier) =>
                handleFiltersChange({ ...filters, tier: filters.tier === tier ? "all" : tier })
              }
            />
          )}

          {isPending ? (
            <PilotGridSkeleton />
          ) : isError ? (
            <EmptyState
              glyph="⚠"
              kicker={t("routes-pilotos.error_kicker")}
              body={
                <>
                  <span className="font-mono text-[10px] block opacity-70 mb-1">
                    /data/pilots/_index.json · {String(error)}
                  </span>
                  {t("routes-pilotos.error_body")}
                </>
              }
              cta={
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="tap-bounce tap-target text-[10px] font-mono uppercase tracking-wider px-3 py-1.5 border border-[var(--accent)] text-[var(--accent-2)] hover:bg-[var(--accent-soft)] rounded-[2px]"
                >
                  {t("routes-pilotos.error_retry")}
                </button>
              }
            />
          ) : !entries || entries.length === 0 ? (
            <EmptyState
              glyph="◌"
              kicker={t("routes-pilotos.empty_kicker")}
              body={t("routes-pilotos.empty_body")}
              cta={
                <Link
                  to="/enviar-piloto"
                  className="tap-bounce tap-target inline-flex text-[10px] font-mono uppercase tracking-wider px-3 py-1.5 border border-[var(--accent)] text-[var(--accent-2)] hover:bg-[var(--accent-soft)] rounded-[2px]"
                >
                  {t("pilots.empty.cta")}
                </Link>
              }
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              glyph="◌"
              kicker={t("empty.no_results")}
              body={t("empty.no_results.body")}
              cta={
                <button
                  type="button"
                  onClick={() => {
                    haptic.tick();
                    setFilters(defaultFilters());
                  }}
                  className="tap-bounce tap-target text-[10px] font-mono uppercase tracking-wider px-3 py-1.5 border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent-2)] rounded-[2px]"
                >
                  {t("empty.clear_filters")}
                </button>
              }
            />
          ) : (
            <div
              data-tour="pilotos-grid"
              className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3"
            >
              {filtered.map((p) => (
                <PilotCard key={p.slug} p={p} />
              ))}
            </div>
          )}
        </main>
      </div>

      {/* Mobile filter sheet */}
      {isMobile && (
        <MobileSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title={t("routes-pilotos.filters_sheet_title")}>
          {isPending ? (
            <FiltersSkeleton />
          ) : (
            <PilotFilters
              filters={filters}
              onChange={handleFiltersChange}
              total={entries?.length ?? 0}
              shown={filtered.length}
              ticketCounts={ticketCounts}
            />
          )}
        </MobileSheet>
      )}

      <CompareBar />
    </div>
  );
}

/**
 * Investment-stage summary band. Renders the funnel (ready · in development ·
 * concept) as clickable counts above the grid, so the catalog's credibility
 * gradient is the first thing an investor reads.
 */
function CatalogSummary({
  entries,
  activeTier,
  onTier,
}: {
  entries: PilotIndexEntry[];
  activeTier: FilterState["tier"];
  onTier: (tier: InvestmentTier) => void;
}) {
  const t = useT();
  const counts = useMemo(() => tierCounts(entries), [entries]);

  return (
    <div className="mb-3 border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] p-2.5">
      <div className="flex items-center gap-1.5 flex-wrap">
        {TIER_ORDER.map((tier) => {
          const m = tierMeta(tier);
          const active = activeTier === tier;
          return (
            <button
              key={tier}
              type="button"
              onClick={() => onTier(tier)}
              title={t("pilots.tier.note")}
              aria-pressed={active}
              className={`tap-bounce flex items-baseline gap-1.5 px-2.5 py-1.5 rounded-[2px] border transition-colors ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                  : "border-[var(--hairline)] hover:border-[var(--accent)]/40"
              }`}
            >
              <span style={{ color: TIER_STATUS_VAR[tier] }} aria-hidden>{m.glyph}</span>
              <span className="font-mono text-sm text-[var(--ink)] tabular-nums">{counts[tier]}</span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
                {t(m.shortKey)}
              </span>
            </button>
          );
        })}
        <span className="ml-auto font-mono text-[10px] text-[var(--ink-3)] hidden sm:inline">
          {entries.length} · {t("pilots.summary.sorted")}
        </span>
      </div>
    </div>
  );
}

/**
 * Loading silhouette of this page: the summary band, then cards shaped like
 * PilotCard (design review #11). The shared CardGridSkeleton "pilot" variant
 * still draws the retired 4-stat grid and the global `.skeleton` 6px radius;
 * this one has PilotCard's sections — kicker row, the single status chip,
 * 2-line title, 2-line lead, the 2-column capex/ready stats above a hairline,
 * footer row — and keeps every corner at 2px (STYLE_GUIDE §1 Geometry).
 */
function PilotGridSkeleton() {
  return (
    <div aria-busy="true" role="presentation" aria-hidden>
      <div className="mb-3 border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] p-2.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          {["w-16", "w-32", "w-20"].map((w) => (
            <div key={w} className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-1.5">
              <Bone className={`h-5 ${w}`} />
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3">
            <div className="flex items-center justify-between mb-2 pr-7">
              <Bone className="h-2.5 w-20" />
              <Bone className="h-2.5 w-7" />
            </div>
            <Bone className="h-4 w-16 mb-2" />
            <Bone className="h-3.5 w-11/12 mb-1" />
            <Bone className="h-3.5 w-3/5 mb-2" />
            <Bone className="h-3 w-full mb-1" />
            <Bone className="h-3 w-4/5 mb-3" />
            <div className="grid grid-cols-2 gap-1 pt-2 border-t border-[var(--hairline-2)]">
              {[0, 1].map((c) => (
                <div key={c} className="space-y-1">
                  <Bone className="h-2 w-10" />
                  <Bone className="h-3 w-12" />
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between">
              <Bone className="h-2.5 w-16" />
              <Bone className="h-2.5 w-12" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Loading silhouette of the PilotFilters aside: same shell (paper, hairline,
 * 2px corners, p-3 / space-y-4), the count kicker as a bar instead of
 * "0 de 0", the search field, the stacked tier and eje rows, the country
 * select and the 4-column readiness row.
 */
function FiltersSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-hidden
      className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 space-y-4"
    >
      <div>
        <Bone className="h-2.5 w-28 mb-2" />
        <Bone className="h-8 w-full" />
      </div>
      {[4, 8].map((rows, g) => (
        <div key={g}>
          <Bone className="h-2.5 w-20 mb-1.5" />
          <div className="flex flex-col gap-1">
            {Array.from({ length: rows }, (_, i) => (
              <Bone key={i} className="h-6 w-full" />
            ))}
          </div>
        </div>
      ))}
      <div>
        <Bone className="h-2.5 w-16 mb-1.5" />
        <Bone className="h-7 w-full" />
      </div>
      <div>
        <Bone className="h-2.5 w-24 mb-1.5" />
        <div className="grid grid-cols-4 gap-1">
          {[0, 1, 2, 3].map((i) => (
            <Bone key={i} className="h-6 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}

/** A shimmer bar. Inline radius because the unlayered `.skeleton` rule (6px)
 *  outranks a Tailwind `rounded-*` utility. */
function Bone({ className }: { className: string }) {
  return <div className={`skeleton ${className}`} style={{ borderRadius: 2 }} />;
}

function matches(p: PilotIndexEntry, f: FilterState, lang: "es" | "en" | "pt"): boolean {
  if (f.tier !== "all" && investmentTier(p) !== f.tier) return false;
  if (f.ticket !== "all" && !inBand(p.capex_base_usd, f.ticket)) return false;
  if (f.parameter && p.parameter_primary !== f.parameter && !(p.parameter_tags ?? []).includes(f.parameter)) return false;
  if (f.country) {
    const all = [p.country_primary_iso3, ...(p.country_alternates_iso3 ?? [])];
    if (!all.includes(f.country)) return false;
  }
  if (f.readiness !== "all" && p.readiness !== f.readiness) return false;
  if (f.search.trim()) {
    const q = f.search.trim().toLowerCase();
    const haystack = `${pilotName(p, lang)} ${pilotPitch(p, lang)} ${p.name_es} ${p.pitch_es} ${p.owner}`.toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

function countActiveFilters(f: FilterState): number {
  let n = 0;
  if (f.tier !== "all") n++;
  if (f.ticket !== "all") n++;
  if (f.parameter) n++;
  if (f.country) n++;
  if (f.readiness !== "all") n++;
  if (f.search.trim()) n++;
  return n;
}
