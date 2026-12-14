import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import type { PilotTemplate, PilotKpis } from "@/types/pilot";
import { fmtUsd, aggregatePortfolio, type PortfolioMember } from "@/lib/pilot-engine";
import { paramBySlug } from "@/data/parameters";
import { countryName, paramAbbrev } from "@/lib/localize-geo";
import { pilotName } from "@/lib/pilot-i18n";
import { useLang, useT } from "@/i18n/I18nProvider";
import { investmentTier, tierMeta, TIER_ORDER, type InvestmentTier } from "@/lib/investment-stage";

/**
 * Portfolio aggregator. Given 3-8 pilot members (template + KPIs),
 * computes a blended view: total CAPEX/OPEX, weighted IRR, aggregate impact,
 * blended risk register, financing breakdown, and a member list with
 * removable chips.
 *
 * Member kpis are passed in pre-computed at template-default sliders.
 */
export function PortfolioAggregator({
  members,
  onRemove,
}: {
  members: PortfolioMember[];
  onRemove?: (slug: string) => void;
}) {
  const { lang } = useLang();
  const t = useT();
  const agg = useMemo(() => aggregatePortfolio(members), [members]);

  // Investment-stage labels via i18n
  const TIER_LABEL: Record<InvestmentTier, string> = {
    "investment-ready": t("components-pilot-PortfolioAggregator.tier_investment_ready"),
    "in-development": t("components-pilot-PortfolioAggregator.tier_in_development"),
    concept: t("components-pilot-PortfolioAggregator.tier_concept"),
  };

  // Top risks across the portfolio — sorted by severity, dedup by label
  const blendedRisks = useMemo(() => {
    const seen = new Map<string, { type: string; label: string; severity: number; sources: string[] }>();
    for (const m of members) {
      for (const r of m.template.risks) {
        const key = r.label.toLowerCase();
        const prev = seen.get(key);
        if (prev) {
          prev.severity = Math.max(prev.severity, r.severity);
          prev.sources.push(m.template.slug);
        } else {
          seen.set(key, { type: r.type, label: r.label, severity: r.severity, sources: [m.template.slug] });
        }
      }
    }
    return Array.from(seen.values()).sort((a, b) => b.severity - a.severity).slice(0, 6);
  }, [members]);

  // Investment-stage mix — counts + CAPEX-weighted exposure per tier. The
  // capital-weighted split is the de-risking read an LP wants: how much of the
  // committed capital sits in proven (ready) vs concept-stage pilots.
  const stageMix = useMemo(() => {
    const acc: Record<InvestmentTier, { count: number; capex: number }> = {
      "investment-ready": { count: 0, capex: 0 },
      "in-development": { count: 0, capex: 0 },
      concept: { count: 0, capex: 0 },
    };
    for (const m of members) {
      const tier = investmentTier(m.template);
      acc[tier].count++;
      acc[tier].capex += m.kpis.capex_usd;
    }
    const totalCapex = members.reduce((s, m) => s + m.kpis.capex_usd, 0) || 1;
    return { acc, totalCapex };
  }, [members]);

  // Financing breakdown by source (% summed → re-normalized)
  const financing = useMemo(() => {
    const sources = agg.financing_edges.filter((e) => e.kind === "source");
    const total = sources.reduce((s, e) => s + e.value, 0) || 1;
    return sources
      .map((e) => ({ from: e.from, pct: (e.value / total) * 100 }))
      .sort((a, b) => b.pct - a.pct);
  }, [agg]);

  if (members.length === 0) {
    return (
      <div className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-6 text-center">
        <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ink-3)] mb-1">
          {t("components-pilot-PortfolioAggregator.empty_title")}
        </div>
        <p className="text-[var(--ink-2)] text-sm">
          {t("components-pilot-PortfolioAggregator.empty_body_before")} <Link to="/pilotos" className="text-[var(--accent)] hover:underline">/pilotos</Link> {t("components-pilot-PortfolioAggregator.empty_body_after")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top: member chip strip */}
      <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-3">
          {t("components-pilot-PortfolioAggregator.members_heading", { count: agg.count })}
        </h3>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {members.map((m) => {
            const param = paramBySlug(m.template.parameter_primary);
            return (
              <li
                key={m.template.slug}
                className="flex items-center justify-between gap-2 px-3 py-2 bg-[var(--paper-2)] border border-[var(--hairline-2)] rounded-[2px]"
              >
                <Link
                  to="/pilotos/$slug"
                  params={{ slug: m.template.slug }}
                  className="flex-1 min-w-0 group"
                >
                  <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)]">
                    <span className="text-[var(--accent)]">{param?.icon ?? "○"}</span>
                    <span title={countryName(m.template.country_primary_iso3, lang)}>
                      {m.template.country_primary_iso3}
                    </span>
                    <span>·</span>
                    <span>{fmtUsd(m.kpis.capex_usd)}</span>
                  </div>
                  <div className="text-xs text-[var(--ink)] group-hover:text-[var(--accent-2)] truncate mt-0.5">
                    {pilotName(m.template, lang)}
                  </div>
                </Link>
                {onRemove && (
                  <button
                    type="button"
                    onClick={() => onRemove(m.template.slug)}
                    className="tap-target text-[10px] font-mono text-[var(--ink-3)] hover:text-[var(--bad)] px-2"
                    aria-label={t("components-pilot-PortfolioAggregator.remove_aria", { slug: m.template.slug })}
                    title={t("components-pilot-PortfolioAggregator.remove_title")}
                  >
                    ×
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Investment-stage mix — CAPEX-weighted de-risking read for an LP */}
      <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-3">
          {t("components-pilot-PortfolioAggregator.stage_mix_heading")}
        </h3>
        <div className="flex h-7 rounded-[2px] overflow-hidden border border-[var(--hairline-2)] mb-3">
          {TIER_ORDER.map((tier) => {
            const pct = (stageMix.acc[tier].capex / stageMix.totalCapex) * 100;
            if (pct <= 0) return null;
            const m = tierMeta(tier);
            return (
              <div
                key={tier}
                title={t("components-pilot-PortfolioAggregator.stage_bar_title", { label: TIER_LABEL[tier], pct: pct.toFixed(0) })}
                className="flex items-center justify-center text-[10px] font-mono tabular-nums"
                style={{
                  width: `${pct}%`,
                  background: tier === "concept" ? "var(--ink-3)" : m.accentVar,
                  color: "var(--paper)",
                }}
              >
                {pct >= 12 ? `${pct.toFixed(0)}%` : ""}
              </div>
            );
          })}
        </div>
        <ul className="grid grid-cols-3 gap-2">
          {TIER_ORDER.map((tier) => {
            const m = tierMeta(tier);
            const cell = stageMix.acc[tier];
            return (
              <li key={tier} className="border-l-2 pl-2" style={{ borderColor: m.accentVar }}>
                <div className="flex items-baseline gap-1.5">
                  <span aria-hidden style={{ color: m.accentVar }}>{m.glyph}</span>
                  <span className="font-mono text-sm text-[var(--ink)] tabular-nums">{cell.count}</span>
                </div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] leading-tight">
                  {TIER_LABEL[tier]}
                </div>
                <div className="text-[10px] font-mono text-[var(--ink-3)]">{fmtUsd(cell.capex)}</div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Aggregate KPI grid */}
      <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-3">
          {t("components-pilot-PortfolioAggregator.kpis_heading")}
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          <AggKpi label={t("components-pilot-PortfolioAggregator.kpi_capex_total")} value={fmtUsd(agg.capex_total_usd)} accent />
          <AggKpi label={t("components-pilot-PortfolioAggregator.kpi_opex_yr")} value={fmtUsd(agg.opex_total_usd_yr)} />
          <AggKpi
            label={t("components-pilot-PortfolioAggregator.kpi_irr_weighted")}
            value={agg.irr_pct_weighted == null ? "—" : `${agg.irr_pct_weighted}%`}
            accent={agg.irr_pct_weighted != null && agg.irr_pct_weighted >= 10}
          />
          <AggKpi label={t("components-pilot-PortfolioAggregator.kpi_npv_aggregate")} value={fmtUsd(agg.npv_total_usd)} />
          <AggKpi
            label={t("components-pilot-PortfolioAggregator.kpi_annual_benefit")}
            value={fmtUsd(agg.benefit_total_usd_yr)}
          />
          <AggKpi
            label={`${t("components-pilot-PortfolioAggregator.kpi_impact_yr")}${agg.impact_unit_common ? ` · ${agg.impact_unit_common}` : ""}`}
            value={
              agg.impact_total_per_yr == null
                ? t("components-pilot-PortfolioAggregator.mixed_units")
                : agg.impact_total_per_yr.toLocaleString(lang)
            }
            full={agg.impact_unit_common == null}
          />
          <AggKpi
            label={t("components-pilot-PortfolioAggregator.kpi_risk_weighted")}
            value={`${agg.risk_score_weighted}`}
            accent={agg.risk_score_weighted < 40}
          />
          <AggKpi
            label={t("components-pilot-PortfolioAggregator.kpi_bankability_avg")}
            value={`${agg.bankability_avg_pct.toFixed(0)}%`}
            accent={agg.bankability_avg_pct >= 70}
          />
          <AggKpi
            label={t("components-pilot-PortfolioAggregator.kpi_coverage")}
            value={t("components-pilot-PortfolioAggregator.kpi_coverage_value", { countries: agg.countries.length, params: agg.parameters.length })}
          />
        </div>
      </section>

      {/* Two columns: financing breakdown + blended risk */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
          <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-3">
            {t("components-pilot-PortfolioAggregator.financing_heading")}
          </h3>
          {financing.length === 0 ? (
            <p className="text-xs text-[var(--ink-3)]">{t("components-pilot-PortfolioAggregator.financing_empty")}</p>
          ) : (
            <ul className="space-y-2">
              {financing.map((f) => (
                <li key={f.from} className="text-xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[var(--ink-2)]">{f.from}</span>
                    <span className="font-mono text-[var(--ink)]">{f.pct.toFixed(0)}%</span>
                  </div>
                  <div className="h-1.5 bg-[var(--hairline)] rounded-[1px] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)]"
                      style={{ width: `${Math.max(2, f.pct)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
          <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-3">
            {t("components-pilot-PortfolioAggregator.blended_risk_heading")}
          </h3>
          {blendedRisks.length === 0 ? (
            <p className="text-xs text-[var(--ink-3)]">{t("components-pilot-PortfolioAggregator.blended_risk_empty")}</p>
          ) : (
            <ol className="space-y-2">
              {blendedRisks.map((r) => (
                <li key={r.label} className="text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] uppercase text-[var(--ink-3)]">{r.type}</span>
                    <span className="text-[var(--ink)] flex-1">{r.label}</span>
                    <span
                      className="font-mono text-[10px] px-1.5 py-0.5 rounded-[2px] border"
                      style={{
                        color: r.severity >= 4 ? "var(--bad)" : "var(--warn)",
                        borderColor: r.severity >= 4 ? "var(--bad)" : "var(--warn)",
                      }}
                    >
                      {t("components-pilot-PortfolioAggregator.severity_badge", { severity: r.severity })}
                    </span>
                  </div>
                  {r.sources.length > 1 && (
                    <div className="text-[10px] font-mono text-[var(--ink-3)] mt-0.5">
                      {t("components-pilot-PortfolioAggregator.risk_recurrent", { count: r.sources.length })}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {/* Country / parameter coverage chips */}
      <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)] mb-3">
          {t("components-pilot-PortfolioAggregator.coverage_heading")}
        </h3>
        <div className="flex flex-col gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[var(--ink-3)] font-mono text-[10px] mr-1">{t("components-pilot-PortfolioAggregator.coverage_countries_label")}</span>
            {agg.countries.map((iso) => (
              <span key={iso}
                title={countryName(iso, lang)}
                className="px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider border border-[var(--hairline)] rounded-[2px] text-[var(--ink-2)]">
                {iso}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[var(--ink-3)] font-mono text-[10px] mr-1">{t("components-pilot-PortfolioAggregator.coverage_params_label")}</span>
            {agg.parameters.map((p) => (
              <span key={p}
                className="px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider border border-[var(--hairline)] rounded-[2px] text-[var(--accent-2)]">
                {paramAbbrev(p, lang)}
              </span>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function AggKpi({
  label,
  value,
  accent,
  full,
}: {
  label: string;
  value: string;
  accent?: boolean;
  full?: boolean;
}) {
  return (
    <div className={`bg-[var(--paper-2)] border border-[var(--hairline-2)] rounded-[2px] p-2 ${full ? "md:col-span-3 col-span-2" : ""}`}>
      <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] line-clamp-1">
        {label}
      </div>
      <div className={`font-mono text-sm mt-0.5 ${accent ? "text-[var(--accent-2)]" : "text-[var(--ink)]"}`}>
        {value}
      </div>
    </div>
  );
}
