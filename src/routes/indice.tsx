import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { PARAMETERS } from "@/data/parameters";
import { useLang, useT } from "@/i18n/I18nProvider";
import { countryName, paramName } from "@/lib/localize-geo";
import { downloadFile } from "@/lib/chat-export";

/**
 * /indice — the custom composite-index builder (SOW Phase 3.1).
 *
 * Build your OWN index over any cited indicators: pick components, set weights,
 * choose normalization, and the 25 economies re-rank live. The user-defined
 * Climatescope/BMI — transparent weighted tree, every component cited, fully
 * client-side over public/data/explore/observations.json, shareable via URL.
 * The antidote to incumbents' opaque black-box scores: you see (and set) the
 * whole methodology.
 */

type Dir = "up" | "down" | "neutral";
interface MetricMeta { id: string; label: string; unit: string; dir: Dir; cat: string; source: string; coverage: number }
interface Cell { v: number; y: number; c: string; s: [number, number][] }
interface Dataset { countries: string[]; metrics: MetricMeta[]; data: Record<string, Record<string, Cell>>; note: string }
type Norm = "minmax" | "z";
const NOW_YEAR = new Date().getFullYear();

function valueAsOf(s: [number, number][], year: number): { v: number; y: number } | null {
  let best: { v: number; y: number } | null = null;
  for (const [yy, vv] of s) if (yy <= year && (!best || yy > best.y)) best = { v: vv, y: yy };
  return best;
}
function mean(a: number[]) { return a.reduce((x, y) => x + y, 0) / (a.length || 1); }
function sd(a: number[]) { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); }
function csv(s: string) { return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }

export function IndicePage() {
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
  const ids: string[] = useMemo(() => (search.m ?? "").split(",").filter((x) => metaById.has(x)), [search.m, metaById]);
  const weights: number[] = useMemo(() => {
    const w = (search.w ?? "").split(",").map(Number);
    return ids.map((_, i) => (Number.isFinite(w[i]) && w[i] > 0 ? w[i] : 5));
  }, [search.w, ids]);
  const asOf = useMemo(() => { const n = Number(search.asof); return Number.isFinite(n) && n > 1990 ? n : Math.min(NOW_YEAR - 1, 2025); }, [search.asof]);
  const norm: Norm = search.norm === "z" ? "z" : "minmax";

  function setP(p: Record<string, string | undefined>) {
    navigate({ to: "/indice", search: (prev: any) => ({ ...prev, ...p }), replace: true });
  }
  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    const nextW = next.map((x) => { const i = ids.indexOf(x); return i >= 0 ? weights[i] : 5; });
    setP({ m: next.join(",") || undefined, w: next.length ? nextW.join(",") : undefined });
  };
  const setWeight = (i: number, val: number) => {
    const next = weights.map((w, j) => (j === i ? val : w));
    setP({ w: next.join(",") });
  };

  // per-metric normalized score per country (direction-adjusted, higher = better)
  const normScores = useMemo(() => {
    const out = new Map<string, Map<string, number>>(); // metricId -> iso -> 0..100 (minmax) or z
    if (!ds) return out;
    for (const id of ids) {
      const meta = metaById.get(id); if (!meta) continue;
      const raw: { iso: string; v: number }[] = [];
      for (const iso of ds.countries) { const cell = ds.data[id]?.[iso]; if (!cell) continue; const a = valueAsOf(cell.s, asOf); if (a) raw.push({ iso, v: a.v }); }
      if (raw.length < 2) { out.set(id, new Map()); continue; }
      const vals = raw.map((x) => x.v);
      const mn = Math.min(...vals), mx = Math.max(...vals), mu = mean(vals), s = sd(vals) || 1;
      const m = new Map<string, number>();
      for (const { iso, v } of raw) {
        let n: number;
        if (norm === "minmax") { n = mx === mn ? 50 : ((v - mn) / (mx - mn)) * 100; if (meta.dir === "down") n = 100 - n; }
        else { n = (v - mu) / s; if (meta.dir === "down") n = -n; }
        m.set(iso, n);
      }
      out.set(id, m);
    }
    return out;
  }, [ds, ids, asOf, norm, metaById]);

  // composite per country (weights renormalized over available components)
  const ranked = useMemo(() => {
    if (!ds || ids.length < 2) return [];
    const rows: { iso: string; score: number; cov: number; parts: Record<string, number> }[] = [];
    for (const iso of ds.countries) {
      let wsum = 0, acc = 0, cov = 0; const parts: Record<string, number> = {};
      ids.forEach((id, i) => {
        const n = normScores.get(id)?.get(iso);
        if (n == null) return;
        parts[id] = n; acc += n * weights[i]; wsum += weights[i]; cov++;
      });
      if (cov === 0) continue;
      rows.push({ iso, score: acc / wsum, cov, parts });
    }
    return rows.sort((a, b) => b.score - a.score);
  }, [ds, ids, weights, normScores]);

  if (!ds) return <PageShell crumb={t("routes-indice.crumb")} title={t("routes-indice.title")} width="wide"><p className="kicker opacity-70">…</p></PageShell>;

  const sel = ids.map((id) => metaById.get(id)!).filter(Boolean);
  const byCat = new Map<string, MetricMeta[]>();
  for (const m of ds.metrics) {
    if (q && !(m.label.toLowerCase().includes(q.toLowerCase()) || m.id.includes(q.toLowerCase()))) continue;
    if (!byCat.has(m.cat)) byCat.set(m.cat, []); byCat.get(m.cat)!.push(m);
  }
  const wTotal = weights.reduce((a, b) => a + b, 0) || 1;
  const projecting = asOf > NOW_YEAR;

  const exportCsv = () => {
    const header = [t("routes-indice.rank"), t("routes-indice.country"), "ISO", t("routes-indice.score"), ...sel.map((m) => `${m.label}`)].join(",");
    const lines = [header];
    ranked.forEach((r, i) => {
      lines.push([i + 1, csv(countryName(r.iso, lang)), r.iso, r.score.toFixed(1), ...sel.map((m) => (r.parts[m.id] != null ? r.parts[m.id].toFixed(1) : ""))].join(","));
    });
    downloadFile(`futuros-indice-${asOf}.csv`, lines.join("\n"), "text/csv;charset=utf-8");
  };

  return (
    <PageShell crumb={t("routes-indice.crumb")} title={t("routes-indice.title")} width="wide">
      <p className="text-base opacity-80 max-w-[820px] mb-4">{t("routes-indice.intro")}</p>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-4 pb-3 border-b border-[var(--hairline)]">
        <label className="flex items-center gap-2 text-sm"><span className="kicker">{t("routes-indice.asof")}</span>
          <input type="range" min={2014} max={2030} value={asOf} onChange={(e) => setP({ asof: e.target.value })} className="w-28 accent-[var(--color-accent)]" />
          <span className="font-mono font-semibold tabular-nums">{asOf}{projecting && <span className="ml-1 text-[10px] uppercase text-[var(--bad)]">{t("routes-indice.proj")}</span>}</span>
        </label>
        <div className="flex items-center gap-1 text-xs"><span className="kicker mr-1">{t("routes-indice.norm")}</span>
          {(["minmax", "z"] as Norm[]).map((n) => (
            <button key={n} onClick={() => setP({ norm: n })} className={`px-2 py-0.5 rounded border ${norm === n ? "bg-[var(--color-accent)]/20 border-[var(--color-accent)]" : "border-[var(--hairline)] opacity-60 hover:opacity-100"}`}>{n === "minmax" ? t("routes-indice.minmax") : t("routes-indice.z")}</button>
          ))}
        </div>
        {sel.length >= 2 && <button onClick={exportCsv} className="text-xs px-2.5 py-1 rounded border border-[var(--hairline)] opacity-80 hover:opacity-100">↓ {t("routes-indice.export")}</button>}
      </div>

      {/* component picker */}
      <details className="mb-4" open={sel.length < 2}>
        <summary className="cursor-pointer text-sm font-semibold mb-2 select-none">{t("routes-indice.components")} <span className="kicker font-normal">({sel.length})</span>
          {sel.length > 0 && <button onClick={(e) => { e.preventDefault(); setP({ m: undefined, w: undefined }); }} className="ml-3 text-[11px] font-normal opacity-60 hover:opacity-100 underline">{t("routes-indice.reset")}</button>}
        </summary>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("routes-indice.search")} className="w-full max-w-[420px] bg-transparent border border-[var(--hairline)] rounded px-3 py-1.5 text-sm outline-none mb-3 focus:border-[var(--color-accent)]" />
        <div className="space-y-2 max-h-[260px] overflow-y-auto pr-2">
          {PARAMETERS.map((p) => {
            const inds = byCat.get(p.slug); if (!inds?.length) return null;
            return (
              <div key={p.slug} className="flex flex-wrap items-center gap-1.5">
                <span className="kicker text-[10px] w-full sm:w-auto sm:min-w-[150px] opacity-60">{paramName(p.slug, lang)}</span>
                {inds.map((m) => { const on = ids.includes(m.id); return (
                  <button key={m.id} onClick={() => toggle(m.id)} title={`${m.unit} · ${m.source}`} className={`text-[11px] px-2 py-0.5 rounded-full border ${on ? "bg-[var(--color-accent)]/20 border-[var(--color-accent)]" : "border-[var(--hairline)] opacity-55 hover:opacity-100"}`}>{on ? "✓ " : "+ "}{m.label}</button>
                ); })}
              </div>
            );
          })}
        </div>
      </details>

      {sel.length < 2 ? <p className="kicker opacity-60 py-8">{t("routes-indice.pick")}</p> : (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
          {/* ranked composite */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead><tr className="border-b border-[var(--hairline)] text-left">
                <th className="py-2 pr-2 font-semibold w-8">{t("routes-indice.rank")}</th>
                <th className="py-2 pr-3 font-semibold">{t("routes-indice.country")}</th>
                <th className="py-2 px-2 font-semibold text-right">{t("routes-indice.score")}</th>
                <th className="py-2 pl-2 font-semibold">{norm === "minmax" ? t("routes-indice.contribution") : ""}</th>
              </tr></thead>
              <tbody>
                {ranked.map((r, i) => (
                  <tr key={r.iso} className="border-b border-[var(--hairline)]/40 hover:bg-[var(--hairline)]/10">
                    <td className="py-1.5 pr-2 font-mono opacity-50">{i + 1}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{countryName(r.iso, lang)}{r.cov < sel.length && <span className="kicker text-[9px] opacity-40 ml-1">{r.cov}/{sel.length}</span>}</td>
                    <td className="py-1.5 px-2 text-right font-mono font-semibold tabular-nums">{r.score.toFixed(1)}</td>
                    <td className="py-1.5 pl-2">
                      {norm === "minmax" && (() => {
                        const denom = sel.reduce((a, mm, k) => a + (r.parts[mm.id] ?? 0) * weights[k], 0) || 1;
                        return (
                          <div className="flex h-3 w-full max-w-[260px] rounded overflow-hidden bg-[var(--hairline)]/30" title={sel.map((m) => `${m.label}: ${r.parts[m.id]?.toFixed(0) ?? "—"}`).join("  ·  ")}>
                            {sel.map((m, j) => {
                              const part = r.parts[m.id]; if (part == null) return null;
                              const pct = ((part * weights[j]) / denom) * 100;
                              return <div key={m.id} style={{ width: `${Math.max(0, pct)}%`, background: PILLAR_COLOR(m.cat) }} />;
                            })}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* weight tree */}
          <div className="border border-[var(--hairline)] rounded-lg p-3 h-fit">
            <div className="kicker text-[10px] opacity-60 mb-2">{t("routes-indice.tree")}</div>
            <div className="space-y-2.5">
              {sel.map((m, i) => (
                <div key={m.id}>
                  <div className="flex items-center justify-between gap-2 text-xs mb-0.5">
                    <span className="leading-tight">{m.label}</span>
                    <span className="kicker shrink-0">{((weights[i] / wTotal) * 100).toFixed(0)}%</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input type="range" min={1} max={10} value={weights[i]} onChange={(e) => setWeight(i, Number(e.target.value))} className="flex-1 accent-[var(--color-accent)]" />
                    <span className="kicker text-[9px] opacity-50 w-16 shrink-0">{m.dir === "up" ? t("routes-indice.higherBetter") : m.dir === "down" ? t("routes-indice.lowerBetter") : t("routes-indice.neutralDir")}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <p className="kicker text-[10px] opacity-45 mt-8 max-w-[820px]">{ds.note}</p>
    </PageShell>
  );
}

const PILLAR_COLORS: Record<string, string> = {
  salud: "#1baf7a", educacion: "#3471ba", "trabajo-economia": "#eb6834", seguridad: "#e87ba4",
  "justicia-estado-derecho": "#4a3aa7", "medio-ambiente-clima": "#199e70", infraestructura: "#eda100",
  "innovacion-soberania-tecnologica": "#6496d5", "cohesion-social-inclusion": "#008300", "gobernanza-democratica": "#9085e9",
};
function PILLAR_COLOR(cat: string): string { return PILLAR_COLORS[cat] ?? "#1baf7a"; }
