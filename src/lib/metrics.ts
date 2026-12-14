/**
 * metrics.ts — typed accessor for the canonical metrics layer (SOW Phase 0).
 *
 * The ONE place app code resolves what a metric is. Loads the baked registry
 * (public/data/metrics/registry.json) once and exposes lookups. Every new BI
 * surface (the /explorar workbench, the data dictionary, the copilot grounding)
 * should resolve metric metadata through here rather than re-deriving it.
 */

import { STALE_AFTER_YEARS } from "./vintage";

export type MetricDirection = "up" | "down" | "neutral";

export interface MetricRecord {
  id: string;
  label: string;
  unit: string;
  good_direction: MetricDirection;
  pillars: string[];
  primary_pillar: string;
  source: string;
  citation_prefix: string;
  coverage: number;
  /** Newest vintage across the 25 countries — a MAXIMUM, not a typical year. */
  vintage_latest: number | null;
  /** Median vintage across the countries carrying it. The honest headline year:
   *  `vintage_latest` reads 2024 for a metric that is 2014 in twenty countries. */
  vintage_median?: number | null;
  /** How many of the countries carrying it break the platform's vintage rule. */
  countries_breaking_vintage_rule?: number;
  /** Another metric id measuring the same observation from a different
   *  publisher. Null on the canonical record of the group. */
  mirror_of?: string;
  /** Every id in this metric's mirror group, canonical first. */
  mirror_group?: string[];
  definition?: string;
  doc_url?: string;
  wb_code?: string;
  label_en?: string; label_pt?: string;
  unit_en?: string; unit_pt?: string;
  definition_en?: string; definition_pt?: string;
}

export interface MetricsRegistry {
  generated_at: string;
  count: number;
  countries: number;
  sources: { source: string; metrics: number }[];
  note: string;
  metrics: MetricRecord[];
}

let cache: MetricsRegistry | null = null;
let inflight: Promise<MetricsRegistry> | null = null;

export async function loadMetricsRegistry(): Promise<MetricsRegistry> {
  if (cache) return cache;
  if (!inflight) {
    inflight = fetch("/data/metrics/registry.json")
      .then((r) => r.json())
      .then((d: MetricsRegistry) => { cache = d; return d; });
  }
  return inflight;
}

/** Build an id→record map for O(1) lookups. */
export function indexMetrics(reg: MetricsRegistry): Map<string, MetricRecord> {
  return new Map(reg.metrics.map((m) => [m.id, m]));
}

/** A transparent per-metric data-quality grade from the two governed facts the
 *  registry already carries — country coverage and the recency of the latest
 *  datapoint. It is a quality SIGNAL (its inputs are shown in the tooltip),
 *  never relabeled as data: the ThoughtSpot/Qlik "certified metric" affordance.
 *  Shared by /diccionario, the /mercados screener and the /explorar picker. */
export type TrustGrade = "A" | "B" | "C" | "D";

export interface MetricTrust { grade: TrustGrade; fill: string }

export function metricTrust(
  m: Pick<MetricRecord, "coverage" | "vintage_latest" | "vintage_median">,
  refYear: number,
): MetricTrust {
  const cov = m.coverage ?? 0;
  // Grade on the MEDIAN country's vintage where the registry carries it. The
  // maximum let one country at the frontier certify a metric that was six years
  // old everywhere else — the same panel-max blind spot as the registry-wide panel maximum.
  const year = m.vintage_median ?? m.vintage_latest;
  const age = year ? refYear - year : 99;
  let grade: TrustGrade;
  if (cov >= 20 && age <= STALE_AFTER_YEARS) grade = "A";
  else if (cov >= 12 && age <= STALE_AFTER_YEARS + 2) grade = "B";
  else if (cov >= 6 || age <= STALE_AFTER_YEARS + 4) grade = "C";
  else grade = "D";
  const fill =
    grade === "A" || grade === "B" ? "var(--color-accent, #11457e)"
    : grade === "C" ? "var(--color-ink-2, #4d545e)"
    : "var(--color-bad, #b3251f)";
  return { grade, fill };
}

/** i18n key of the localized grade name ("Certificada" / "Sólida" / …). The
 *  canonical strings live in routes-diccionario.json for all three languages;
 *  every trust surface resolves through the same keys. */
export function trustGradeKey(grade: TrustGrade): string {
  return `routes-diccionario.grade_${grade.toLowerCase()}`;
}
