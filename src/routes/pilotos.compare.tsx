import { useEffect, useMemo, useState } from "react";
import { Link, useSearch } from "@tanstack/react-router";
import type { PilotTemplate } from "@/types/pilot";
import { simulate, defaultSliderState, fmtUsd } from "@/lib/pilot-engine";
import { TopNav } from "@/components/TopNav";
import { useT, useLang } from "@/i18n/I18nProvider";
import { pilotName } from "@/lib/pilot-i18n";
import { parsePilotTemplate } from "@/lib/pilot-validate";
import { countryName, paramName } from "@/lib/localize-geo";
import { fieldStatusLabelKey, isFieldStatus } from "@/lib/pilot-stage";
import { usePilotCompareStore } from "@/store/pilotCompareStore";

export function PilotosComparePage() {
  const t = useT();
  const { lang } = useLang();
  const search = useSearch({ strict: false }) as { slugs?: string };
  const storeSlugs = usePilotCompareStore((s) => s.slugs);

  // Source of truth: ?slugs=a,b,c URL param (shareable). Fallback to store.
  const slugs = useMemo(() => {
    const fromUrl = (search.slugs || "").split(",").map((s) => s.trim()).filter(Boolean);
    return fromUrl.length > 0 ? fromUrl : storeSlugs;
  }, [search.slugs, storeSlugs]);

  const [templates, setTemplates] = useState<Record<string, PilotTemplate | null>>({});

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      slugs.map(async (slug) => {
        try {
          const r = await fetch(`/data/pilots/${slug}.json`);
          if (!r.ok) return [slug, null] as const;
          return [slug, parsePilotTemplate(await r.json())] as const;
        } catch {
          return [slug, null] as const;
        }
      })
    ).then((pairs) => {
      if (cancelled) return;
      setTemplates(Object.fromEntries(pairs));
    });
    return () => { cancelled = true; };
  }, [slugs.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    return slugs.map((slug) => {
      const tpl = templates[slug];
      if (!tpl) return { slug, tpl: null as null, kpis: null as null };
      return { slug, tpl, kpis: simulate(tpl, defaultSliderState(tpl)) };
    });
  }, [slugs, templates]);

  return (
    <div className="min-h-[100svh] bg-[var(--paper)] text-[var(--ink)]">
      <TopNav
        crumb={
          <span className="flex items-center gap-2">
            <Link
              to="/pilotos"
              className="tap-target text-[var(--accent)] hover:text-[var(--accent-2)]"
            >
              ← {t("nav.pilots").toLowerCase()}
            </Link>
            <span className="text-[var(--ink-3)] truncate">{t("pilots.compare.title")}</span>
          </span>
        }
      />

      <main className="px-4 sm:px-6 py-6 pb-24 md:pb-12">
        {slugs.length < 2 ? (
          <div className="py-12 text-center text-[var(--ink-3)] text-xs font-mono">
            {t("pilots.compare.empty")}
          </div>
        ) : (
          <div
            className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0"
            style={{ WebkitOverflowScrolling: "touch" }}
          >
            <table className="w-full min-w-[640px] text-xs border border-[var(--hairline)] bg-[var(--paper)]">
              <thead>
                <tr className="bg-[var(--paper-2)]">
                  <th className="text-left p-2 border-b border-[var(--hairline)] font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)] w-[110px] sm:w-[180px] sticky left-0 z-[1] bg-[var(--paper-2)]">
                    KPI
                  </th>
                  {rows.map((r) => (
                    <th key={r.slug} className="text-left p-2 border-b border-[var(--hairline)] font-mono uppercase tracking-wider text-[10px] text-[var(--accent-2)]">
                      <Link to="/pilotos/$slug" params={{ slug: r.slug }} className="hover:text-[var(--accent)]">
                        {r.tpl ? pilotName(r.tpl, lang) : r.slug}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <Row label={t("pilots.compare.col_param")}>
                  {rows.map((r) => (
                    <Cell key={r.slug}>
                      {r.tpl ? paramName(r.tpl.parameter_primary, lang) : "—"}
                    </Cell>
                  ))}
                </Row>
                <Row label={t("pilots.compare.col_country")}>
                  {rows.map((r) => (
                    <Cell key={r.slug}>
                      {r.tpl
                        ? countryName(r.tpl.country_primary_iso3, lang) || r.tpl.country_primary_iso3
                        : "—"}
                    </Cell>
                  ))}
                </Row>
                <Row label={t("pilots.compare.col_owner")}>
                  {rows.map((r) => <Cell key={r.slug}>{r.tpl?.owner ?? "—"}</Cell>)}
                </Row>
                <Row label={t("pilots.compare.col_stage")}>
                  {rows.map((r) => (
                    <Cell key={r.slug}>
                      {isFieldStatus(r.tpl?.field_status) ? t(fieldStatusLabelKey(r.tpl.field_status)) : "—"}
                    </Cell>
                  ))}
                </Row>
                <Row label={t("pilots.compare.col_readiness")}>
                  {rows.map((r) => <Cell key={r.slug}>{r.tpl?.readiness ?? "—"}</Cell>)}
                </Row>
                <Row label={t("pilots.compare.col_capex")}>
                  {rows.map((r) => <CellMono key={r.slug}>{r.kpis ? fmtUsd(r.kpis.capex_usd) : "—"}</CellMono>)}
                </Row>
                <Row label={t("pilots.compare.col_opex")}>
                  {rows.map((r) => <CellMono key={r.slug}>{r.kpis ? fmtUsd(r.kpis.opex_usd_yr) : "—"}</CellMono>)}
                </Row>
                <Row label={t("pilots.compare.col_irr")}>
                  {rows.map((r) => <CellMono key={r.slug}>{r.kpis?.irr_pct == null ? "—" : `${r.kpis.irr_capped ? "≥" : ""}${r.kpis.irr_pct}%`}</CellMono>)}
                </Row>
                <Row label={t("pilots.compare.col_npv")}>
                  {rows.map((r) => <CellMono key={r.slug}>{r.kpis ? fmtUsd(r.kpis.npv_usd) : "—"}</CellMono>)}
                </Row>
                <Row label={t("pilots.compare.col_impact")}>
                  {rows.map((r) => (
                    <CellMono key={r.slug}>
                      {r.kpis ? `${r.kpis.impact_per_yr.toLocaleString(lang)} ${r.kpis.impact_unit}` : "—"}
                    </CellMono>
                  ))}
                </Row>
                <Row label={t("pilots.compare.col_unit_cost")}>
                  {rows.map((r) => <CellMono key={r.slug}>{r.kpis ? fmtUsd(r.kpis.cost_per_impact_usd) : "—"}</CellMono>)}
                </Row>
                <Row label={t("pilots.compare.col_payback")}>
                  {rows.map((r) => (
                    <CellMono key={r.slug}>
                      {r.kpis?.payback_years == null ? "n/a" : `${r.kpis.payback_years.toFixed(1)}y`}
                    </CellMono>
                  ))}
                </Row>
                <Row label={t("pilots.compare.col_risk")}>
                  {rows.map((r) => <CellMono key={r.slug}>{r.kpis ? `${r.kpis.risk_score}/100` : "—"}</CellMono>)}
                </Row>
                <Row label={t("pilots.compare.col_bank")}>
                  {rows.map((r) => <CellMono key={r.slug}>{r.kpis ? `${r.kpis.bankability_score}/${r.kpis.bankability_max}` : "—"}</CellMono>)}
                </Row>
                <Row label={t("pilots.compare.col_ttfi")}>
                  {rows.map((r) => <CellMono key={r.slug}>{r.kpis ? `${r.kpis.time_to_first_impact_months} m` : "—"}</CellMono>)}
                </Row>
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <tr className="border-b border-[var(--hairline-2)]">
      <th className="text-left p-2 font-mono uppercase tracking-wider text-[10px] text-[var(--ink-3)] align-top sticky left-0 z-[1] bg-[var(--paper)]">
        {label}
      </th>
      {children}
    </tr>
  );
}

function Cell({ children }: { children: React.ReactNode }) {
  return <td className="p-2 align-top text-[var(--ink)]">{children}</td>;
}

function CellMono({ children }: { children: React.ReactNode }) {
  return <td className="p-2 align-top font-mono text-[var(--ink)]">{children}</td>;
}
