/**
 * bake-metrics-registry.ts — the canonical semantic/metrics layer (SOW Phase 0.1).
 *
 * Scans every national parameter-cache cell and emits ONE machine-readable
 * record per metric: the single source of truth for what each indicator IS
 * (label, unit, direction, source, coverage, citation prefix, definition). This
 * is the LookML/Semantic-View analog — the thing every trustworthy feature
 * (self-serve exploration, the copilot's grounding, the data dictionary,
 * exports) resolves through, so a metric is defined in exactly one place.
 *
 * No new data, no synthesis: every field is read from the cited cells; richer
 * definitions/doc-urls are layered in from src/lib/indicator-registry.ts where
 * present. An indicator's `pillars` are every parameter it appears under;
 * `primary_pillar` is the one with the widest country coverage.
 *
 * Output: public/data/metrics/registry.json
 * Run:    bun run scripts/bake-metrics-registry.ts   (also runs inside bake-all)
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { INDICATOR_REGISTRY } from "../src/lib/indicator-registry";
import { STALE_AFTER_YEARS } from "../src/lib/vintage";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PCACHE = path.join(ROOT, "public", "data", "parameter-cache");
const OUT_DIR = path.join(ROOT, "public", "data", "metrics");
const OUT = path.join(OUT_DIR, "registry.json");
// EN/PT translations for the ES label/unit read from the parameter-cache cells.
// Keyed by metric id; layered in below so /diccionario and every consumer render
// trilingually. Regenerate/extend with scripts/metrics-i18n.json.
const I18N_OVERLAY = path.join(__dirname, "metrics-i18n.json");

type Dir = "up" | "down" | "neutral";

interface MetricRecord {
  id: string;
  label: string;            // canonical (ES) label
  unit: string;
  good_direction: Dir;
  pillars: string[];        // every parameter slug this metric appears under
  primary_pillar: string;   // widest-coverage pillar
  source: string;           // human source name
  citation_prefix: string;  // citation_id with trailing -<iso>-<year> stripped
  coverage: number;         // distinct countries carrying it
  vintage_latest: number | null;  // newest vintage across countries (a MAXIMUM)
  vintage_median: number | null;  // the typical country's vintage
  countries_breaking_vintage_rule: number;
  mirror_of?: string;       // canonical id when this restates another metric
  mirror_group?: string[];  // every id measuring the same observation, canonical first
  definition?: string;      // from indicator-registry where available
  doc_url?: string;
  wb_code?: string;
  label_en?: string; label_pt?: string;
  unit_en?: string; unit_pt?: string;
  definition_en?: string; definition_pt?: string;
}

interface I18nEntry {
  label_en?: string; label_pt?: string;
  unit_en?: string; unit_pt?: string;
}

/** "imf-weo-pcpipch-bra-2030" → "imf-weo-pcpipch" (strip -<iso>-<year>). */
function citationPrefix(citationId: string | undefined): string {
  if (!citationId) return "";
  return citationId.replace(/-[a-z]{2,4}-\d{4}$/i, "");
}

interface Acc {
  label: string; unit: string; good_direction: Dir; source: string;
  citation_prefix: string; countries: Set<string>; pillarCov: Map<string, Set<string>>;
  vintage: number | null;
  /** every country's vintage, for the median and the rule-violation count */
  vintages: number[];
  /** iso3 → year → value, the input to mirror detection */
  series: Map<string, Map<number, number>>;
}

// ─── Mirror detection ────────────────────────────────────────
// The corpus deliberately ingests the same observation from several publishers
// — that redundancy is what /triangulación is built on — but nothing recorded
// WHICH ids are restatements of each other. So one 2014 UNESCO GERD filing for
// Ecuador is published three times (World Bank mirror, UIS, CEPALSTAT), counted
// three times in every freshness census, and read by a user as three
// independent sources agreeing. Marking them is the fix; deleting them is not.
//
// The test is empirical, not a hand-maintained list: two metrics mirror when,
// at the most recent year they BOTH cover, their values agree to within 1% in
// at least 85% of the countries they share, over at least 8 shared countries.
// Unit strings are deliberately not compared — publishers word the same unit
// differently ("por 100.000 hab." vs "per 100k"), and the values settle it.
const MIRROR_TOLERANCE = 0.01;
const MIRROR_AGREEMENT = 0.85;
const MIRROR_MIN_COUNTRIES = 8;

function mirrors(a: Acc, b: Acc): boolean {
  let tested = 0;
  let agreed = 0;
  for (const [iso, sa] of a.series) {
    const sb = b.series.get(iso);
    if (!sb) continue;
    let year: number | null = null;
    for (const y of sa.keys()) if (sb.has(y) && (year == null || y > year)) year = y;
    if (year == null) continue;
    const va = sa.get(year)!;
    const vb = sb.get(year)!;
    tested++;
    if (Math.abs(va - vb) <= Math.max(MIRROR_TOLERANCE * Math.abs(va), 1e-9)) agreed++;
  }
  return tested >= MIRROR_MIN_COUNTRIES && agreed / tested >= MIRROR_AGREEMENT;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((p, q) => p - q);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export async function bakeMetricsRegistry() {
  const files = (await fs.readdir(PCACHE)).filter((f) => f.endsWith(".json"));
  const acc = new Map<string, Acc>();

  let overlay: Record<string, I18nEntry> = {};
  try { overlay = JSON.parse(await fs.readFile(I18N_OVERLAY, "utf8")); } catch { /* optional */ }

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
      let a = acc.get(id);
      if (!a) {
        a = {
          label: ind.label ?? id, unit: ind.unit ?? "",
          good_direction: (ind.good_direction as Dir) ?? "neutral",
          source: ind.source ?? "", citation_prefix: citationPrefix(ind.citation_id),
          countries: new Set(), pillarCov: new Map(), vintage: null,
          vintages: [], series: new Map(),
        };
        acc.set(id, a);
      }
      a.countries.add(iso);
      if (!a.pillarCov.has(param)) a.pillarCov.set(param, new Set());
      a.pillarCov.get(param)!.add(iso);
      const vy = typeof ind.vintage_year === "number" ? ind.vintage_year : null;
      if (vy != null && (a.vintage == null || vy > a.vintage)) a.vintage = vy;
      // One vintage per (metric, country): a metric that appears under several
      // pillars would otherwise weight those countries twice — count it once.
      if (vy != null && !a.series.has(iso)) a.vintages.push(vy);
      if (!a.series.has(iso)) {
        const pts = new Map<number, number>();
        for (const p of (ind.series ?? []) as Array<{ year?: number; value?: number | null }>) {
          if (typeof p?.year === "number" && typeof p?.value === "number" && Number.isFinite(p.value)) {
            pts.set(p.year, p.value);
          }
        }
        if (pts.size) a.series.set(iso, pts);
      }
    }
  }

  // Group mirrors into connected components, then name the member with the
  // fewest rule-breaking countries (ties broken by widest coverage) canonical.
  const NOW_YEAR = new Date().getFullYear();
  const breaking = (a: Acc) => a.vintages.filter((y) => NOW_YEAR - y > STALE_AFTER_YEARS).length;
  const ids = [...acc.keys()].sort();
  const adjacency = new Map<string, Set<string>>();
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const [x, y] = [ids[i], ids[j]];
      if (!mirrors(acc.get(x)!, acc.get(y)!)) continue;
      (adjacency.get(x) ?? adjacency.set(x, new Set()).get(x)!).add(y);
      (adjacency.get(y) ?? adjacency.set(y, new Set()).get(y)!).add(x);
    }
  }
  const mirrorGroupOf = new Map<string, string[]>();
  const visited = new Set<string>();
  let mirrorGroups = 0;
  for (const start of adjacency.keys()) {
    if (visited.has(start)) continue;
    const group: string[] = [];
    const stack = [start];
    while (stack.length) {
      const n = stack.pop()!;
      if (visited.has(n)) continue;
      visited.add(n);
      group.push(n);
      for (const m of adjacency.get(n) ?? []) if (!visited.has(m)) stack.push(m);
    }
    group.sort((x, y) => breaking(acc.get(x)!) - breaking(acc.get(y)!) || acc.get(y)!.countries.size - acc.get(x)!.countries.size || x.localeCompare(y));
    for (const id of group) mirrorGroupOf.set(id, group);
    mirrorGroups++;
  }

  const metrics: MetricRecord[] = [...acc.entries()].map(([id, a]) => {
    const pillars = [...a.pillarCov.keys()];
    const primary = pillars.slice().sort(
      (p, q) => (a.pillarCov.get(q)!.size - a.pillarCov.get(p)!.size),
    )[0] ?? "";
    const reg = INDICATOR_REGISTRY[id];
    const ov = overlay[id];
    const group = mirrorGroupOf.get(id);
    return {
      id, label: a.label, unit: a.unit, good_direction: a.good_direction,
      pillars: pillars.sort(), primary_pillar: primary,
      source: a.source, citation_prefix: a.citation_prefix,
      coverage: a.countries.size, vintage_latest: a.vintage,
      vintage_median: median(a.vintages),
      countries_breaking_vintage_rule: breaking(a),
      ...(group && group[0] !== id ? { mirror_of: group[0] } : {}),
      ...(group ? { mirror_group: group } : {}),
      ...(reg?.definition ? { definition: reg.definition } : {}),
      ...(reg?.doc_url ? { doc_url: reg.doc_url } : {}),
      ...(reg?.wbCode ? { wb_code: reg.wbCode } : {}),
      // trilingual: label/unit from the i18n overlay, definition from indicator-registry
      ...(ov?.label_en ? { label_en: ov.label_en } : {}),
      ...(ov?.label_pt ? { label_pt: ov.label_pt } : {}),
      ...(ov?.unit_en ? { unit_en: ov.unit_en } : {}),
      ...(ov?.unit_pt ? { unit_pt: ov.unit_pt } : {}),
      ...(reg?.definition_en ? { definition_en: reg.definition_en } : {}),
      ...(reg?.definition_pt ? { definition_pt: reg.definition_pt } : {}),
    };
  }).sort((x, y) => (y.coverage - x.coverage) || x.id.localeCompare(y.id));

  // source rollup for the catalog
  const bySource = new Map<string, number>();
  for (const m of metrics) bySource.set(m.source, (bySource.get(m.source) ?? 0) + 1);

  const out = {
    generated_at: new Date().toISOString().slice(0, 10),
    count: metrics.length,
    countries: 25,
    sources: [...bySource.entries()].map(([source, n]) => ({ source, metrics: n }))
      .sort((a, b) => b.metrics - a.metrics),
    vintage_rule_years: STALE_AFTER_YEARS,
    mirror_groups: mirrorGroups,
    note: "Canonical metrics layer — one record per cited indicator across the parameter-cache. Every Futuros figure resolves through here. No synthesis; metadata read from the cited cells, definitions layered from indicator-registry where present.",
    mirror_note: `mirror_of/mirror_group mark metrics that restate the SAME observation from a different publisher (values agree within ${MIRROR_TOLERANCE * 100}% in at least ${MIRROR_AGREEMENT * 100}% of shared countries). They are kept on purpose — the redundancy is what /triangulación compares — but they must not be counted as independent evidence, and a freshness census must count the group once.`,
    metrics,
  };
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(out) + "\n");
  const withDef = metrics.filter((m) => m.definition).length;
  const mirrored = metrics.filter((m) => m.mirror_of).length;
  console.log(`[metrics] ${metrics.length} metrics · ${out.sources.length} sources · ${withDef} with definitions → ${path.relative(ROOT, OUT)}`);
  console.log(`[metrics] ${mirrorGroups} mirror group(s) covering ${mirrorGroups + mirrored} metrics (${mirrored} marked mirror_of another)`);
  return out;
}

if (import.meta.main) {
  bakeMetricsRegistry().catch((e) => { console.error(e); process.exit(1); });
}
