import { useMemo, useState } from "react";
import type { CaseStudyTab } from "@/types/case-study";
import { PARAMETERS } from "@/data/parameters";
import { COUNTRIES } from "@/data/geographies";
import { CaseStudyCard } from "@/components/case-study/CaseStudyCard";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { SourceLanguageNotice } from "@/components/SourceLanguageNotice";
import type { ParameterSlug } from "@/shared";
import { useCasesIndex } from "@/lib/queries";
import { CardGridSkeleton } from "@/components/ui/CardGridSkeleton";
import { EmptyState } from "@/components/ui/EmptyState";

export function CasosIndexPage() {
  const [tab, setTab] = useState<CaseStudyTab>("exitos-latam");
  const [paramFilter, setParamFilter] = useState<ParameterSlug | "all">("all");
  const [geoFilter, setGeoFilter] = useState<string>("all");
  const [sectorFilter, setSectorFilter] = useState<string>("all");
  const { data: index, isPending, isError, error } = useCasesIndex();

  const tabCases = useMemo(() => {
    if (!index) return [];
    return index.cases.filter((c) => c.tab === tab);
  }, [index, tab]);

  const sectorsForTab = useMemo(() => {
    const set = new Set<string>();
    tabCases.forEach((c) => c.sectors.forEach((s) => set.add(s)));
    return Array.from(set).sort();
  }, [tabCases]);

  const geosForTab = useMemo(() => {
    const set = new Set<string>();
    tabCases.forEach((c) => set.add(c.geography.iso3));
    return Array.from(set).sort();
  }, [tabCases]);

  const filtered = useMemo(() => {
    return tabCases.filter((c) => {
      if (paramFilter !== "all" && !c.parameters.includes(paramFilter)) return false;
      if (geoFilter !== "all" && c.geography.iso3 !== geoFilter) return false;
      if (sectorFilter !== "all" && !c.sectors.includes(sectorFilter)) return false;
      return true;
    });
  }, [tabCases, paramFilter, geoFilter, sectorFilter]);

  const isGlobalTab = tab === "benchmarks-globales";
  const t = useT();
  const { lang } = useLang();

  const TABS: Array<{ id: CaseStudyTab; label: string; sub: string }> = [
    { id: "exitos-latam", label: t("routes-casos.tab_exitos_label"), sub: t("routes-casos.tab_exitos_sub") },
    { id: "fracasos-latam", label: t("routes-casos.tab_fracasos_label"), sub: t("routes-casos.tab_fracasos_sub") },
    { id: "benchmarks-globales", label: t("routes-casos.tab_benchmarks_label"), sub: t("routes-casos.tab_benchmarks_sub") },
  ];

  const clearFilters = () => {
    setParamFilter("all");
    setGeoFilter("all");
    setSectorFilter("all");
  };

  return (
    <div className="min-h-[100svh] flex flex-col">
      <TopNav crumb={t("nav.casos")} />

      <main className="flex-1 px-4 sm:px-5 py-5 pb-24 max-w-[1400px] w-full mx-auto">
        <SourceLanguageNotice noticeKey="routes-casos.source_es_notice" />
        {/* Title strip */}
        <div className="mb-4">
          <div className="kicker text-[var(--ink-3)]">{t("routes-casos.kicker")}</div>
          <h1 className="text-[var(--ink)] text-2xl font-medium tracking-tight mt-1">
            {t("routes-casos.title")}
          </h1>
          <p className="text-sm text-[var(--ink-2)] mt-1.5 max-w-2xl">
            {t("routes-casos.intro")}
          </p>
        </div>

        {/* Tab strip — horizontally scrollable on mobile */}
        <div
          role="tablist"
          aria-label={t("routes-casos.tablist_aria")}
          className="flex flex-nowrap gap-px border-b border-[var(--hairline)] mb-4 overflow-x-auto -mx-4 sm:-mx-5 px-4 sm:px-5"
          style={{ scrollSnapType: "x proximity", WebkitOverflowScrolling: "touch" }}
        >
          {TABS.map((ti) => {
            const active = tab === ti.id;
            return (
              <button
                key={ti.id}
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(ti.id);
                  setGeoFilter("all");
                  setSectorFilter("all");
                  setParamFilter("all");
                }}
                style={{ scrollSnapAlign: "start" }}
                className={`tap-bounce shrink-0 px-3 sm:px-4 py-2.5 text-left transition-colors border-b-2 -mb-px ${
                  active
                    ? "border-[var(--accent)] text-[var(--ink)] bg-[var(--paper-2)]"
                    : "border-transparent text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--paper-2)]"
                }`}
              >
                <div className="text-sm font-medium whitespace-nowrap">{ti.label}</div>
                <div className="kicker text-[var(--ink-3)] mt-0.5 whitespace-nowrap">{ti.sub}</div>
              </button>
            );
          })}
        </div>

        {/* Filters — stacked on mobile, row on sm+ */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 mb-4">
          <FilterSelect
            label={t("routes-casos.filter_parametro")}
            value={paramFilter}
            onChange={(v) => setParamFilter(v as ParameterSlug | "all")}
            options={[
              { value: "all", label: t("routes-casos.filter_todos") },
              ...PARAMETERS.map((p) => ({
                value: p.slug,
                label: `${p.icon} ${paramName(p.slug, lang)}`,
              })),
            ]}
          />
          <FilterSelect
            label={isGlobalTab ? t("routes-casos.filter_pais_origen") : t("routes-casos.filter_pais")}
            value={geoFilter}
            onChange={setGeoFilter}
            options={[
              { value: "all", label: t("routes-casos.filter_todos") },
              // Non-LATAM benchmark origins are absent from COUNTRIES, so the ISO3
              // stays the label there — countryName() returns "" for an unknown code.
              ...geosForTab
                .map((iso) => {
                  const known = COUNTRIES.some((c) => c.iso3 === iso);
                  return { value: iso, label: known ? `${countryName(iso, lang)} (${iso})` : iso };
                })
                .sort((a, b) => a.label.localeCompare(b.label, lang)),
            ]}
          />
          <FilterSelect
            label={t("routes-casos.filter_sector")}
            value={sectorFilter}
            onChange={setSectorFilter}
            options={[
              { value: "all", label: t("routes-casos.filter_todos") },
              ...sectorsForTab
                .map((s) => ({ value: s, label: s }))
                .sort((a, b) => a.label.localeCompare(b.label, "es")),
            ]}
          />
          <div className="sm:ml-auto kicker text-[var(--ink-3)] self-start sm:self-center">
            {t("routes-casos.count", { filtered: filtered.length, total: tabCases.length })}
          </div>
        </div>

        {/* Card grid */}
        {isError && (
          <EmptyState
            glyph="⚠"
            kicker={t("routes-casos.load_error")}
            body={String(error)}
          />
        )}
        {!isError && isPending && <CardGridSkeleton count={6} variant="case" />}
        {index && filtered.length === 0 && (
          <EmptyState
            glyph="◌"
            kicker={t("empty.no_results")}
            body={t("empty.no_results.body")}
            cta={
              <button
                type="button"
                onClick={clearFilters}
                className="tap-bounce tap-target text-[10px] font-mono uppercase tracking-wider px-3 py-1.5 border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent-2)] rounded-[2px]"
              >
                {t("empty.clear_filters")}
              </button>
            }
          />
        )}
        {index && filtered.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filtered.map((c) => (
              <CaseStudyCard key={c.slug} c={c} fromTab={tab} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="flex flex-col gap-0.5 w-full sm:w-auto">
      <span className="kicker text-[var(--ink-3)]">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full sm:w-auto bg-[var(--paper)] border border-[var(--hairline)] text-[var(--ink)] text-xs px-2 py-2 sm:py-1.5 font-mono focus:border-[var(--accent)] outline-none rounded-[2px]"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
