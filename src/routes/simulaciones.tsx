import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PROBLEM_SETS, type ProblemSet, type FrontierLever } from "@/lib/problem-sets";
import { useT, useLang } from "@/i18n/I18nProvider";
import { simulate, defaultSliderState } from "@/lib/pilot-engine";
import type { PilotTemplate, PilotKpis, FieldStatus } from "@/types/pilot";
import { fieldStatusLabelKey, isFieldStatus } from "@/lib/pilot-stage";
import { Traced } from "@/components/Traced";
import { fmtNumber } from "@/lib/format";
import { usePilotsIndex } from "@/lib/queries";
import { PARAMETERS } from "@/data/parameters";
import { countryName, pickSuffixed, paramName } from "@/lib/localize-geo";
import { pilotName, pilotPitch } from "@/lib/pilot-i18n";
import { CardGridSkeleton } from "@/components/ui/CardGridSkeleton";

interface SimRow {
  slug: string;
  template: PilotTemplate;
  kpis: PilotKpis;
}

// Maps each frontier lever to its i18n key suffix (under routes-simulaciones.*).
const LEVER_KEY: Record<FrontierLever, string> = {
  "ai-clinical": "lever_ai_clinical",
  "ai-language": "lever_ai_language",
  "ai-vision": "lever_ai_vision",
  "ai-tabular": "lever_ai_tabular",
  "ai-governance": "lever_ai_governance",
  "compute-sovereign": "lever_compute_sovereign",
  "satellite-earth-obs": "lever_satellite_earth_obs",
  "satellite-broadband": "lever_satellite_broadband",
  "edge-iot": "lever_edge_iot",
  "biometric-id": "lever_biometric_id",
  "renewable-microgrid": "lever_renewable_microgrid",
  "digital-twin": "lever_digital_twin",
};

const USD_FMT = (n: number) =>
  n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B`
  : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M`
  : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}k`
  : `$${n.toFixed(0)}`;

export function SimulacionesIndexPage() {
  const t = useT();
  const { lang } = useLang();
  const { data: entries } = usePilotsIndex();
  const [sims, setSims] = useState<Record<string, SimRow>>({});
  const [templatesLoaded, setTemplatesLoaded] = useState(false);
  const [filterParam, setFilterParam] = useState<string | null>(null);
  const [filterCountry, setFilterCountry] = useState<string | null>(null);

  const loading = !entries || !templatesLoaded;

  // Once index is loaded via RQ, fan out template fetches in parallel and run
  // baseline simulation on each. The inner Promise.all stays raw — migrating
  // each pilot template to its own RQ key would explode the query count.
  useEffect(() => {
    if (!entries) return;
    let cancelled = false;
    (async () => {
      const templates = await Promise.all(
        entries.map((e) =>
          fetch(`/data/pilots/${e.slug}.json`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ),
      );
      if (cancelled) return;

      const out: Record<string, SimRow> = {};
      templates.forEach((tpl: PilotTemplate | null) => {
        if (!tpl) return;
        const state = defaultSliderState(tpl);
        const kpis = simulate(tpl, state);
        out[tpl.slug] = { slug: tpl.slug, template: tpl, kpis };
      });
      setSims(out);
      setTemplatesLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [entries]);

  // Aggregate KPIs across all baseline simulations.
  const totals = useMemo(() => {
    const rows = Object.values(sims);
    const totalCapex = rows.reduce((a, r) => a + r.kpis.capex_usd, 0);
    const totalOpex = rows.reduce((a, r) => a + r.kpis.opex_usd_yr, 0);
    const countries = new Set<string>();
    rows.forEach((r) => {
      countries.add(r.template.country_primary_iso3);
      r.template.country_alternates_iso3.forEach((c) => countries.add(c));
    });
    return {
      capex: totalCapex,
      opex: totalOpex,
      pilotCount: rows.length,
      countryCount: countries.size,
    };
  }, [sims]);

  // Active problem set list, filtered.
  const activeProblemSets = useMemo(() => {
    return PROBLEM_SETS.filter((ps) => {
      if (filterParam && !ps.parameters.includes(filterParam as never)) return false;
      if (filterCountry) {
        const hasCountry = ps.pilot_slugs.some((slug) => {
          const tpl = sims[slug]?.template;
          if (!tpl) return false;
          return tpl.country_primary_iso3 === filterCountry || tpl.country_alternates_iso3.includes(filterCountry);
        });
        if (!hasCountry) return false;
      }
      return true;
    });
  }, [filterParam, filterCountry, sims]);

  // The menu shows country NAMES (the ISO3 stays as the option value and on the
  // card chips), so it is alphabetised on the resolved name, not on the code.
  const allCountries = useMemo(() => {
    const s = new Set<string>();
    Object.values(sims).forEach((r) => {
      s.add(r.template.country_primary_iso3);
      r.template.country_alternates_iso3.forEach((c) => s.add(c));
    });
    return Array.from(s).sort((a, b) =>
      (countryName(a, lang) || a).localeCompare(countryName(b, lang) || b, lang),
    );
  }, [sims, lang]);

  return (
    <main className="min-h-[100svh] bg-bg text-ink px-6 md:px-10 py-10 pb-24 md:pb-12">
      <div className="max-w-6xl mx-auto">
        <nav className="kicker mb-6 flex items-baseline gap-2">
          <Link to="/atlas" className="text-ink-mute hover:text-ink">{t("routes-simulaciones.nav_atlas")}</Link>
          <span className="text-ink-dim">/</span>
          <span className="text-ink">{t("routes-simulaciones.nav_current")}</span>
        </nav>

        <header className="mb-10">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">
            {t("routes-simulaciones.h1")}
          </h1>
          <p className="text-sm text-ink-mute leading-relaxed max-w-3xl">
            {t("routes-simulaciones.intro")}
          </p>
        </header>

        {/* Portfolio totals */}
        <section className="mb-10 grid grid-cols-2 md:grid-cols-4 gap-4">
          <Stat label={t("routes-simulaciones.stat_problem_sets")} value={String(PROBLEM_SETS.length)} />
          <Stat label={t("routes-simulaciones.stat_simulaciones")} value={loading ? "…" : String(totals.pilotCount)} />
          <Stat label={t("routes-simulaciones.stat_paises_cubiertos")} value={loading ? "…" : String(totals.countryCount)} accent />
          <Stat label={t("routes-simulaciones.stat_capex_agregado")} value={loading ? "…" : USD_FMT(totals.capex)} mono />
        </section>

        {/* Filters */}
        <section className="mb-8 flex flex-wrap items-center gap-3">
          <span className="kicker text-ink-dim">{t("routes-simulaciones.filter_label")}</span>
          <select
            value={filterParam ?? ""}
            onChange={(e) => setFilterParam(e.target.value || null)}
            className="text-xs font-mono bg-bg border border-line px-2 py-1 text-ink"
          >
            <option value="">{t("routes-simulaciones.filter_all_params")}</option>
            {PARAMETERS.map((p) => (
              <option key={p.slug} value={p.slug}>{paramName(p.slug, lang)}</option>
            ))}
          </select>
          <select
            value={filterCountry ?? ""}
            onChange={(e) => setFilterCountry(e.target.value || null)}
            className="text-xs font-mono bg-bg border border-line px-2 py-1 text-ink"
          >
            <option value="">{t("routes-simulaciones.filter_all_countries")}</option>
            {allCountries.map((c) => (
              <option key={c} value={c}>{countryName(c, lang) || c}</option>
            ))}
          </select>
          {(filterParam || filterCountry) && (
            <button
              type="button"
              onClick={() => { setFilterParam(null); setFilterCountry(null); }}
              className="text-xs text-cite hover:underline"
            >
              {t("routes-simulaciones.clear_filters")}
            </button>
          )}
        </section>

        {/* Problem set sections */}
        <div className="space-y-12">
          {activeProblemSets.map((ps) => (
            <ProblemSetSection
              key={ps.id}
              problemSet={ps}
              sims={sims}
              loading={loading}
              filterCountry={filterCountry}
              lang={lang}
            />
          ))}
        </div>

        {activeProblemSets.length === 0 && !loading && (
          <div className="panel-soft p-6 text-center text-sm text-ink-mute">
            {t("routes-simulaciones.empty_no_sims")}
          </div>
        )}
      </div>
    </main>
  );
}

function ProblemSetSection({
  problemSet: ps,
  sims,
  loading,
  filterCountry,
  lang,
}: {
  problemSet: ProblemSet;
  sims: Record<string, SimRow>;
  loading: boolean;
  filterCountry: string | null;
  lang: "es" | "en" | "pt";
}) {
  const t = useT();
  const rows = ps.pilot_slugs.map((slug) => sims[slug]).filter(Boolean) as SimRow[];
  const filteredRows = filterCountry
    ? rows.filter(
        (r) =>
          r.template.country_primary_iso3 === filterCountry ||
          r.template.country_alternates_iso3.includes(filterCountry),
      )
    : rows;

  // Aggregate capex (USD, commensurable) across the problem set's pilots.
  const totalCapex = filteredRows.reduce((a, r) => a + r.kpis.capex_usd, 0);
  // Impact units are heterogeneous across pilots (persons, hours, m³, MWh…):
  // never sum across units — aggregate per unit and show each subtotal.
  const impactByUnit = new Map<string, number>();
  for (const r of filteredRows) {
    impactByUnit.set(
      r.kpis.impact_unit,
      (impactByUnit.get(r.kpis.impact_unit) ?? 0) + r.kpis.impact_per_yr,
    );
  }
  const countriesInScope = new Set<string>();
  filteredRows.forEach((r) => {
    countriesInScope.add(r.template.country_primary_iso3);
    r.template.country_alternates_iso3.forEach((c) => countriesInScope.add(c));
  });

  // One shared three-way resolver with ES fallback for every problem-set string.
  // `framing` was a two-way ternary (PT unreachable) and `opportunity` was hardcoded
  // to the ES field for all three languages; PROBLEM_SETS ships framing_pt/opportunity_*
  // for nobody yet, so those still read ES today — and upgrade themselves when it lands.
  const title = pickSuffixed(ps, "title", lang);
  const framing = pickSuffixed(ps, "framing", lang);
  const opportunity = pickSuffixed(ps, "opportunity", lang);

  return (
    <section>
      <header className="mb-4 border-b border-line pb-3">
        <div className="flex items-baseline justify-between gap-3 flex-wrap">
          <div>
            <div className="font-mono text-[11px] text-cite mb-1">{t("routes-simulaciones.ps_label", { id: ps.id })}</div>
            <h2 className="text-xl md:text-2xl font-medium tracking-tight">{title}</h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ps.frontier_levers.map((lv) => (
              <span
                key={lv}
                className="font-mono text-[10px] px-1.5 py-0.5 border border-line text-ink-mute"
              >
                {t(`routes-simulaciones.${LEVER_KEY[lv]}`)}
              </span>
            ))}
          </div>
        </div>
        <p className="text-sm text-ink-mute leading-relaxed mt-3 max-w-3xl">{framing}</p>
        <div className="mt-3 text-xs text-ink-dim">
          <span className="font-mono mr-3">{t("routes-simulaciones.opportunity_arrow")}</span>
          <span className="text-ink-mute italic">{opportunity}</span>
        </div>
      </header>

      {/* Aggregates for this problem set */}
      {!loading && filteredRows.length > 0 && (
        <div className="mb-4 grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label={t("routes-simulaciones.stat_simulaciones")} value={String(filteredRows.length)} compact />
          <Stat label={t("routes-simulaciones.ps_stat_paises")} value={String(countriesInScope.size)} compact />
          <Stat label={t("routes-simulaciones.ps_stat_capex_sumado")} value={USD_FMT(totalCapex)} compact mono />
          {impactByUnit.size === 1 ? (
            <Stat
              label={t("routes-simulaciones.impact_per_year", {
                unit: [...impactByUnit.keys()][0],
              })}
              value={fmtNumber([...impactByUnit.values()][0])}
              compact
              mono
            />
          ) : (
            <div className="panel-soft p-3">
              <div className="kicker text-ink-dim mb-1">
                {t("routes-simulaciones.ps_stat_impact_by_unit")}
              </div>
              <ul className="space-y-0.5">
                {[...impactByUnit.entries()].map(([unit, total]) => (
                  <li key={unit} className="text-[11px] leading-tight">
                    <span className="font-mono tabular-nums text-ink">{fmtNumber(total)}</span>{" "}
                    <span className="text-ink-mute">{unit}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <CardGridSkeleton count={6} columns={2} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredRows.map((r) => (
            <SimulationCard key={r.slug} row={r} lang={lang} />
          ))}
          {filteredRows.length === 0 && (
            <div className="panel-soft p-4 text-xs text-ink-mute col-span-full">
              {t("routes-simulaciones.empty_ps_filtered")}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function SimulationCard({
  row,
  lang,
}: {
  row: SimRow;
  lang: "es" | "en" | "pt";
}) {
  const t = useT();
  const tpl = row.template;
  const k = row.kpis;
  // Shared pilot resolvers (name_pt/pitch_pt are baked for all 337 pilots).
  const name = pilotName(tpl, lang);
  const pitch = pilotPitch(tpl, lang);
  const bankableCount = tpl.bankability.filter((b) => b.status === "green").length;
  const irrLabel = k.irr_pct == null ? "—" : `${k.irr_pct.toFixed(1)}%`;
  const paybackLabel = k.payback_years == null ? ">H" : `${k.payback_years.toFixed(1)}a`;
  // Capex/opex/impact are outputs of the client-side pilot-engine simulation
  // over design assumptions, not figures taken from an external source: cite
  // them to internal calc-* ids, never to the pilot's context citations.
  const impactCite = `calc-impact-${tpl.slug}`;
  const capexCite = `calc-capex-${tpl.slug}`;
  const stage: FieldStatus | null = isFieldStatus(tpl.field_status) ? tpl.field_status : null;

  return (
    <article className="panel-soft p-4 hover:border-accent/40 transition-colors">
      <header className="flex items-baseline justify-between mb-2 gap-2">
        <div className="font-mono text-[10px] text-ink-dim">
          {tpl.country_primary_iso3}
          {tpl.country_alternates_iso3.length > 0 && (
            <> +{tpl.country_alternates_iso3.length}</>
          )}
          {/* Stage chip. `maturity` (concept/mvp/scaling) is a lossy re-encoding of
              `field_status` and was retired from the UI — it printed the
              raw English enum in all three languages, and 281 of 337 catalog rows read
              "concept" however far along they actually were. `field_status` is the
              canonical vocabulary (src/lib/pilot-stage.ts) and is optional in the data,
              so the chip and its separator are hidden together when it is absent —
              same behaviour as PilotCard, rather than a dangling "·". */}
          {stage && (
            <>
              <span className="mx-1.5">·</span>
              {t(fieldStatusLabelKey(stage))}
            </>
          )}
        </div>
        <div className="font-mono text-[10px] text-ink-dim">
          {/* Was the raw slug ("trabajo-economia") in all three languages. */}
          {paramName(tpl.parameter_primary, lang) || tpl.parameter_primary}
        </div>
      </header>

      <h3 className="text-sm font-medium text-ink mb-1.5 leading-tight">{name}</h3>
      <p className="text-xs text-ink-mute leading-relaxed mb-3 line-clamp-3">{pitch}</p>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs mb-3">
        <Field
          label={t("routes-simulaciones.field_capex")}
          node={
            <Traced
              cite={capexCite}
              display={USD_FMT(k.capex_usd)}
              unit="USD"
              label={t("routes-simulaciones.traced_capex_base", { name })}
            />
          }
        />
        <Field
          label={t("routes-simulaciones.field_opex")}
          node={
            <Traced
              cite={capexCite}
              display={USD_FMT(k.opex_usd_yr)}
              unit="USD/año"
              label={t("routes-simulaciones.traced_opex_base", { name })}
            />
          }
        />
        <Field label={t("routes-simulaciones.field_irr")} node={<span className="font-mono">{irrLabel}</span>} />
        <Field label={t("routes-simulaciones.field_payback")} node={<span className="font-mono">{paybackLabel}</span>} />
        <Field
          label={t("routes-simulaciones.impact_per_year", { unit: k.impact_unit })}
          node={
            <Traced
              cite={impactCite}
              display={fmtNumber(k.impact_per_yr)}
              unit={k.impact_unit}
              label={t("routes-simulaciones.traced_impact", { name })}
            />
          }
          wide
        />
        <Field
          label={t("routes-simulaciones.field_bankability")}
          node={
            <span className="font-mono">
              <span className="text-good">{bankableCount}</span>
              <span className="text-ink-dim"> / 10</span>
            </span>
          }
          wide
        />
      </div>

      <footer className="flex items-baseline justify-between text-[11px] border-t border-line pt-2 mt-2">
        <span className="text-ink-dim font-mono truncate" title={tpl.owner}>
          {tpl.owner}
        </span>
        <Link
          to="/pilotos/$slug"
          params={{ slug: tpl.slug }}
          className="text-cite hover:underline font-mono shrink-0 ml-2"
        >
          {t("routes-simulaciones.rerun_sim")}
        </Link>
      </footer>
    </article>
  );
}

function Field({
  label,
  node,
  wide,
}: {
  label: string;
  node: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <div className="kicker text-ink-dim mb-0.5">{label}</div>
      <div className="text-ink">{node}</div>
    </div>
  );
}

function Stat({
  label,
  value,
  mono,
  accent,
  compact,
}: {
  label: string;
  value: string;
  mono?: boolean;
  accent?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={`panel-soft ${compact ? "p-3" : "p-4"}`}>
      <div className="kicker text-ink-dim mb-1">{label}</div>
      <div
        className={`${compact ? "text-base" : "text-xl"} ${mono || accent ? "font-mono tabular-nums" : ""} ${accent ? "text-accent" : "text-ink"}`}
      >
        {value}
      </div>
    </div>
  );
}
