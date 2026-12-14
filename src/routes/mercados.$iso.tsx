import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearch, useNavigate } from "@tanstack/react-router";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { PageShell } from "@/components/PageShell";
import { Card } from "@/components/Card";
import { Traced } from "@/components/Traced";
import { Sparkline } from "@/components/charts/Sparkline";
import { COUNTRIES } from "@/data/geographies";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";
import { downloadFile } from "@/lib/chat-export";
import { track } from "@/lib/analytics";
import { useMetricL10n } from "@/lib/metric-l10n";
import { numLocale } from "./movimientos";

/**
 * /mercados/$iso — per-country investment profile (the BNEF country deep-dive /
 * Statista Country Report / Bloomberg BI industry-dashboard analog, and the
 * drill-down target from a /mercados screener row).
 *
 * One scannable, fully-cited investor briefing per economy: headline macro tiles
 * with rank-in-region, the full curated panel by category with peer-median
 * deltas, and a country-vs-regional-median trajectory. All client-side over the
 * same public/data/markets/screener-index.json — no new data, every figure
 * routes through <Traced/>.
 */

type Dir = "up" | "down" | "neutral";
interface IndicatorMeta {
  id: string; category: string; label: Record<Lang, string>;
  unit: string; good_direction: Dir; source: string; decimals: number; headline: boolean;
}
interface CatMeta { key: string; label: Record<Lang, string> }
interface Cell { v: number; y: number; c: string; s: [number, number][] }
interface ScreenerIndex {
  generated_at: string; note: string; categories: CatMeta[];
  indicators: IndicatorMeta[]; countries: string[]; data: Record<string, Record<string, Cell>>;
}

const NOW_YEAR = new Date().getFullYear();

const REGION_KEYS: Record<string, string> = {
  "cono-sur": "region_cono_sur",
  andina: "region_andina",
  centroamerica: "region_centroamerica",
  mexico: "region_mexico",
  caribe: "region_caribe",
  brasil: "region_brasil",
};

const HEADLINE_TILES = [
  "imf_gdp_growth", "imf_weo_inflation", "imf_weo_govt_debt",
  "imf_weo_fiscal_balance", "unctad_fdi_inward_stock", "rl_est",
];

function fmt(v: number | null | undefined, dec: number, lang: Lang): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const loc = numLocale(lang);
  if (Math.abs(v) >= 10000) return Math.round(v).toLocaleString(loc);
  return v.toLocaleString(loc, { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: false });
}
function valueAsOf(s: [number, number][], year: number): { v: number; y: number } | null {
  let best: { v: number; y: number } | null = null;
  for (const [yy, vv] of s) if (yy <= year && (!best || yy > best.y)) best = { v: vv, y: yy };
  return best;
}
function median(nums: number[]): number | null {
  const a = nums.filter((n) => Number.isFinite(n)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function MercadosCountryPage() {
  const { lang } = useLang();
  const t = useT();

  /**
   * screener-index.json carries a 3-language `label` but a single ES `unit`
   * ("% del PIB", "TEU/año", "personas"), so headline tiles, the panel table, the
   * trajectory axis and the exported CSV all showed a Spanish unit to EN/PT readers.
   * All 29 screener ids exist in the baked metrics registry with unit_en/unit_pt →
   * resolve through the shared hook, falling back to the payload's ES unit. Labels
   * stay on the payload (already localized), so ES output is unchanged.
   */
  const metricL10n = useMetricL10n();
  const unitOf = (m: { id: string; unit: string }) => metricL10n(m.id, "", m.unit).unit;
  const { iso } = useParams({ strict: false }) as { iso: string };
  const ISO = (iso ?? "").toUpperCase();
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;
  const navigate = useNavigate();

  const [idx, setIdx] = useState<ScreenerIndex | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/data/markets/screener-index.json").then((r) => r.json())
      .then((d: ScreenerIndex) => { if (live) setIdx(d); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const country = COUNTRIES.find((c) => c.iso3 === ISO);

  const metaById = useMemo(() => new Map((idx?.indicators ?? []).map((m) => [m.id, m])), [idx]);

  /**
   * IMF WEO series mix actuals with projections: each release projects five
   * years past its last observed year, so first projection year = max WEO
   * series year - 5. Derived from the data itself, so the projection boundary,
   * labels and the default year all self-heal when a newer vintage is
   * re-ingested (e.g. horizon 2030 → last actual 2024; horizon 2031 → 2025).
   */
  const weo = useMemo(() => {
    if (!idx) return null;
    let horizon = 0;
    for (const m of idx.indicators) {
      if (!m.source.includes("World Economic Outlook")) continue;
      for (const cc of idx.countries) {
        for (const [y] of idx.data[cc]?.[m.id]?.s ?? []) if (y > horizon) horizon = y;
      }
    }
    return horizon ? { horizon, firstProj: horizon - 5, lastActual: horizon - 6 } : null;
  }, [idx]);
  const isWeoId = (id: string) => !!metaById.get(id)?.source.includes("World Economic Outlook");

  const asOf = useMemo(() => {
    const n = Number(search.asof);
    // Default = last WEO actual year: never open on projection values.
    return Number.isFinite(n) && n > 1990 ? n : Math.min(NOW_YEAR - 1, weo?.lastActual ?? NOW_YEAR - 1);
  }, [search.asof, weo]);
  const trajId = search.ind && metaById.has(search.ind) ? search.ind! : "imf_gdp_growth";

  function setParams(p: Record<string, string | undefined>) {
    navigate({ to: "/mercados/$iso", params: { iso: ISO }, search: (prev: any) => ({ ...prev, ...p }), replace: true });
  }

  // value + rank + regional median per indicator, at asOf
  const view = useMemo(() => {
    if (!idx || !country) return null;
    const out = new Map<string, { v: number; y: number; c: string; rank: number; n: number; med: number | null; series: [number, number][]; proj: boolean }>();
    for (const m of idx.indicators) {
      const vals: { iso: string; v: number }[] = [];
      for (const cc of idx.countries) {
        const cell = idx.data[cc]?.[m.id];
        if (!cell) continue;
        const a = valueAsOf(cell.s, asOf);
        if (a) vals.push({ iso: cc, v: a.v });
      }
      const mine = vals.find((x) => x.iso === ISO);
      const cell = idx.data[ISO]?.[m.id];
      if (!mine || !cell) continue;
      const sorted = [...vals].sort((a, b) => (m.good_direction === "down" ? a.v - b.v : b.v - a.v));
      const rank = sorted.findIndex((x) => x.iso === ISO) + 1;
      const a = valueAsOf(cell.s, asOf)!;
      // proj: this specific value is a WEO projection, regardless of the slider.
      const proj = !!(weo && a.y >= weo.firstProj && m.source.includes("World Economic Outlook"));
      out.set(m.id, { v: mine.v, y: a.y, c: cell.c, rank, n: vals.length, med: median(vals.map((x) => x.v)), series: cell.s, proj });
    }
    return out;
  }, [idx, country, ISO, asOf, weo]);

  // country vs regional-median series for the trajectory chart
  const trajData = useMemo(() => {
    if (!idx) return [];
    const meta = metaById.get(trajId);
    if (!meta) return [];
    const years = new Set<number>();
    for (const cc of idx.countries) for (const [y] of idx.data[cc]?.[trajId]?.s ?? []) years.add(y);
    return [...years].sort((a, b) => a - b).map((y) => {
      const all: number[] = [];
      let mineV: number | null = null;
      for (const cc of idx.countries) {
        const pt = idx.data[cc]?.[trajId]?.s.find(([yy]) => yy === y);
        if (pt) { all.push(pt[1]); if (cc === ISO) mineV = pt[1]; }
      }
      return { year: y, country: mineV, median: median(all) };
    });
  }, [idx, trajId, ISO, metaById]);

  if (!idx) {
    return <PageShell crumb={t("routes-mercados-$iso.crumb")} width="full"><p className="kicker opacity-70">…</p></PageShell>;
  }
  if (!country || !view || view.size === 0) {
    return (
      <PageShell crumb={t("routes-mercados-$iso.crumb")} width="full">
        <p className="kicker opacity-70 py-8">{t("routes-mercados-$iso.notFound")}</p>
        <Link to="/mercados" className="text-sm text-[var(--color-accent)]">{t("routes-mercados-$iso.back")}</Link>
      </PageShell>
    );
  }

  const region = REGION_KEYS[country.region]
    ? t(`routes-mercados-$iso.${REGION_KEYS[country.region]}`)
    : country.region;
  // The slider chip fires as soon as WEO series resolve to projection years,
  // not only past the calendar year.
  const projecting = weo ? asOf > weo.lastActual : asOf > NOW_YEAR;
  const trajMeta = metaById.get(trajId)!;

  const exportCsv = () => {
    const unitLabel = t("routes-mercados-$iso.unit_label");
    const header = ["ISO", countryName(ISO, lang), t("routes-mercados-$iso.value"), unitLabel, t("routes-mercados-$iso.year"), t("routes-mercados-$iso.rank"), t("routes-mercados-$iso.median"), t("routes-mercados-$iso.source")].join(",");
    const lines = [header];
    for (const m of idx.indicators) {
      const r = view.get(m.id);
      if (!r) continue;
      // "(proy.)" was hardcoded Spanish in the downloaded file; the `proj` key
      // already carries proy./proj./proj. for the three languages.
      lines.push([ISO, csv(m.label[lang]), r.v, csv(unitOf(m)), r.proj ? `${r.y} (${t("routes-mercados-$iso.proj")})` : r.y, `${r.rank}/${r.n}`, r.med ?? "", csv(m.source)].join(","));
    }
    downloadFile(`futuros-mercados-${ISO}-${asOf}.csv`, lines.join("\n"), "text/csv;charset=utf-8");
    track("export", { format: "csv", surface: "mercados_country", iso: ISO, year: asOf });
  };

  return (
    <PageShell crumb={`${t("routes-mercados-$iso.crumb")} · ${countryName(ISO, lang)}`} width="full">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-1">
        <h1 className="text-3xl md:text-4xl font-medium tracking-[-0.02em]">{countryName(ISO, lang)}</h1>
        <Link to="/mercados" className="text-sm text-[var(--color-accent)] hover:underline">{t("routes-mercados-$iso.back")}</Link>
      </div>
      <p className="kicker opacity-70 mb-1">{region} · {t("routes-mercados-$iso.countryLine")}</p>

      <div className="flex flex-wrap items-center gap-4 mb-6">
        <label className="flex items-center gap-2 text-sm">
          <span className="kicker">{t("routes-mercados-$iso.asof")}</span>
          <input type="range" min={2014} max={weo?.horizon ?? 2030} value={asOf} onChange={(e) => setParams({ asof: e.target.value })} className="w-32 accent-[var(--color-accent)]" />
          <span className="font-mono text-[var(--ink)] tabular-nums">{asOf}{projecting && <span className="ml-1 text-[10px] uppercase text-[var(--bad)]">{t("routes-mercados-$iso.proj")}</span>}</span>
        </label>
        <button onClick={exportCsv} className="px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors">↓ {t("routes-mercados-$iso.export")}</button>
      </div>

      {/* ── headline tiles ── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-8">
        {HEADLINE_TILES.map((id) => {
          const m = metaById.get(id); const r = view.get(id);
          if (!m || !r) return null;
          return (
            <Card key={id}>
              {/* Stat primitive (STYLE_GUIDE §2): 9px mono label over a mono value, never bold */}
              <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono leading-tight mb-1">{m.label[lang]}</div>
              <div className="text-[var(--ink)] text-lg font-mono tabular-nums">
                <Traced cite={r.c} value={r.v} unit={unitOf(m)} year={r.y} geography={ISO} label={m.label[lang]} display={fmt(r.v, m.decimals, lang)} />
                <span className="text-xs text-[var(--ink-3)] ml-1">{unitOf(m)}</span>
              </div>
              {/* vintage on the tile face: projections flagged, old data in amber */}
              <div className="mt-0.5">
                {r.proj ? (
                  <span className="text-[9px] uppercase text-[var(--warn)]">{t("routes-mercados-$iso.proj")} {r.y}</span>
                ) : (
                  <span className={`text-[10px] font-mono ${asOf - r.y > 3 ? "text-[var(--warn)]" : "opacity-45"}`} title={t("routes-mercados-$iso.year")}>{r.y}</span>
                )}
              </div>
              <div className="flex items-center justify-between mt-1.5">
                {r.series.length > 1 && (
                  <Sparkline data={r.series.filter(([y]) => y <= asOf).map(([y, v]) => ({ year: y, value: v }))} width={56} height={18} fill={false} />
                )}
                <span className="text-[10px] font-mono opacity-60">#{r.rank}<span className="opacity-50">/{r.n}</span></span>
              </div>
            </Card>
          );
        })}
      </div>

      {/* ── full panel by category ── */}
      <h2 className="text-lg font-medium tracking-[-0.02em] mb-3">{t("routes-mercados-$iso.panel")}</h2>
      <div className="space-y-6 mb-10">
        {idx.categories.map((cat) => {
          const inds = idx.indicators.filter((m) => m.category === cat.key && view.has(m.id));
          if (!inds.length) return null;
          return (
            <div key={cat.key}>
              <div className="kicker text-[10px] opacity-60 mb-1.5 border-b border-[var(--hairline)] pb-1">{cat.label[lang]}</div>
              <table className="w-full text-sm">
                <tbody>
                  {inds.map((m) => {
                    const r = view.get(m.id)!;
                    const delta = r.med != null ? r.v - r.med : null;
                    const better = delta != null && (m.good_direction === "down" ? delta < 0 : delta > 0);
                    return (
                      <tr key={m.id} className="border-b border-[var(--hairline)]/30">
                        <td className="py-1.5 pr-2">{m.label[lang]} <span className="kicker text-[10px] opacity-40">{unitOf(m)}</span></td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums w-24 whitespace-nowrap">
                          <Traced cite={r.c} value={r.v} unit={unitOf(m)} year={r.y} geography={ISO} label={m.label[lang]} display={fmt(r.v, m.decimals, lang)} />
                          {r.proj ? (
                            <span className="text-[9px] uppercase text-[var(--warn)] ml-1">{t("routes-mercados-$iso.proj")} {r.y}</span>
                          ) : asOf - r.y > 3 ? (
                            <span className="text-[9px] font-mono opacity-45 ml-1" title={t("routes-mercados-$iso.year")}>{r.y}</span>
                          ) : null}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-xs opacity-60 w-20" title={t("routes-mercados-$iso.median")}>{r.med == null ? "—" : fmt(r.med, m.decimals, lang)}</td>
                        <td className={`py-1.5 px-2 text-right font-mono text-xs w-20 ${m.good_direction === "neutral" ? "opacity-50" : better ? "text-[var(--good)]" : "text-[var(--bad)]"}`}>
                          {delta == null ? "" : `${delta >= 0 ? "+" : ""}${fmt(delta, m.decimals, lang)}`}
                        </td>
                        <td className="py-1.5 pl-2 text-right w-16 hidden sm:table-cell">
                          <span className="text-[10px] font-mono opacity-55">#{r.rank}/{r.n}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>

      {/* ── trajectory vs regional median ── */}
      <div>
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <h2 className="text-lg font-medium tracking-[-0.02em]">{t("routes-mercados-$iso.trajectory")}</h2>
          <select value={trajId} onChange={(e) => setParams({ ind: e.target.value })} className="bg-transparent border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-sm">
            {idx.indicators.map((m) => <option key={m.id} value={m.id}>{m.label[lang]}</option>)}
          </select>
        </div>
        <div style={{ width: "100%", height: 360 }}>
          <ResponsiveContainer>
            <LineChart data={trajData} margin={{ top: 8, right: 20, bottom: 6, left: 0 }}>
              <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
              <XAxis dataKey="year" tick={{ fontSize: 11, fill: "var(--ink)" }} />
              <YAxis tick={{ fontSize: 11, fill: "var(--ink)" }} label={{ value: unitOf(trajMeta), angle: -90, position: "insideLeft", style: { fontSize: 10, fill: "var(--ink)", opacity: 0.6 } }} />
              <Tooltip itemSorter={() => 0} contentStyle={{ background: "var(--bg)", border: "1px solid var(--hairline)", fontSize: 12 }} />
              <Legend formatter={(v) => (v === "country" ? countryName(ISO, lang) : t("routes-mercados-$iso.median"))} wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="country" stroke="var(--color-accent)" strokeWidth={2.4} dot={false} connectNulls isAnimationActive={false} />
              <Line type="monotone" dataKey="median" stroke="#3471ba" strokeWidth={1.4} strokeDasharray="4 3" dot={false} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {weo && (
        <p className="kicker text-[10px] opacity-60 mt-8 max-w-[820px]">
          {t("routes-mercados-$iso.weo_note", { actual: weo.lastActual, first: weo.firstProj, horizon: weo.horizon })}
        </p>
      )}
      <p className="kicker text-[10px] opacity-45 mt-2 max-w-[820px]">{idx.note}</p>
    </PageShell>
  );
}

function csv(s: string): string {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
