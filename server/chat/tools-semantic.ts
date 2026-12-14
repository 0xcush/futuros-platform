// Semantic-layer tool: NL → governed metric resolution against the governed
// metric registry (public/data/metrics/registry.json), the corpus's single
// source of truth. Deterministic token-overlap match on the es/en/pt labels /
// id / pillar — NO LLM, so the binding is reproducible and auditable. Glass-box: it returns the resolved
// candidate metrics (id, unit, direction, pillar, coverage, vintage) so the model
// SHOWS which governed metric it chose, then feeds that id as `indicator` and the
// pillar as `parameter` to get_parameter_data / compute. Refuse-rather-than-guess:
// an empty match is a valid answer ("Futuros no rastrea esa métrica"), not an error.
//
// This is the semantic-layer binding every leading 2025-26 BI agent
// (ThoughtSpot Spotter Semantics, Snowflake Cortex semantic views, Databricks
// Genie, Looker) relies on for board-defensible accuracy: the LLM picks a
// GOVERNED metric instead of inventing an indicator id. Self-contained: imported
// by tools.ts in one direction (type-only ToolOutcome → no runtime cycle).

import type Anthropic from "@anthropic-ai/sdk";
import type { DataSource } from "./data.js";
import type { ChatLang } from "./types.js";
import type { ToolOutcome } from "./tools.js"; // type-only → erased, no cycle

export interface RegistryMetric {
  id: string;
  label: string;
  /** Localized registry labels (present on ~99% of metrics) — matched too, so
   *  an EN/PT question resolves without a Spanish translation step. */
  label_en?: string;
  label_pt?: string;
  unit?: string;
  good_direction?: string;
  pillars?: string[];
  primary_pillar?: string;
  source?: string;
  coverage?: number;
  vintage_latest?: number;
  is_composite?: boolean;
}
/** Shape of public/data/metrics/registry.json — a wrapper whose `metrics` array
 *  is the governed-metric list (the rest is provenance/meta). */
export interface RegistryFile {
  metrics: RegistryMetric[];
  count?: number;
  generated_at?: string;
}

const SLUG_RE = /^[a-z0-9-]{2,40}$/;

// Grammatical function words only — domain words like "tasa"/"índice" DO
// discriminate (e.g. "tasa de homicidios") so they are intentionally kept.
const STOP = new Set([
  "de", "la", "el", "los", "las", "del", "y", "en", "por", "para", "con", "su",
  "the", "of", "a", "an", "and", "in", "for", "como", "que", "cual", "cuanto",
  "cuál", "cuánto", "es", "está",
]);

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip accents
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOP.has(t));
}

/** Label-dependent score for ONE label variant: token overlap dominates; a
 *  whole-phrase substring is a strong signal. */
function labelScore(label: string | undefined, qTokens: string[], qNorm: string): number {
  if (!label) return 0;
  const labelToks = tokens(label);
  let score = 0;
  for (const q of qTokens) {
    if (labelToks.includes(q)) score += 3;
    // Fuzzy (stem/substring) matches only between ≥4-char tokens, so a short
    // stem can't spuriously match an unrelated long word ("sen" ⊄ "nonsense").
    else if (q.length >= 4 && labelToks.some((t) => t.length >= 4 && (t.includes(q) || q.includes(t)))) score += 1.5;
  }
  const labelNorm = label.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (qNorm.length >= 4 && labelNorm.includes(qNorm)) score += 2.5;
  return score;
}

/** Score one registry metric against the query tokens. The label score is the
 *  MAX across the registry's es/en/pt labels — "taxa de desemprego" and
 *  "unemployment rate" must resolve to the same governed metric as "tasa de
 *  desempleo", never trigger a false "no rastreamos esa métrica". Id-stem and
 *  pillar matches add a little, once. Deterministic and unit-tested. */
function scoreMetric(m: RegistryMetric, qTokens: string[], qNorm: string): number {
  const idToks = String(m.id ?? "").toLowerCase().split(/[_-]+/).filter(Boolean);
  const pillarToks = (m.pillars ?? []).flatMap((p) => String(p).split("-"));
  let score = Math.max(
    labelScore(m.label, qTokens, qNorm),
    labelScore(m.label_en, qTokens, qNorm),
    labelScore(m.label_pt, qTokens, qNorm),
  );
  for (const q of qTokens) {
    if (q.length >= 4 && idToks.some((t) => t.length >= 4 && (t.startsWith(q) || q.startsWith(t)))) score += 0.6;
    if (pillarToks.includes(q)) score += 0.5;
  }
  return score;
}

export interface ResolveMatch {
  id: string;
  label: string;
  unit?: string;
  good_direction?: string;
  pillar?: string;
  pillars?: string[];
  source?: string;
  coverage?: number;
  vintage_latest?: number;
  score: number;
}

/** Resolve a natural-language metric name to governed registry metric(s). Pure
 *  over the loaded registry — returns ranked candidates (never throws). */
export function rankMetrics(metrics: RegistryMetric[], query: string, pillar: string | null, limit: number): ResolveMatch[] {
  const qTokens = tokens(query);
  const qNorm = query.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  if (!qTokens.length) return [];
  const out: ResolveMatch[] = [];
  for (const m of metrics) {
    if (!m || !m.id) continue;
    if (pillar && m.primary_pillar !== pillar && !(m.pillars ?? []).includes(pillar)) continue;
    const score = scoreMetric(m, qTokens, qNorm);
    if (score <= 0) continue;
    out.push({
      id: m.id,
      label: m.label,
      unit: m.unit,
      good_direction: m.good_direction,
      pillar: m.primary_pillar ?? (m.pillars ?? [])[0],
      pillars: m.pillars,
      source: m.source,
      coverage: m.coverage,
      vintage_latest: m.vintage_latest,
      score: Math.round(score * 100) / 100,
    });
  }
  out.sort((a, b) => b.score - a.score || (b.coverage ?? 0) - (a.coverage ?? 0));
  return out.slice(0, limit);
}

/* ── tool schema ──────────────────────────────────────────────────────── */

export const SEMANTIC_TOOLS: Anthropic.Tool[] = [
  {
    name: "resolve_metric",
    description:
      "Map a metric the user names in WORDS (e.g. 'deforestación', 'broadband coverage', 'taxa de desemprego', 'gasto en educación') to the corpus's GOVERNED metric id from the governed metric registry — the single source of truth. Returns ranked candidates, each with its canonical id, unit, good_direction, the pillar it lives in, coverage (countries) and latest vintage. Call this FIRST whenever you need an indicator id you don't already have, instead of guessing one: then pass the chosen `id` as `indicator` and its `pillar` as `parameter` to get_parameter_data / compare_countries / compute. Matches the registry's Spanish, English and Portuguese labels — pass the metric in the user's own words. If nothing matches, the corpus doesn't track that metric — say so.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "The metric/concept in natural language (es/en/pt — the user's own words work)." },
        pillar: { type: "string", description: "Optional pillar slug to restrict the search, e.g. salud, seguridad." },
        limit: { type: "integer", minimum: 1, maximum: 12, description: "Max candidates (default 6)." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
];

const SEMANTIC_NAMES = new Set(SEMANTIC_TOOLS.map((t) => t.name));
export function isSemanticTool(name: string): boolean {
  return SEMANTIC_NAMES.has(name);
}

export async function executeSemanticTool(
  name: string,
  input: unknown,
  data: DataSource,
  _lang: ChatLang,
): Promise<ToolOutcome> {
  if (name !== "resolve_metric") return { result: { error: `unknown semantic tool: ${name}` }, citations: [], isError: true };
  const args = (input ?? {}) as Record<string, unknown>;
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query) return { result: { error: "resolve_metric needs a query (the metric in words)" }, citations: [], isError: true };
  const pillar = typeof args.pillar === "string" && SLUG_RE.test(args.pillar) ? args.pillar : null;
  const limit = Math.min(Math.max(Number(args.limit) || 6, 1), 12);

  const file = await data.readJson<RegistryFile>("metrics/registry.json");
  if (!file || !Array.isArray(file.metrics))
    return { result: { error: "metrics registry unavailable" }, citations: [], isError: true };

  const matches = rankMetrics(file.metrics, query, pillar, limit);
  if (!matches.length) {
    return {
      result: {
        query,
        matches: [],
        note: "No governed metric in the Futuros registry matches that concept — the corpus likely does not track it. Tell the user plainly rather than guessing an indicator id.",
      },
      citations: [],
    };
  }
  return {
    result: {
      query,
      matches: matches.map(({ score: _s, ...rest }) => rest),
      note: "Pick the metric that matches the user's intent, then call get_parameter_data / compute with parameter=<pillar> and indicator=<id>. Figures still come from those tools with their citation_ids.",
    },
    citations: [],
  };
}

export function describeSemanticToolCall(_name: string, input: unknown): string {
  const a = (input ?? {}) as Record<string, unknown>;
  return `resolve_metric ${a.query ?? ""}`.trim();
}
