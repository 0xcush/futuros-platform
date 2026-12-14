// Alerts digest builder (SOW 5.1, MVP). Pure over the data source so it is
// deterministic + unit-testable: it reads the baked data-health layer and ranks
// the corpus's largest year-over-year anomalies (real shocks or data breaks) by
// |z| — the "what changed" a watcher would want. The caller (the Vercel cron
// function) stamps the time and dispatches to webhook subscribers.
//
// Scope note: this is a GLOBAL anomaly digest. Per-user watch filtering
// (country/sector/screen), a self-serve subscribe UI, and email delivery (via the
// parent daemon's Mailgun) are the documented follow-on — see ./README.md.

import type { DataSource } from "../chat/data.js";

export type DigestLang = "es" | "en" | "pt";

interface MetricRow { id?: string; label?: string; label_en?: string; label_pt?: string }
interface NamedRow { slug?: string; iso3?: string; name?: string; name_es?: string; name_en?: string; name_pt?: string }

const pick = (row: object | undefined, base: string, lang: DigestLang): string => {
  if (!row) return "";
  const r = row as Record<string, unknown>;
  const fb = (r[base] as string) ?? (r[`${base}_es`] as string) ?? "";
  if (lang === "es") return fb;
  return (r[`${base}_${lang}`] as string) || fb;
};

/**
 * Localized label lookups for the digest. Every source already ships the translations —
 * metrics/registry.json carries label_en/label_pt for all 549 metrics, and parameters.json /
 * geographies.json carry name_en/name_pt — so this is a join, not new content. Failures are
 * swallowed: a digest that renders Spanish labels is far better than one that 500s.
 */
async function loadLabels(data: DataSource) {
  const safe = async <T,>(p: string): Promise<T | null> => {
    try {
      return await data.readJson<T>(p);
    } catch {
      return null;
    }
  };
  const [metrics, params, geos] = await Promise.all([
    safe<MetricRow[] | { metrics?: MetricRow[] }>("metrics/registry.json"),
    safe<NamedRow[] | { parameters?: NamedRow[] }>("parameters.json"),
    safe<NamedRow[] | { geographies?: NamedRow[] }>("geographies.json"),
  ]);
  const arr = <T,>(v: unknown, key: string): T[] =>
    Array.isArray(v) ? (v as T[]) : (((v as Record<string, unknown>)?.[key] as T[]) ?? []);
  const byId = new Map(arr<MetricRow>(metrics, "metrics").filter((m) => m.id).map((m) => [m.id!, m]));
  const bySlug = new Map(arr<NamedRow>(params, "parameters").filter((p) => p.slug).map((p) => [p.slug!, p]));
  const byIso = new Map(arr<NamedRow>(geos, "geographies").filter((g) => g.iso3).map((g) => [g.iso3!, g]));
  return { byId, bySlug, byIso };
}

interface AnomalyCell {
  parameter: string;
  country: string;
  anomalies?: Array<{ indicator: string; label: string; year: number; value: number; delta_pct: number; z: number; dir: string; cite?: string }>;
}
interface DataHealth { generated_at?: string; cells?: Record<string, AnomalyCell> }

export interface DigestItem {
  kind: "anomaly";
  parameter: string;
  country: string;
  label: string;
  year: number;
  delta_pct: number;
  dir: string;
  z: number;
  citation_id?: string;
}

// Recency + sanity gates: a "what changed" digest must surface RECENT movements,
// not decade-old series breaks. Without these, the top items were 2017/2018 data
// artifacts with physically implausible scores (e.g. Belize high-tech exports,
// +81,348%, z > 1e6) — data-quality noise labeled as this week's changes.
const MAX_VINTAGE_AGE_YEARS = 2; // keep year >= currentYear - 2
const MAX_ABS_DELTA_PCT = 1000; // a >1000% YoY move in an official series is a break, not news
const MAX_ABS_Z = 50; // same: beyond this it is a variance artifact

/** The current "what changed" digest: the largest RECENT anomalies across the
 *  corpus, ranked by |z|, each cited. Old vintages and implausible series-break
 *  artifacts are excluded. Pure — returns at most `limit` (clamped 1..50). */
export async function buildDigest(
  data: DataSource,
  limit = 10,
  currentYear: number = new Date().getFullYear(),
  lang: DigestLang = "es",
): Promise<DigestItem[]> {
  const health = await data.readJson<DataHealth>("data-health.json");
  // Only pay for the label registries when a translation is actually wanted.
  const labels = lang === "es" ? null : await loadLabels(data);
  const minYear = currentYear - MAX_VINTAGE_AGE_YEARS;
  const items: DigestItem[] = [];
  for (const cell of Object.values(health?.cells ?? {})) {
    for (const a of cell.anomalies ?? []) {
      if (!Number.isFinite(a.year) || a.year < minYear) continue;
      if (!Number.isFinite(a.delta_pct) || Math.abs(a.delta_pct) > MAX_ABS_DELTA_PCT) continue;
      if (!Number.isFinite(a.z) || Math.abs(a.z) > MAX_ABS_Z) continue;
      items.push({
        kind: "anomaly",
        parameter: labels ? pick(labels.bySlug.get(cell.parameter), "name", lang) || cell.parameter : cell.parameter,
        country: labels ? pick(labels.byIso.get(cell.country), "name", lang) || cell.country : cell.country,
        label: labels ? pick(labels.byId.get(a.indicator), "label", lang) || a.label : a.label,
        year: a.year,
        delta_pct: a.delta_pct,
        dir: a.dir,
        z: Math.round((a.z ?? 0) * 100) / 100,
        citation_id: a.cite,
      });
    }
  }
  items.sort((x, y) => Math.abs(y.z) - Math.abs(x.z));
  return items.slice(0, Math.min(Math.max(limit, 1), 50));
}
