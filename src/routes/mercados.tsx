import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";
import { useSingletonSaved } from "@/auth/useSavedItems";
import { PageShell } from "@/components/PageShell";
import { Traced } from "@/components/Traced";
import { Sparkline } from "@/components/charts/Sparkline";
import { useLang, useT, type Lang } from "@/i18n/I18nProvider";
import { countryName } from "@/lib/localize-geo";
import { downloadFile } from "@/lib/chat-export";
import { track } from "@/lib/analytics";
import { useMetricL10n } from "@/lib/metric-l10n";
import { MetricTrustBadge, useMetricTrust, useTrustTitle } from "@/components/MetricTrustBadge";
import { numLocale } from "./movimientos";

// Pill primitive (STYLE_GUIDE §2): 2px corners, mono 11px, active = accent
// border + --accent-soft tint, never a filled accent box or a weight change.
const PILL = "px-2 py-0.5 text-[11px] font-mono rounded-[2px] border transition-colors disabled:opacity-30";
const PILL_OFF = "border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)]";
const PILL_ON = "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]";
const SELECT = "bg-transparent border border-[var(--hairline)] rounded-[2px] px-2 py-0.5 text-[11px] font-mono text-[var(--ink-2)] hover:border-[var(--accent)]/40 transition-colors";

/**
 * /mercados — Business Intelligence investment screener.
 *
 * The cross-country discovery engine for investment & business decision leaders:
 * the EQS/RV analog of a Bloomberg terminal, built entirely on Futuros' baked,
 * cited data. Screen all 25 LatAm economies by indicator thresholds, rank within
 * the regional cohort, rebase trajectories to 100 (the COMP move), and export a
 * sourced leave-behind — all client-side over public/data/markets/screener-index.
 *
 * Honesty: IMF WEO series carry projection years. The "as of year" selector
 * snaps every column to its value at-or-before the chosen year (default = last
 * actual), and any value drawn from a future year is flagged. Every figure
 * routes through <Traced/> → the SourceTrace drawer (citation_id → citations.json).
 */

type Dir = "up" | "down" | "neutral";

interface IndicatorMeta {
  id: string;
  category: string;
  label: Record<Lang, string>;
  unit: string;
  good_direction: Dir;
  source: string;
  decimals: number;
  headline: boolean;
  coverage: number;
}
interface CatMeta { key: string; label: Record<Lang, string> }
interface Cell { v: number; y: number; c: string; s: [number, number][] }
interface ScreenerIndex {
  generated_at: string;
  note: string;
  categories: CatMeta[];
  indicators: IndicatorMeta[];
  countries: string[];
  data: Record<string, Record<string, Cell>>;
}

type Op = "gte" | "lte";
interface Criterion { id: string; op: Op; val: number }
type View = "matrix" | "trajectory";

const NOW_YEAR = new Date().getFullYear();

// Distinct hues for trajectory lines (recycled if >12 focused).
const LINE_COLORS = [
  "#1baf7a", "#eb6834", "#3471ba", "#e87ba4", "#eda100", "#199e70",
  "#4a3aa7", "#e34948", "#008300", "#6496d5", "#9085e9", "#c98500",
];

function fmt(v: number | null | undefined, dec: number, lang: Lang): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const loc = numLocale(lang);
  if (Math.abs(v) >= 10000) return Math.round(v).toLocaleString(loc);
  return v.toLocaleString(loc, { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: false });
}

/** Latest series point at-or-before `year`; null if the series starts later. */
function valueAsOf(s: [number, number][], year: number): { v: number; y: number } | null {
  let best: { v: number; y: number } | null = null;
  for (const [yy, vv] of s) {
    if (yy <= year && (!best || yy > best.y)) best = { v: vv, y: yy };
  }
  return best;
}

function median(nums: number[]): number | null {
  const a = nums.filter((n) => Number.isFinite(n)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** 0 = worst, 1 = best within the column, accounting for good_direction. */
function goodness(v: number, min: number, max: number, dir: Dir): number {
  if (max === min) return 0.5;
  const norm = (v - min) / (max - min);
  return dir === "down" ? 1 - norm : norm;
}

function heatStyle(g: number, dir: Dir): React.CSSProperties {
  if (dir === "neutral") return {};
  // green (good) ↔ red (bad), low alpha so text stays legible
  const r = Math.round(244 - g * (244 - 98));
  const grn = Math.round(108 + g * (231 - 108));
  const b = Math.round(120 - g * (120 - 110));
  return { backgroundColor: `rgba(${r},${grn},${b},0.16)` };
}

/** Persistent watchlist (the personalization spine): saved_item(kind=watchlist) on the account. */
function useWatchlist() {
  const [payload, setPayload] = useSingletonSaved<{ isos: string[] }>("watchlist", { isos: [] });
  const list = payload.isos;
  return {
    list,
    has: (iso: string) => list.includes(iso),
    toggle: (iso: string) => setPayload({ isos: list.includes(iso) ? list.filter((x) => x !== iso) : [...list, iso] }),
  };
}

export function MercadosPage() {
  const { lang } = useLang();
  const t = useT();
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;
  const navigate = useNavigate();

  /**
   * screener-index.json ships a fully localized `label` (Record<Lang,string>) but a
   * single ES `unit` ("% del PIB", "TEU/año", "personas"), so every unit on this page —
   * column subheads, chips, the <Traced/> drawer and the exported CSV — rendered in
   * Spanish for EN/PT readers. All 29 screener ids are present in the baked metrics
   * registry with unit_en/unit_pt, so resolve through the shared metric registry hook
   * and fall back to the payload's ES unit. Labels stay on the payload (already 3-lang);
   * only the unit is overlaid, so ES output is byte-identical.
   */
  const metricL10n = useMetricL10n();
  const unitOf = (m: { id: string; unit: string }) => metricL10n(m.id, "", m.unit).unit;

  // A-D trust badge on each column header: the same registry-backed grade the
  // /diccionario table carries (coverage × vintage; null while loading = no badge).
  const trustOf = useMetricTrust();
  const trustTitle = useTrustTitle();

  const [idx, setIdx] = useState<ScreenerIndex | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/data/markets/screener-index.json")
      .then((r) => r.json())
      .then((d: ScreenerIndex) => { if (live) setIdx(d); })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  // ── URL-backed state ──
  const allMeta = idx?.indicators ?? [];
  const metaById = useMemo(() => new Map(allMeta.map((m) => [m.id, m])), [allMeta]);
  const defaultCols = useMemo(() => allMeta.filter((m) => m.headline).map((m) => m.id), [allMeta]);

  const selectedIds: string[] = useMemo(() => {
    const raw = search.cols;
    if (!raw) return defaultCols;
    const ids = raw.split(",").filter((x) => metaById.has(x));
    return ids.length ? ids : defaultCols;
  }, [search.cols, defaultCols, metaById]);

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
      for (const iso of idx.countries) {
        for (const [y] of idx.data[iso]?.[m.id]?.s ?? []) if (y > horizon) horizon = y;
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

  const view: View = search.view === "trajectory" ? "trajectory" : "matrix";
  const showSpark = search.spark === "1";
  const sortId = search.sort ?? "";
  const sortDir = search.dir === "asc" ? "asc" : "desc";
  const trajId = search.traj && metaById.has(search.traj) ? search.traj : (selectedIds[0] ?? "");
  const baseYear = Number(search.base) || 2015;
  const watch = useWatchlist();
  const focus = watch.list; // watchlist drives pin-to-top + trajectory highlight
  const mineOnly = search.mine === "1" && watch.list.length > 0;
  const [pickerOpen, setPickerOpen] = useState(true);

  const criteria: Criterion[] = useMemo(() => {
    return (search.f ?? "").split(";").filter(Boolean).map((tok) => {
      const [id, op, val] = tok.split(":");
      return metaById.has(id) && (op === "gte" || op === "lte") && Number.isFinite(Number(val))
        ? { id, op: op as Op, val: Number(val) } : null;
    }).filter(Boolean) as Criterion[];
  }, [search.f, metaById]);

  function setParams(p: Record<string, string | undefined>) {
    navigate({ to: "/mercados", search: (prev: any) => ({ ...prev, ...p }), replace: true });
  }

  // ── derived: value lookups at asOf ──
  const cellAt = (iso: string, id: string): { v: number; y: number; c: string; proj: boolean } | null => {
    const cell = idx?.data[iso]?.[id];
    if (!cell) return null;
    const a = valueAsOf(cell.s, asOf);
    if (!a) return null;
    // proj: this specific value is a WEO projection, regardless of the slider.
    const proj = !!(weo && a.y >= weo.firstProj && isWeoId(id));
    return { v: a.v, y: a.y, c: cell.c, proj };
  };

  // column stats (min/max across all countries at asOf) for heat + rank
  const colStats = useMemo(() => {
    const m = new Map<string, { min: number; max: number; vals: { iso: string; v: number }[] }>();
    if (!idx) return m;
    for (const id of selectedIds) {
      const vals: { iso: string; v: number }[] = [];
      for (const iso of idx.countries) {
        const c = cellAt(iso, id);
        if (c) vals.push({ iso, v: c.v });
      }
      if (vals.length) {
        m.set(id, { min: Math.min(...vals.map((x) => x.v)), max: Math.max(...vals.map((x) => x.v)), vals });
      }
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, selectedIds, asOf]);

  const rankOf = (id: string, iso: string): { rank: number; n: number } | null => {
    const meta = metaById.get(id);
    const stat = colStats.get(id);
    if (!meta || !stat) return null;
    const sorted = [...stat.vals].sort((a, b) =>
      meta.good_direction === "down" ? a.v - b.v : b.v - a.v);
    const i = sorted.findIndex((x) => x.iso === iso);
    return i < 0 ? null : { rank: i + 1, n: sorted.length };
  };

  // ── filtered + sorted countries ──
  const rows = useMemo(() => {
    if (!idx) return [];
    let isos = idx.countries.filter((iso) =>
      (!mineOnly || watch.has(iso)) &&
      criteria.every((cr) => {
        const c = cellAt(iso, cr.id);
        if (!c) return false;
        return cr.op === "gte" ? c.v >= cr.val : c.v <= cr.val;
      }));
    if (sortId && metaById.has(sortId)) {
      const meta = metaById.get(sortId)!;
      isos = [...isos].sort((a, b) => {
        const ca = cellAt(a, sortId)?.v;
        const cb = cellAt(b, sortId)?.v;
        if (ca == null) return 1;
        if (cb == null) return -1;
        const d = ca - cb;
        return sortDir === "asc" ? d : -d;
      });
    } else {
      isos = [...isos].sort((a, b) => countryName(a, lang).localeCompare(countryName(b, lang)));
    }
    // pinned (focus) countries float to top, preserving order
    isos.sort((a, b) => (focus.includes(b) ? 1 : 0) - (focus.includes(a) ? 1 : 0));
    return isos;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, criteria, sortId, sortDir, asOf, lang, focus.join(","), mineOnly]);

  // ── trajectory data (index to 100 at baseYear) ──
  const trajData = useMemo(() => {
    if (!idx || view !== "trajectory" || !trajId) return { rows: [], years: [] as number[], isos: [] as string[] };
    const pool = rows.length ? rows : idx.countries;
    const years = new Set<number>();
    const rebased: Record<string, Record<string, number>> = {}; // year -> iso -> idx100
    const keptIsos: string[] = [];
    for (const iso of pool) {
      const cell = idx.data[iso]?.[trajId];
      if (!cell) continue;
      const baseEntry = valueAsOf(cell.s, baseYear);
      if (!baseEntry || baseEntry.v === 0) continue;
      const base = cell.s.find(([y]) => y === baseEntry.y)?.[1] ?? baseEntry.v;
      if (!base) continue;
      keptIsos.push(iso);
      for (const [y, v] of cell.s) {
        if (y < baseYear) continue;
        years.add(y);
        (rebased[y] ||= {})[iso] = Math.round((v / base) * 1000) / 10;
      }
    }
    const yearArr = [...years].sort((a, b) => a - b);
    const data = yearArr.map((y) => ({ year: y, ...rebased[y] }));
    return { rows: data, years: yearArr, isos: keptIsos };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, view, trajId, baseYear, rows.join(","), asOf]);

  if (!idx) {
    return (
      <PageShell crumb={t("routes-mercados.crumb")} title={t("routes-mercados.title")} width="full">
        <p className="kicker opacity-70">…</p>
      </PageShell>
    );
  }

  const toggleCol = (id: string) => {
    const next = selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id];
    setParams({ cols: next.length ? next.join(",") : "none" });
  };
  const setSort = (id: string) => {
    if (sortId === id) setParams({ dir: sortDir === "desc" ? "asc" : "desc" });
    else setParams({ sort: id, dir: metaById.get(id)?.good_direction === "down" ? "asc" : "desc" });
  };
  const addCriterion = (id: string) => {
    const stat = colStats.get(id);
    const def = stat ? Math.round(median(stat.vals.map((x) => x.v)) ?? 0) : 0;
    const meta = metaById.get(id);
    const op: Op = meta?.good_direction === "down" ? "lte" : "gte";
    const next = [...criteria, { id, op, val: def }];
    setParams({ f: next.map((c) => `${c.id}:${c.op}:${c.val}`).join(";") });
  };
  const updateCriterion = (i: number, patch: Partial<Criterion>) => {
    const next = criteria.map((c, j) => (j === i ? { ...c, ...patch } : c));
    setParams({ f: next.map((c) => `${c.id}:${c.op}:${c.val}`).join(";") || undefined });
  };
  const removeCriterion = (i: number) => {
    const next = criteria.filter((_, j) => j !== i);
    setParams({ f: next.length ? next.map((c) => `${c.id}:${c.op}:${c.val}`).join(";") : undefined });
  };

  const exportCsv = () => {
    const cols = selectedIds.map((id) => metaById.get(id)!).filter(Boolean);
    const header = [t("routes-mercados.country"), "ISO", ...cols.flatMap((c) => [csv(`${c.label[lang]} (${unitOf(c)})`), t("routes-mercados.year"), t("routes-mercados.source")])];
    const lines = [header.join(",")];
    for (const iso of rows) {
      const out: string[] = [csv(countryName(iso, lang)), iso];
      for (const c of cols) {
        const cell = cellAt(iso, c.id);
        // "(proy.)" was hardcoded Spanish in the downloaded file; routes-mercados.proj
        // already carries proy./proj./proj. for the three languages.
        out.push(cell ? String(cell.v) : "", cell ? (cell.proj ? `${cell.y} (${t("routes-mercados.proj")})` : String(cell.y)) : "", csv(c.source));
      }
      lines.push(out.join(","));
    }
    downloadFile(`futuros-mercados-${asOf}.csv`, lines.join("\n"), "text/csv;charset=utf-8");
    track("export", { format: "csv", surface: "mercados_screener", countries: rows.length, indicators: selectedIds.length, year: asOf });
  };

  const cols = selectedIds.map((id) => metaById.get(id)).filter(Boolean) as IndicatorMeta[];
  // The slider chip fires as soon as WEO columns resolve to projection years,
  // not only past the calendar year.
  const projecting = weo ? asOf > weo.lastActual : asOf > NOW_YEAR;
  const weoCols = weo ? cols.some((m) => m.source.includes("World Economic Outlook")) : false;

  return (
    <PageShell crumb={t("routes-mercados.crumb")} title={t("routes-mercados.title")} width="full">
      <p className="text-base opacity-80 max-w-[820px] mb-5">{t("routes-mercados.intro")}</p>

      {/* ── control bar ── */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 mb-4 pb-4 border-b border-[var(--hairline)]">
        <label className="flex items-center gap-2 text-sm">
          <span className="kicker">{t("routes-mercados.asof")}</span>
          <input
            type="range" min={2014} max={weo?.horizon ?? 2030} value={asOf}
            onChange={(e) => setParams({ asof: e.target.value })}
            className="w-32 accent-[var(--color-accent)]"
          />
          <span className="font-mono text-[var(--ink)] tabular-nums">
            {asOf}{projecting && <span className="ml-1 text-[10px] uppercase text-[var(--bad)]">{t("routes-mercados.proj")}</span>}
          </span>
        </label>

        <div className="flex items-center gap-1">
          {(["matrix", "trajectory"] as View[]).map((v) => (
            <button
              key={v}
              onClick={() => setParams({ view: v })}
              aria-pressed={view === v}
              className={`${PILL} ${view === v ? PILL_ON : PILL_OFF}`}
            >
              {v === "matrix" ? t("routes-mercados.view_matrix") : t("routes-mercados.view_traj")}
            </button>
          ))}
        </div>

        <button
          onClick={() => setParams({ mine: mineOnly ? undefined : "1" })}
          disabled={watch.list.length === 0}
          title={watch.list.length === 0 ? t("routes-mercados.empty") : t("routes-mercados.mine")}
          aria-pressed={mineOnly}
          className={`${PILL} ${mineOnly ? PILL_ON : PILL_OFF}`}
        >
          {t("routes-mercados.mine")}{watch.list.length > 0 ? ` (${watch.list.length})` : ""}
        </button>

        {view === "matrix" && (
          <>
            <label className="flex items-center gap-1.5 text-xs kicker cursor-pointer">
              <input type="checkbox" checked={showSpark} onChange={(e) => setParams({ spark: e.target.checked ? "1" : undefined })} />
              {t("routes-mercados.spark")}
            </label>
            <button onClick={exportCsv} className={`${PILL} ${PILL_OFF}`}>
              ↓ {t("routes-mercados.export")}
            </button>
            <span className="text-xs kicker ml-auto">
              <span className="text-[var(--accent)]">{rows.length}</span> {t("routes-mercados.matchN")} {t("routes-mercados.of")} {idx.countries.length}
            </span>
          </>
        )}
      </div>

      {/* ── indicator picker ── */}
      <details className="mb-3 group" open={pickerOpen} onToggle={(e) => setPickerOpen((e.target as HTMLDetailsElement).open)}>
        <summary className="cursor-pointer text-sm font-medium mb-2 select-none">
          {t("routes-mercados.indicators")} <span className="kicker font-normal">({cols.length})</span>
          <button
            onClick={(e) => { e.preventDefault(); setParams({ cols: undefined }); }}
            className="ml-3 text-[11px] font-normal opacity-60 hover:opacity-100 underline"
          >{t("routes-mercados.reset")}</button>
        </summary>
        <div className="space-y-2.5">
          {idx.categories.map((cat) => {
            const inds = allMeta.filter((m) => m.category === cat.key);
            if (!inds.length) return null;
            return (
              <div key={cat.key} className="flex flex-wrap items-center gap-1.5">
                <span className="kicker text-[10px] w-full sm:w-auto sm:min-w-[160px] opacity-60">{cat.label[lang]}</span>
                {inds.map((m) => {
                  const on = selectedIds.includes(m.id);
                  return (
                    <button
                      key={m.id} onClick={() => toggleCol(m.id)}
                      title={`${m.label[lang]} · ${unitOf(m)} · ${m.source}`}
                      aria-pressed={on}
                      className={`${PILL} ${on ? PILL_ON : PILL_OFF}`}
                    >
                      {on ? "✓ " : "+ "}{m.label[lang]}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </details>

      {/* ── screening criteria ── */}
      <div className="mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="kicker text-[10px] opacity-60">{t("routes-mercados.criteria")}</span>
          {criteria.map((cr, i) => {
            const m = metaById.get(cr.id)!;
            return (
              <span key={i} className="inline-flex items-center gap-1 text-[11px] border border-[var(--hairline)] rounded-[2px] px-2 py-0.5">
                <span className="text-[var(--ink)]">{m.label[lang]}</span>
                <select
                  value={cr.op} onChange={(e) => updateCriterion(i, { op: e.target.value as Op })}
                  className="bg-transparent font-mono outline-none"
                >
                  <option value="gte">{t("routes-mercados.gte")}</option>
                  <option value="lte">{t("routes-mercados.lte")}</option>
                </select>
                <input
                  type="number" value={cr.val}
                  onChange={(e) => updateCriterion(i, { val: Number(e.target.value) })}
                  className="w-16 bg-transparent border-b border-[var(--hairline)] font-mono tabular-nums outline-none"
                />
                <span className="opacity-50">{unitOf(m)}</span>
                <button onClick={() => removeCriterion(i)} className="opacity-50 hover:opacity-100 ml-0.5">✕</button>
              </span>
            );
          })}
          <select
            value="" onChange={(e) => e.target.value && addCriterion(e.target.value)}
            className={SELECT}
          >
            <option value="">+ {t("routes-mercados.addCriterion")}</option>
            {allMeta.map((m) => <option key={m.id} value={m.id}>{m.label[lang]}</option>)}
          </select>
          {criteria.length > 0 && (
            <button onClick={() => setParams({ f: undefined })} className="text-[11px] opacity-60 hover:opacity-100 underline">{t("routes-mercados.clearFilters")}</button>
          )}
        </div>
      </div>

      {/* ════ MATRIX ════ */}
      {view === "matrix" && (
        cols.length === 0 ? (
          <p className="kicker opacity-60 py-8">{t("routes-mercados.pickSome")}</p>
        ) : rows.length === 0 ? (
          <p className="kicker opacity-60 py-8">{t("routes-mercados.noMatch")}</p>
        ) : (
          <div className="overflow-x-auto -mx-6 px-6">
            <table className="text-sm border-collapse min-w-full">
              <thead>
                <tr className="border-b border-[var(--hairline)]">
                  <th className="text-left py-2 pr-3 sticky left-0 bg-[var(--bg)] z-10 font-medium">{t("routes-mercados.country")}</th>
                  {cols.map((m) => {
                    const trust = trustOf(m.id);
                    return (
                      <th key={m.id} className="text-right px-2 py-2 align-bottom whitespace-nowrap">
                        <button onClick={() => setSort(m.id)} className="hover:text-[var(--color-accent)] inline-flex flex-col items-end leading-tight">
                          <span className="font-medium">{m.label[lang]}{sortId === m.id && <span className="ml-0.5">{sortDir === "desc" ? "▾" : "▴"}</span>}</span>
                          <span className="kicker text-[9px] opacity-50 inline-flex items-center gap-1">
                            {unitOf(m)}
                            {trust && <MetricTrustBadge size="sm" trust={trust} title={trustTitle(trust)} />}
                          </span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {/* peer median row */}
                <tr className="border-b border-[var(--hairline)]/60 bg-[var(--hairline)]/10">
                  <td className="py-1.5 pr-3 sticky left-0 bg-[var(--bg)] z-10 kicker text-[10px] opacity-70">{t("routes-mercados.median")}</td>
                  {cols.map((m) => {
                    const stat = colStats.get(m.id);
                    const med = stat ? median(stat.vals.map((x) => x.v)) : null;
                    return (
                      <td key={m.id} className="text-right px-2 py-1.5 font-mono tabular-nums text-xs opacity-70">
                        {med == null ? "—" : fmt(med, m.decimals, lang)}
                      </td>
                    );
                  })}
                </tr>
                {rows.map((iso) => {
                  const pinned = focus.includes(iso);
                  return (
                    <tr key={iso} className={`border-b border-[var(--hairline)]/40 hover:bg-[var(--hairline)]/10 ${pinned ? "bg-[var(--color-accent)]/5" : ""}`}>
                      <td className="py-1.5 pr-3 sticky left-0 bg-[var(--bg)] z-10 whitespace-nowrap">
                        <button onClick={() => watch.toggle(iso)} className="hover:scale-110 transition-transform align-middle" title={t("routes-mercados.focusHint")} aria-pressed={pinned}>
                          <span className={pinned ? "text-[var(--color-accent)]" : "opacity-40"}>★</span>
                        </button>{" "}
                        <Link to="/mercados/$iso" params={{ iso }} className="hover:text-[var(--color-accent)] hover:underline align-middle">
                          {countryName(iso, lang)}
                        </Link>
                      </td>
                      {cols.map((m) => {
                        const cell = cellAt(iso, m.id);
                        if (!cell) return <td key={m.id} className="text-right px-2 py-1.5 opacity-30">—</td>;
                        const stat = colStats.get(m.id)!;
                        const g = goodness(cell.v, stat.min, stat.max, m.good_direction);
                        const rk = rankOf(m.id, iso);
                        const sp = idx.data[iso]?.[m.id]?.s ?? [];
                        return (
                          <td key={m.id} className="text-right px-2 py-1.5 whitespace-nowrap font-mono tabular-nums" style={heatStyle(g, m.good_direction)}>
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              {showSpark && sp.length > 1 && (
                                <Sparkline data={sp.filter(([y]) => y <= asOf).map(([y, v]) => ({ year: y, value: v }))} width={44} height={16} fill={false} />
                              )}
                              <Traced
                                cite={cell.c} value={cell.v} unit={unitOf(m)} year={cell.y} geography={iso}
                                label={m.label[lang]} display={fmt(cell.v, m.decimals, lang)}
                              />
                              {cell.proj ? (
                                <span className="text-[9px] uppercase text-[var(--warn)] whitespace-nowrap">{t("routes-mercados.proj")} {cell.y}</span>
                              ) : asOf - cell.y > 3 ? (
                                <span className="text-[9px] font-mono opacity-45" title={t("routes-mercados.year")}>{cell.y}</span>
                              ) : null}
                              {rk && <span className="text-[9px] opacity-45 w-7 text-left">#{rk.rank}</span>}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {weo && weoCols && (
              <p className="kicker text-[10px] opacity-60 mt-3">
                {t("routes-mercados.weo_note", { actual: weo.lastActual, first: weo.firstProj, horizon: weo.horizon })}
              </p>
            )}
            <p className="kicker text-[10px] opacity-50 mt-2">{t("routes-mercados.focusHint")}</p>
          </div>
        )
      )}

      {/* ════ TRAJECTORY (index to 100) ════ */}
      {view === "trajectory" && (
        <div>
          <div className="flex flex-wrap items-center gap-4 mb-4">
            <label className="flex items-center gap-2 text-sm">
              <span className="kicker">{t("routes-mercados.chartIndicator")}</span>
              <select value={trajId} onChange={(e) => setParams({ traj: e.target.value })} className="bg-transparent border border-[var(--hairline)] rounded-[2px] px-2 py-1 text-sm">
                {allMeta.map((m) => <option key={m.id} value={m.id}>{m.label[lang]}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <span className="kicker">{t("routes-mercados.baseYear")}</span>
              <input type="range" min={2014} max={2024} value={baseYear} onChange={(e) => setParams({ base: e.target.value })} className="w-28 accent-[var(--color-accent)]" />
              <span className="font-mono text-[var(--ink)]">{baseYear}</span>
            </label>
          </div>
          <div style={{ width: "100%", height: 460 }}>
            <ResponsiveContainer>
              <LineChart data={trajData.rows} margin={{ top: 10, right: 24, bottom: 10, left: 0 }}>
                <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: "var(--ink)" }} />
                <YAxis tick={{ fontSize: 11, fill: "var(--ink)" }} label={{ value: `${baseYear} = 100`, angle: -90, position: "insideLeft", style: { fontSize: 10, fill: "var(--ink)", opacity: 0.6 } }} />
                <Tooltip itemSorter={() => 0}
                  contentStyle={{ background: "var(--bg)", border: "1px solid var(--hairline)", fontSize: 12 }}
                  formatter={(v: any, name: any) => [v, countryName(String(name), lang)]}
                />
                <ReferenceLine y={100} stroke="var(--hairline)" strokeWidth={1.5} />
                {trajData.isos.map((iso, i) => {
                  const isFocus = focus.length === 0 || focus.includes(iso);
                  return (
                    <Line
                      key={iso} type="monotone" dataKey={iso}
                      stroke={LINE_COLORS[i % LINE_COLORS.length]}
                      strokeWidth={focus.includes(iso) ? 2.6 : 1.4}
                      strokeOpacity={isFocus ? 1 : 0.18}
                      dot={false} connectNulls isAnimationActive={false}
                    />
                  );
                })}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="kicker text-[10px] opacity-55 mt-2">
            {t("routes-mercados.rebased_note", { count: trajData.isos.length, year: baseYear })} {t("routes-mercados.focusHint")}
          </p>
          {weo && isWeoId(trajId) && (
            <p className="kicker text-[10px] opacity-60 mt-1">
              {t("routes-mercados.weo_note", { actual: weo.lastActual, first: weo.firstProj, horizon: weo.horizon })}
            </p>
          )}
        </div>
      )}

      <p className="kicker text-[10px] opacity-45 mt-8 max-w-[820px]">{idx.note}</p>
    </PageShell>
  );
}

function csv(s: string): string {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
