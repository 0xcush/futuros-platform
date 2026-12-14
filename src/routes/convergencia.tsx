import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid,
  ScatterChart, Scatter, ZAxis, ReferenceLine, Cell,
} from "recharts";
import { MiniLineChart } from "@/components/MiniLineChart";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";

/**
 * /convergencia — Convergencia Subnacional.
 *
 * Surfaces the regional-convergence intelligence baked by
 * scripts/bake-subnational-convergence.ts from the GDL Subnational HDI series
 * (1990–2023): per country × pillar, is within-country inequality shrinking
 * (σ-convergence) and did initially-poorer regions catch up (β-convergence)?
 *
 * Data-forward, ES-primary, fully cited to GDL (inline source chip — no
 * dependency on the shared source-registry, keeping this surface collision-free).
 */

// Open, ungated GDL table view of the SHDI database (release v10.2, 1990–2023).
// The bulk CSV download is account-gated; this page is what every figure here
// can be checked against.
const GDL_SOURCE_URL = "https://globaldatalab.org/shdi/table/shdi/";

// These labels are GDL's four SHDI sub-indices — the composite plus its health,
// education and income components — NOT the Futuros ejes. The slug only names the
// baked file (`<slug>.json`) each sub-index was mapped onto. Do NOT swap them for
// `paramName`: the first tab plots the composite SHDI, not "Cohesión Social e
// Inclusión", and the fourth plots GDL's income index, not the whole eje.
const PARAMS: { slug: string; labelKey: string }[] = [
  { slug: "cohesion-social-inclusion", labelKey: "param_idh" },
  { slug: "salud", labelKey: "param_salud" },
  { slug: "educacion", labelKey: "param_educacion" },
  { slug: "trabajo-economia", labelKey: "param_ingreso" },
];

/**
 * Localized country label, falling back to the record's baked Spanish
 * `country_name` for a code the 25-economy roster does not carry.
 */
function countryLabel(iso: string, baked: string, lang: Lang): string {
  return countryName(iso, lang) || baked;
}

interface Traj { year: number; value: number }
interface RegionRow {
  region: string; slug: string | null;
  base_year: number; end_year: number; base: number; end: number;
  cagr_pct: number; gap_end: number | null; classification: string;
  rank_end?: number; traj: Traj[];
}
interface ConvergenceRecord {
  parameter: string; geography_iso: string; country_name: string;
  metric_label_es: string; granularity: "province" | "macro-region";
  granularity_note_es: string; source: string; source_url: string; citation_id: string;
  base_year: number; end_year: number; n_regions: number;
  national: { base: number | null; end: number | null; cagr_pct: number | null };
  sigma: { cv_first: number | null; cv_last: number | null; cv_change_pct: number | null; slope_per_year: number; verdict: string; series: { year: number; cv: number }[] };
  beta: { slope: number; r2: number; n: number; verdict: string; p_value?: number | null; se?: number | null; significant?: boolean };
  summary: { catching_up: number; falling_behind: number; leaders: { region: string; value: number }[]; laggards: { region: string; value: number }[] };
  methodology_es: string;
  regions: RegionRow[];
}
interface IndexEntry {
  parameter: string; geography_iso: string; country_name: string;
  granularity: string; n_regions: number; base_year: number; end_year: number;
  sigma_verdict: string; sigma_change_pct: number | null;
  beta_verdict: string; beta_slope: number; catching_up: number; falling_behind: number;
}

interface GenderRegion {
  region: string; slug: string | null; gdi_first: number; gdi_last: number;
  income_ratio_last: number | null; income_gap_pct: number | null; trend: string;
  traj: { year: number; gdi: number }[];
}
interface GenderRecord {
  geography_iso: string; country_name: string; granularity: string; granularity_note_es: string;
  source: string; source_url: string; citation_id: string; base_year: number; end_year: number;
  national: {
    gdi_first: number; gdi_last: number; verdict: string;
    income_ratio_last: number | null; income_gap_pct: number | null;
    gdi_series: { year: number; value: number }[];
    income_ratio_series: { year: number; value: number }[];
    health_ratio_series: { year: number; value: number }[];
    edu_ratio_series: { year: number; value: number }[];
  };
  n_regions: number; regions: GenderRegion[];
  worst_income_gap: { region: string; income_gap_pct: number }[];
  methodology_es: string;
}
interface GenderIndexEntry {
  geography_iso: string; country_name: string; gdi_last: number; verdict: string;
  income_gap_pct: number | null; n_regions: number;
}
interface RegionalCountry {
  iso: string; country_name: string; base_year: number; end_year: number;
  base: number; end: number; cagr_pct: number; traj: { year: number; value: number }[];
}
interface RegionalRecord {
  parameter: string; metric_label_es: string; scale: string;
  source: string; source_url: string; citation_id: string;
  base_year: number; end_year: number; n_countries: number;
  sigma: { cv_first: number | null; cv_last: number | null; cv_change_pct: number | null; verdict: string; series: { year: number; cv: number }[] };
  beta: { slope: number; r2: number; n: number; verdict: string; p_value?: number | null; se?: number | null; significant?: boolean };
  summary: { leaders: { country_name: string; value: number }[]; laggards: { country_name: string; value: number }[]; fastest: { country_name: string; cagr_pct: number }[] };
  countries: RegionalCountry[];
  methodology_es: string;
}

// Region convergence classes are data-status categories: catching-up = good,
// falling-behind = bad, converging-to-mean = caution, pulling-ahead = accent
// (a distinct highlight, no clean good/bad), stable/no-ref = neutral ink.
const CLASS_META: Record<string, { key: string; color: string }> = {
  "alcanzando": { key: "class_alcanzando", color: "var(--good)" },
  "rezagándose": { key: "class_rezagandose", color: "var(--bad)" },
  "adelantándose": { key: "class_adelantandose", color: "var(--accent)" },
  "convergiendo-a-la-media": { key: "class_convergiendo", color: "var(--warn)" },
  "estable-alto": { key: "class_estable_alto", color: "var(--ink-3)" },
  "estable-bajo": { key: "class_estable_bajo", color: "var(--ink-3)" },
  "sin referencia": { key: "class_sin_referencia", color: "var(--ink-3)" },
};

const VERDICT_META: Record<string, { key: string; tone: string }> = {
  "convergencia": { key: "verdict_convergencia", tone: "var(--good)" },
  "divergencia": { key: "verdict_divergencia", tone: "var(--bad)" },
  "estable": { key: "verdict_estable", tone: "var(--ink-2)" },
  "sin-señal": { key: "verdict_sin_senal", tone: "var(--ink-2)" },
  "sin datos": { key: "verdict_sin_datos", tone: "var(--ink-3)" },
  "muestra-insuficiente": { key: "verdict_muestra_insuficiente", tone: "var(--ink-3)" },
  // The regression (or the dispersion) does not support a directional claim:
  // gated on R²/p in scripts/lib/ols.ts. Deliberately colourless — an
  // inconclusive fit is neither good news nor bad news.
  "no-concluyente": { key: "verdict_no_concluyente", tone: "var(--ink-3)" },
};

// gender national verdict — data-key values mapped to display keys resolved via t()
const GENDER_VERDICT_KEY: Record<string, string> = {
  "cerrándose": "gender_verdict_cerrandose",
  "ampliándose": "gender_verdict_ampliandose",
  "estable": "gender_verdict_estable",
};

function pretty(region: string): string {
  return region.replace(/\s*\([^)]*\)/g, "").trim();
}

export function ConvergenciaPage() {
  const t = useT();
  const { lang } = useLang();
  const [mode, setMode] = useState<"convergencia" | "genero" | "regional">("convergencia");
  const [index, setIndex] = useState<IndexEntry[]>([]);
  const [genderIndex, setGenderIndex] = useState<GenderIndexEntry[]>([]);
  const [param, setParam] = useState("cohesion-social-inclusion");
  const [iso, setIso] = useState("BRA");
  const [rec, setRec] = useState<ConvergenceRecord | null>(null);
  const [genderRec, setGenderRec] = useState<GenderRecord | null>(null);
  const [regionalRec, setRegionalRec] = useState<RegionalRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/data/subnational-convergence/_index.json")
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((d) => setIndex(d.entries ?? []))
      .catch(() => setIndex([]));
    fetch("/data/gender-gap/_index.json")
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((d) => setGenderIndex(d.entries ?? []))
      .catch(() => setGenderIndex([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const url = mode === "genero"
      ? `/data/gender-gap/${iso}.json`
      : mode === "regional"
        ? `/data/regional-convergence/${param}.json`
        : `/data/subnational-convergence/${param}__${iso}.json`;
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        if (mode === "genero") setGenderRec(d);
        else if (mode === "regional") setRegionalRec(d);
        else setRec(d);
        setLoading(false);
      })
      .catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [param, iso, mode]);

  // countries available for the selected pillar, sorted by convergence (most converging first)
  const countriesForParam = useMemo(
    () => index.filter((e) => e.parameter === param)
      .sort((a, b) => (a.sigma_change_pct ?? 0) - (b.sigma_change_pct ?? 0)),
    [index, param],
  );
  // gender rail: countries sorted by widest income gender gap
  const countriesByGap = useMemo(
    () => [...genderIndex].sort((a, b) => (b.income_gap_pct ?? 0) - (a.income_gap_pct ?? 0)),
    [genderIndex],
  );

  return (
    <main className="min-h-[100svh] bg-bg text-ink px-5 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12">
      <div className="max-w-[1100px] mx-auto">
        <nav className="kicker mb-6 flex items-baseline gap-2">
          <Link to="/atlas" className="text-ink-mute hover:text-ink">{t("routes-convergencia.breadcrumb_atlas")}</Link>
          <span className="text-ink-dim">/</span>
          <span className="text-ink">{t("routes-convergencia.breadcrumb_current")}</span>
        </nav>

        <header className="mb-8">
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight mb-3">
            {t("routes-convergencia.h1_title")}
          </h1>
          <p className="text-ink-mute leading-relaxed max-w-3xl mb-3">
            {t("routes-convergencia.intro_p1")}<em>{t("routes-convergencia.intro_within")}</em>{t("routes-convergencia.intro_p2")}<strong className="text-ink">{t("routes-convergencia.intro_catching")}</strong>{t("routes-convergencia.intro_p3")}<strong className="text-ink">{t("routes-convergencia.intro_widening")}</strong>{t("routes-convergencia.intro_p4")}
          </p>
          <a href={GDL_SOURCE_URL} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1.5 font-mono text-[11px] px-2 py-1 border border-cite/40 text-cite hover:bg-cite/10 rounded-[2px]">
            {t("routes-convergencia.source_link")}
          </a>
        </header>

        {/* lens toggle */}
        <div className="flex flex-wrap gap-2 mb-4">
          {([["convergencia", t("routes-convergencia.toggle_within_country")], ["regional", t("routes-convergencia.toggle_between_countries")], ["genero", t("routes-convergencia.toggle_gender_gap")]] as ["convergencia" | "genero" | "regional", string][]).map(([m, label]) => (
            <button key={m} type="button" onClick={() => setMode(m)}
              className={`text-xs px-3 py-1.5 border rounded-[2px] transition-colors ${
                mode === m ? "border-accent text-accent bg-accent/10" : "border-line text-ink-mute hover:text-ink hover:border-ink-mute"
              }`}>
              {label}
            </button>
          ))}
        </div>

        {/* pillar tabs (convergence + regional modes — gender is cross-cutting) */}
        {mode !== "genero" && (
          <div className="flex flex-wrap gap-2 mb-4">
            {PARAMS.map((p) => (
              <button key={p.slug} type="button" onClick={() => setParam(p.slug)}
                className={`font-mono text-xs px-3 py-1.5 border rounded-[2px] transition-colors ${
                  param === p.slug ? "border-accent text-accent bg-accent/10" : "border-line text-ink-mute hover:text-ink hover:border-ink-mute"
                }`}>
                {t(`routes-convergencia.${p.labelKey}`)}
              </button>
            ))}
          </div>
        )}

        {mode === "regional" ? (
          <section className="min-w-0">
            {loading ? (
              <div className="panel-soft p-8 text-center text-ink-mute text-sm">{t("routes-convergencia.loading")}</div>
            ) : regionalRec ? (
              <RegionalDetail rec={regionalRec} />
            ) : (
              <div className="panel-soft p-8 text-center text-ink-mute text-sm">{t("routes-convergencia.empty_regional")}</div>
            )}
          </section>
        ) : (
        <div className="grid lg:grid-cols-[260px_1fr] gap-5">
          {/* country rail — cross-country overview for the active lens */}
          <aside className="lg:border-r lg:border-line lg:pr-4">
            <div className="kicker text-ink-dim mb-2">
              {t("routes-convergencia.rail_25_countries")} · {mode === "genero" ? t("routes-convergencia.rail_sort_gap") : t("routes-convergencia.rail_sort_convergence")}
            </div>
            <ul className="space-y-0.5 max-h-[70vh] overflow-y-auto scroll-thin">
              {mode === "genero"
                ? countriesByGap.map((e) => {
                    const sel = e.geography_iso === iso;
                    return (
                      <li key={e.geography_iso}>
                        <button type="button" onClick={() => setIso(e.geography_iso)}
                          className={`w-full text-left px-2 py-1.5 rounded-[2px] flex items-center justify-between gap-2 ${sel ? "bg-accent/10" : "hover:bg-bg-soft"}`}>
                          <span className={`text-xs truncate ${sel ? "text-accent" : "text-ink"}`}>{countryLabel(e.geography_iso, e.country_name, lang)}</span>
                          <span className="font-mono text-[10px] tabular-nums shrink-0" style={{ color: (e.income_gap_pct ?? 0) >= 12 ? "var(--bad)" : "var(--ink-mute)" }}
                            title={t("routes-convergencia.rail_gap_tooltip", { pct: e.income_gap_pct ?? 0 })}>
                            {e.income_gap_pct != null ? `${e.income_gap_pct}%` : "·"}
                          </span>
                        </button>
                      </li>
                    );
                  })
                : countriesForParam.map((e) => {
                    const vm = VERDICT_META[e.sigma_verdict] ?? VERDICT_META["estable"];
                    const sel = e.geography_iso === iso;
                    return (
                      <li key={e.geography_iso}>
                        <button type="button" onClick={() => setIso(e.geography_iso)}
                          className={`w-full text-left px-2 py-1.5 rounded-[2px] flex items-center justify-between gap-2 ${sel ? "bg-accent/10" : "hover:bg-bg-soft"}`}>
                          <span className={`text-xs truncate ${sel ? "text-accent" : "text-ink"}`}>{countryLabel(e.geography_iso, e.country_name, lang)}</span>
                          <span className="font-mono text-[10px] tabular-nums shrink-0" style={{ color: vm.tone }}
                            title={`σ: ${t(`routes-convergencia.${vm.key}`)}${e.sigma_change_pct != null ? ` (${e.sigma_change_pct}% CV)` : ""}`}>
                            {e.sigma_change_pct != null ? `${e.sigma_change_pct > 0 ? "+" : ""}${e.sigma_change_pct}%` : "·"}
                          </span>
                        </button>
                      </li>
                    );
                  })}
            </ul>
            <p className="text-[10px] text-ink-dim font-mono mt-2 leading-relaxed">
              {mode === "genero"
                ? t("routes-convergencia.rail_footnote_gender")
                : t("routes-convergencia.rail_footnote_convergence")}
            </p>
          </aside>

          {/* detail */}
          <section className="min-w-0">
            {loading ? (
              <div className="panel-soft p-8 text-center text-ink-mute text-sm">{t("routes-convergencia.loading")}</div>
            ) : mode === "genero" ? (
              genderRec ? <GenderDetail rec={genderRec} /> : (
                <div className="panel-soft p-8 text-center text-ink-mute text-sm">{t("routes-convergencia.empty_gender")}</div>
              )
            ) : !rec ? (
              <div className="panel-soft p-8 text-center text-ink-mute text-sm">
                {t("routes-convergencia.empty_convergence")}
              </div>
            ) : (
              <ConvergenceDetail rec={rec} />
            )}
          </section>
        </div>
        )}
      </div>
    </main>
  );
}

function ConvergenceDetail({ rec }: { rec: ConvergenceRecord }) {
  const t = useT();
  const { lang } = useLang();
  const sigmaVm = VERDICT_META[rec.sigma.verdict] ?? VERDICT_META["estable"];
  const betaVm = VERDICT_META[rec.beta.verdict] ?? VERDICT_META["sin-señal"];
  const regionsByEnd = [...rec.regions].sort((a, b) => b.end - a.end);
  // β scatter points: initial level (x) vs annualised growth (y)
  const scatter = rec.regions.map((r) => ({
    x: r.base, y: r.cagr_pct, region: pretty(r.region),
    color: CLASS_META[r.classification]?.color ?? "var(--ink-3)",
  }));

  return (
    <div className="space-y-5">
      {/* header row */}
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="text-xl font-medium text-ink">
          {countryLabel(rec.geography_iso, rec.country_name, lang)} · <span className="text-ink-mute">{rec.metric_label_es}</span>
        </h2>
        <span className={`font-mono text-[10px] uppercase tracking-wide px-2 py-0.5 border rounded-[2px] ${
          rec.granularity === "province" ? "border-cite/40 text-cite" : "border-warn/40 text-warn"
        }`} title={rec.granularity_note_es}>
          {rec.granularity === "province" ? t("routes-convergencia.granularity_province") : t("routes-convergencia.granularity_macroregion")} · {rec.n_regions} {t("routes-convergencia.regions_word")} · {rec.base_year}–{rec.end_year}
        </span>
      </div>

      {/* verdict cards */}
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-1">{t("routes-convergencia.sigma_card_title")}</div>
          <div className="text-2xl font-medium" style={{ color: sigmaVm.tone }}>{t(`routes-convergencia.${sigmaVm.key}`)}</div>
          <p className="text-xs text-ink-mute mt-1 leading-relaxed">
            {rec.sigma.cv_change_pct == null ? (
              // No dispersion to trend: the source publishes one value for every
              // region, so a % change off it would be rounding noise.
              t("routes-convergencia.sigma_no_dispersion")
            ) : (
              <>
                {t("routes-convergencia.sigma_variation_regions_prefix")}{" "}
                {rec.sigma.cv_change_pct < 0 ? t("routes-convergencia.fell") : t("routes-convergencia.rose")}{" "}
                <span className="font-mono text-ink">{Math.abs(rec.sigma.cv_change_pct)}%</span>{" "}
                {t("routes-convergencia.between_years", { base: rec.base_year, end: rec.end_year })}
              </>
            )}
          </p>
        </div>
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-1">{t("routes-convergencia.beta_card_title")}</div>
          <div className="text-2xl font-medium" style={{ color: betaVm.tone }}>{t(`routes-convergencia.${betaVm.key}`)}</div>
          <p className="text-xs text-ink-mute mt-1 leading-relaxed">
            {t("routes-convergencia.beta_slope_label")} <span className="font-mono text-ink">{rec.beta.slope}</span> · R²{" "}
            <span className="font-mono text-ink">{rec.beta.r2}</span>
            {rec.beta.p_value != null && <> · p <span className="font-mono text-ink">{rec.beta.p_value}</span></>} · n={rec.beta.n}.
            {rec.summary.catching_up > 0 && <> <span className="font-mono" style={{ color: "var(--good)" }}>{rec.summary.catching_up}</span> {t("routes-convergencia.class_alcanzando")},</>}
            {" "}<span className="font-mono" style={{ color: "var(--bad)" }}>{rec.summary.falling_behind}</span> {t("routes-convergencia.class_rezagandose")}.
          </p>
          {rec.beta.verdict === "no-concluyente" && (
            <p className="text-[10px] text-ink-dim mt-1.5 leading-relaxed">{t("routes-convergencia.beta_gate_note")}</p>
          )}
        </div>
      </div>

      {/* σ chart */}
      <div className="panel-soft p-4">
        <div className="kicker text-ink-dim mb-3">{t("routes-convergencia.sigma_chart_title")}</div>
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={rec.sigma.series} margin={{ top: 5, right: 12, bottom: 5, left: -8 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
            <XAxis dataKey="year" tick={{ fontSize: 10, fill: "var(--ink-3)" }} stroke="var(--hairline)" />
            <YAxis tick={{ fontSize: 10, fill: "var(--ink-3)" }} stroke="var(--hairline)" width={48}
              tickFormatter={(v: number) => v.toFixed(2)} />
            <Tooltip itemSorter={() => 0} contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--hairline)", fontSize: 11 }}
              formatter={(v) => [typeof v === "number" ? v.toFixed(3) : String(v ?? ""), "CV"]} />
            <Line type="monotone" dataKey="cv" stroke={sigmaVm.tone} strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
        <p className="text-[10px] text-ink-dim font-mono mt-1">{t("routes-convergencia.sigma_chart_note")}</p>
      </div>

      {/* β scatter */}
      <div className="panel-soft p-4">
        <div className="kicker text-ink-dim mb-3">{t("routes-convergencia.beta_chart_title", { base: rec.base_year })}</div>
        <ResponsiveContainer width="100%" height={220}>
          <ScatterChart margin={{ top: 5, right: 12, bottom: 16, left: -8 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
            <XAxis type="number" dataKey="x" name={t("routes-convergencia.axis_initial_level")} tick={{ fontSize: 10, fill: "var(--ink-3)" }}
              stroke="var(--hairline)" domain={["dataMin - 2", "dataMax + 2"]}
              label={{ value: t("routes-convergencia.axis_index_year", { base: rec.base_year }), position: "insideBottom", offset: -8, fontSize: 10, fill: "var(--ink-3)" }} />
            <YAxis type="number" dataKey="y" name={t("routes-convergencia.axis_growth_per_year")} tick={{ fontSize: 10, fill: "var(--ink-3)" }}
              stroke="var(--hairline)" width={48} />
            <ZAxis range={[40, 40]} />
            <ReferenceLine y={rec.national.cagr_pct ?? 0} stroke="var(--ink-3)" strokeDasharray="3 3"
              label={{ value: t("routes-convergencia.ref_national_short"), fontSize: 9, fill: "var(--ink-3)", position: "right" }} />
            <Tooltip itemSorter={() => 0} cursor={{ strokeDasharray: "3 3" }}
              contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--hairline)", fontSize: 11 }}
              formatter={(v, n) => [typeof v === "number" ? v.toFixed(1) : String(v ?? ""), n ?? ""]}
              labelFormatter={() => ""} />
            <Scatter data={scatter}>
              {scatter.map((p, i) => <Cell key={i} fill={p.color} />)}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
        <p className="text-[10px] text-ink-dim font-mono mt-1">{t("routes-convergencia.beta_chart_note")}</p>
      </div>

      {/* region list */}
      <div className="panel-soft p-4">
        <div className="kicker text-ink-dim mb-3">{t("routes-convergencia.region_trajectory_title", { base: rec.base_year, end: rec.end_year })}</div>
        <ul className="divide-y divide-line-soft">
          {regionsByEnd.map((r) => {
            const cm = CLASS_META[r.classification] ?? CLASS_META["sin referencia"];
            return (
              <li key={r.region} className="grid grid-cols-[1fr_auto_auto] sm:grid-cols-[1fr_120px_auto_auto] items-center gap-x-3 py-2">
                <div className="min-w-0">
                  <span className="text-[13px] text-ink truncate">{pretty(r.region)}</span>
                  <span className="ml-2 font-mono text-[9px] uppercase tracking-wide px-1.5 py-px rounded-[2px]"
                    style={{ color: cm.color, border: `1px solid color-mix(in srgb, ${cm.color} 35%, transparent)` }}>
                    {t(`routes-convergencia.${cm.key}`)}
                  </span>
                </div>
                <div className="hidden sm:block">
                  <MiniLineChart values={r.traj.map((pt) => ({ year: pt.year, score: pt.value }))}
                    width={120} height={28} color={cm.color}
                    ariaLabel={t("routes-convergencia.region_traj_aria", { region: pretty(r.region), base: r.base_year, end: r.end_year })} />
                </div>
                <div className="font-mono text-[11px] tabular-nums text-ink-mute text-right whitespace-nowrap">
                  {r.base} → <span className="text-ink">{r.end}</span>
                </div>
                <div className="font-mono text-[11px] tabular-nums text-right whitespace-nowrap w-14"
                  style={{ color: r.cagr_pct >= (rec.national.cagr_pct ?? 0) ? "var(--good)" : "var(--ink-mute)" }}>
                  {r.cagr_pct > 0 ? "+" : ""}{r.cagr_pct}%/a
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* methodology */}
      <details className="panel-soft p-4">
        <summary className="cursor-pointer text-sm text-ink-mute hover:text-ink">{t("routes-convergencia.methodology_summary")}</summary>
        <p className="text-xs text-ink-mute leading-relaxed mt-3">{rec.methodology_es}</p>
        <p className="text-xs text-ink-mute leading-relaxed mt-2">
          {rec.granularity_note_es} {t("routes-convergencia.source_label")}{" "}
          <a href={rec.source_url} target="_blank" rel="noreferrer" className="text-cite hover:underline">{rec.source} ↗</a>.
          {" "}{t("routes-convergencia.citation_id_label")} <span className="font-mono text-ink">{rec.citation_id}</span>.
        </p>
      </details>
    </div>
  );
}

function GenderDetail({ rec }: { rec: GenderRecord }) {
  const t = useT();
  const { lang } = useLang();
  const n = rec.national;
  // merge ratio series by year for a single multi-line chart
  const byYear = new Map<number, any>();
  const put = (arr: { year: number; value: number }[], key: string) => {
    for (const p of arr) {
      const row = byYear.get(p.year) ?? { year: p.year };
      row[key] = p.value;
      byYear.set(p.year, row);
    }
  };
  put(n.gdi_series, "gdi");
  put(n.income_ratio_series, "ingreso");
  put(n.health_ratio_series, "salud");
  put(n.edu_ratio_series, "educacion");
  const chart = [...byYear.values()].sort((a, b) => a.year - b.year);
  const regionsByGap = [...rec.regions]
    .filter((r) => r.income_gap_pct != null)
    .sort((a, b) => (b.income_gap_pct ?? 0) - (a.income_gap_pct ?? 0));
  const maxGap = Math.max(1, ...regionsByGap.map((r) => r.income_gap_pct ?? 0));
  const verdictTone = n.verdict === "cerrándose" ? "var(--good)" : n.verdict === "ampliándose" ? "var(--bad)" : "var(--ink-2)";

  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="text-xl font-medium text-ink">{countryLabel(rec.geography_iso, rec.country_name, lang)} · <span className="text-ink-mute">{t("routes-convergencia.gender_subtitle")}</span></h2>
        <span className={`font-mono text-[10px] uppercase tracking-wide px-2 py-0.5 border rounded-[2px] ${
          rec.granularity === "province" ? "border-cite/40 text-cite" : "border-warn/40 text-warn"
        }`} title={rec.granularity_note_es}>
          {/* GDL publishes gendered sub-indices nationally only for some
              countries; say "national" rather than claim a regional
              granularity next to a zero region count. */}
          {rec.n_regions === 0
            ? t("routes-convergencia.granularity_national")
            : `${rec.granularity === "province" ? t("routes-convergencia.granularity_province") : t("routes-convergencia.granularity_macroregion")} · ${rec.n_regions} ${t("routes-convergencia.regions_word")}`}
          {" · "}{rec.base_year}–{rec.end_year}
        </span>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-1">{t("routes-convergencia.gdi_card_title")}</div>
          <div className="text-2xl font-medium" style={{ color: verdictTone }}>
            {n.gdi_last} <span className="text-sm text-ink-mute">({t(`routes-convergencia.${GENDER_VERDICT_KEY[n.verdict] ?? "gender_verdict_estable"}`)})</span>
          </div>
          <p className="text-xs text-ink-mute mt-1 leading-relaxed">
            {t("routes-convergencia.gdi_card_desc", { first: n.gdi_first, last: n.gdi_last, base: rec.base_year, end: rec.end_year })}
          </p>
        </div>
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-1">{t("routes-convergencia.income_gap_card_title")}</div>
          <div className="text-2xl font-medium" style={{ color: (n.income_gap_pct ?? 0) >= 12 ? "var(--bad)" : "var(--ink)" }}>
            {n.income_gap_pct != null ? `${n.income_gap_pct}%` : "—"}
          </div>
          <p className="text-xs text-ink-mute mt-1 leading-relaxed">
            {t("routes-convergencia.income_gap_card_desc", { ratio: n.income_ratio_last ?? "—" })}
          </p>
        </div>
      </div>

      <div className="panel-soft p-4">
        <div className="kicker text-ink-dim mb-3">{t("routes-convergencia.ratio_chart_title")}</div>
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={chart} margin={{ top: 5, right: 12, bottom: 5, left: -8 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
            <XAxis dataKey="year" tick={{ fontSize: 10, fill: "var(--ink-3)" }} stroke="var(--hairline)" />
            <YAxis tick={{ fontSize: 10, fill: "var(--ink-3)" }} stroke="var(--hairline)" width={44} domain={["auto", "auto"]}
              tickFormatter={(v: number) => v.toFixed(2)} />
            <ReferenceLine y={1} stroke="var(--ink-3)" strokeDasharray="3 3"
              label={{ value: t("routes-convergencia.ref_parity"), fontSize: 9, fill: "var(--ink-3)", position: "right" }} />
            <Tooltip itemSorter={() => 0} contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--hairline)", fontSize: 11 }}
              formatter={(v, k) => [typeof v === "number" ? v.toFixed(3) : String(v ?? ""), k ?? ""]} />
            <Line type="monotone" dataKey="ingreso" stroke="var(--series-1)" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="educacion" stroke="var(--series-2)" strokeWidth={1.5} dot={false} />
            <Line type="monotone" dataKey="salud" stroke="var(--series-3)" strokeWidth={1.5} dot={false} />
            <Line type="monotone" dataKey="gdi" stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="4 2" dot={false} />
          </LineChart>
        </ResponsiveContainer>
        <div className="flex flex-wrap gap-3 mt-2 font-mono text-[10px] text-ink-mute">
          <span><span style={{ color: "var(--series-1)" }}>—</span> {t("routes-convergencia.legend_income")}</span>
          <span><span style={{ color: "var(--series-2)" }}>—</span> {t("routes-convergencia.legend_education")}</span>
          <span><span style={{ color: "var(--series-3)" }}>—</span> {t("routes-convergencia.legend_health")}</span>
          <span><span style={{ color: "var(--ink-2)" }}>--</span> {t("routes-convergencia.legend_gdi")}</span>
        </div>
      </div>

      {regionsByGap.length > 0 && (
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-3">{t("routes-convergencia.gender_region_gap_title")}</div>
          <ul className="space-y-1.5">
            {regionsByGap.map((r) => (
              <li key={r.region} className="grid grid-cols-[1fr_2fr_auto] items-center gap-x-3 text-xs">
                <span className="text-ink truncate">{pretty(r.region)}</span>
                <div className="h-2 bg-bg-soft rounded-[2px] overflow-hidden">
                  <div className="h-full rounded-[2px]" style={{
                    width: `${((r.income_gap_pct ?? 0) / maxGap) * 100}%`,
                    background: (r.income_gap_pct ?? 0) >= 12 ? "var(--bad)" : "color-mix(in srgb, var(--bad) 60%, transparent)",
                  }} />
                </div>
                <span className="font-mono tabular-nums text-ink-mute text-right w-12">{r.income_gap_pct}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="panel-soft p-4">
        <summary className="cursor-pointer text-sm text-ink-mute hover:text-ink">{t("routes-convergencia.methodology_summary")}</summary>
        <p className="text-xs text-ink-mute leading-relaxed mt-3">{rec.methodology_es}</p>
        <p className="text-xs text-ink-mute leading-relaxed mt-2">
          {rec.granularity_note_es} {t("routes-convergencia.source_label")}{" "}
          <a href={rec.source_url} target="_blank" rel="noreferrer" className="text-cite hover:underline">{rec.source} ↗</a>.
          {" "}{t("routes-convergencia.citation_label")} <span className="font-mono text-ink">{rec.citation_id}</span>.
        </p>
      </details>
    </div>
  );
}

function RegionalDetail({ rec }: { rec: RegionalRecord }) {
  const t = useT();
  const { lang } = useLang();
  const sigmaVm = VERDICT_META[rec.sigma.verdict] ?? VERDICT_META["estable"];
  const betaVm = VERDICT_META[rec.beta.verdict] ?? VERDICT_META["sin-señal"];
  const byEnd = [...rec.countries].sort((a, b) => b.end - a.end);
  const scatter = rec.countries.map((c) => ({ x: c.base, y: c.cagr_pct, country: countryLabel(c.iso, c.country_name, lang) }));

  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="text-xl font-medium text-ink">{t("routes-convergencia.regional_subtitle_latam")} · <span className="text-ink-mute">{rec.metric_label_es}</span></h2>
        <span className="font-mono text-[10px] uppercase tracking-wide px-2 py-0.5 border border-cite/40 text-cite rounded-[2px]">
          {rec.n_countries} {t("routes-convergencia.countries_word")} · {rec.base_year}–{rec.end_year}
        </span>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-1">{t("routes-convergencia.regional_sigma_card_title")}</div>
          <div className="text-2xl font-medium" style={{ color: sigmaVm.tone }}>{t(`routes-convergencia.${sigmaVm.key}`)}</div>
          <p className="text-xs text-ink-mute mt-1 leading-relaxed">
            {t("routes-convergencia.sigma_variation_countries_prefix")}{" "}
            {rec.sigma.cv_change_pct != null && rec.sigma.cv_change_pct < 0 ? t("routes-convergencia.fell") : t("routes-convergencia.rose")}{" "}
            <span className="font-mono text-ink">{rec.sigma.cv_change_pct != null ? `${Math.abs(rec.sigma.cv_change_pct)}%` : "—"}</span> {t("routes-convergencia.since_year", { base: rec.base_year })}
          </p>
        </div>
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-1">{t("routes-convergencia.regional_beta_card_title")}</div>
          <div className="text-2xl font-medium" style={{ color: betaVm.tone }}>{t(`routes-convergencia.${betaVm.key}`)}</div>
          <p className="text-xs text-ink-mute mt-1 leading-relaxed">
            {t("routes-convergencia.beta_slope_label")} <span className="font-mono text-ink">{rec.beta.slope}</span> · R² <span className="font-mono text-ink">{rec.beta.r2}</span>
            {rec.beta.p_value != null && <> · p <span className="font-mono text-ink">{rec.beta.p_value}</span></>} · n={rec.beta.n}.
            {rec.summary.fastest?.length > 0 && <> {t("routes-convergencia.fastest_growing")} {rec.summary.fastest.map((c) => c.country_name).join(", ")}.</>}
          </p>
          {rec.beta.verdict === "no-concluyente" && (
            <p className="text-[10px] text-ink-dim mt-1.5 leading-relaxed">{t("routes-convergencia.beta_gate_note")}</p>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-3">{t("routes-convergencia.regional_sigma_chart_title")}</div>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={rec.sigma.series} margin={{ top: 5, right: 12, bottom: 5, left: -8 }}>
              <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
              <XAxis dataKey="year" tick={{ fontSize: 10, fill: "var(--ink-3)" }} stroke="var(--hairline)" />
              <YAxis tick={{ fontSize: 10, fill: "var(--ink-3)" }} stroke="var(--hairline)" width={48} tickFormatter={(v: number) => v.toFixed(2)} />
              <Tooltip itemSorter={() => 0} contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--hairline)", fontSize: 11 }} formatter={(v) => [typeof v === "number" ? v.toFixed(3) : String(v ?? ""), "CV"]} />
              <Line type="monotone" dataKey="cv" stroke={sigmaVm.tone} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="panel-soft p-4">
          <div className="kicker text-ink-dim mb-3">{t("routes-convergencia.regional_beta_chart_title", { base: rec.base_year })}</div>
          <ResponsiveContainer width="100%" height={180}>
            <ScatterChart margin={{ top: 5, right: 12, bottom: 14, left: -8 }}>
              <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
              <XAxis type="number" dataKey="x" tick={{ fontSize: 10, fill: "var(--ink-3)" }} stroke="var(--hairline)" domain={["dataMin - 2", "dataMax + 2"]} />
              <YAxis type="number" dataKey="y" tick={{ fontSize: 10, fill: "var(--ink-3)" }} stroke="var(--hairline)" width={44} />
              <ZAxis range={[36, 36]} />
              <Tooltip itemSorter={() => 0} cursor={{ strokeDasharray: "3 3" }} contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--hairline)", fontSize: 11 }}
                formatter={(v, n) => [typeof v === "number" ? v.toFixed(1) : String(v ?? ""), n ?? ""]} labelFormatter={() => ""} />
              <Scatter data={scatter} fill={betaVm.tone === "var(--ink-2)" ? "var(--cite, #3471ba)" : betaVm.tone} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="panel-soft p-4">
        <div className="kicker text-ink-dim mb-3">{t("routes-convergencia.ranking_title", { base: rec.base_year, end: rec.end_year })}</div>
        <ul className="divide-y divide-line-soft">
          {byEnd.map((c, i) => (
            <li key={c.iso} className="grid grid-cols-[1fr_auto_auto] sm:grid-cols-[24px_1fr_120px_auto_auto] items-center gap-x-3 py-2">
              <span className="hidden sm:block font-mono text-[11px] text-ink-dim text-right">{i + 1}</span>
              <span className="text-[13px] text-ink truncate">{countryLabel(c.iso, c.country_name, lang)}</span>
              <div className="hidden sm:block">
                <MiniLineChart values={c.traj.map((t) => ({ year: t.year, score: t.value }))} width={120} height={28}
                  color="var(--cite, #3471ba)" ariaLabel={t("routes-convergencia.ranking_traj_aria", { country: countryLabel(c.iso, c.country_name, lang) })} />
              </div>
              <div className="font-mono text-[11px] tabular-nums text-ink-mute text-right whitespace-nowrap">
                {c.base} → <span className="text-ink">{c.end}</span>
              </div>
              <div className="font-mono text-[11px] tabular-nums text-right whitespace-nowrap w-14"
                style={{ color: c.cagr_pct >= 0.5 ? "var(--good)" : "var(--ink-mute)" }}>
                {c.cagr_pct > 0 ? "+" : ""}{c.cagr_pct}%/a
              </div>
            </li>
          ))}
        </ul>
      </div>

      <details className="panel-soft p-4">
        <summary className="cursor-pointer text-sm text-ink-mute hover:text-ink">{t("routes-convergencia.methodology_summary")}</summary>
        <p className="text-xs text-ink-mute leading-relaxed mt-3">{rec.methodology_es}</p>
        <p className="text-xs text-ink-mute leading-relaxed mt-2">
          {t("routes-convergencia.source_label")} <a href={rec.source_url} target="_blank" rel="noreferrer" className="text-cite hover:underline">{rec.source} ↗</a>.
          {" "}{t("routes-convergencia.citation_label")} <span className="font-mono text-ink">{rec.citation_id}</span>.
        </p>
      </details>
    </div>
  );
}
