import { useMemo } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQueries } from "@tanstack/react-query";
import { PageShell } from "@/components/PageShell";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/ListSkeleton";
import { useT, useLang } from "@/i18n/I18nProvider";
import { COUNTRIES, countryByIso, type Geography } from "@/data/geographies";
import { countryName } from "@/lib/localize-geo";
import {
  usePilotsIndex,
  useFinancingInstrumentsIndex,
} from "@/lib/queries";
import {
  buildCountryStrategy,
  type StrategyPilot,
  type StrategyInstrument,
} from "@/lib/strategy";
import { PositionHeader } from "@/components/strategy/PositionHeader";
import { HorizonSection } from "@/components/strategy/HorizonSection";
import { FinancingStack } from "@/components/strategy/FinancingStack";
import { RiskRegister } from "@/components/strategy/RiskRegister";
import { CapitalSummary } from "@/components/strategy/CapitalSummary";
import { StrategyMemoButton } from "@/components/export/StrategyMemoButton";

/**
 * /estrategia — Ruta País, the National AI-Readiness Strategy Workbench.
 *
 * `?country=ISO3` selects a country. With none → a region-grouped country
 * picker. With one → the full, sequenced, costed, cited pathway to 2035,
 * composed entirely by src/lib/strategy.ts (Phase 1). This route only fetches +
 * hydrates the inputs and lays out the synthesis; it never computes a figure.
 *
 * DATA: the flat pilots/_index.json is filtered to the selected
 * country, then ONLY those ~10–15 matched pilots are hydrated by fetching their
 * full per-pilot records (cached per slug) so the rich economics/risks/
 * bankability/citations blocks populate. Financing instruments come from their
 * index (which already carries sectors/tickets — no hydration needed).
 */

interface StrategySearch {
  country?: string;
}

const PARAM_COUNTRY = "country";

/** Hydrate just the matched pilots' full records, cached per slug. */
async function fetchPilotFull(slug: string): Promise<StrategyPilot | null> {
  const r = await fetch(`/data/pilots/${slug}.json`, { cache: "default" });
  if (!r.ok) return null;
  return (await r.json()) as StrategyPilot;
}

export function EstrategiaPage() {
  const t = useT();
  const { lang } = useLang();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as StrategySearch;

  const rawCountry = (search.country ?? "").toUpperCase();
  // Only honour a real, in-roster ISO3. Anything else → picker.
  const selectedIso = countryByIso(rawCountry) ? rawCountry : "";

  const selectCountry = (iso3: string) => {
    navigate({ to: "/estrategia", search: { [PARAM_COUNTRY]: iso3 }, replace: false });
  };
  const clearCountry = () => {
    navigate({ to: "/estrategia", search: {}, replace: false });
  };

  if (!selectedIso) {
    return (
      <PageShell crumb="estrategia" width="wide">
        <CountryPicker onSelect={selectCountry} />
      </PageShell>
    );
  }

  return (
    <PageShell crumb={`estrategia · ${selectedIso}`} width="wide">
      <CountryPathway iso3={selectedIso} lang={lang} onBack={clearCountry} t={t} />
    </PageShell>
  );
}

/* ───────────────────────── Region-grouped picker ───────────────────────── */

const REGION_ORDER: Geography["region"][] = [
  "mexico",
  "centroamerica",
  "caribe",
  "andina",
  "brasil",
  "cono-sur",
];

function CountryPicker({ onSelect }: { onSelect: (iso3: string) => void }) {
  const t = useT();
  const { lang } = useLang();

  const byRegion = useMemo(() => {
    const groups = new Map<string, Geography[]>();
    for (const c of COUNTRIES) {
      const arr = groups.get(c.region) ?? [];
      arr.push(c);
      groups.set(c.region, arr);
    }
    for (const arr of groups.values()) {
      arr.sort((a, b) => countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang)));
    }
    return groups;
  }, [lang]);

  return (
    <div>
      <header className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <div className="kicker text-[var(--ink-3)]">{t("routes-estrategia.picker.kicker")}</div>
          <Link
            to="/estrategia/regional"
            className="group inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors shrink-0"
          >
            <span className="text-[var(--accent)]">▸</span>
            <span className="group-hover:underline underline-offset-2">
              {t("routes-estrategia.picker.regional_link")}
            </span>
            <span className="text-[var(--ink-3)] group-hover:text-[var(--accent)] transition-colors">→</span>
          </Link>
        </div>
        <h1 className="text-xl font-medium tracking-tight text-[var(--ink)] mt-1">
          {t("routes-estrategia.picker.title")}
        </h1>
        <p className="text-[13px] text-[var(--ink-2)] max-w-[68ch] mt-2 leading-relaxed">
          {t("routes-estrategia.picker.lede")}
        </p>
      </header>

      <div className="space-y-5">
        {REGION_ORDER.map((region) => {
          const list = byRegion.get(region);
          if (!list || list.length === 0) return null;
          return (
            <div key={region}>
              <div className="kicker text-[var(--ink-3)] mb-2">
                {t(`routes-estrategia.region.${region}`)} · {list.length}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                {list.map((c) => (
                  <button
                    key={c.iso3}
                    onClick={() => onSelect(c.iso3)}
                    className="text-left border border-[var(--hairline)] hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 rounded-[2px] group"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[13px] text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
                        {countryName(c.iso3, lang)}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">{c.iso3}</span>
                    </div>
                    <div className="kicker mt-0.5 text-[var(--ink-3)] truncate">
                      {t(`routes-estrategia.region.${c.region}`)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ───────────────────────────── Country pathway ─────────────────────────── */

function belongsToCountry(p: { country_primary_iso3?: string; country_alternates_iso3?: string[] }, iso3: string): boolean {
  if (p.country_primary_iso3 === iso3) return true;
  return (p.country_alternates_iso3 ?? []).includes(iso3);
}

function CountryPathway({
  iso3,
  lang,
  onBack,
  t,
}: {
  iso3: string;
  lang: "es" | "en" | "pt";
  onBack: () => void;
  t: (k: string, p?: Record<string, string | number>) => string;
}) {
  const pilotsIndex = usePilotsIndex();
  const instrumentsIndex = useFinancingInstrumentsIndex();

  // Filter the flat index to this country's pilots (primary OR alternate).
  const matchedSlugs = useMemo(() => {
    const data = pilotsIndex.data ?? [];
    return data
      .filter((p) => belongsToCountry(p, iso3))
      .map((p) => p.slug);
  }, [pilotsIndex.data, iso3]);

  // Hydrate ONLY those ~10–15 pilots' full records, cached per slug (React
  // Query). The full records carry economics/risks/bankability/citations that
  // the flat index lacks, so the synthesis populates them.
  const hydrated = useQueries({
    queries: matchedSlugs.map((slug) => ({
      queryKey: ["pilots", "full", slug] as const,
      queryFn: () => fetchPilotFull(slug),
      staleTime: 5 * 60_000,
    })),
  });

  const hydrating = hydrated.some((q) => q.isPending);
  const fullPilots = useMemo(
    () => hydrated.map((q) => q.data).filter((p): p is StrategyPilot => p != null),
    [hydrated],
  );

  const strategy = useMemo(() => {
    if (instrumentsIndex.data == null) return null;
    const instruments = (instrumentsIndex.data ?? []) as unknown as StrategyInstrument[];
    return buildCountryStrategy(iso3, fullPilots, instruments, lang);
  }, [iso3, fullPilots, instrumentsIndex.data, lang]);

  const isError = pilotsIndex.isError || instrumentsIndex.isError;
  const isLoading =
    pilotsIndex.isPending ||
    instrumentsIndex.isPending ||
    (matchedSlugs.length > 0 && hydrating) ||
    strategy == null;

  const backCta = (
    <button
      onClick={onBack}
      className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
    >
      ← {t("routes-estrategia.back")}
    </button>
  );

  if (isError) {
    return (
      <div>
        <div className="mb-4">{backCta}</div>
        <EmptyState
          glyph="×"
          kicker={t("routes-estrategia.error.kicker")}
          body={t("routes-estrategia.error.body")}
        />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div>
        <div className="mb-4">{backCta}</div>
        <div className="border border-[var(--hairline)] rounded-[2px] p-4">
          <ListSkeleton rows={6} />
        </div>
      </div>
    );
  }

  // strategy is non-null here (isLoading guards it).
  const s = strategy!;
  const noPilots = s.matchedPilots.length === 0;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {backCta}
        <StrategyMemoButton strategy={s} iso={iso3} />
      </div>

      <PositionHeader position={s.position} priorityGaps={s.priorityGaps} />

      {noPilots ? (
        <EmptyState
          glyph="◌"
          kicker={t("routes-estrategia.nopilots.kicker")}
          body={t("routes-estrategia.nopilots.body", { country: countryName(iso3, lang) })}
        />
      ) : (
        <>
          <CapitalSummary capital={s.capitalRequired} />

          {/* Sequenced horizons — H1 → H2 → H3. */}
          <div>
            <h2 className="kicker text-[var(--ink-3)] mb-3 border-b border-[var(--hairline)] pb-2">
              {t("routes-estrategia.horizons.kicker")}
            </h2>
            <div className="space-y-6">
              {s.horizons.map((h) => (
                <HorizonSection key={h.id} horizon={h} />
              ))}
            </div>
          </div>

          {/* Financing stack. */}
          <div>
            <h2 className="kicker text-[var(--ink-3)] mb-3 border-b border-[var(--hairline)] pb-2">
              {t("routes-estrategia.financing.section")}
            </h2>
            <FinancingStack stack={s.financingStack} need={s.financingNeed} />
          </div>

          {/* Risk register. */}
          <div>
            <h2 className="kicker text-[var(--ink-3)] mb-3 border-b border-[var(--hairline)] pb-2">
              {t("routes-estrategia.risk.section")}
            </h2>
            <RiskRegister risks={s.riskRegister} />
          </div>
        </>
      )}

      <p className="text-[11px] text-[var(--ink-3)] leading-relaxed border-t border-[var(--hairline)] pt-4">
        {t("routes-estrategia.methodology")}
      </p>
    </div>
  );
}
