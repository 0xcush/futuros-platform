import { useMemo } from "react";
import { useNavigate, useSearch, Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { Traced } from "@/components/Traced";
import { COUNTRIES } from "@/data/geographies";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";
import { useMetricL10n } from "@/lib/metric-l10n";
import { useBriefingData } from "@/lib/queries";
import { isStale } from "@/lib/vintage";
import { numLocale } from "./movimientos";

/**
 * /briefing — auto-generated, cited country briefing (SOW Phase 4.2).
 *
 * The artifact a minister's advisor forwards: a one-page, deterministic,
 * fully-cited briefing per economy, composed live from already-baked data
 * (markets screener + insights movers/leaders + elections). Stats-first — no
 * LLM authors a figure; the prose is templated around cited numbers. Print-clean
 * and ?c=ISO shareable. (Scheduled push remains the daemon's job.)
 */

interface ScreenerCell { v: number; y: number; c: string; s: [number, number][] }
interface ScreenerMeta { id: string; label: Record<Lang, string>; unit: string; good_direction: string; source: string; decimals: number; headline: boolean }
interface Screener { indicators: ScreenerMeta[]; countries: string[]; data: Record<string, Record<string, ScreenerCell>> }
interface Insights { movers: any[]; leaders: any[]; outliers: any[] }
const NOW = new Date().toISOString().slice(0, 10);
const NOW_YEAR = new Date().getFullYear();
const HEADLINE = ["imf_gdp_growth", "imf_weo_inflation", "imf_weo_govt_debt", "imf_weo_fiscal_balance", "unctad_fdi_inward_stock", "rl_est"];

function fmt(v: number, lang: Lang): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const loc = numLocale(lang);
  if (Math.abs(v) >= 10000) return Math.round(v).toLocaleString(loc);
  const dp = Math.abs(v) >= 10 ? 1 : 2;
  return v.toLocaleString(loc, { minimumFractionDigits: dp, maximumFractionDigits: dp, useGrouping: false });
}

/** Latest series point at-or-before `year`; null if the series starts later. */
function valueAsOf(s: [number, number][], year: number): { v: number; y: number } | null {
  let best: { v: number; y: number } | null = null;
  for (const [yy, vv] of s) if (yy <= year && (!best || yy > best.y)) best = { v: vv, y: yy };
  return best;
}

export function BriefingPage() {
  const { lang } = useLang();
  const t = useT();
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;
  const navigate = useNavigate();
  const { data: briefing } = useBriefingData<Screener, Insights>();
  const scr = briefing.screener;
  const ins = briefing.insights;
  const elx = briefing.elections;
  // EN/PT overlay: insights.json carries canonical ES labels only (the screener
  // already ships label per language); the metrics registry supplies
  // label_en/label_pt for every insight's metric id.
  const l10n = useMetricL10n();

  const iso = (search.c && COUNTRIES.some((c) => c.iso3 === search.c) ? search.c! : "BRA").toUpperCase();
  const metaById = useMemo(() => new Map((scr?.indicators ?? []).map((m) => [m.id, m])), [scr]);

  /**
   * IMF WEO series mix actuals with projections: each release projects five
   * years past its last observed year, so last actual = max WEO series year - 6.
   * Derived from the data itself, so the cutoff self-heals when a newer
   * vintage is re-ingested (horizon 2030 → last actual 2024; 2031 → 2025).
   */
  const weoLastActual = useMemo(() => {
    if (!scr) return null;
    let horizon = 0;
    for (const m of scr.indicators) {
      if (!m.source?.includes("World Economic Outlook")) continue;
      for (const cc of scr.countries) {
        for (const [y] of scr.data[cc]?.[m.id]?.s ?? []) if (y > horizon) horizon = y;
      }
    }
    return horizon ? horizon - 6 : null;
  }, [scr]);

  const headline = useMemo(() => {
    if (!scr) return [];
    // Every tile resolves to its latest OBSERVED year: WEO series are capped at
    // the vintage's last actual so projections never render as current stats,
    // and ranks compare countries at comparable vintages.
    const capFor = (m: ScreenerMeta) =>
      m.source?.includes("World Economic Outlook") ? (weoLastActual ?? NOW_YEAR) : NOW_YEAR;
    return HEADLINE.map((id) => {
      const m = metaById.get(id); const cell = scr.data[iso]?.[id];
      if (!m || !cell) return null;
      const cap = capFor(m);
      const a = valueAsOf(cell.s, cap) ?? { v: cell.v, y: cell.y };
      // rank within region (good-direction aware), over same-vintage values
      const vals: { iso: string; v: number }[] = [];
      for (const cc of scr.countries) {
        const c = scr.data[cc]?.[id]; if (!c) continue;
        const av = valueAsOf(c.s, cap); if (av) vals.push({ iso: cc, v: av.v });
      }
      const sorted = [...vals].sort((a2, b) => m.good_direction === "down" ? a2.v - b.v : b.v - a2.v);
      const rank = sorted.findIndex((x) => x.iso === iso) + 1;
      return { m, v: a.v, y: a.y, cite: cell.c, rank, n: vals.length };
    }).filter(Boolean) as { m: ScreenerMeta; v: number; y: number; cite: string; rank: number; n: number }[];
  }, [scr, iso, metaById, weoLastActual]);

  const movers = useMemo(() => (ins?.movers ?? []).filter((x) => x.iso === iso), [ins, iso]);
  const improvers = movers.filter((m) => m.improving === true).slice(0, 4);
  const decliners = movers.filter((m) => m.improving === false).slice(0, 4);
  const strengths = useMemo(() => (ins?.leaders ?? []).filter((x) => x.iso === iso && x.rank === "top"), [ins, iso]);
  const concerns = useMemo(() => {
    const lag = (ins?.leaders ?? []).filter((x) => x.iso === iso && x.rank === "bottom");
    const out = (ins?.outliers ?? []).filter((x) => x.iso === iso && x.good === false);
    const seen = new Set<string>(); const all = [...lag, ...out];
    return all.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
  }, [ins, iso]);
  const nextElection = useMemo(() => {
    const up = (elx?.entries ?? []).filter((e) => e.iso3 === iso && e.date >= NOW).sort((a, b) => a.date.localeCompare(b.date));
    return up[0] ?? null;
  }, [elx, iso]);

  if (!scr || !ins || !elx) return <PageShell crumb={t("routes-briefing.crumb")} title={t("routes-briefing.title")} width="narrow"><p className="kicker opacity-70">…</p></PageShell>;

  const list = (arr: any[], color: string, signed = false) => (
    <ul className="space-y-1 text-sm">
      {arr.length === 0 ? <li className="opacity-50">{t("routes-briefing.none")}</li> : arr.map((x, i) => {
        const { label, unit } = l10n(x.id, x.label, x.unit);
        return (
          <li key={i} className="flex items-baseline gap-2">
            <span className="opacity-80">{label}</span>
            {x.delta_sd != null && <span className={`text-xs font-mono ${color}`}>{signed && x.delta_sd > 0 ? "+" : ""}{x.delta_sd}σ</span>}
            {x.value != null && x.delta_sd == null && <Traced cite={x.citation_id} value={x.value} unit={unit} year={x.year} geography={iso} label={label} display={<span className="text-xs font-mono opacity-70">{fmt(x.value, lang)} {unit}</span>} />}
            {x.from != null && <span className="text-[11px] font-mono opacity-50">{fmt(x.from, lang)}→{fmt(x.to, lang)}</span>}
          </li>
        );
      })}
    </ul>
  );

  return (
    <PageShell crumb={`${t("routes-briefing.crumb")} · ${countryName(iso, lang)}`} title={t("routes-briefing.title")} width="narrow">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3 no-print">
        <label className="flex items-center gap-2 text-sm"><span className="kicker">{t("routes-briefing.pick")}</span>
          <select value={iso} onChange={(e) => navigate({ to: "/briefing", search: { c: e.target.value } as any, replace: true })} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1 text-sm">
            {[...COUNTRIES].sort((a, b) => countryName(a.iso3, lang).localeCompare(countryName(b.iso3, lang))).map((c) => <option key={c.iso3} value={c.iso3}>{countryName(c.iso3, lang)}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-3">
          <Link to="/mercados/$iso" params={{ iso } as any} className="text-xs text-[var(--color-accent)] hover:underline">{t("routes-briefing.explore")}</Link>
          <button onClick={() => window.print()} className="text-xs px-2.5 py-1 rounded border border-[var(--hairline)] opacity-80 hover:opacity-100">↓ {t("routes-briefing.print")}</button>
        </div>
      </div>

      <h2 className="text-2xl font-bold mb-1">{countryName(iso, lang)}</h2>
      <p className="text-sm opacity-70 mb-6 max-w-[680px]">{t("routes-briefing.intro")}</p>

      {/* headline tiles — latest observed values; the data year is on the face */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-2">
        {headline.map(({ m, v, y, cite, rank, n }) => {
          // The screener ships label per language but a single ES unit; the
          // registry supplies unit_en/unit_pt (e.g. "% PIB" → "% GDP").
          const { unit } = l10n(m.id, m.label[lang], m.unit);
          return (
          <div key={m.id} className="border border-[var(--hairline)] rounded-lg p-3">
            <div className="kicker text-[10px] opacity-60 mb-0.5">{m.label[lang]}</div>
            <div className="text-lg font-bold tabular-nums">
              <Traced cite={cite} value={v} unit={unit} year={y} geography={iso} label={m.label[lang]} display={fmt(v, lang)} />
              <span className="text-xs font-normal opacity-50 ml-1">{unit}</span>
            </div>
            <div className="kicker text-[10px] mt-0.5 flex items-center justify-between gap-2">
              <span className="opacity-50">{t("routes-briefing.rank")} #{rank}/{n}</span>
              {/* Staleness is the platform rule (STALE_AFTER_YEARS), not this
                  page's old local 3-year one, and the amber is the theme token
                  rather than a dark-mode-only hex. */}
              <span
                className="font-mono"
                style={isStale(y) ? { color: "var(--amber)" } : { opacity: 0.5 }}
                title={t("routes-briefing.year_label")}
              >
                {y}
              </span>
            </div>
          </div>
          );
        })}
      </div>
      <p className="kicker text-[10px] opacity-55 mb-7 max-w-[680px]">{t("routes-briefing.headline_note")}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5">
        <section><h3 className="kicker text-sm font-semibold mb-2 text-[var(--good)]">{t("routes-briefing.improvers")}</h3>{list(improvers, "text-[var(--good)]", true)}</section>
        <section><h3 className="kicker text-sm font-semibold mb-2 text-[var(--bad)]">{t("routes-briefing.decliners")}</h3>{list(decliners, "text-[var(--bad)]", true)}</section>
        <section><h3 className="kicker text-sm font-semibold mb-2 text-[var(--good)]">{t("routes-briefing.strengths")}</h3>{list(strengths, "text-[var(--good)]")}</section>
        <section><h3 className="kicker text-sm font-semibold mb-2 text-[var(--bad)]">{t("routes-briefing.concerns")}</h3>{list(concerns, "text-[var(--bad)]")}</section>
      </div>

      <section className="mt-6">
        <h3 className="kicker text-sm font-semibold mb-2">{t("routes-briefing.next_election")}</h3>
        {nextElection ? (
          <p className="text-sm">
            <span className="font-mono opacity-70">{nextElection.date}</span> · {nextElection.title}
            {nextElection.official_url && <a href={nextElection.official_url} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--color-accent)] hover:underline ml-2">↗</a>}
          </p>
        ) : <p className="text-sm opacity-50">{t("routes-briefing.no_election")}</p>}
      </section>

      <p className="kicker text-[10px] opacity-45 mt-8">{t("routes-briefing.generated")}</p>
    </PageShell>
  );
}
