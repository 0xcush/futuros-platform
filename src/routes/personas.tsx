import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { PersonaCard } from "@/components/persona/PersonaCard";
import { byPersonaSortName } from "@/lib/persona-name";
import { COUNTRIES_ALPHA, countryByIso } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { TopNav } from "@/components/TopNav";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { SourceLanguageNotice } from "@/components/SourceLanguageNotice";
import type {
  PersonaIndexEntry,
  PersonaLayer,
  PersonaRole,
  PersonaShadowIndexEntry,
} from "@/types/persona-profile";
import type { ParameterSlug } from "@futuros/shared";
import { useShadowIndex, getShadowGeneratedAt } from "@/lib/shadow-store";
import {
  PERSONA_COMPARE_MAX,
  usePersonaCompareStore,
} from "@/store/personaCompareStore";
import { usePersonasIndex } from "@/lib/queries";
import { useIsMobile } from "@/lib/use-media-query";
import { CardGridSkeleton } from "@/components/ui/CardGridSkeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { MobileSheet } from "@/components/ui/MobileSheet";
import { haptic } from "@/lib/haptics";

// Option *values* only. Their labels come from the routes-personas.role_* /
// .sort_* key families at render time — the previous hardcoded Spanish `label`
// strings were never read, so they were 21 untranslatable strings sitting one
// careless refactor away from shipping Spanish to every reader.
// "all" pinned first; the rest are re-sorted on the *resolved* label at render
// (see roleOptions below) — this literal order is only the ES-alphabetical seed.
const ROLE_OPTIONS: (PersonaRole | "all")[] = [
  "all",
  "academico",
  "activista",
  "alcalde",
  "consejero",
  "empresario",
  "fundador",
  "gobernador",
  "investigador",
  "legislador",
  "ministro",
  "multilateral-lead",
  "periodista",
  "presidente",
  "viceministro",
  "vicepresidente",
];

type SortMode =
  | "default"
  | "readiness-desc"
  | "mandate-asc"
  | "last-event-desc"
  | "name-asc";

const SORT_OPTIONS: SortMode[] = [
  "default",
  "readiness-desc",
  "mandate-asc",
  "last-event-desc",
  "name-asc",
];

/** i18n key for an option value: "multilateral-lead" → "…role_multilateral_lead". */
const optionKey = (prefix: string, value: string) =>
  `routes-personas.${prefix}_${value.replace(/-/g, "_")}`;

/** Filter/sort state serialized to the URL so it survives back-navigation. */
type PersonasSearch = Record<string, string | undefined>;

export function PersonasIndexPage() {
  const { data, isPending, isError, error } = usePersonasIndex();

  // Filters seed from the URL so choosing a profile and pressing back restores
  // exactly the view the user left (see the URL-sync effect below).
  const search = useSearch({ strict: false }) as PersonasSearch;
  const navigate = useNavigate();

  const [layer, setLayer] = useState<PersonaLayer | "all">(() =>
    search.layer ? (Number(search.layer) as PersonaLayer) : "all",
  );
  const [iso3, setIso3] = useState<string | "all">(() => search.iso3 ?? "all");
  const [role, setRole] = useState<PersonaRole | "all">(
    () => (search.role as PersonaRole | undefined) ?? "all",
  );
  const [parameter, setParameter] = useState<ParameterSlug | "all">(
    () => (search.parameter as ParameterSlug | undefined) ?? "all",
  );
  const [query, setQuery] = useState(() => search.q ?? "");
  const [sort, setSort] = useState<SortMode>(
    () => (search.sort as SortMode | undefined) ?? "default",
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const t = useT();
  const { lang } = useLang();
  const isMobile = useIsMobile();

  // COUNTRIES_ALPHA is pre-sorted on the Spanish `name`, which leaves the EN/PT
  // menus out of order once the labels are localized. Re-sort on the resolved
  // name; in Spanish this reproduces the existing order exactly.
  const countriesAlpha = useMemo(
    () =>
      [...COUNTRIES_ALPHA].sort((a, b) =>
        countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang), lang),
      ),
    [lang],
  );

  // Profiles whose ISO3 sits outside the 25-economy roster (Barbados, the
  // Bahamas, one US-based profile — 50 in all). The menu was built from
  // COUNTRIES_ALPHA alone, so no option existed to select them and no filter
  // combination could surface them (a *reachability* count). They
  // are complete sourced government rosters, so the honest fix is to list them
  // under an explicit out-of-roster group. Derived from the shipped index, so
  // the group empties by itself if those profiles are ever retired.
  const extraCountries = useMemo(() => {
    const isos = new Set<string>();
    for (const e of data?.entries ?? []) {
      if (!e.multilateral && !countryByIso(e.iso3)) isos.add(e.iso3);
    }
    // A restored URL can carry ?iso3=BRB before the index resolves; keep the
    // option mounted so the select shows the active filter, not a blank row.
    if (iso3 !== "all" && iso3 !== "MUL" && !countryByIso(iso3)) isos.add(iso3);
    return [...isos]
      .map((iso) => ({ iso3: iso, label: countryName(iso, lang) || iso }))
      .sort((a, b) => a.label.localeCompare(b.label, lang));
  }, [data, iso3, lang]);

  // Same trap as the country list: the role literals are alphabetical by their
  // *Spanish* label, so localizing them left the EN/PT menus unordered ("mayor"
  // third, "prefeito/a" third). Sort on the resolved label, "all" pinned first.
  // In Spanish this reproduces the literal order exactly.
  const roleOptions = useMemo(() => {
    const [first, ...rest] = ROLE_OPTIONS;
    return [
      first,
      ...rest.sort((a, b) => t(optionKey("role", a)).localeCompare(t(optionKey("role", b)), lang)),
    ];
  }, [t, lang]);

  // Persist filters to the URL (replace, so it never spams history). The Link on
  // each PersonaCard pushes a new entry, so browser-back returns to this URL and
  // the initializers above re-seed the restored filters.
  useEffect(() => {
    const next: PersonasSearch = {
      layer: layer === "all" ? undefined : String(layer),
      iso3: iso3 === "all" ? undefined : iso3,
      role: role === "all" ? undefined : role,
      parameter: parameter === "all" ? undefined : parameter,
      q: query.trim() ? query : undefined,
      sort: sort === "default" ? undefined : sort,
    };
    const unchanged = (Object.keys(next) as (keyof PersonasSearch)[]).every(
      (k) => (next[k] ?? undefined) === (search[k] ?? undefined),
    );
    if (unchanged) return;
    navigate({
      to: "/personas",
      search: (prev: Record<string, unknown>) => ({ ...prev, ...next }),
      replace: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer, iso3, role, parameter, query, sort]);

  const shadowMap = useShadowIndex();
  const shadowGeneratedAt = getShadowGeneratedAt();

  const compareIds = usePersonaCompareStore((s) => s.ids);
  const clearCompare = usePersonaCompareStore((s) => s.clear);

  const filtered = useMemo(() => {
    if (!data) return [] as PersonaIndexEntry[];
    const q = query.trim().toLowerCase();
    return data.entries
      .filter((e) => layer === "all" || e.layer === layer)
      .filter((e) => {
        if (iso3 === "all") return true;
        if (iso3 === "MUL") return !!e.multilateral;
        return !e.multilateral && e.iso3 === iso3;
      })
      .filter((e) => role === "all" || e.role === role)
      .filter((e) => parameter === "all" || e.parameter_affinity.includes(parameter))
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.title.toLowerCase().includes(q) || e.agency.toLowerCase().includes(q));
  }, [data, layer, iso3, role, parameter, query]);

  const sorted = useMemo(() => {
    const list = filtered.slice();
    const lookup = (id: string) => shadowMap?.get(id) ?? null;
    switch (sort) {
      case "readiness-desc":
        list.sort((a, b) => (lookup(b.id)?.readiness ?? -1) - (lookup(a.id)?.readiness ?? -1));
        break;
      case "mandate-asc":
        list.sort((a, b) => {
          const da = lookup(a.id)?.mandate_days_left;
          const db = lookup(b.id)?.mandate_days_left;
          if (da == null && db == null) return 0;
          if (da == null) return 1;
          if (db == null) return -1;
          return da - db;
        });
        break;
      case "last-event-desc":
        list.sort((a, b) => (b.last_event_date ?? "").localeCompare(a.last_event_date ?? ""));
        break;
      case "name-asc":
        list.sort((a, b) => a.name.localeCompare(b.name, "es", { sensitivity: "base" }));
        break;
      default:
        // Default view: always alphabetical by family name (paternal surname
        // for Hispanic names, final surname otherwise) — see personaSortName.
        list.sort(byPersonaSortName);
        break;
    }
    return list;
  }, [filtered, sort, shadowMap]);

  const shadowCoverage = shadowMap?.size ?? 0;

  const activeFilterCount =
    (layer !== "all" ? 1 : 0) +
    (iso3 !== "all" ? 1 : 0) +
    (role !== "all" ? 1 : 0) +
    (parameter !== "all" ? 1 : 0) +
    (sort !== "default" ? 1 : 0);

  const tickAndSet = <T,>(setter: (v: T) => void) => (v: T) => {
    haptic.tick();
    setter(v);
  };

  const clearFilters = () => {
    haptic.tick();
    setLayer("all");
    setIso3("all");
    setRole("all");
    setParameter("all");
    setSort("default");
    setQuery("");
  };

  // One option list for the two country selects (mobile sheet + desktop grid) —
  // they drifted apart before, which is how the out-of-roster group would have
  // ended up on one viewport only.
  const countryOptions = (
    <>
      <option value="all">{t("routes-personas.country_all")}</option>
      <option value="MUL">{t("routes-personas.country_mul")}</option>
      {countriesAlpha.map((c) => (
        <option key={c.iso3} value={c.iso3}>
          {countryName(c.iso3, lang)}
        </option>
      ))}
      {extraCountries.length > 0 && (
        <optgroup label={t("routes-personas.country_group_outside")}>
          {extraCountries.map((c) => (
            <option key={c.iso3} value={c.iso3}>
              {c.label}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );

  // Filter selects — used by both inline grid (desktop) and sheet (mobile).
  const filterSelects = (
    <>
      <FilterField label={t("routes-personas.field_capa")} mobile={isMobile}>
        <select
          value={layer}
          onChange={(e) =>
            tickAndSet<PersonaLayer | "all">(setLayer)(
              e.target.value === "all" ? "all" : (Number(e.target.value) as PersonaLayer),
            )
          }
          className="w-full px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
        >
          <option value="all">{t("routes-personas.layer_all")}</option>
          <option value="1">{t("routes-personas.layer_1")}</option>
          <option value="2">{t("routes-personas.layer_2")}</option>
          <option value="3">{t("routes-personas.layer_3")}</option>
        </select>
      </FilterField>
      <FilterField label={t("routes-personas.field_pais")} mobile={isMobile}>
        <select
          value={iso3}
          onChange={(e) => tickAndSet<string | "all">(setIso3)(e.target.value)}
          className="w-full px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
        >
          {countryOptions}
        </select>
      </FilterField>
      <FilterField label={t("routes-personas.field_rol")} mobile={isMobile}>
        <select
          value={role}
          onChange={(e) => tickAndSet<PersonaRole | "all">(setRole)(e.target.value as PersonaRole | "all")}
          className="w-full px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
        >
          {roleOptions.map((o) => (
            <option key={o} value={o}>
              {t(optionKey("role", o))}
            </option>
          ))}
        </select>
      </FilterField>
      <FilterField label={t("routes-personas.field_orden")} mobile={isMobile}>
        <select
          value={sort}
          onChange={(e) => tickAndSet<SortMode>(setSort)(e.target.value as SortMode)}
          className="w-full px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
        >
          {SORT_OPTIONS.map((o) => (
            <option key={o} value={o}>
              {t(optionKey("sort", o))}
            </option>
          ))}
        </select>
      </FilterField>
      <FilterField label={t("routes-personas.field_parametro")} mobile={isMobile} fullWidth>
        <select
          value={parameter}
          onChange={(e) => tickAndSet<ParameterSlug | "all">(setParameter)(e.target.value as ParameterSlug | "all")}
          className="w-full px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
        >
          <option value="all">{t("routes-personas.param_any")}</option>
          {PARAMETERS.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.icon} {paramName(p.slug, lang)}
            </option>
          ))}
        </select>
      </FilterField>
    </>
  );

  return (
    <div className="min-h-[100svh] flex flex-col bg-[var(--bg)]">
      <TopNav crumb={t("nav.personas")} />

      <main className="flex-1 px-4 sm:px-5 py-6 pb-24 max-w-[1280px] mx-auto w-full">
        <SourceLanguageNotice noticeKey="routes-personas.source_lang_notice" />
        <section className="mb-6">
          <h1 className="text-2xl font-light text-[var(--ink)] mb-1">{t("routes-personas.title")}</h1>
          <p className="text-[var(--ink-2)] max-w-3xl text-[14px]">
            {t("routes-personas.intro")}
          </p>
          {data && (
            <p className="kicker mt-2">
              {t("routes-personas.count_updated", { count: data.count, date: data.generated_at })}
              {shadowCoverage > 0 && (
                <>
                  {" · "}
                  <span className="text-[var(--accent)]">
                    {t("routes-personas.shadow_coverage", { count: shadowCoverage })}{" "}
                    {shadowGeneratedAt ? `· ${shadowGeneratedAt.slice(0, 10)}` : ""}
                  </span>
                </>
              )}
              {" · "}
              <Link to="/personas/red" className="text-[var(--accent)] hover:text-[var(--accent-2)]">
                {t("routes-personas.view_network")}
              </Link>
            </p>
          )}
        </section>

        {/* Search + filter trigger (mobile) / inline 6-col grid (desktop) */}
        {isMobile ? (
          <section className="mb-4 sticky top-0 z-20 -mx-4 px-4 py-2 bg-[var(--bg)]/95 backdrop-blur border-b border-[var(--hairline)] space-y-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("routes-personas.search_placeholder")}
              inputMode="search"
              enterKeyHint="search"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="w-full px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px]"
            />
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="tap-target-block w-full justify-between gap-2 px-3 py-2 text-[11px] font-mono uppercase tracking-wider border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/60 rounded-[2px] transition-colors"
            >
              <span>
                {t("routes-personas.filters")} ·{" "}
                <span className={activeFilterCount > 0 ? "text-[var(--accent)]" : "text-[var(--ink-3)]"}>
                  {t("routes-personas.active_count", { count: activeFilterCount })}
                </span>
              </span>
              <span aria-hidden className="text-[var(--ink-3)]">≡</span>
            </button>
          </section>
        ) : (
          <section className="mb-5 grid grid-cols-1 md:grid-cols-6 gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("routes-personas.search_placeholder")}
              inputMode="search"
              enterKeyHint="search"
              className="md:col-span-2 px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px]"
            />
            <select
              value={layer}
              onChange={(e) =>
                setLayer(e.target.value === "all" ? "all" : (Number(e.target.value) as PersonaLayer))
              }
              className="px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
            >
              <option value="all">{t("routes-personas.layer_all")}</option>
              <option value="1">{t("routes-personas.layer_1")}</option>
              <option value="2">{t("routes-personas.layer_2")}</option>
              <option value="3">{t("routes-personas.layer_3")}</option>
            </select>
            <select
              value={iso3}
              onChange={(e) => setIso3(e.target.value)}
              className="px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
            >
              {countryOptions}
            </select>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as PersonaRole | "all")}
              className="px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
            >
              {roleOptions.map((o) => (
                <option key={o} value={o}>
                  {t(optionKey("role", o))}
                </option>
              ))}
            </select>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortMode)}
              className="px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  {t(optionKey("sort", o))}
                </option>
              ))}
            </select>
            <select
              value={parameter}
              onChange={(e) => setParameter(e.target.value as ParameterSlug | "all")}
              className="md:col-span-6 px-3 py-2 text-[13px] bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] font-mono"
            >
              <option value="all">{t("routes-personas.param_any")}</option>
              {PARAMETERS.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.icon} {paramName(p.slug, lang)}
                </option>
              ))}
            </select>
          </section>
        )}

        {compareIds.length > 0 && (
          <div className="mb-4 flex items-center gap-2 px-3 py-2 bg-[var(--paper-2)] border border-[var(--accent)]/40 rounded-[2px] text-[13px] flex-wrap">
            <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--ink-3)]">
              {t("routes-personas.compare_label")}
            </span>
            <span className="text-[var(--ink)]">
              {t("routes-personas.compare_count", { count: compareIds.length, max: PERSONA_COMPARE_MAX })}
            </span>
            <Link
              to="/personas/compare"
              className="tap-target ml-auto px-2 text-[12px] font-mono bg-[var(--accent)] text-[var(--accent-contrast)] rounded-[2px] hover:bg-[var(--accent-2)]"
            >
              {t("routes-personas.open_compare")}
            </Link>
            <button
              onClick={clearCompare}
              className="tap-target px-2 text-[12px] font-mono text-[var(--ink-3)] hover:text-[var(--accent)]"
            >
              {t("routes-personas.clear")}
            </button>
          </div>
        )}

        {isError && (
          <EmptyState
            glyph="⚠"
            kicker={t("routes-personas.load_error")}
            body={String(error)}
          />
        )}

        {isPending && <CardGridSkeleton count={6} variant="persona" />}

        {data && (
          <p className="kicker mb-3">
            {sorted.length === 1
              ? t("routes-personas.results_count_one", { count: sorted.length })
              : t("routes-personas.results_count_other", { count: sorted.length })}
          </p>
        )}

        <section
          data-tour="personas-grid"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3"
        >
          {sorted.map((e) => (
            <PersonaCard key={e.id} entry={e} shadow={shadowMap?.get(e.id) ?? null} />
          ))}
        </section>

        {data && sorted.length === 0 && (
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
      </main>

      {/* Mobile filter sheet — stacked column with kicker labels above each select */}
      {isMobile && (
        <MobileSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title={t("routes-personas.sheet_title")}>
          <div className="space-y-4">{filterSelects}</div>
        </MobileSheet>
      )}
    </div>
  );
}

/** Vertical kicker-over-input field, used inside the mobile sheet. */
function FilterField({
  label,
  children,
  mobile,
  fullWidth: _fullWidth,
}: {
  label: string;
  children: React.ReactNode;
  mobile: boolean;
  fullWidth?: boolean;
}) {
  // Only render the kicker stack inside the mobile sheet path. On desktop the
  // 6-col grid is rendered separately above and these helpers aren't reached.
  if (!mobile) return <>{children}</>;
  return (
    <div>
      <div className="kicker mb-1.5">{label}</div>
      {children}
    </div>
  );
}

// keep import of PersonaShadowIndexEntry alive for downstream consumers if tree-shaken
export type { PersonaShadowIndexEntry };
