/**
 * bake-attention.ts — bake the Civic Attention layer from Wikimedia Pageviews.
 *
 * Pulls the Wikipedia pageview trajectory of every tracked decision-maker
 * (wikimedia.ts → harvestAttention), computes each figure's attention trend +
 * velocity (z-score spike), then writes public/data/attention/<ISO3>.json + a global
 * _index.json (with a "hot" board of the sharpest attention spikes).
 *
 * Honesty: every figure is a real Wikimedia pageview total, method-tagged
 * "pageview-attention"; each links to the real article + the tracked persona. Country
 * = the persona's own country (not a viewer-geo claim). Country-level only. Personas
 * with no article / no attention are simply omitted.
 *
 *   bun run scripts/bake-attention.ts [--countries=MEX,BRA] [--days-back=7]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { harvestAttention, type PersonaAttn } from "./sources/wikimedia";
import type {
  AttentionData, AttnFigure, AttnPillarShare, AttnTrend, AttentionIndex, AttnIndexEntry,
} from "../src/types/attention";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(path.resolve(__dirname, ".."), "public", "data");

function velocityOf(series: { views: number }[]): number {
  if (series.length < 4) return 0;
  const v = series.map((s) => s.views);
  const recentN = Math.max(1, Math.min(3, Math.floor(v.length / 3)));
  const recent = v.slice(-recentN);
  const base = v.slice(0, -recentN);
  if (base.length < 2) return 0;
  const mean = base.reduce((a, b) => a + b, 0) / base.length;
  const std = Math.sqrt(base.reduce((a, b) => a + (b - mean) ** 2, 0) / base.length);
  const rm = recent.reduce((a, b) => a + b, 0) / recent.length;
  if (std <= 0) return 0;                       // no measurable spread → no spike (don't fake a σ)
  const z = (rm - mean) / std;
  return Math.max(-5, Math.min(5, +z.toFixed(2)));
}
function trendOf(v: number): AttnTrend { return v >= 1 ? "rising" : v <= -1 ? "falling" : "flat"; }

function toFigure(p: PersonaAttn): AttnFigure {
  const velocity = velocityOf(p.series);
  return {
    persona_id: p.persona_id, name: p.name, role: p.role, pillar: p.pillar,
    project: p.project, url: p.url, views: p.views, trend: trendOf(velocity), velocity,
  };
}

function bakeCountry(iso3: string, personas: PersonaAttn[], windowDays: number): AttentionData {
  const figures = personas.map(toFigure).sort((a, b) => b.views - a.views);
  const totalViews = figures.reduce((s, f) => s + f.views, 0);

  // by_pillar only over figures with a REAL pillar affinity (unclassified excluded so
  // the shares aren't biased by a fallback pillar).
  const pillarAgg = new Map<string, { views: number; figures: number }>();
  for (const f of figures) {
    if (!f.pillar) continue;
    const a = pillarAgg.get(f.pillar) ?? { views: 0, figures: 0 };
    a.views += f.views; a.figures++; pillarAgg.set(f.pillar, a);
  }
  const by_pillar: AttnPillarShare[] = [...pillarAgg.entries()]
    .map(([parameter, a]) => ({ parameter, views: a.views, figures: a.figures, share: +(a.views / (totalViews || 1)).toFixed(4) }))
    .sort((a, b) => b.views - a.views);

  const rising = figures.filter((f) => f.velocity >= 1).sort((a, b) => b.velocity - a.velocity).slice(0, 8);

  return {
    geography_id: iso3,
    generated_at: new Date().toISOString(),
    window_days: windowDays,
    total_views: totalViews,
    figures_tracked: figures.length,
    figures: figures.slice(0, 40),
    by_pillar,
    rising,
    source: "Wikimedia Pageviews",
    method: "pageview-attention",
    note: "Vistas reales de Wikipedia (Wikimedia, CC BY-SA) de los tomadores de decisión que Futuros rastrea. Señal de ATENCIÓN pública — a quién está leyendo la gente — a nivel país. Complementa prensa (pulso social) y eventos (pulso cívico). Personas sin artículo o sin vistas se omiten.",
  };
}

export interface AttentionRunResult { countries: number; figures: number; totalViews: number }

export async function runAttention(opts: { countries?: string[] | null; daysBack?: number } = {}): Promise<AttentionRunResult> {
  const windowDays = opts.daysBack ?? 7;
  const harvest = await harvestAttention({ countries: opts.countries, days: windowDays });
  const isos = Object.keys(harvest.byCountry);
  if (!isos.length) { console.warn("[attention] nothing harvested"); return { countries: 0, figures: 0, totalViews: 0 }; }

  const dir = path.join(OUT, "attention");
  await fs.mkdir(dir, { recursive: true });

  // Prune stale per-country files (removed countries / phantom geographies) so a
  // full bake is authoritative. Keeps _index.json + _resolved.json.
  if (!opts.countries) {
    for (const f of await fs.readdir(dir).catch(() => [] as string[])) {
      if (/^[A-Z]{3}\.json$/.test(f)) await fs.rm(path.join(dir, f)).catch(() => {});
    }
  }

  // Attention figures are identity-verified real decision-makers, so even 1 is honest
  // signal (unlike the noisy press layer). Keep the bar low to maximize clean coverage.
  const MIN_FIGURES = 1;
  const now = new Date().toISOString();
  const keys: AttnIndexEntry[] = [];
  const hot: AttentionIndex["hot"] = [];
  let totalViews = 0, totalFigures = 0;
  const written: string[] = [];

  for (const iso3 of isos.sort()) {
    const data = bakeCountry(iso3, harvest.byCountry[iso3], windowDays);
    if (data.figures_tracked < MIN_FIGURES) { continue; }        // too thin → omit (honest)
    written.push(iso3);
    await fs.writeFile(path.join(dir, `${iso3}.json`), JSON.stringify(data, null, 2) + "\n");
    totalViews += data.total_views; totalFigures += data.figures_tracked;
    const top = data.figures[0];
    keys.push({ geography_id: iso3, total_views: data.total_views, figures_tracked: data.figures_tracked, top_figure: top?.name ?? undefined, top_pillar: top?.pillar ?? undefined });
    for (const r of data.rising) hot.push({ geography_id: iso3, persona_id: r.persona_id, name: r.name, pillar: r.pillar, velocity: r.velocity, views: r.views, url: r.url });
    process.stdout.write(`[attention] ${iso3} figures=${data.figures_tracked} views=${data.total_views} rising=${data.rising.length} top=${top?.name ?? "—"}\n`);
  }

  const index: AttentionIndex = {
    generated_at: now, window_days: windowDays, countries: written.sort(), keys,
    hot: hot.sort((a, b) => b.velocity - a.velocity || b.views - a.views).slice(0, 24),
  };
  await fs.writeFile(path.join(dir, "_index.json"), JSON.stringify(index, null, 2) + "\n");

  console.log(`[attention] done — ${written.length} countries, ${totalFigures} figures, ${totalViews} total views`);
  return { countries: written.length, figures: totalFigures, totalViews };
}

if (import.meta.main) {
  const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
  runAttention({
    countries: arg("countries") ? arg("countries")!.split(",") : null,
    daysBack: arg("days-back") ? Math.max(2, parseInt(arg("days-back")!, 10)) : 7,
  }).catch((e) => { console.error("[attention] failed:", e); process.exit(1); });
}
