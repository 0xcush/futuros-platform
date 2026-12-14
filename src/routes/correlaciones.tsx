import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearch, Link } from "@tanstack/react-router";
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { PageShell } from "@/components/PageShell";
import { PARAMETERS } from "@/data/parameters";
import { useLang, useT } from "@/i18n/I18nProvider";
import { paramName } from "@/lib/localize-geo";

/**
 * /correlaciones — driver / relationship explorer (SOW enhancement).
 *
 * Pick a target indicator; the platform computes its cross-country Pearson
 * correlation against all 170 other comparable metrics and surfaces the
 * strongest positive and negative relationships — the FactSet/Bloomberg
 * driver-analysis pattern, auto-finding what moves together so the analyst
 * doesn't have to guess. Client-side over public/data/explore/observations.json.
 * Correlation ≠ causation: stated, and every pair drills into the scatter.
 */

type Dir = "up" | "down" | "neutral";
interface MetricMeta { id: string; label: string; unit: string; dir: Dir; cat: string; source: string; coverage: number }
interface Cell { v: number; y: number; c: string; s: [number, number][] }
interface Dataset { countries: string[]; metrics: MetricMeta[]; data: Record<string, Record<string, Cell>> }

const NOW_YEAR = new Date().getFullYear();
const MIN_PAIRS = 8;

function valueAsOf(s: [number, number][], year: number): number | null {
  let best: { v: number; y: number } | null = null;
  for (const [yy, vv] of s) if (yy <= year && (!best || yy > best.y)) best = { v: vv, y: yy };
  return best ? best.v : null;
}
function pearson(xs: number[], ys: number[]): number {
  const n = xs.length; if (n < 2) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  const d = Math.sqrt(sxx * syy); return d === 0 ? 0 : sxy / d;
}

function rColor(r: number): string {
  // Diverging around r=0: positive → --div-pos (#11457e), negative → --div-neg
  // (#b3251f). JS scale; hardcoded light hexes as rgb (dark mode deferred).
  const a = Math.min(1, Math.abs(r));
  return r >= 0 ? `rgba(17,69,126,${0.25 + a * 0.6})` : `rgba(179,37,31,${0.25 + a * 0.6})`;
}

export function CorrelacionesPage() {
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

  const metaById = useMemo(() => new Map((ds?.metrics ?? []).map((m) => [m.id, m])), [ds]);
  const target = ds && metaById.has(search.t ?? "") ? search.t! : (ds?.metrics[0]?.id ?? "");
  const asOf = useMemo(() => { const n = Number(search.asof); return Number.isFinite(n) && n > 1990 ? n : 2024; }, [search.asof]);

  function setP(p: Record<string, string | undefined>) {
    navigate({ to: "/correlaciones", search: (prev: any) => ({ ...prev, ...p }), replace: true });
  }

  // value at asOf per country for a metric
  const valuesOf = (id: string): Map<string, number> => {
    const m = new Map<string, number>();
    if (!ds) return m;
    for (const iso of ds.countries) { const cell = ds.data[id]?.[iso]; if (!cell) continue; const v = valueAsOf(cell.s, asOf); if (v != null) m.set(iso, v); }
    return m;
  };

  const correlations = useMemo(() => {
    if (!ds || !target) return [];
    const tv = valuesOf(target);
    const out: { id: string; r: number; n: number }[] = [];
    for (const m of ds.metrics) {
      if (m.id === target) continue;
      const ov = valuesOf(m.id);
      const xs: number[] = [], ys: number[] = [];
      for (const [iso, v] of tv) { const o = ov.get(iso); if (o != null) { xs.push(v); ys.push(o); } }
      if (xs.length < MIN_PAIRS) continue;
      out.push({ id: m.id, r: pearson(xs, ys), n: xs.length });
    }
    return out.sort((a, b) => b.r - a.r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ds, target, asOf]);

  if (!ds) return <PageShell crumb={t("routes-correlaciones.crumb")} title={t("routes-correlaciones.title")} width="wide"><p className="kicker opacity-70">…</p></PageShell>;

  const targetMeta = metaById.get(target);
  const positives = correlations.filter((c) => c.r > 0).slice(0, 12);
  const negatives = correlations.filter((c) => c.r < 0).slice(-12).reverse();

  // scatter data for the single strongest |r| pair (plain compute — must NOT be
  // a hook here, it sits after the early return above).
  const top = correlations.length ? [...correlations].sort((a, b) => Math.abs(b.r) - Math.abs(a.r))[0] : null;
  const scatterPts = (() => {
    if (!top || !targetMeta) return [] as { iso: string; x: number; y: number }[];
    const tv = valuesOf(target), ov = valuesOf(top.id);
    const pts: { iso: string; x: number; y: number }[] = [];
    for (const [iso, v] of tv) { const o = ov.get(iso); if (o != null) pts.push({ iso, x: v, y: o }); }
    return pts;
  })();

  const filteredMetrics = ds.metrics.filter((m) => !q || m.label.toLowerCase().includes(q.toLowerCase()) || m.id.includes(q.toLowerCase()));

  const Row = ({ c }: { c: { id: string; r: number; n: number } }) => {
    const m = metaById.get(c.id)!;
    return (
      <Link to="/explorar" search={{ m: `${target},${c.id}`, view: "scatter", x: target, y: c.id } as any}
        className="flex items-center gap-2 py-1.5 border-b border-[var(--hairline)]/30 hover:bg-[var(--hairline)]/10 group">
        <span className="w-12 shrink-0 font-mono text-sm tabular-nums text-right" style={{ color: c.r >= 0 ? "var(--div-pos)" : "var(--div-neg)" }}>{c.r >= 0 ? "+" : ""}{c.r.toFixed(2)}</span>
        <span className="w-16 h-2 shrink-0 rounded" style={{ background: rColor(c.r) }} />
        <span className="text-sm flex-1 min-w-0 truncate group-hover:text-[var(--color-accent)]">{m.label} <span className="kicker text-[10px] opacity-40">{paramName(m.cat, lang)}</span></span>
        <span className="kicker text-[10px] opacity-40 shrink-0">{t("routes-correlaciones.n")}={c.n}</span>
      </Link>
    );
  };

  return (
    <PageShell crumb={t("routes-correlaciones.crumb")} title={t("routes-correlaciones.title")} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-4">{t("routes-correlaciones.intro")}</p>

      <div className="flex flex-wrap items-center gap-3 mb-5 pb-3 border-b border-[var(--hairline)]">
        <label className="flex items-center gap-2 text-sm"><span className="kicker">{t("routes-correlaciones.target")}</span>
          <select value={target} onChange={(e) => setP({ t: e.target.value })} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1 text-sm max-w-[320px]">
            {filteredMetrics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("routes-correlaciones.search")} className="bg-transparent border border-[var(--hairline)] rounded px-2 py-1 text-sm w-40" />
        <label className="flex items-center gap-2 text-sm"><span className="kicker">{t("routes-correlaciones.asof")}</span>
          <input type="range" min={2014} max={2024} value={asOf} onChange={(e) => setP({ asof: e.target.value })} className="w-24 accent-[var(--color-accent)]" />
          <span className="font-mono font-semibold">{asOf}</span>
        </label>
      </div>

      {!targetMeta ? <p className="kicker opacity-60 py-8">{t("routes-correlaciones.pickTarget")}</p> : (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr_360px] gap-6">
          <div>
            <h3 className="kicker text-sm font-semibold mb-1 text-[var(--div-pos)]">{t("routes-correlaciones.positive")}</h3>
            {positives.map((c) => <Row key={c.id} c={c} />)}
          </div>
          <div>
            <h3 className="kicker text-sm font-semibold mb-1 text-[var(--div-neg)]">{t("routes-correlaciones.negative")}</h3>
            {negatives.map((c) => <Row key={c.id} c={c} />)}
          </div>
          {top && (
            <div>
              <h3 className="kicker text-sm font-semibold mb-1">{t("routes-correlaciones.scatter")}</h3>
              <div className="text-xs opacity-70 mb-1">{targetMeta.label} <span className="opacity-40">×</span> {metaById.get(top.id)?.label} · r={top.r.toFixed(2)}</div>
              <div style={{ width: "100%", height: 260 }}>
                <ResponsiveContainer>
                  <ScatterChart margin={{ top: 8, right: 16, bottom: 24, left: 4 }}>
                    <CartesianGrid strokeDasharray="2 4" stroke="var(--hairline)" />
                    <XAxis type="number" dataKey="x" tick={{ fontSize: 10, fill: "var(--ink)" }} name={targetMeta.label} label={{ value: targetMeta.unit, position: "bottom", style: { fontSize: 9, fill: "var(--ink)", opacity: 0.6 } }} />
                    <YAxis type="number" dataKey="y" tick={{ fontSize: 10, fill: "var(--ink)" }} width={38} />
                    <Tooltip itemSorter={() => 0} cursor={{ strokeDasharray: "3 3" }} contentStyle={{ background: "var(--bg)", border: "1px solid var(--hairline)", fontSize: 11 }} formatter={(v: any) => [Number(v).toFixed(2), ""]} labelFormatter={() => ""} />
                    <Scatter data={scatterPts} fill="var(--color-accent)" isAnimationActive={false} />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}

      <p className="kicker text-[10px] opacity-45 mt-8 max-w-[820px]">{t("routes-correlaciones.note")}</p>
    </PageShell>
  );
}
