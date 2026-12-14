import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
  ScatterChart, Scatter, ZAxis, Cell as RCell,
} from "recharts";
import { useSavedItems } from "@/auth/useSavedItems";
import { PageShell } from "@/components/PageShell";
import { Traced } from "@/components/Traced";
import { COUNTRIES } from "@/data/geographies";
import { PARAMETERS } from "@/data/parameters";
import { useLang, type Lang } from "@/i18n/I18nProvider";
import { useT } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { useMetricL10n } from "@/lib/metric-l10n";
import { MetricTrustBadge, useMetricTrust, useTrustTitle } from "@/components/MetricTrustBadge";
import { downloadFile } from "@/lib/chat-export";
import { exportChartPng, exportChartSvg, svgIn } from "@/lib/chart-image";
import { track } from "@/lib/analytics";
import { numLocale } from "./movimientos";

/**
 * /explorar — the self-serve exploration workbench (SOW Phase 1.2 + 1.x).
 *
 * The "ask your own question" surface that separates a BI platform from a set of
 * dashboards: pick ANY metrics × countries, then table / chart / facet / rebase
 * them — entirely client-side over public/data/explore/observations.json (215
 * cross-country metrics × 25 countries). Every figure cited via <Traced/>;
 * full URL state (shareable analyses); CSV/SVG/PNG export.
 *
 * Workbench v2 adds: YoY-% transform; linked highlighting (brush a country and
 * it lights up across table + every facet + scatter — the BI cross-filter
 * primitive); named saved views (localStorage); chart image export; copy-link.
 */

type Dir = "up" | "down" | "neutral";
interface MetricMeta { id: string; label: string; unit: string; dir: Dir; cat: string; source: string; coverage: number }
interface Cell { v: number; y: number; c: string; s: [number, number][] }
interface Dataset { generated_at: string; countries: string[]; metrics: MetricMeta[]; data: Record<string, Record<string, Cell>>; note: string }

type View = "table" | "trend" | "scatter" | "sql";

// DuckDB-WASM SQL console (SOW 1.4) — heavy (wasm), lazy-loaded only when the SQL
// tab opens, so the main workbench bundle is unaffected.
const SqlView = lazy(() => import("@/components/SqlView").then((m) => ({ default: m.SqlView })));
type Norm = "raw" | "index" | "z" | "yoy";
const NOW_YEAR = new Date().getFullYear();
const NORMS: Norm[] = ["raw", "index", "z", "yoy"];

const LINE_COLORS = ["#1baf7a","#eb6834","#3471ba","#e87ba4","#eda100","#199e70","#4a3aa7","#e34948","#008300","#6496d5","#9085e9","#c98500"];

const REGIONS: { key: string; isos: () => string[] }[] = [
  { key: "all", isos: () => COUNTRIES.map((c) => c.iso3) },
  { key: "cono-sur", isos: () => COUNTRIES.filter((c) => c.region === "cono-sur").map((c) => c.iso3) },
  { key: "andina", isos: () => COUNTRIES.filter((c) => c.region === "andina").map((c) => c.iso3) },
  { key: "centroamerica", isos: () => COUNTRIES.filter((c) => c.region === "centroamerica").map((c) => c.iso3) },
  { key: "caribe", isos: () => COUNTRIES.filter((c) => c.region === "caribe").map((c) => c.iso3) },
];

const normLabel = (n: Norm, t: (k: string) => string) =>
  n === "raw" ? t("routes-explorar.norm_raw") : n === "index" ? t("routes-explorar.norm_index") : n === "z" ? t("routes-explorar.norm_z") : t("routes-explorar.norm_yoy");

function fmt(v: number | null | undefined, lang: Lang): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const dp = Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  const loc = numLocale(lang);
  if (Math.abs(v) >= 10000) return Math.round(v).toLocaleString(loc);
  return v.toLocaleString(loc, { minimumFractionDigits: dp, maximumFractionDigits: dp, useGrouping: false });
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
function csv(s: string): string { return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }

// ── Saved views: saved_item(kind=explore_view) on the account ──
type SavedView = { name: string; search: Record<string, string> };

export function ExplorarPage() {
  const { lang } = useLang();
  const t = useT();
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;
  const navigate = useNavigate();

  const [ds, setDs] = useState<Dataset | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    let live = true;
    fetch("/data/explore/observations.json").then((r) => r.json()).then((d: Dataset) => { if (live) setDs(d); }).catch(() => {});
    return () => { live = false; };
  }, []);

  // EN/PT overlay: observations.json carries canonical ES labels only; the
  // metrics registry supplies label_en/label_pt for every metric id.
  const l10n = useMetricL10n();
  // A-D trust badge on each picker pill: the same registry-backed grade the
  // /diccionario table carries (coverage × vintage; null while loading = no badge).
  const trustOf = useMetricTrust();
  const trustTitle = useTrustTitle();
  const locMetrics = useMemo(
    () =>
      (ds?.metrics ?? []).map((m) => {
        const { label, unit } = l10n(m.id, m.label, m.unit);
        return label === m.label && unit === m.unit ? m : { ...m, label, unit };
      }),
    [ds, l10n],
  );
  const metaById = useMemo(() => new Map(locMetrics.map((m) => [m.id, m])), [locMetrics]);
  const metrics: string[] = useMemo(() => (search.m ?? "").split(",").filter((x) => metaById.has(x)), [search.m, metaById]);
  const isos: string[] = useMemo(() => {
    const raw = (search.c ?? "").split(",").filter(Boolean);
    return raw.length ? raw : COUNTRIES.map((c) => c.iso3);
  }, [search.c]);
  const highlight: string[] = useMemo(() => (search.hl ?? "").split(",").filter(Boolean), [search.hl]);
  const asOf = useMemo(() => { const n = Number(search.asof); return Number.isFinite(n) && n > 1990 ? n : Math.min(NOW_YEAR - 1, 2025); }, [search.asof]);
  const view: View = (["table", "trend", "scatter", "sql"].includes(search.view ?? "") ? search.view : "table") as View;
  const norm: Norm = (NORMS.includes((search.norm ?? "") as Norm) ? search.norm : "raw") as Norm;
  const baseYear = Number(search.base) || 2015;
  const xId = search.x && metaById.has(search.x) ? search.x! : metrics[0] ?? "";
  const yId = search.y && metaById.has(search.y) ? search.y! : metrics[1] ?? "";

  function setP(p: Record<string, string | undefined>) {
    navigate({ to: "/explorar", search: (prev: any) => ({ ...prev, ...p }), replace: true });
  }
  const toggleMetric = (id: string) => {
    const on = !metrics.includes(id);
    const next = on ? [...metrics, id] : metrics.filter((x) => x !== id);
    setP({ m: next.join(",") || undefined });
    track("explore_metric", { metric: id, on });
  };
  const toggleHl = (iso: string) => {
    const next = highlight.includes(iso) ? highlight.filter((x) => x !== iso) : [...highlight, iso];
    setP({ hl: next.join(",") || undefined });
  };

  const cellAt = (mid: string, iso: string) => {
    const cell = ds?.data[mid]?.[iso]; if (!cell) return null;
    const a = valueAsOf(cell.s, asOf); if (!a) return null;
    return { v: a.v, y: a.y, c: cell.c };
  };

  if (!ds) return <PageShell crumb={t("routes-explorar.crumb")} title={t("routes-explorar.title")} width="full"><p className="kicker opacity-70">…</p></PageShell>;

  const selMetrics = metrics.map((id) => metaById.get(id)!).filter(Boolean);
  const rowsIso = isos.filter((iso) => ds.countries.includes(iso));
  const projecting = asOf > NOW_YEAR;

  // group metric picker by pillar
  const byCat = new Map<string, MetricMeta[]>();
  for (const m of locMetrics) {
    if (q && !(m.label.toLowerCase().includes(q.toLowerCase()) || m.id.includes(q.toLowerCase()))) continue;
    if (!byCat.has(m.cat)) byCat.set(m.cat, []);
    byCat.get(m.cat)!.push(m);
  }

  const exportCsv = () => {
    const header = [t("routes-explorar.country"), "ISO", ...selMetrics.flatMap((m) => [`${m.label} (${m.unit})`, t("routes-explorar.asof")])].join(",");
    const lines = [header];
    for (const iso of rowsIso) {
      const out = [csv(countryName(iso, lang)), iso];
      for (const m of selMetrics) { const c = cellAt(m.id, iso); out.push(c ? String(c.v) : "", c ? String(c.y) : ""); }
      lines.push(out.join(","));
    }
    downloadFile(`futuros-explorar-${asOf}.csv`, lines.join("\n"), "text/csv;charset=utf-8");
    track("explore_export", { format: "csv", metrics: selMetrics.length, countries: rowsIso.length });
  };

  return (
    <PageShell crumb={t("routes-explorar.crumb")} title={t("routes-explorar.title")} width="full">
      <p className="text-base opacity-80 max-w-[820px] mb-4">{t("routes-explorar.intro")}</p>

      {/* control bar */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 mb-3">
        <div className="flex items-center gap-1 text-sm">
          {(["table", "trend", "scatter", "sql"] as View[]).map((v) => (
            <button key={v} onClick={() => { setP({ view: v }); track("explore_view", { view: v }); }}
              className={`px-2.5 py-1 rounded text-xs border ${view === v ? "bg-[var(--color-accent)] text-[var(--accent-contrast)] border-transparent font-semibold" : "border-[var(--hairline)] opacity-70 hover:opacity-100"}`}>
              {v === "table" ? t("routes-explorar.view_table") : v === "trend" ? t("routes-explorar.view_trend") : v === "scatter" ? t("routes-explorar.view_scatter") : t("routes-explorar.view_sql")}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="kicker">{t("routes-explorar.asof")}</span>
          <input type="range" min={2014} max={2030} value={asOf} onChange={(e) => setP({ asof: e.target.value })} className="w-28 accent-[var(--color-accent)]" />
          <span className="font-mono font-semibold tabular-nums">{asOf}{projecting && <span className="ml-1 text-[10px] uppercase text-[var(--bad)]">{t("routes-explorar.proj")}</span>}</span>
        </label>
        {view === "trend" && (
          <div className="flex items-center gap-1 text-xs">
            {NORMS.map((n) => (
              <button key={n} onClick={() => setP({ norm: n })}
                className={`px-2 py-0.5 rounded border ${norm === n ? "bg-[var(--color-accent)]/20 border-[var(--color-accent)]" : "border-[var(--hairline)] opacity-60 hover:opacity-100"}`}>
                {normLabel(n, t)}
              </button>
            ))}
            {norm === "index" && (
              <label className="flex items-center gap-1 ml-1">
                <span className="kicker">{t("routes-explorar.base_year")}</span>
                <input type="range" min={2014} max={2024} value={baseYear} onChange={(e) => setP({ base: e.target.value })} className="w-20 accent-[var(--color-accent)]" />
                <span className="font-mono">{baseYear}</span>
              </label>
            )}
          </div>
        )}
        {view === "scatter" && (
          <div className="flex items-center gap-2 text-xs">
            <label className="flex items-center gap-1"><span className="kicker">{t("routes-explorar.x_axis")}</span>
              <select value={xId} onChange={(e) => setP({ x: e.target.value })} className="bg-transparent border border-[var(--hairline)] rounded px-1.5 py-0.5 max-w-[160px]">
                {selMetrics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select></label>
            <label className="flex items-center gap-1"><span className="kicker">{t("routes-explorar.y_axis")}</span>
              <select value={yId} onChange={(e) => setP({ y: e.target.value })} className="bg-transparent border border-[var(--hairline)] rounded px-1.5 py-0.5 max-w-[160px]">
                {selMetrics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select></label>
          </div>
        )}
        {view === "table" && <button onClick={exportCsv} className="text-xs px-2.5 py-1 rounded border border-[var(--hairline)] opacity-80 hover:opacity-100">↓ {t("routes-explorar.export_csv")}</button>}
        <div className="flex items-center gap-2 ml-auto">
          <CopyLinkButton />
          <SavedViews search={search} navigate={navigate} />
        </div>
      </div>

      {/* country region presets */}
      <div className="flex flex-wrap items-center gap-1.5 mb-3">
        <span className="kicker text-[10px] opacity-60 mr-1">{t("routes-explorar.countries")}</span>
        {REGIONS.map((r) => {
          const set = r.isos();
          const active = set.length === rowsIso.length && set.every((x) => rowsIso.includes(x));
          return (
            <button key={r.key} onClick={() => setP({ c: r.key === "all" ? undefined : set.join(",") })}
              className={`text-[11px] px-2 py-0.5 rounded-full border ${active ? "bg-[var(--color-accent)]/20 border-[var(--color-accent)]" : "border-[var(--hairline)] opacity-60 hover:opacity-100"}`}>
              {t(`routes-explorar.region_${r.key.replace(/-/g, "_")}`)}
            </button>
          );
        })}
        <span className="kicker text-[10px] opacity-50 ml-1">{rowsIso.length} {t("routes-explorar.showing")}</span>
        {highlight.length > 0 && (
          <button onClick={() => setP({ hl: undefined })} className="text-[11px] px-2 py-0.5 rounded-full border border-[var(--color-accent)] bg-[var(--color-accent)]/15 ml-2">
            ✕ {t("routes-explorar.clear_highlight")} ({highlight.length})
          </button>
        )}
      </div>

      {/* metric picker */}
      <details className="mb-4" open={selMetrics.length === 0}>
        <summary className="cursor-pointer text-sm font-semibold mb-2 select-none">
          {t("routes-explorar.metrics")} <span className="kicker font-normal">({selMetrics.length})</span>
          {selMetrics.length > 0 && <button onClick={(e) => { e.preventDefault(); setP({ m: undefined }); }} className="ml-3 text-[11px] font-normal opacity-60 hover:opacity-100 underline">{t("routes-explorar.reset")}</button>}
        </summary>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("routes-explorar.search")}
          className="w-full max-w-[420px] bg-transparent border border-[var(--hairline)] rounded px-3 py-1.5 text-sm outline-none mb-3 focus:border-[var(--color-accent)]" />
        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2">
          {PARAMETERS.map((p) => {
            const inds = byCat.get(p.slug); if (!inds?.length) return null;
            return (
              <div key={p.slug} className="flex flex-wrap items-center gap-1.5">
                <span className="kicker text-[10px] w-full sm:w-auto sm:min-w-[150px] opacity-60">{paramName(p.slug, lang)}</span>
                {inds.map((m) => {
                  const on = metrics.includes(m.id);
                  const trust = trustOf(m.id);
                  return (
                    <button key={m.id} onClick={() => toggleMetric(m.id)} title={`${m.unit} · ${m.source} · ${m.coverage}/25`}
                      className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border ${on ? "bg-[var(--color-accent)]/20 border-[var(--color-accent)]" : "border-[var(--hairline)] opacity-55 hover:opacity-100"}`}>
                      <span>{on ? "✓ " : "+ "}{m.label}</span>
                      {trust && <MetricTrustBadge size="sm" trust={trust} title={trustTitle(trust)} />}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </details>

      {selMetrics.length > 0 && <p className="kicker text-[10px] opacity-45 mb-3">{t("routes-explorar.highlight_hint")}</p>}

      {view === "sql" ? (
        <Suspense fallback={<p className="kicker opacity-60 py-8">…</p>}>
          <SqlView ds={{ ...ds, metrics: locMetrics }} lang={lang} />
        </Suspense>
      ) : selMetrics.length === 0 ? (
        <p className="kicker opacity-60 py-8">{t("routes-explorar.pick_metrics")}</p>
      ) : view === "table" ? (
        <TableView ds={ds} selMetrics={selMetrics} rowsIso={rowsIso} asOf={asOf} lang={lang} cellAt={cellAt} highlight={highlight} toggleHl={toggleHl} />
      ) : view === "trend" ? (
        <TrendView ds={ds} selMetrics={selMetrics} rowsIso={rowsIso} norm={norm} baseYear={baseYear} asOf={asOf} lang={lang} highlight={highlight} toggleHl={toggleHl} />
      ) : (
        <ScatterView ds={ds} xId={xId} yId={yId} rowsIso={rowsIso} asOf={asOf} lang={lang} metaById={metaById} highlight={highlight} toggleHl={toggleHl} />
      )}

      <p className="kicker text-[10px] opacity-45 mt-8 max-w-[820px]">{ds.note}</p>
    </PageShell>
  );
}

// ── Copy-link ──
function CopyLinkButton() {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { try { navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* */ } }}
      className="text-xs px-2.5 py-1 rounded border border-[var(--hairline)] opacity-80 hover:opacity-100 whitespace-nowrap">
      {copied ? `✓ ${t("routes-explorar.copied")}` : `🔗 ${t("routes-explorar.copy_link")}`}
    </button>
  );
}

// ── Saved views (saved_item kind=explore_view on the account) ──
function SavedViews({ search, navigate }: { search: Record<string, string | undefined>; navigate: ReturnType<typeof useNavigate> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const { items, create, remove } = useSavedItems<{ search: Record<string, string> }>("explore_view");
  const views: Array<SavedView & { id: string }> = items.map((it) => ({ id: it.id, name: it.name, search: it.payload.search }));

  const cleanSearch = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(search)) if (v != null && v !== "") out[k] = String(v);
    return out;
  };
  const save = () => {
    const nm = name.trim(); if (!nm) return;
    void create({ name: nm, payload: { search: cleanSearch() } });
    setName(""); track("explore_save_view");
  };
  const del = (id: string) => remove(id);
  const apply = (v: SavedView) => { navigate({ to: "/explorar", search: () => v.search as any }); setOpen(false); };

  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="text-xs px-2.5 py-1 rounded border border-[var(--hairline)] opacity-80 hover:opacity-100 whitespace-nowrap">
        ★ {t("routes-explorar.saved_views")}{views.length > 0 && <span className="opacity-60"> ({views.length})</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-[260px] bg-[var(--bg)] border border-[var(--hairline)] rounded-lg p-3 shadow-xl">
          <div className="flex items-center gap-1.5 mb-2">
            <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} placeholder={t("routes-explorar.view_name")}
              className="flex-1 min-w-0 bg-transparent border border-[var(--hairline)] rounded px-2 py-1 text-xs outline-none focus:border-[var(--color-accent)]" />
            <button onClick={save} className="text-xs px-2 py-1 rounded bg-[var(--color-accent)] text-[var(--accent-contrast)] font-semibold">{t("routes-explorar.save")}</button>
          </div>
          {views.length === 0 ? (
            <p className="kicker text-[10px] opacity-50 py-1">{t("routes-explorar.no_views")}</p>
          ) : (
            <ul className="max-h-[220px] overflow-y-auto space-y-0.5">
              {views.map((v) => (
                <li key={v.id} className="flex items-center gap-2 group">
                  <button onClick={() => apply(v)} className="flex-1 text-left text-xs py-1 px-1.5 rounded hover:bg-[var(--hairline)]/30 truncate">{v.name}</button>
                  <button onClick={() => del(v.id)} title={t("routes-explorar.del")} className="text-[10px] opacity-40 hover:opacity-100 hover:text-[#e87ba4] px-1">✕</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ── chart image-export buttons ──
function ImgExport({ getSvg, name }: { getSvg: () => SVGSVGElement | null; name: string }) {
  const t = useT();
  return (
    <span className="flex items-center gap-1 text-[10px] opacity-60">
      <span className="kicker">{t("routes-explorar.img")}</span>
      <button onClick={() => { const s = getSvg(); if (s) { exportChartPng(s, name); track("explore_export", { format: "png" }); } }} className="px-1.5 py-0.5 rounded border border-[var(--hairline)] hover:opacity-100 hover:border-[var(--color-accent)]">PNG</button>
      <button onClick={() => { const s = getSvg(); if (s) { exportChartSvg(s, name); track("explore_export", { format: "svg" }); } }} className="px-1.5 py-0.5 rounded border border-[var(--hairline)] hover:opacity-100 hover:border-[var(--color-accent)]">SVG</button>
    </span>
  );
}

const dimFor = (iso: string, highlight: string[]) => (highlight.length === 0 ? 1 : highlight.includes(iso) ? 1 : 0.16);

// ── Table ──
function TableView({ selMetrics, rowsIso, asOf, lang, cellAt, highlight, toggleHl }: any) {
  const t = useT();
  const stats = useMemo(() => {
    const m = new Map<string, { vals: { iso: string; v: number }[] }>();
    for (const met of selMetrics) {
      const vals: { iso: string; v: number }[] = [];
      for (const iso of rowsIso) { const c = cellAt(met.id, iso); if (c) vals.push({ iso, v: c.v }); }
      m.set(met.id, { vals });
    }
    return m;
  }, [selMetrics, rowsIso, asOf]);
  const sorted = [...rowsIso].sort((a: string, b: string) => countryName(a, lang).localeCompare(countryName(b, lang)));
  return (
    <div className="overflow-x-auto -mx-6 px-6">
      <table className="text-sm border-collapse min-w-full">
        <thead><tr className="border-b border-[var(--hairline)]">
          <th className="text-left py-2 pr-3 sticky left-0 bg-[var(--bg)] z-10 font-semibold">{t("routes-explorar.country")}</th>
          {selMetrics.map((m: MetricMeta) => <th key={m.id} className="text-right px-2 py-2 align-bottom whitespace-nowrap"><span className="font-semibold">{m.label}</span><br /><span className="kicker text-[9px] opacity-50">{m.unit}</span></th>)}
        </tr></thead>
        <tbody>
          <tr className="border-b border-[var(--hairline)]/60 bg-[var(--hairline)]/10">
            <td className="py-1.5 pr-3 sticky left-0 bg-[var(--bg)] z-10 kicker text-[10px] opacity-70">{t("routes-explorar.median")}</td>
            {selMetrics.map((m: MetricMeta) => { const med = median(stats.get(m.id)!.vals.map((x: any) => x.v)); return <td key={m.id} className="text-right px-2 py-1.5 font-mono tabular-nums text-xs opacity-70">{med == null ? "—" : fmt(med, lang)}</td>; })}
          </tr>
          {sorted.map((iso: string) => {
            const hot = highlight.includes(iso);
            return (
              <tr key={iso} onClick={() => toggleHl(iso)}
                className={`border-b border-[var(--hairline)]/40 cursor-pointer hover:bg-[var(--hairline)]/10 ${hot ? "bg-[var(--color-accent)]/10" : ""}`}
                style={{ opacity: dimFor(iso, highlight) }}>
                <td className={`py-1.5 pr-3 sticky left-0 z-10 whitespace-nowrap ${hot ? "bg-[var(--bg)] border-l-2 border-[var(--color-accent)] pl-1.5 font-semibold" : "bg-[var(--bg)]"}`}>{countryName(iso, lang)}</td>
                {selMetrics.map((m: MetricMeta) => {
                  const c = cellAt(m.id, iso);
                  return <td key={m.id} className="text-right px-2 py-1.5 font-mono tabular-nums">{c ? <Traced cite={c.c} value={c.v} unit={m.unit} year={c.y} geography={iso} label={m.label} display={fmt(c.v, lang)} /> : <span className="opacity-30">—</span>}</td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Trend (small multiples) ──
function TrendView({ ds, selMetrics, rowsIso, norm, baseYear, asOf, lang, highlight, toggleHl }: any) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {selMetrics.map((m: MetricMeta) => (
        <TrendChart key={m.id} ds={ds} m={m} rowsIso={rowsIso} norm={norm} baseYear={baseYear} asOf={asOf} lang={lang} highlight={highlight} toggleHl={toggleHl} />
      ))}
    </div>
  );
}

function TrendChart({ ds, m, rowsIso, norm, baseYear, asOf, lang, highlight, toggleHl }: any) {
  const t = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  const years = new Set<number>();
  for (const iso of rowsIso) for (const [y] of ds.data[m.id]?.[iso]?.s ?? []) if (y <= asOf) years.add(y);
  const yearArr = [...years].sort((a, b) => a - b);
  const rows = yearArr.map((y) => {
    const row: any = { year: y };
    for (const iso of rowsIso) {
      const s: [number, number][] = ds.data[m.id]?.[iso]?.s ?? [];
      const pt = s.find(([yy]) => yy === y); if (!pt) continue;
      let v = pt[1];
      if (norm === "index") { const b = valueAsOf(s, baseYear); if (!b || b.v === 0) continue; v = Math.round((pt[1] / b.v) * 1000) / 10; }
      row[iso] = v;
    }
    return row;
  });
  // z-score: per-year across countries
  if (norm === "z") {
    for (const row of rows) {
      const vals = rowsIso.map((iso: string) => row[iso]).filter((x: any) => Number.isFinite(x));
      const mean = vals.reduce((a: number, b: number) => a + b, 0) / (vals.length || 1);
      const sd = Math.sqrt(vals.reduce((a: number, b: number) => a + (b - mean) ** 2, 0) / (vals.length || 1)) || 1;
      for (const iso of rowsIso) if (Number.isFinite(row[iso])) row[iso] = Math.round(((row[iso] - mean) / sd) * 100) / 100;
    }
  }
  // YoY %: per-country change vs the immediately prior year (consecutive only, to avoid spanning gaps)
  if (norm === "yoy") {
    for (const iso of rowsIso) {
      let prevV: number | null = null, prevY: number | null = null;
      for (const row of rows) {
        const cur = row[iso];
        if (Number.isFinite(cur)) {
          row[`__y_${iso}`] = (prevV != null && prevV !== 0 && prevY === row.year - 1) ? Math.round(((cur - prevV) / Math.abs(prevV)) * 1000) / 10 : undefined;
          prevV = cur; prevY = row.year;
        }
      }
    }
    for (const row of rows) for (const iso of rowsIso) { row[iso] = row[`__y_${iso}`]; delete row[`__y_${iso}`]; }
  }
  const showLegend = rowsIso.length <= 12;
  const unitLabel = norm === "index" ? `${baseYear}=100` : norm === "z" ? t("routes-explorar.unit_z") : norm === "yoy" ? t("routes-explorar.unit_yoy") : m.unit;
  return (
    <div className="border border-[var(--hairline)] rounded-lg p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-sm font-semibold mb-0.5">{m.label}</div>
          <div className="kicker text-[10px] opacity-50 mb-2">{unitLabel}</div>
        </div>
        <ImgExport getSvg={() => svgIn(boxRef.current)} name={`futuros-${m.id}-${norm}-${asOf}`} />
      </div>
      <div ref={boxRef} style={{ width: "100%", height: 240 }}>
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 4, right: 12, bottom: 2, left: -8 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
            <XAxis dataKey="year" tick={{ fontSize: 10, fill: "var(--ink)" }} />
            <YAxis tick={{ fontSize: 10, fill: "var(--ink)" }} width={40} />
            <Tooltip itemSorter={() => 0} contentStyle={{ background: "var(--bg)", border: "1px solid var(--hairline)", fontSize: 11 }} formatter={(v: any, n: any) => [v, countryName(String(n), lang)]} />
            {norm === "index" && <ReferenceLine y={100} stroke="var(--hairline)" strokeWidth={1.5} />}
            {(norm === "z" || norm === "yoy") && <ReferenceLine y={0} stroke="var(--hairline)" strokeWidth={1.5} />}
            {rowsIso.map((iso: string, i: number) => {
              const hot = highlight.includes(iso);
              return (
                <Line key={iso} type="monotone" dataKey={iso} stroke={LINE_COLORS[i % LINE_COLORS.length]}
                  strokeWidth={hot ? 2.8 : highlight.length ? 1.1 : 1.6} strokeOpacity={dimFor(iso, highlight)}
                  dot={false} connectNulls isAnimationActive={false} />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {showLegend && (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-2">
          {rowsIso.map((iso: string, i: number) => {
            const hot = highlight.includes(iso);
            return (
              <button key={iso} onClick={() => toggleHl(iso)}
                className={`text-[10px] kicker hover:underline ${hot ? "font-bold underline" : ""}`}
                style={{ color: LINE_COLORS[i % LINE_COLORS.length], opacity: dimFor(iso, highlight) }}>
                {countryName(iso, lang)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Scatter ──
function ScatterView({ ds, xId, yId, rowsIso, asOf, lang, metaById, highlight, toggleHl }: any) {
  const t = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  const xM = metaById.get(xId), yM = metaById.get(yId);
  if (!xM || !yM || xId === yId) return <p className="kicker opacity-60 py-8">{t("routes-explorar.pick_xy")}</p>;
  const pts = rowsIso.map((iso: string) => {
    const cx = ds.data[xId]?.[iso]?.s ? valueAsOf(ds.data[xId][iso].s, asOf) : null;
    const cy = ds.data[yId]?.[iso]?.s ? valueAsOf(ds.data[yId][iso].s, asOf) : null;
    if (!cx || !cy) return null;
    return { iso, x: cx.v, y: cy.v, name: countryName(iso, lang) };
  }).filter(Boolean);
  return (
    <div>
      <div className="flex justify-end mb-1">
        <ImgExport getSvg={() => svgIn(boxRef.current)} name={`futuros-scatter-${xId}-${yId}-${asOf}`} />
      </div>
      <div ref={boxRef} style={{ width: "100%", height: 480 }}>
        <ResponsiveContainer>
          <ScatterChart margin={{ top: 10, right: 24, bottom: 30, left: 10 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
            <XAxis type="number" dataKey="x" name={xM.label} tick={{ fontSize: 11, fill: "var(--ink)" }} label={{ value: `${xM.label} (${xM.unit})`, position: "bottom", style: { fontSize: 11, fill: "var(--ink)", opacity: 0.7 } }} />
            <YAxis type="number" dataKey="y" name={yM.label} tick={{ fontSize: 11, fill: "var(--ink)" }} label={{ value: `${yM.label} (${yM.unit})`, angle: -90, position: "insideLeft", style: { fontSize: 11, fill: "var(--ink)", opacity: 0.7 } }} />
            <ZAxis range={[80, 80]} />
            <Tooltip itemSorter={() => 0} cursor={{ strokeDasharray: "3 3" }} contentStyle={{ background: "var(--bg)", border: "1px solid var(--hairline)", fontSize: 12 }}
              formatter={(v: any, n: any) => [fmt(v, lang), n === "x" ? xM.label : yM.label]} labelFormatter={() => ""} />
            <Scatter data={pts as any} isAnimationActive={false} onClick={(p: any) => p?.iso && toggleHl(p.iso)}>
              {(pts as any[]).map((p, i) => <RCell key={p.iso} fill={LINE_COLORS[i % LINE_COLORS.length]} fillOpacity={dimFor(p.iso, highlight)} cursor="pointer" />)}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-2">
        {(pts as any[]).map((p, i) => {
          const hot = highlight.includes(p.iso);
          return (
            <button key={p.iso} onClick={() => toggleHl(p.iso)}
              className={`text-[10px] kicker hover:underline ${hot ? "font-bold underline" : ""}`}
              style={{ color: LINE_COLORS[i % LINE_COLORS.length], opacity: dimFor(p.iso, highlight) }}>
              {p.iso}
            </button>
          );
        })}
      </div>
    </div>
  );
}
