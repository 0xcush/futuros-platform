/**
 * bake-explore-dataset.ts — the long-format observations spine for /explorar
 * (SOW Phase 1.1).
 *
 * Emits one compact file holding EVERY cited metric × country × year, so the
 * self-serve exploration workbench can pick any metrics × countries and
 * table/chart/normalize/facet them entirely client-side — the self-serve
 * exploration that separates "a BI platform" from "a set of dashboards".
 *
 * Shape (compact keys to keep the asset small):
 *   { generated_at, metrics:[{id,label,unit,dir,cat,source}], countries:[iso],
 *     data: { <metricId>: { <iso>: { v, y, c, s:[[year,value]] } } } }
 * Series trimmed to the last SERIES_YEARS points, values rounded. Lazy-loaded
 * only on /explorar. No new data, no synthesis — read from the cited cells.
 *
 * Run: bun run scripts/bake-explore-dataset.ts   (also runs inside bake-all)
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");
const OUT_DIR = path.join(ROOT, "public", "data", "explore");
const OUT = path.join(OUT_DIR, "observations.json");

const SERIES_YEARS = 14;
type Dir = "up" | "down" | "neutral";

function round(v: number, dp = 4): number {
  const f = Math.pow(10, dp);
  return Math.round(v * f) / f;
}

export async function bakeExploreDataset() {
  const files = (await fs.readdir(PCACHE)).filter((f) => f.endsWith(".json"));
  const meta = new Map<string, { label: string; unit: string; dir: Dir; cat: string; source: string; cov: Set<string> }>();
  const data: Record<string, Record<string, { v: number; y: number; c: string; s: [number, number][] }>> = {};
  const countries = new Set<string>();

  for (const f of files) {
    const base = f.replace(/\.json$/, "");
    const us = base.lastIndexOf("__");
    if (us < 0) continue;
    const param = base.slice(0, us);
    const iso = base.slice(us + 2);
    if (iso === "LATAM") continue;

    let cell: any;
    try { cell = JSON.parse(await fs.readFile(path.join(PCACHE, f), "utf8")); } catch { continue; }
    for (const ind of cell?.payload?.indicators ?? []) {
      const id: string = ind.id;
      if (!id) continue;
      const series: any[] = Array.isArray(ind.series) ? ind.series : [];
      const clean = series.filter((p) => p && p.value != null && Number.isFinite(p.value)) as { year: number; value: number }[];
      if (clean.length < 2) continue;

      let m = meta.get(id);
      if (!m) { m = { label: ind.label ?? id, unit: ind.unit ?? "", dir: (ind.good_direction as Dir) ?? "neutral", cat: param, source: ind.source ?? "", cov: new Set() }; meta.set(id, m); }
      m.cov.add(iso);
      countries.add(iso);

      if (data[id]?.[iso]) continue; // first pillar wins (identical values across pillars)
      const trimmed = clean.slice(-SERIES_YEARS).map((p) => [p.year, round(p.value)] as [number, number]);
      const latest = clean[clean.length - 1];
      (data[id] ||= {})[iso] = { v: round(latest.value), y: latest.year, c: ind.citation_id, s: trimmed };
    }
  }

  // keep metrics with ≥2 countries (a column must be at least minimally comparable)
  const metrics = [...meta.entries()]
    .filter(([id, m]) => m.cov.size >= 2 && data[id])
    .map(([id, m]) => ({ id, label: m.label, unit: m.unit, dir: m.dir, cat: m.cat, source: m.source, coverage: m.cov.size }))
    .sort((a, b) => (b.coverage - a.coverage) || a.id.localeCompare(b.id));
  const keep = new Set(metrics.map((m) => m.id));
  for (const id of Object.keys(data)) if (!keep.has(id)) delete data[id];

  const out = {
    generated_at: new Date().toISOString().slice(0, 10),
    metrics_count: metrics.length,
    countries: [...countries].sort(),
    metrics,
    data,
    note: "Long-format observations for /explorar: every cited metric × country × year. Values are the exact figures from the parameter-cache; IMF WEO series include projection years (the workbench as-of-year selector defaults to actuals).",
  };
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(out) + "\n");
  console.log(`[explore] ${metrics.length} metrics · ${out.countries.length} countries → ${path.relative(ROOT, OUT)}`);
  return out;
}

if (import.meta.main) {
  bakeExploreDataset().catch((e) => { console.error(e); process.exit(1); });
}
