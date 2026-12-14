/**
 * bake-insights.ts — the auto-insights engine (SOW Phase 2.3).
 *
 * Proactive, DETERMINISTIC, cited intelligence (the Tableau-Pulse / "what
 * changed" analog) computed at build time over the cited parameter-cache — no
 * LLM, no synthesis. Surfaces what a user wouldn't think to ask:
 *   • movers      — biggest year-over-year change per metric×country (improve/
 *                   decline classified by good_direction), using actual years.
 *   • outliers    — countries > 2σ from the regional mean on a metric (latest).
 *   • leaders/laggards — rank-1 / rank-last per metric (good-direction aware).
 *   • convergence — σ (coefficient of variation) trend over the last decade:
 *                   the region narrowing (converging) or widening (diverging).
 * Every item carries a citation_id → SourceTrace. Output powers /movimientos.
 *
 * Run: bun run scripts/bake-insights.ts   (also runs inside bake-all)
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");
const OUT_DIR = path.join(ROOT, "public", "data", "insights");
const OUT = path.join(OUT_DIR, "insights.json");

const NOW_YEAR = 2026; // build-time "today"; actuals are years ≤ this
const MIN_PEERS = 8;
type Dir = "up" | "down" | "neutral";

interface SeriesPt { year: number; value: number }
interface MetricAgg {
  label: string; unit: string; dir: Dir; cat: string; source: string;
  byIso: Map<string, { series: SeriesPt[]; citation: string }>;
}

function round(v: number, dp = 2): number { const f = 10 ** dp; return Math.round(v * f) / f; }
function mean(a: number[]): number { return a.reduce((x, y) => x + y, 0) / (a.length || 1); }
function sd(a: number[]): number { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); }

export async function bakeInsights() {
  const files = (await fs.readdir(PCACHE)).filter((f) => f.endsWith(".json"));
  const metrics = new Map<string, MetricAgg>();

  for (const f of files) {
    const base = f.replace(/\.json$/, "");
    const us = base.lastIndexOf("__"); if (us < 0) continue;
    const param = base.slice(0, us); const iso = base.slice(us + 2);
    if (iso === "LATAM") continue;
    let cell: any;
    try { cell = JSON.parse(await fs.readFile(path.join(PCACHE, f), "utf8")); } catch { continue; }
    for (const ind of cell?.payload?.indicators ?? []) {
      const id: string = ind.id; if (!id) continue;
      const series: SeriesPt[] = (Array.isArray(ind.series) ? ind.series : [])
        .filter((p: any) => p && p.value != null && Number.isFinite(p.value));
      if (series.length < 2) continue;
      let m = metrics.get(id);
      if (!m) { m = { label: ind.label ?? id, unit: ind.unit ?? "", dir: (ind.good_direction as Dir) ?? "neutral", cat: param, source: ind.source ?? "", byIso: new Map() }; metrics.set(id, m); }
      if (!m.byIso.has(iso)) m.byIso.set(iso, { series, citation: ind.citation_id });
    }
  }

  const movers: any[] = [];
  const outliers: any[] = [];
  const leaders: any[] = [];
  const convergence: any[] = [];

  for (const [id, m] of metrics) {
    if (m.byIso.size < MIN_PEERS) continue;

    // latest-actual value per country (last point with year ≤ NOW_YEAR);
    // also capture the prior actual point for movers.
    const latest: { iso: string; v: number; y: number; cite: string }[] = [];
    const prev: { iso: string; a: SeriesPt; b: SeriesPt; cite: string }[] = [];
    for (const [iso, { series, citation }] of m.byIso) {
      const act = series.filter((p) => p.year <= NOW_YEAR);
      const pt = act[act.length - 1] ?? series[series.length - 1];
      if (pt) latest.push({ iso, v: pt.value, y: pt.year, cite: citation });
      if (act.length >= 2) prev.push({ iso, a: act[act.length - 2], b: act[act.length - 1], cite: citation });
    }
    if (latest.length < MIN_PEERS) continue;

    // peer stats (latest distribution) — used for outliers AND mover scaling
    const vals = latest.map((x) => x.v);
    const mu = mean(vals), s = sd(vals) || 1;

    // movers: rank by STANDARDIZED change (Δ in units of the cross-country SD),
    // which is stable when the base is near zero (raw % explodes there). Keep a
    // move only if it shifts ≥ 0.5σ of the regional spread.
    for (const { iso, a, b, cite } of prev) {
      const deltaSd = (b.value - a.value) / s;
      if (Math.abs(deltaSd) < 0.5) continue;
      const pct = a.value !== 0 ? ((b.value - a.value) / Math.abs(a.value)) * 100 : null;
      const improving = m.dir === "neutral" ? null : (b.value > a.value) === (m.dir === "up");
      movers.push({ kind: "mover", id, label: m.label, unit: m.unit, cat: m.cat, iso, source: m.source, citation_id: cite, from: round(a.value), to: round(b.value), from_year: a.year, to_year: b.year, delta: round(b.value - a.value), delta_sd: round(deltaSd, 2), pct: pct == null ? null : round(pct, 1), improving });
    }
    for (const x of latest) {
      const z = (x.v - mu) / s;
      if (Math.abs(z) >= 2) {
        const good = m.dir === "neutral" ? null : (z > 0) === (m.dir === "up");
        outliers.push({ kind: "outlier", id, label: m.label, unit: m.unit, cat: m.cat, iso: x.iso, source: m.source, citation_id: x.cite, value: round(x.v), year: x.y, z: round(z, 1), good });
      }
    }

    // leaders / laggards
    const sorted = [...latest].sort((a, b) => m.dir === "down" ? a.v - b.v : b.v - a.v);
    const top = sorted[0], bot = sorted[sorted.length - 1];
    if (m.dir !== "neutral") {
      leaders.push({ kind: "leader", id, label: m.label, unit: m.unit, cat: m.cat, iso: top.iso, source: m.source, citation_id: top.cite, value: round(top.v), year: top.y, rank: "top" });
      leaders.push({ kind: "laggard", id, label: m.label, unit: m.unit, cat: m.cat, iso: bot.iso, source: m.source, citation_id: bot.cite, value: round(bot.v), year: bot.y, rank: "bottom" });
    }

    // σ-convergence: coefficient of variation now vs ~10y ago
    const yearsAll = new Set<number>();
    for (const { series } of m.byIso.values()) for (const p of series) if (p.year <= NOW_YEAR) yearsAll.add(p.year);
    const ys = [...yearsAll].sort((a, b) => a - b);
    if (ys.length >= 6) {
      const yNow = ys[ys.length - 1];
      const yPast = ys[Math.max(0, ys.length - 10)];
      const cv = (yr: number) => {
        const vv: number[] = [];
        for (const { series } of m.byIso.values()) { const p = series.find((q) => q.year === yr); if (p) vv.push(p.value); }
        if (vv.length < MIN_PEERS) return null;
        const mm = mean(vv); return mm === 0 ? null : Math.abs(sd(vv) / mm);
      };
      const cvNow = cv(yNow), cvPast = cv(yPast);
      if (cvNow != null && cvPast != null && cvPast !== 0) {
        const change = ((cvNow - cvPast) / cvPast) * 100;
        if (Math.abs(change) >= 8) {
          convergence.push({ kind: "convergence", id, label: m.label, unit: m.unit, cat: m.cat, source: m.source, from_year: yPast, to_year: yNow, cv_from: round(cvPast, 3), cv_to: round(cvNow, 3), change_pct: round(change, 1), converging: change < 0 });
        }
      }
    }
  }

  movers.sort((a, b) => Math.abs(b.delta_sd) - Math.abs(a.delta_sd));
  outliers.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  convergence.sort((a, b) => Math.abs(b.change_pct) - Math.abs(a.change_pct));

  const out = {
    generated_at: new Date().toISOString().slice(0, 10),
    now_year: NOW_YEAR,
    counts: { movers: movers.length, outliers: outliers.length, leaders: leaders.length, convergence: convergence.length },
    movers: movers.slice(0, 300),
    outliers: outliers.slice(0, 200),
    leaders,
    convergence: convergence.slice(0, 120),
    note: "Deterministic statistical signals over the cited parameter-cache: no LLM, no synthesis. Movers use consecutive actual years; outliers are >2σ from the regional mean; convergence compares the coefficient of variation now vs ~10 years ago. Every item deep-links to its source.",
  };
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(out) + "\n");
  console.log(`[insights] movers=${movers.length} outliers=${outliers.length} leaders=${leaders.length} convergence=${convergence.length} → ${path.relative(ROOT, OUT)}`);
  return out;
}

if (import.meta.main) {
  bakeInsights().catch((e) => { console.error(e); process.exit(1); });
}
