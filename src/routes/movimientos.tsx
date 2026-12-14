import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { Traced } from "@/components/Traced";
import { PARAMETERS } from "@/data/parameters";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { useMetricL10n } from "@/lib/metric-l10n";

/**
 * /movimientos — proactive insight board (SOW Phase 2.3).
 *
 * The "what changed across the region" surface — deterministic statistical
 * signals (movers / outliers / convergence / leaders) from the cited
 * parameter-cache, computed at build time (public/data/insights/insights.json).
 * No LLM, no synthesis; every callout deep-links to its source and drills into
 * /explorar. The proactive layer that finds what a user wouldn't think to ask.
 */

type Tab = "movers" | "outliers" | "convergence" | "leaders";

/**
 * Reader language → Intl locale, for every number the BI/markets surfaces print.
 * Separators are not the same in the three languages we ship (es "163.882" /
 * "12,34" · en-US "163,882" / "12.34" · pt-BR "163.882" / "12,34"), and pt-BR
 * also differs from es for dates and currency — so this is a real three-way map,
 * never a two-way conditional. Single source of truth: /mercados, /mercados/$iso,
 * /explorar and /briefing all import it from here.
 */
export function numLocale(lang: Lang): string {
  return lang === "en" ? "en-US" : lang === "pt" ? "pt-BR" : "es";
}

function fmt(v: number, lang: Lang): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const loc = numLocale(lang);
  if (Math.abs(v) >= 10000) return Math.round(v).toLocaleString(loc);
  const dp = Math.abs(v) >= 10 ? 1 : 2;
  return v.toLocaleString(loc, { minimumFractionDigits: dp, maximumFractionDigits: dp, useGrouping: false });
}

interface Insights {
  generated_at: string; counts: Record<Tab, number>;
  movers: any[]; outliers: any[]; leaders: any[]; convergence: any[]; note: string;
}

export function MovimientosPage() {
  const { lang } = useLang();
  const t = useT();
  const [ins, setIns] = useState<Insights | null>(null);
  const [tab, setTab] = useState<Tab>("movers");
  const [pillar, setPillar] = useState("");

  useEffect(() => {
    let live = true;
    fetch("/data/insights/insights.json").then((r) => r.json()).then((d: Insights) => { if (live) setIns(d); }).catch(() => {});
    return () => { live = false; };
  }, []);

  // EN/PT overlay: insights.json carries canonical ES labels only; the metrics
  // registry supplies label_en/label_pt for every insight's metric id.
  const l10n = useMetricL10n();

  const items = useMemo(() => {
    if (!ins) return [];
    const arr = (ins[tab] as any[]) ?? [];
    const sel = pillar ? arr.filter((x) => x.cat === pillar) : arr;
    return sel.map((x) => {
      const { label, unit } = l10n(x.id, x.label, x.unit);
      return label === x.label && unit === x.unit ? x : { ...x, label, unit };
    });
  }, [ins, tab, pillar, l10n]);

  if (!ins) return <PageShell crumb={t("routes-movimientos.crumb")} title={t("routes-movimientos.title")} width="wide"><p className="kicker opacity-70">…</p></PageShell>;

  const exploreLink = (id: string, iso?: string) =>
    ({ to: "/explorar" as const, search: { m: id, view: "trend", ...(iso ? { c: iso } : {}) } as any });

  return (
    <PageShell crumb={t("routes-movimientos.crumb")} title={t("routes-movimientos.title")} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-4">{t("routes-movimientos.intro")}</p>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-4 pb-3 border-b border-[var(--hairline)]">
        <div className="flex items-center gap-1">
          {(["movers", "outliers", "convergence", "leaders"] as Tab[]).map((k) => (
            <button key={k} onClick={() => setTab(k)}
              className={`px-2.5 py-1 rounded text-xs border ${tab === k ? "bg-[var(--color-accent)] text-[var(--accent-contrast)] border-transparent font-semibold" : "border-[var(--hairline)] opacity-70 hover:opacity-100"}`}>
              {/* Badge = signals actually shipped in the file (the bake caps the
                  arrays below counts[k]); never promise items a user can't see. */}
              {t(`routes-movimientos.${k}`)} <span className="opacity-60">{((ins[k] as any[]) ?? []).length}</span>
            </button>
          ))}
        </div>
        <select value={pillar} onChange={(e) => setPillar(e.target.value)} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1 text-sm ml-auto">
          <option value="">{t("routes-movimientos.allPillars")}</option>
          {PARAMETERS.map((p) => <option key={p.slug} value={p.slug}>{paramName(p.slug, lang)}</option>)}
        </select>
      </div>

      {items.length > 120 && (
        <p className="kicker text-[10px] opacity-55 mb-3">
          {t("routes-movimientos.showing", { shown: 120, total: items.length })}
        </p>
      )}
      {items.length === 0 ? (
        <p className="kicker opacity-60 py-8">{t("routes-movimientos.none")}</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.slice(0, 120).map((x, i) => (
            <div key={i} className="border border-[var(--hairline)] rounded-lg p-3 hover:border-[var(--color-accent)]/40 transition-colors">
              <div className="flex items-start justify-between gap-2 mb-1">
                <div className="text-sm font-semibold leading-tight">
                  {x.iso ? countryName(x.iso, lang) : paramName(x.cat, lang)}
                </div>
                <span className="kicker text-[9px] opacity-50 shrink-0">{paramName(x.cat, lang)}</span>
              </div>
              <div className="text-xs opacity-75 leading-snug mb-2">{x.label} <span className="opacity-50">· {x.unit}</span></div>

              {tab === "movers" && (
                <div className="text-sm">
                  <span className="font-mono opacity-70">{fmt(x.from, lang)}</span>
                  <span className="opacity-40"> → </span>
                  <Traced cite={x.citation_id} value={x.to} unit={x.unit} year={x.to_year} geography={x.iso} label={x.label} display={<span className="font-mono font-semibold">{fmt(x.to, lang)}</span>} />
                  <span className="kicker text-[10px] opacity-50 ml-1">{x.from_year}→{x.to_year}</span>
                  <span className={`ml-2 text-xs font-semibold ${x.improving === null ? "opacity-50" : x.improving ? "text-[var(--good)]" : "text-[var(--bad)]"}`}>
                    {x.improving === null ? "" : x.improving ? "▲ " + t("routes-movimientos.improving") : "▼ " + t("routes-movimientos.declining")} ({x.delta_sd}{t("routes-movimientos.sigma")})
                  </span>
                </div>
              )}
              {tab === "outliers" && (
                <div className="text-sm">
                  <Traced cite={x.citation_id} value={x.value} unit={x.unit} year={x.year} geography={x.iso} label={x.label} display={<span className="font-mono font-semibold">{fmt(x.value, lang)}</span>} />
                  <span className="kicker text-[10px] opacity-50 ml-1">@{x.year}</span>
                  <span className={`ml-2 text-xs font-semibold ${x.good === null ? "opacity-50" : x.good ? "text-[var(--good)]" : "text-[var(--bad)]"}`}>
                    {x.z > 0 ? "+" : ""}{x.z}σ {x.z > 0 ? t("routes-movimientos.aboveMean") : t("routes-movimientos.belowMean")}{x.good === null ? "" : x.good ? ` · ${t("routes-movimientos.strength")}` : ` · ${t("routes-movimientos.concern")}`}
                  </span>
                </div>
              )}
              {tab === "convergence" && (
                <div className="text-sm">
                  <span className={`font-semibold ${x.converging ? "text-[var(--good)]" : "text-[var(--bad)]"}`}>{x.converging ? "→← " + t("routes-movimientos.converging") : "↔ " + t("routes-movimientos.diverging")}</span>
                  <span className="text-xs opacity-60 ml-1">{x.change_pct > 0 ? "+" : ""}{x.change_pct}% {t("routes-movimientos.cvNote")} {x.from_year}→{x.to_year}</span>
                </div>
              )}
              {tab === "leaders" && (
                <div className="text-sm">
                  <Traced cite={x.citation_id} value={x.value} unit={x.unit} year={x.year} geography={x.iso} label={x.label} display={<span className="font-mono font-semibold">{fmt(x.value, lang)}</span>} />
                  <span className={`ml-2 text-xs font-semibold ${x.rank === "top" ? "text-[var(--good)]" : "text-[var(--bad)]"}`}>{x.rank === "top" ? "★ " + t("routes-movimientos.leader") : "▽ " + t("routes-movimientos.laggard")}</span>
                </div>
              )}

              <Link {...exploreLink(x.id, x.iso)} className="inline-block mt-2 text-[11px] text-[var(--color-accent)] hover:underline">{t("routes-movimientos.explore")}</Link>
            </div>
          ))}
        </div>
      )}

      <p className="kicker text-[10px] opacity-45 mt-8 max-w-[820px]">{ins.note}</p>
    </PageShell>
  );
}
