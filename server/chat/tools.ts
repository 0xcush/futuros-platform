// Tool surface over the static corpus. Design rules:
//  - Executors return compact slices (token budget), never whole payload files.
//  - Every figure a tool returns travels with its citation_id; the executor
//    also resolves those ids to full citation records so the handler can
//    stream them to the client for chip rendering.
//  - Unknown country/parameter → structured error result (is_error), so the
//    model corrects itself instead of hallucinating.

import type Anthropic from "@anthropic-ai/sdk";
import type { DataSource } from "./data.js";
import type { ChatCitation, ChatLang } from "./types.js";
import { runCompute } from "./compute.js";
import { normalizeToolArgs } from "./tools-validate.js";
import { sanitizeUntrusted } from "./quarantine.js";
import {
  GENERIC_TOOLS,
  describeGenericToolCall,
  executeGenericTool,
  isGenericTool,
} from "./tools-generic.js";
import {
  EXTERNAL_TOOLS,
  describeExternalToolCall,
  executeExternalTool,
  isExternalTool,
} from "./tools-external.js";
import {
  PERPLEXITY_TOOLS,
  describePerplexityToolCall,
  executePerplexityTool,
  isPerplexityTool,
} from "./tools-perplexity.js";
import {
  SEMANTIC_TOOLS,
  describeSemanticToolCall,
  executeSemanticTool,
  isSemanticTool,
} from "./tools-semantic.js";
import {
  ACTION_TOOLS,
  describeActionToolCall,
  executeActionTool,
  isActionTool,
  matchInstrumentsByTicket,
  pilotBodyHay,
  pilotNameHay,
  pickName,
  pickPitch,
  type TicketFitResult,
} from "./tools-action.js";
import { resolveGlobal, resolvePilotCitations } from "./pilot-citations.js";

/* ── Corpus shapes (the slices we read; not exhaustive) ───────────────── */

interface Indicator {
  id: string;
  label: string;
  unit: string;
  value: number | null;
  delta_pct: number | null;
  series?: unknown[];
  citation_id?: string;
  benchmark?: unknown;
  vintage_year?: number;
  source?: string;
}

interface ParameterPayload {
  parameter: string;
  parameter_label: string;
  geography_label: string;
  confidence?: string;
  overview_md_es?: string;
  overview_md_en?: string;
  overview_md_pt?: string;
  overview_md?: string;
  indicators?: Indicator[];
  governance?: {
    ministry?: string;
    regulator?: string;
    oversight?: string;
    capture_risk?: string;
    notes_md?: string;
  };
  correlations?: Array<{ parameter: string; r: number; n: number; citation_id?: string }>;
  citations?: ChatCitation[];
  evidence_badge?: { grade?: string; recency_months?: number };
  coverage?: string;
}

interface ParameterEnvelope {
  status: string;
  payload?: ParameterPayload;
  quarantine?: boolean;
}

interface NewsItem {
  id: string;
  title: string;
  source: string;
  date: string;
  snippet: string;
  url: string;
}

interface PulseBrief {
  parameter: string;
  label_es?: string;
  iso_date?: string;
  regional_value?: number;
  regional_unit?: string;
  regional_delta_pct?: number;
  good_direction?: string;
  leader?: { iso: string; name_es: string; value: number; citation_id?: string };
  laggard?: { iso: string; name_es: string; value: number; citation_id?: string };
  movers?: unknown[];
  positions?: Array<{ iso?: string; geography_id?: string; value?: number; citation_id?: string }>;
  summary_es?: string;
  summary_en?: string;
  summary_pt?: string;
}

interface ContradictionClaim {
  text: string;
  source: string;
  date?: string;
  cite_id?: string;
}

interface ContradictionEntry {
  id: string;
  parameter: string;
  geography_iso?: string;
  claim_a: ContradictionClaim;
  claim_b: ContradictionClaim;
  resolution?: string;
}

interface PilotIndexEntry {
  slug: string;
  name_es: string;
  name_en?: string;
  name_pt?: string;
  pitch_es?: string;
  pitch_en?: string;
  pitch_pt?: string;
  parameter_primary: string;
  parameter_tags?: string[];
  country_primary_iso3: string;
  country_alternates_iso3?: string[];
  maturity?: string;
  capital_tier?: string;
  readiness?: string;
  capex_base_usd?: number;
  impact_unit?: string;
  impact_base?: number;
  time_to_first_impact_months?: number;
  real_or_designed?: string;
  owner?: string;
}

interface DataHealthCell {
  parameter: string;
  country: string;
  trust_score: number;
  provenance_pct: number;
  indicators: number;
  median_vintage_age_years: number;
  freshness: "fresh" | "aging" | "stale";
  confidence: string;
  stale_indicators: string[];
  anomalies: Array<{ indicator: string; label: string; year: number; value: number; delta_pct: number; z: number; dir: string; cite?: string }>;
  /** Share (0-100) of the indicators this parameter's peer countries report
   *  that this cell actually carries; missing_indicators names the rest. */
  coverage_pct?: number;
  missing_indicators?: string[];
}
interface DataHealth {
  generated_at: string;
  current_year: number;
  summary: Record<
    string,
    number | Array<{ source: string; newest_year: number; indicators: number }> | Array<{ indicator: string; label: string; missing_countries: number; countries: string[] }>
  >;
  cells: Record<string, DataHealthCell>;
  sources: Record<string, unknown>;
}

/* ── Tool schemas ─────────────────────────────────────────────────────── */

const ISO3 = {
  type: "string" as const,
  description: "ISO3 country code from the catalog, e.g. PRY, ARG, BRA.",
};
const PARAM_SLUG = {
  type: "string" as const,
  description: "Parameter slug from the catalog, e.g. educacion, salud, cohesion-social-inclusion.",
};
// ACT-22: the user's actual subject, in words, so the executor can rank a cell's
// indicators by relevance instead of returning all ~22 unordered.
const FOCUS = {
  type: "string" as const,
  description:
    "What the question is really about, in a few words (e.g. 'red eléctrica, generación, capacidad instalada'). Ranks this cell's indicators by relevance; the rest are still listed by id and label under indicators_set_aside.",
};

export const CHAT_TOOLS: Anthropic.Tool[] = [
  {
    name: "get_parameter_data",
    description:
      "Full Futuros picture for one parameter in one country: cited narrative, indicators (value, trend, year, citation_id), governance (ministry, regulator, capture risk), correlations and evidence grade. Call this for any 'how is country X doing on Y' question. A cell holds up to ~22 indicators, so pass `focus` with the words describing what the question is actually about: the tool then ranks the cell against them and lists the rest under indicators_set_aside instead of returning an unordered dump.",
    input_schema: {
      type: "object",
      properties: { parameter: PARAM_SLUG, country: ISO3, focus: FOCUS },
      required: ["parameter", "country"],
      additionalProperties: false,
    },
  },
  {
    name: "compare_countries",
    description:
      "Indicators for one parameter across 2–8 countries in a single call, each figure with its citation_id and vintage year. Always prefer this over multiple get_parameter_data calls when comparing countries. Pass `focus` to rank each country's indicators against what the question is about.",
    input_schema: {
      type: "object",
      properties: {
        parameter: PARAM_SLUG,
        countries: { type: "array", items: ISO3, minItems: 2, maxItems: 8 },
        focus: FOCUS,
      },
      required: ["parameter", "countries"],
      additionalProperties: false,
    },
  },
  {
    name: "get_news",
    description:
      "Curated recent news for a parameter+country: title, source, date, snippet, url. Each item carries a citation_id to attach when quoting it. Use for 'what's happening lately' questions.",
    input_schema: {
      type: "object",
      properties: {
        parameter: PARAM_SLUG,
        country: ISO3,
        limit: { type: "integer", minimum: 1, maximum: 10 },
      },
      required: ["parameter", "country"],
      additionalProperties: false,
    },
  },
  {
    name: "get_regional_pulse",
    description:
      "Regional LATAM aggregate for one parameter: regional value and trend, leading and lagging country, biggest movers, per-country positions, plus documented source contradictions for the topic. Use for 'who leads the region' / 'regional picture' questions.",
    input_schema: {
      type: "object",
      properties: { parameter: PARAM_SLUG },
      required: ["parameter"],
      additionalProperties: false,
    },
  },
  {
    name: "find_pilots",
    description:
      "Search the Futuros pilot portfolio (bankable AI/frontier-tech pilot designs). Filter by country and/or parameter, and pass `query` with the user's problem IN THEIR OWN WORDS: results are ranked by how well each pilot matches that problem, not just filtered, so a natural-language need returns the closest designs instead of nothing. When the user states a MONEY or TIME constraint (a ticket ceiling, a close window), pass it as `capex_max_usd` / `capex_min_usd` / `readiness` / `max_time_to_first_impact_months` — these are hard, deterministic filters over the portfolio, and using them is the only way to answer 'which pilots are under US$5M and close within 12 months' correctly. Returns slug, pitch, country, maturity, capex, impact basis and a match score.",
    input_schema: {
      type: "object",
      properties: {
        country: ISO3,
        parameter: PARAM_SLUG,
        query: {
          type: "string",
          description:
            "The problem to solve, in the user's own words (e.g. 'centros de datos, chips y energía firme'). Ranks name/pitch/tags by relevance.",
        },
        capex_max_usd: {
          type: "integer",
          description:
            "HARD filter: keep only pilots whose design capex is at or below this many USD. Use it whenever the user states a ticket ceiling ('under US$5M', 'menos de 10 millones') instead of filtering by eye.",
        },
        capex_min_usd: { type: "integer", description: "HARD filter: design capex at or above this many USD." },
        readiness: {
          type: "string",
          enum: ["12mo", "24mo", "36mo"],
          description: "HARD filter on the build/close window. Use for 'reaching financial close in 12 months'.",
        },
        max_time_to_first_impact_months: {
          type: "integer",
          description: "HARD filter: months to first measurable impact at or below this.",
        },
        limit: { type: "integer", minimum: 1, maximum: 12 },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: "get_pilot",
    description:
      "Full design sheet for one pilot by slug: economics, bankability evidence, risks, financing structure, decision makers. Figures are design estimates — say so when quoting them.",
    input_schema: {
      type: "object",
      properties: { slug: { type: "string", description: "Pilot slug from find_pilots." } },
      required: ["slug"],
      additionalProperties: false,
    },
  },
  {
    name: "get_data_health",
    description:
      "How FRESH, RELIABLE and COMPLETE the underlying data is — a self-monitoring capability no general assistant has. With parameter+country: that cell's 0-100 trust score, provenance %, data vintage/freshness (fresh/aging/stale), detected ANOMALIES (year-over-year spikes/drops worth flagging — real shocks like the 2010 Haiti earthquake, or data discontinuities) each with its citation_id, plus coverage_pct + the indicators this cell is missing relative to its peers. With no args: the regional summary (provenance %, average trust, fresh/aging/stale counts, total anomalies, average coverage, the overdue-source refresh worklist — sources whose freshest figure is itself >3y old — and coverage_gaps, the indicators the most countries are missing = the 'what to source next' worklist). Use when asked how current/trustworthy/reliable/complete the data is, whether a figure is up to date, which sources are due for a refresh, where the data gaps are, or to surface unusual movements.",
    input_schema: {
      type: "object",
      properties: { parameter: PARAM_SLUG, country: ISO3 },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: "compute",
    description:
      "Run a REPRODUCIBLE calculation over the corpus and get a result cited to its exact input cells — use this for any DERIVED figure (change over time, growth rate, ranking, gap-to-frontier, correlation, forward projection) instead of calculating in your head. Ops: 'change' and 'cagr' (one indicator+country across from_year→to_year), 'rank' (countries[] on one indicator at a year), 'gap_to_frontier' (a country vs the best in countries[]), 'correlation' (indicator vs indicator_b across countries[] at a year), 'forecast' (project one indicator+country forward to a future to_year via method=linear|cagr — returns a projected_value with a 95% band; ALWAYS present it as a projection, not observed data), 'explain_change' (rank the same-country indicators whose series most co-move with one indicator over from_year→to_year — candidate drivers by Pearson |r|; ASSOCIATION, not causation). Discover the indicator id(s) via resolve_metric or get_parameter_data (each indicator row carries its id) first. The result lists every input with its value + citation_id; cite those input ids for the derived figure.",
    input_schema: {
      type: "object",
      properties: {
        op: { type: "string", enum: ["change", "cagr", "rank", "gap_to_frontier", "correlation", "forecast", "explain_change"] },
        parameter: { type: "string", description: "pillar slug, e.g. seguridad" },
        indicator: { type: "string", description: "indicator id within that pillar, e.g. unsdg_homicide" },
        country: { type: "string", description: "ISO3 — for change/cagr/gap_to_frontier" },
        countries: { type: "array", items: { type: "string" }, description: "ISO3 list — for rank/gap_to_frontier/correlation" },
        from_year: { type: "integer", description: "start year — change/cagr" },
        to_year: { type: "integer", description: "end year — change/cagr" },
        year: { type: "integer", description: "year for rank/correlation/gap_to_frontier (omit = latest)" },
        order: { type: "string", enum: ["desc", "asc"], description: "rank order (default desc)" },
        frontier: { type: "string", enum: ["max", "min"], description: "gap_to_frontier: max = higher is better (default), min = lower is better" },
        method: { type: "string", enum: ["linear", "cagr"], description: "forecast method: linear OLS trend (default) or cagr compound-growth extrapolation" },
        parameter_b: { type: "string", description: "second indicator's pillar — correlation (default = parameter)" },
        indicator_b: { type: "string", description: "second indicator id — correlation" },
        candidate_pillars: { type: "array", items: { type: "string" }, description: "explain_change: pillar slugs to draw candidate drivers from (default = the subject's own pillar; max 4)" },
      },
      required: ["op", "parameter", "indicator"],
      additionalProperties: false,
    },
  },
  {
    name: "get_discoveries",
    description:
      "Proactively surface SURPRISES the user did not ask about — the corpus's biggest data anomalies (year-over-year spikes/drops, real shocks or data breaks, each with a z-score) and documented source contradictions — ranked by magnitude. Optionally filter by parameter and/or country. Use for open-ended 'what's interesting / what stands out / what should I watch' questions, or to volunteer one notable discovery when it materially enriches an answer. Every item carries its citation_id.",
    input_schema: {
      type: "object",
      properties: { parameter: PARAM_SLUG, country: ISO3, limit: { type: "integer", minimum: 1, maximum: 20 } },
      required: [],
      additionalProperties: false,
    },
  },
  // NL → governed metric resolution over the registry (server/chat/tools-semantic.ts).
  ...SEMANTIC_TOOLS,
  // Cross-asset action chain: pillar+country → pilot → financing → decision-makers
  // (server/chat/tools-action.ts) — Futuros' un-copyable reasoning.
  ...ACTION_TOOLS,
  // Generic, catalog-driven access to every other dataset (server/chat/datasets.ts).
  ...GENERIC_TOOLS,
  // Last-resort external fallback (server/chat/tools-external.ts).
  ...EXTERNAL_TOOLS,
  // Live synthesized web research with citations (server/chat/tools-perplexity.ts).
  ...PERPLEXITY_TOOLS,
];

/* ── Execution ────────────────────────────────────────────────────────── */

export interface ToolOutcome {
  result: unknown;
  citations: ChatCitation[];
  isError?: boolean;
}

const SLUG_RE = /^[a-z0-9-]{2,40}$/;
const ISO_RE = /^[A-Z]{3}$/;

function err(message: string): ToolOutcome {
  return { result: { error: message }, citations: [], isError: true };
}

function trimIndicator(ind: Indicator, withSeries: boolean) {
  return {
    // The id is what compute/resolve workflows key on — the tool descriptions
    // and prompt tell the model to discover indicator ids here, so omitting it
    // would force guessed ids and "no indicator X" retries.
    id: ind.id,
    label: ind.label,
    unit: ind.unit,
    value: ind.value,
    delta_pct: ind.delta_pct,
    vintage_year: ind.vintage_year,
    citation_id: ind.citation_id,
    ...(ind.benchmark != null ? { benchmark: ind.benchmark } : {}),
    ...(withSeries && Array.isArray(ind.series) && ind.series.length
      ? { series_tail: ind.series.slice(-6) }
      : {}),
  };
}

/* ── relevance ranking (ACT-22) ────────────────────────────────────────
 * A pillar cell carries up to ~22 indicators and used to come back whole and
 * unordered, so the model picked whatever looked biggest: "desarrolladores
 * activos de GitHub" (2.86M) led answers about sovereign compute in Mexico,
 * where the binding constraint was the electrical grid. Nothing anywhere ranked
 * corpus evidence against the question.
 *
 * `focus` is the fix: the model passes the words describing what the question is
 * really about and the executor ranks the cell deterministically (accent-folded
 * token overlap over label + id + unit, plus a stem-prefix match so
 * "generacion" meets "generar"). Ranking is ADVISORY, never destructive: the top
 * slice keeps full detail, everything else is still listed by id and label under
 * `indicators_set_aside`, so no indicator silently disappears and every id stays
 * discoverable for `compute`.
 */
const foldText = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Content tokens of a focus phrase: accent-folded, ≥4 chars (so articles and
 *  other noise cannot match everything), deduped, capped. */
export function focusTokens(focus: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of foldText(focus).split(/[^a-z0-9]+/)) {
    if (t.length < 4 || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= 12) break;
  }
  return out;
}

/** Score one indicator against the focus tokens. A token matching the LABEL
 *  scores above one matching only the id/unit/source: the label is what the
 *  question is phrased against. */
function scoreIndicatorRelevance(ind: Indicator, toks: string[]): number {
  if (!toks.length) return 0;
  const label = foldText(ind.label ?? "");
  const other = foldText(`${ind.id ?? ""} ${ind.unit ?? ""} ${ind.source ?? ""}`);
  const words = label.split(/[^a-z0-9]+/).filter(Boolean);
  const wordSet = new Set(words);
  let s = 0;
  for (const t of toks) {
    if (wordSet.has(t)) s += 3;
    else if (label.includes(t)) s += 2;
    else if (other.includes(t)) s += 1;
    else if (t.length >= 6 && words.some((w) => w.startsWith(t.slice(0, 5)))) s += 1;
  }
  return s;
}

/** How many full-detail indicators a focused call keeps. Wide enough that the
 *  3-6 the answer contract asks for always sit inside it, narrow enough that the
 *  cell stops reading as a dump. */
const FOCUS_KEEP = 8;

/** Partition a cell's indicators by relevance to `focus`. Returns the input
 *  order untouched when no focus was given, the cell is already small, or
 *  nothing matched — a focus phrase that hits nothing must never reorder the
 *  cell into noise. */
export function rankIndicators(
  indicators: Indicator[],
  focus: string | null,
): { ranked: Indicator[]; setAside: Indicator[]; matched: boolean } {
  const toks = focus ? focusTokens(focus) : [];
  if (!toks.length || indicators.length <= FOCUS_KEEP)
    return { ranked: indicators, setAside: [], matched: false };
  const scored = indicators.map((ind, i) => ({ ind, i, s: scoreIndicatorRelevance(ind, toks) }));
  if (!scored.some((x) => x.s > 0)) return { ranked: indicators, setAside: [], matched: false };
  scored.sort((a, b) => b.s - a.s || a.i - b.i); // stable within a score band
  return {
    ranked: scored.slice(0, FOCUS_KEEP).map((x) => x.ind),
    setAside: scored.slice(FOCUS_KEEP).map((x) => x.ind),
    matched: true,
  };
}

/** The honest tail of a focused call: what was set aside, never dropped. */
function setAsideBlock(setAside: Indicator[]) {
  if (!setAside.length) return {};
  return {
    indicators_set_aside: setAside.map((i) => ({ id: i.id, label: i.label })),
    relevance_note:
      "Ranked against `focus`; the indicators above are the ones that bear on it. " +
      "`indicators_set_aside` lists the rest of the cell by id and label so nothing is hidden: " +
      "re-call without `focus` (or use compute with the id) if one of them is what the question needs.",
  };
}

function pickOverview(p: ParameterPayload, lang: ChatLang): string | undefined {
  if (lang === "en") return p.overview_md_en ?? p.overview_md;
  if (lang === "pt") return p.overview_md_pt ?? p.overview_md;
  return p.overview_md_es ?? p.overview_md;
}

async function loadPayload(
  data: DataSource,
  slug: string,
  iso: string,
): Promise<ParameterPayload | null> {
  const env = await data.readJson<ParameterEnvelope>(`parameter-cache/${slug}__${iso}.json`);
  if (!env || env.status !== "ready" || !env.payload) return null;
  return env.payload;
}

/** Compact freshness/coverage stamp for a parameter×country cell, from the baked
 *  data-health layer. Injected into figure-bearing tool results so the model can
 *  proactively flag aging/stale or thin-coverage data WITHOUT a separate
 *  get_data_health call — the AlphaSense/Consensus "as-of-date + coverage" trust
 *  affordance, made automatic. Returns undefined when no health cell exists
 *  (data.readJson is LRU-cached, so repeated lookups are cheap). */
async function healthFor(
  data: DataSource,
  slug: string,
  iso: string,
): Promise<{ freshness: string; vintage_age_years: number; coverage_pct?: number } | undefined> {
  const health = await data.readJson<DataHealth>("data-health.json");
  const cell = health?.cells?.[`${slug}__${iso}`];
  if (!cell) return undefined;
  return {
    freshness: cell.freshness,
    vintage_age_years: cell.median_vintage_age_years,
    ...(typeof cell.coverage_pct === "number" ? { coverage_pct: cell.coverage_pct } : {}),
  };
}

/** Bankability gates, WORST FIRST and all of them.
 *
 *  The old projection kept `slice(0, 6)` — the first six rows by array position.
 *  Across the portfolio those first six positions hold 4 of the 33 red gates; the
 *  nine dropped positions hold the other 29 (position 9, the treaty-grade
 *  bilateral commitment, alone holds 16). Truncating a due-diligence checklist by
 *  array order hides exactly the rows a credit committee opens first. */
function bankabilityRows(raw: unknown, lang: ChatLang): Array<Record<string, unknown>> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const RANK: Record<string, number> = { red: 0, yellow: 1, green: 2 };
  const loc = (r: Record<string, unknown>, base: string): unknown =>
    (lang === "en" ? r[`${base}_en`] : lang === "pt" ? r[`${base}_pt`] : undefined) ?? r[base];
  return (raw as unknown[])
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (RANK[String(a.r.status)] ?? 3) - (RANK[String(b.r.status)] ?? 3) || a.i - b.i)
    .map(({ r }) => ({
      id: r.id,
      status: r.status,
      question: loc(r, "question"),
      evidence: loc(r, "evidence"),
    }));
}

/** Which catalog instruments can write a cheque this size. Thin async wrapper so
 *  `get_pilot` gets the same ticket-fit computation `recommend_action` does — one
 *  definition, two entry points. */
async function ticketFitFor(
  data: DataSource,
  capexUsd: number,
  pillar: string,
  iso3: string,
  lang: ChatLang,
): Promise<TicketFitResult | undefined> {
  const index = await data.readJson<Parameters<typeof matchInstrumentsByTicket>[0]>("financing-instruments/_index.json");
  if (!index?.length) return undefined;
  return matchInstrumentsByTicket(index, capexUsd, pillar, iso3, lang);
}

export async function executeTool(
  name: string,
  input: unknown,
  data: DataSource,
  lang: ChatLang,
): Promise<ToolOutcome> {
  // Reconcile country / parameter args against the real catalog before dispatch:
  // a Spanish name ("Brasil"), lowercase code ("mex"), or accented pillar
  // ("educación") is rewritten to its canonical ISO3 / slug so it hits the
  // corpus instead of missing. Purely corrective — unresolvable values pass
  // through untouched — and a no-op for free-text/dataset-addressed tools.
  input = await normalizeToolArgs(name, input, data);
  // Catalog-driven tools (get_dataset / search_corpus) cover every dataset
  // without a bespoke case here.
  if (isGenericTool(name)) return executeGenericTool(name, input, data, lang);
  // Semantic-layer resolution (resolve_metric) — NL → governed metric id.
  if (isSemanticTool(name)) return executeSemanticTool(name, input, data, lang);
  // Cross-asset action chain (recommend_action) — pilot → financing → who decides.
  if (isActionTool(name)) return executeActionTool(name, input, data, lang);
  // External fallback (web_search / fetch_url) — corpus-independent.
  if (isExternalTool(name)) return executeExternalTool(name, input, lang);
  // Live synthesized web research (perplexity_search) — corpus-independent.
  if (isPerplexityTool(name)) return executePerplexityTool(name, input, lang);

  const args = (input ?? {}) as Record<string, unknown>;

  switch (name) {
    case "compute": {
      const outcome = await runCompute(data, args);
      return { result: outcome.result, citations: outcome.citations, ...((outcome.result as { error?: string })?.error ? { isError: true } : {}) };
    }

    case "get_parameter_data": {
      const slug = String(args.parameter ?? "");
      const iso = String(args.country ?? "").toUpperCase();
      if (!SLUG_RE.test(slug)) return err(`invalid parameter slug: ${slug}`);
      if (!ISO_RE.test(iso)) return err(`invalid ISO3 country code: ${iso}`);
      const p = await loadPayload(data, slug, iso);
      if (!p) return err(`no data for parameter=${slug} country=${iso}; check the catalog in your instructions`);
      const focus = typeof args.focus === "string" && args.focus.trim() ? args.focus.trim() : null;
      const { ranked, setAside } = rankIndicators(p.indicators ?? [], focus);
      const result = {
        parameter: p.parameter_label,
        country: p.geography_label,
        confidence: p.confidence,
        evidence_grade: p.evidence_badge?.grade,
        overview_md: pickOverview(p, lang),
        indicators: ranked.map((i) => trimIndicator(i, true)),
        ...setAsideBlock(setAside),
        governance: p.governance
          ? {
              ministry: p.governance.ministry,
              regulator: p.governance.regulator,
              oversight: p.governance.oversight,
              capture_risk: p.governance.capture_risk,
            }
          : undefined,
        top_correlations: (p.correlations ?? [])
          .slice()
          .sort((a, b) => Math.abs(b.r) - Math.abs(a.r))
          .slice(0, 3),
        data_health: await healthFor(data, slug, iso),
      };
      // The payload-local citations array is incomplete for ~44% of the ids the
      // result itself embeds (indicators, correlations, overview_md [[cite:]]
      // tokens) — most of which DO exist in the global registry. Resolve the
      // gap globally so their chips render as real citations instead of
      // synthetic fallbacks.
      const local = p.citations ?? [];
      const localIds = new Set(local.map((c) => c.id));
      const embedded = new Set<string>();
      // Only the indicators this result actually SHOWS: resolving chips for the
      // set-aside tail would stream citations for figures the answer cannot use.
      for (const i of ranked) if (i.citation_id) embedded.add(i.citation_id);
      for (const c of p.correlations ?? []) if (c.citation_id) embedded.add(c.citation_id);
      for (const m of (result.overview_md ?? "").matchAll(/\[\[cite:([a-zA-Z0-9_\-:.]+)\]\]/g)) embedded.add(m[1]);
      const gap = [...embedded].filter((id) => !localIds.has(id));
      return { result, citations: [...local, ...(await resolveGlobal(data, gap))] };
    }

    case "compare_countries": {
      const slug = String(args.parameter ?? "");
      const isos = (Array.isArray(args.countries) ? args.countries : [])
        .map((c) => String(c).toUpperCase())
        .slice(0, 8);
      if (!SLUG_RE.test(slug)) return err(`invalid parameter slug: ${slug}`);
      if (isos.length < 2 || isos.some((i) => !ISO_RE.test(i)))
        return err("countries must be 2–8 valid ISO3 codes");

      const payloads = await Promise.all(isos.map((iso) => loadPayload(data, slug, iso)));
      const health = await data.readJson<DataHealth>("data-health.json");
      const rows: unknown[] = [];
      const citations: ChatCitation[] = [];
      const missing: string[] = [];
      const unresolved = new Set<string>();
      const cmpFocus = typeof args.focus === "string" && args.focus.trim() ? args.focus.trim() : null;
      payloads.forEach((p, idx) => {
        if (!p) {
          missing.push(isos[idx]);
          return;
        }
        // Same relevance ranking as get_parameter_data, applied per country so
        // the comparison table lines up on the indicators the question is about.
        const { ranked, setAside } = rankIndicators(p.indicators ?? [], cmpFocus);
        const indicators = ranked.map((i) => trimIndicator(i, false));
        const hc = health?.cells?.[`${slug}__${isos[idx]}`];
        rows.push({
          country: p.geography_label,
          iso: isos[idx],
          indicators,
          ...setAsideBlock(setAside),
          ...(hc ? { data_health: { freshness: hc.freshness, vintage_age_years: hc.median_vintage_age_years } } : {}),
        });
        const used = new Set(ranked.map((i) => i.citation_id).filter(Boolean) as string[]);
        for (const c of p.citations ?? []) if (used.has(c.id)) { citations.push(c); used.delete(c.id); }
        // Indicator ids the payload-local array doesn't cover — resolve them
        // against the global registry below instead of silently dropping them.
        used.forEach((id) => unresolved.add(id));
      });
      if (!rows.length) return err(`no data for parameter=${slug} in any requested country`);
      citations.push(...(await resolveGlobal(data, [...unresolved])));
      return { result: { parameter: slug, rows, ...(missing.length ? { missing } : {}) }, citations };
    }

    case "get_news": {
      const slug = String(args.parameter ?? "");
      const iso = String(args.country ?? "").toUpperCase();
      const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 10);
      if (!SLUG_RE.test(slug)) return err(`invalid parameter slug: ${slug}`);
      if (!ISO_RE.test(iso)) return err(`invalid ISO3 country code: ${iso}`);
      const items = await data.readJson<NewsItem[]>(`news/${slug}__${iso}.json`);
      if (!items || !items.length) return err(`no news for parameter=${slug} country=${iso}`);
      const top = items.slice(0, limit);
      // News item ids are article URLs (contain "/"), which the slug-only
      // [[cite:id]] token can't carry. Mint a slug-safe synthetic id and keep
      // the real URL on the citation record so the chip still deep-links.
      const lc = slug.toLowerCase();
      const il = iso.toLowerCase();
      const citations: ChatCitation[] = top.map((n, i) => ({
        id: `news-${lc}-${il}-${i}`,
        source: n.source,
        title: n.title,
        url: n.url,
        year: n.date ? Number(n.date.slice(0, 4)) : undefined,
        date: n.date || undefined,
      }));
      // Titles/snippets are open-web text harvested at bake time — the same
      // trust class as live web_search results, just cached. Served raw they
      // could carry directives or [[cite:…]] tokens that the returned-id
      // scanner would then whitelist as citable, laundering fabricated figures
      // past the grounding check. Sanitize what enters the model's context;
      // the citation records keep the original title for the client chip.
      const result = {
        items: top.map((n, i) => ({
          citation_id: `news-${lc}-${il}-${i}`,
          title: sanitizeUntrusted(n.title, 300),
          source: n.source,
          date: n.date,
          snippet: sanitizeUntrusted(n.snippet, 600),
          url: n.url,
        })),
      };
      return { result, citations };
    }

    case "get_regional_pulse": {
      const slug = String(args.parameter ?? "");
      if (!SLUG_RE.test(slug)) return err(`invalid parameter slug: ${slug}`);
      const brief = await data.readJson<PulseBrief>(`pulse/brief/${slug}.json`);
      if (!brief) return err(`no pulse brief for parameter=${slug}`);
      // A brief file can exist as an EMPTY SHELL — the bake ran but produced no
      // positions (leader/laggard/regional_value null, positions []). Serving
      // that as success would have the model tell stakeholders Futuros has no
      // regional picture for the pillar when the per-country cells DO exist; a
      // failed generation must never masquerade as an absence of data. Error
      // out and route the model to the tools that can still build the ranking.
      if (brief.leader == null && !(brief.positions ?? []).length) {
        return err(
          `pulse brief for parameter=${slug} exists but is empty (regional aggregation was not generated); this is a gap in the baked brief, NOT missing country data. Build the regional picture from per-country cells instead: compare_countries across the relevant countries, or compute op=rank with an indicator id from resolve_metric.`,
        );
      }

      const contradictionsFile = await data.readJson<{ entries?: ContradictionEntry[] }>(
        "pulse/contradictions.json",
      );
      const contradictions = (contradictionsFile?.entries ?? [])
        .filter((e) => e.parameter === slug)
        .map((e) => ({
          country: e.geography_iso,
          claim_a: { text: e.claim_a.text, source: e.claim_a.source, citation_id: e.claim_a.cite_id },
          claim_b: { text: e.claim_b.text, source: e.claim_b.source, citation_id: e.claim_b.cite_id },
          ...(e.resolution ? { resolution: e.resolution } : {}),
        }));

      const summary =
        lang === "en" ? brief.summary_en ?? brief.summary_es
        : lang === "pt" ? brief.summary_pt ?? brief.summary_es
        : brief.summary_es;

      const result = {
        parameter: brief.label_es ?? slug,
        as_of: brief.iso_date,
        regional_value: brief.regional_value,
        regional_unit: brief.regional_unit,
        regional_delta_pct: brief.regional_delta_pct,
        good_direction: brief.good_direction,
        leader: brief.leader,
        laggard: brief.laggard,
        movers: brief.movers,
        positions: brief.positions,
        summary_md: summary,
        contradictions,
      };

      const ids = [
        brief.leader?.citation_id,
        brief.laggard?.citation_id,
        ...(brief.positions ?? []).map((p) => p.citation_id),
        ...contradictions.flatMap((c) => [c.claim_a.citation_id, c.claim_b.citation_id]),
      ].filter((x): x is string => !!x);
      const citations = await resolveGlobal(data, ids);

      // Contradiction claims whose cite_id is not in the global registry still
      // need a resolvable chip — synthesize from the claim's own source field.
      const resolved = new Set(citations.map((c) => c.id));
      for (const e of contradictionsFile?.entries ?? []) {
        if (e.parameter !== slug) continue;
        for (const claim of [e.claim_a, e.claim_b]) {
          if (claim.cite_id && !resolved.has(claim.cite_id)) {
            citations.push({
              id: claim.cite_id,
              source: claim.source,
              title: claim.text,
              url: "",
              year: claim.date ? Number(claim.date.slice(0, 4)) : undefined,
            });
            resolved.add(claim.cite_id);
          }
        }
      }
      return { result, citations };
    }

    case "find_pilots": {
      const country = args.country ? String(args.country).toUpperCase() : null;
      const parameter = args.parameter ? String(args.parameter) : null;
      const query = args.query ? String(args.query).toLowerCase() : null;
      // Money/time constraints are HARD filters, not query tokens. Without them
      // "three pilots under US$5M closing in 12 months" was answered by ranking
      // prose against the phrase, and the portfolio's four sub-5M designs (one of
      // them a REAL, already-piloting Uruguayan pilot at US$3.5M) sit at index
      // positions 20, 45, 51 and 62 — past every default page.
      const num = (v: unknown): number | null => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? n : null;
      };
      const capexMax = num(args.capex_max_usd);
      const capexMin = num(args.capex_min_usd);
      const readinessWant = typeof args.readiness === "string" && /^(?:12|24|36)mo$/.test(args.readiness) ? args.readiness : null;
      const impactMax = num(args.max_time_to_first_impact_months);
      const filtered = capexMax != null || capexMin != null || readinessWant != null || impactMax != null;
      // A filtered call is a census question ("which ones qualify?"), so the
      // default page must not silently cut the answer set in half.
      const limit = Math.min(Math.max(Number(args.limit) || (filtered ? 12 : 8), 1), 12);
      if (country && !ISO_RE.test(country)) return err(`invalid ISO3 country code: ${country}`);
      if (parameter && !SLUG_RE.test(parameter)) return err(`invalid parameter slug: ${parameter}`);

      const index = await data.readJson<PilotIndexEntry[]>("pilots/_index.json");
      if (!index) return err("pilot index unavailable");

      // Country/parameter still FILTER; the query RANKS. The old bare
      // `hay.includes(query)` meant a natural-language need ("centros de datos,
      // chips y energía firme") matched nothing at all and the closing fell back
      // to whatever shared the pillar — how a Mexican technology minister got
      // offered an indigenous-language tutor (ACT-25).
      const scoped = index.filter((p) => {
        if (country && p.country_primary_iso3 !== country && !(p.country_alternates_iso3 ?? []).includes(country))
          return false;
        if (parameter && p.parameter_primary !== parameter && !(p.parameter_tags ?? []).includes(parameter))
          return false;
        // Hard numeric/enum filters. A pilot with no capex on record cannot
        // satisfy a capex bound: excluding it is the honest reading, since
        // claiming it qualifies would be an unbacked assertion either way.
        if (capexMax != null && !(typeof p.capex_base_usd === "number" && p.capex_base_usd <= capexMax)) return false;
        if (capexMin != null && !(typeof p.capex_base_usd === "number" && p.capex_base_usd >= capexMin)) return false;
        if (readinessWant != null && p.readiness !== readinessWant) return false;
        if (
          impactMax != null &&
          !(typeof p.time_to_first_impact_months === "number" && p.time_to_first_impact_months <= impactMax)
        )
          return false;
        return true;
      });

      const qtok = query ? focusTokens(query) : [];
      // The SHARED trilingual haystacks (tools-action.ts): ranking against
      // fewer languages than the pilots carry told PT users the portfolio had
      // no pilot that its own name_pt describes exactly. deaccent there ===
      // foldText here, so the folding is unchanged.
      const nameOf = (p: PilotIndexEntry) => pilotNameHay(p);
      const bodyOf = (p: PilotIndexEntry) => pilotBodyHay(p);
      // IDF over the SCOPED set, not the whole portfolio: a term half the
      // candidates already carry ("datos", "IA") holds almost no signal, while a
      // rare one ("chips", "centros") is the whole question. Without it,
      // "centros de datos, chips y energía firme" ranked a credit-scoring pilot
      // top on the single word "datos".
      const df = new Map<string, number>();
      if (qtok.length) {
        for (const p of scoped) {
          const hay = `${nameOf(p)} ${bodyOf(p)}`;
          for (const t of qtok) if (hay.includes(t)) df.set(t, (df.get(t) ?? 0) + 1);
        }
      }
      const idf = (t: string): number => Math.log(1 + scoped.length / (1 + (df.get(t) ?? 0)));
      const scoreOf = (p: PilotIndexEntry): number => {
        if (!qtok.length) return 0;
        const name = nameOf(p);
        const body = bodyOf(p);
        const nameWords = name.split(/[^a-z0-9]+/).filter(Boolean);
        let s = 0;
        for (const t of qtok) {
          const w = nameWords.includes(t) ? 3 : name.includes(t) ? 2 : body.includes(t) ? 1 : 0;
          if (w) s += w * idf(t);
          else if (t.length >= 6 && nameWords.some((x) => x.startsWith(t.slice(0, 5)))) s += idf(t);
        }
        return Math.round(s * 100) / 100;
      };

      // With a query: rank, and keep only pilots that actually matched something
      // when at least one did. With no query: the filtered set, index order.
      let hits = scoped;
      let ranked = false;
      if (qtok.length) {
        const scored = scoped.map((p, i) => ({ p, i, s: scoreOf(p) }));
        const positive = scored.filter((x) => x.s > 0);
        if (positive.length) {
          positive.sort((a, b) => b.s - a.s || a.i - b.i);
          hits = positive.map((x) => x.p);
          ranked = true;
        }
      }
      const scores = ranked ? new Map(hits.map((p) => [p.slug, scoreOf(p)])) : null;

      // Terms of the user's problem that NO candidate mentions at all. This is
      // the honest half of the ranking: a high score earned entirely on a
      // generic word ("datos") while "chips" and "energía" match nothing means
      // the portfolio has no design for what was actually asked, and the model
      // must say that instead of dressing up the least-wrong clone. Any arm of
      // the scorer counts as a mention — including the ≥6-char name-prefix arm
      // ("desmatamento" vs a name's "desmatação") — or one payload would rank a
      // pilot on a term while telling the model that same term is a gap.
      const unmatched = qtok.filter(
        (t) =>
          (df.get(t) ?? 0) === 0 &&
          !(t.length >= 6 && scoped.some((p) => nameOf(p).split(/[^a-z0-9]+/).some((x) => x.startsWith(t.slice(0, 5))))),
      );

      const result = {
        total_matches: hits.length,
        // Echo the hard filters back: `total_matches` means "in the portfolio"
        // only if the model can see what was constrained to produce it.
        ...(filtered
          ? {
              filters_applied: {
                ...(capexMax != null ? { capex_max_usd: capexMax } : {}),
                ...(capexMin != null ? { capex_min_usd: capexMin } : {}),
                ...(readinessWant != null ? { readiness: readinessWant } : {}),
                ...(impactMax != null ? { max_time_to_first_impact_months: impactMax } : {}),
              },
              filter_note:
                "total_matches is the COMPLETE count of portfolio pilots satisfying these filters, before the page limit. Quote it as the count; do not describe the portfolio as having none when it is above zero, and do not describe it as having more than this.",
            }
          : {}),
        ...(qtok.length
          ? {
              ranked_by_query: ranked,
              ...(unmatched.length ? { unmatched_terms: unmatched } : {}),
              ...(!ranked
                ? {
                    match_note:
                      "No pilot matched the problem text; these are the country/pillar candidates in portfolio order. Say plainly that the portfolio has no pilot aimed at this specific problem rather than presenting one of these as a fit.",
                  }
                : unmatched.length
                  ? {
                      match_note: `No pilot in this scope covers: ${unmatched.join(", ")}. The ranking above matched only the remaining terms, so name that gap explicitly rather than presenting the top result as a full fit.`,
                    }
                  : {}),
            }
          : {}),
        pilots: hits.slice(0, limit).map((p) => ({
          ...(scores ? { match_score: scores.get(p.slug) ?? 0 } : {}),
          slug: p.slug,
          name: pickName(p, lang),
          pitch: pickPitch(p, lang),
          parameter: p.parameter_primary,
          country: p.country_primary_iso3,
          maturity: p.maturity,
          capital_tier: p.capital_tier,
          readiness: p.readiness,
          capex_base_usd: p.capex_base_usd,
          impact: p.impact_base != null ? `${p.impact_base} ${p.impact_unit ?? ""}`.trim() : undefined,
          time_to_first_impact_months: p.time_to_first_impact_months,
          real_or_designed: p.real_or_designed,
        })),
      };
      return { result, citations: [] };
    }

    case "get_pilot": {
      const slug = String(args.slug ?? "");
      if (!SLUG_RE.test(slug)) return err(`invalid pilot slug: ${slug}`);
      const pilot = await data.readJson<Record<string, unknown>>(`pilots/${slug}.json`);
      if (!pilot) return err(`no pilot with slug=${slug}; use find_pilots first`);
      const pick = (keys: string[]) =>
        Object.fromEntries(keys.filter((k) => pilot[k] != null).map((k) => [k, pilot[k]]));
      const econ = (pilot.economics ?? {}) as Record<string, unknown>;
      const capex = typeof econ.capex_base_usd === "number" ? econ.capex_base_usd : null;
      const pillar = typeof pilot.parameter_primary === "string" ? pilot.parameter_primary : "";
      const iso3 = typeof pilot.country_primary_iso3 === "string" ? pilot.country_primary_iso3 : "";
      const { citations, citation_ids } = await resolvePilotCitations(data, pilot);
      const result = {
        ...pick([
          "slug", "name_es", "name_en", "pitch_es", "parameter_primary", "country_primary_iso3",
          "country_alternates_iso3", "owner", "lead_org", "maturity", "capital_tier", "readiness",
          "time_to_first_impact_months", "economics", "risks", "financing", "decision_makers",
          "scope", "dates", "parameter_tags", "source_urls",
          "methodology_notes", "real_or_designed", "field_status",
        ]),
        // Flat mirrors of the three keys the old pick list asked for and never
        // got: on a DETAIL record `capex_base_usd` / `impact_base` /
        // `impact_unit` are null at top level and live under `economics`, so the
        // tool showed no capex at all while find_pilots (which reads the index,
        // where they ARE top-level) showed a number. That disagreement is how
        // one tier answered "one pilot clears US$5M" and another "none does".
        capex_base_usd: capex,
        impact_base: econ.impact_base ?? null,
        impact_unit: econ.impact_unit ?? null,
        // ALL 15 gates, worst first. The old positional `slice(0, 6)` kept 4 of
        // the portfolio's 33 red rows and dropped 29: position 9 alone ("compromiso
        // bilateral grado-tratado") holds 16 reds. Truncating a bankability
        // checklist by array order hides precisely the rows a credit committee
        // reads first.
        bankability: bankabilityRows(pilot.bankability, lang),
        // The ids the citations above actually resolved to. Present so
        // `collectReturnedIds` enters them into the grounding set: without this
        // an honest pilot cite counted as hallucinated and burned the one
        // correction round the turn gets.
        ...(citation_ids.length ? { citation_ids } : {}),
        ...(capex != null && pillar
          ? { financing_fit: await ticketFitFor(data, capex, pillar, iso3, lang) }
          : {}),
        note: "Figures are design estimates with [ASSUMPTION] basis unless field_status says otherwise. `financing` shares are the DESIGNED capital split, not arranged or committed co-financing. Instrument records carry no rate, tenor, grace or rating: never state financing terms.",
      };
      return { result, citations };
    }

    case "get_data_health": {
      const health = await data.readJson<DataHealth>("data-health.json");
      if (!health) return err("data-health layer unavailable");
      const slug = args.parameter ? String(args.parameter) : "";
      const iso = args.country ? String(args.country).toUpperCase() : "";

      if (slug && iso) {
        if (!SLUG_RE.test(slug)) return err(`invalid parameter slug: ${slug}`);
        if (!ISO_RE.test(iso)) return err(`invalid ISO3 country code: ${iso}`);
        const cell = health.cells?.[`${slug}__${iso}`];
        if (!cell) return err(`no data-health for parameter=${slug} country=${iso}`);
        // Anomalies carry the indicator's real citation_id → resolve to chips.
        const citations = await resolveGlobal(
          data,
          (cell.anomalies ?? []).map((a) => a.cite).filter((c): c is string => !!c),
        );
        return { result: { as_of: health.generated_at, ...cell }, citations };
      }

      // Regional summary + the stalest and thinnest-coverage cells.
      const entries = Object.entries(health.cells ?? {});
      const stalest = entries
        .filter(([, c]) => c.freshness === "stale")
        .sort((a, b) => b[1].median_vintage_age_years - a[1].median_vintage_age_years)
        .map(([k, c]) => ({ cell: k, country: c.country, parameter: c.parameter, median_age_years: c.median_vintage_age_years }))
        .slice(0, 8);
      const thinnest = entries
        .filter(([, c]) => typeof c.coverage_pct === "number" && c.coverage_pct < 100)
        .sort((a, b) => (a[1].coverage_pct ?? 100) - (b[1].coverage_pct ?? 100))
        .map(([k, c]) => ({ cell: k, country: c.country, parameter: c.parameter, coverage_pct: c.coverage_pct, missing: c.missing_indicators ?? [] }))
        .slice(0, 8);
      return {
        result: {
          as_of: health.generated_at,
          summary: health.summary,
          stalest,
          thinnest,
          note: "Trust score (0-100) weights provenance, freshness and stated confidence; coverage_pct is share of peer-reported indicators a cell carries. coverage_gaps ranks the indicators most countries lack. Ask about a specific parameter+country for its anomalies, vintage and missing indicators.",
        },
        citations: [],
      };
    }

    case "get_discoveries": {
      const slug = args.parameter ? String(args.parameter) : "";
      const iso = args.country ? String(args.country).toUpperCase() : "";
      const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 20);
      if (slug && !SLUG_RE.test(slug)) return err(`invalid parameter slug: ${slug}`);
      if (iso && !ISO_RE.test(iso)) return err(`invalid ISO3 country code: ${iso}`);

      const health = await data.readJson<DataHealth>("data-health.json");
      const contraFile = await data.readJson<{ entries?: ContradictionEntry[] }>("pulse/contradictions.json");

      interface Discovery { kind: string; parameter: string; country?: string; headline: string; magnitude: number; year?: number; citation_id?: string }
      const discoveries: Discovery[] = [];

      // Anomalies (year-over-year spikes/drops with a z-score) from the data-health layer.
      for (const [key, cell] of Object.entries(health?.cells ?? {})) {
        const [cp, ci] = key.split("__");
        if (slug && cp !== slug) continue;
        if (iso && ci !== iso) continue;
        for (const a of cell.anomalies ?? []) {
          discoveries.push({
            kind: "anomaly", parameter: cp, country: ci,
            headline: `${a.label}: ${a.dir === "drop" ? "caída" : "salto"} ${a.delta_pct}% en ${a.year}`,
            magnitude: Math.abs(a.z ?? 0), year: a.year, citation_id: a.cite,
          });
        }
      }
      // Documented source contradictions (open ones rank higher than resolved).
      for (const e of contraFile?.entries ?? []) {
        if (slug && e.parameter !== slug) continue;
        if (iso && e.geography_iso && e.geography_iso !== iso) continue;
        discoveries.push({
          kind: "contradiction", parameter: e.parameter, country: e.geography_iso,
          headline: `Fuentes en conflicto: «${e.claim_a.text}» vs «${e.claim_b.text}»`,
          magnitude: e.resolution ? 4 : 6, citation_id: e.claim_a.cite_id,
        });
      }
      if (!discoveries.length) return err(slug || iso ? "no discoveries for the given filter" : "no discoveries available");
      discoveries.sort((a, b) => b.magnitude - a.magnitude);
      const top = discoveries.slice(0, limit);
      const citations = await resolveGlobal(data, top.map((d) => d.citation_id ?? "").filter(Boolean));
      return {
        result: {
          total: discoveries.length,
          discoveries: top.map((d) => ({ kind: d.kind, parameter: d.parameter, country: d.country, headline: d.headline, ...(d.year ? { year: d.year } : {}), citation_id: d.citation_id })),
          note: "Proactive surprises (data anomalies + source contradictions) the user did not ask about, ranked by magnitude. Surface 1–3 and cite each; an anomaly may be a real shock or a data break — say which is plausible.",
        },
        citations,
      };
    }

    default:
      return err(`unknown tool: ${name}`);
  }
}

/** One-line human-readable summary for the activity trail in the UI. */
export function describeToolCall(name: string, input: unknown): string {
  if (isGenericTool(name)) return describeGenericToolCall(name, input);
  if (isSemanticTool(name)) return describeSemanticToolCall(name, input);
  if (isActionTool(name)) return describeActionToolCall(name, input);
  if (isExternalTool(name)) return describeExternalToolCall(name, input);
  if (isPerplexityTool(name)) return describePerplexityToolCall(name, input);
  const a = (input ?? {}) as Record<string, unknown>;
  if (name === "compute") {
    // Language-neutral (this helper gets no lang): list the ISO codes like the
    // generic path below rather than a counted Spanish noun.
    const where = a.country ?? (Array.isArray(a.countries) ? a.countries.join(", ") : "");
    return [`compute ${a.op ?? ""}`.trim(), a.indicator, where].filter(Boolean).join(" · ");
  }
  const bits = [a.parameter, a.country, Array.isArray(a.countries) ? a.countries.join(", ") : null, a.slug, a.query]
    .filter(Boolean)
    .join(" · ");
  return bits || name;
}

const FOUND_NOUN: Record<string, Record<ChatLang, string>> = {
  hits: { es: "resultados", en: "results", pt: "resultados" },
  records: { es: "registros", en: "records", pt: "registros" },
  indicators: { es: "indicadores", en: "indicators", pt: "indicadores" },
  rows: { es: "países", en: "countries", pt: "países" },
  pilots: { es: "pilotos", en: "pilots", pt: "pilotos" },
  news: { es: "noticias", en: "news items", pt: "notícias" },
  metrics: { es: "métricas", en: "metrics", pt: "métricas" },
  drivers: { es: "factores", en: "drivers", pt: "fatores" },
  discoveries: { es: "descubrimientos", en: "discoveries", pt: "descobertas" },
};

/** "Show the working": a short summary of WHAT a tool found, for the trace UI
 *  (e.g. "8 resultados", "12 indicadores"). Deterministic — derived from the
 *  result the tool returned, so the trace is a fact about retrieval, not a
 *  model self-report. Returns undefined for errors / count-less tools. */
export function describeToolResult(name: string, result: unknown, lang: ChatLang): string | undefined {
  const r = (result ?? {}) as Record<string, unknown>;
  if (r.error) return undefined;
  const count = (arr: unknown, key: string): string | undefined =>
    Array.isArray(arr) ? `${arr.length} ${FOUND_NOUN[key][lang]}` : undefined;
  switch (name) {
    case "search_corpus": return count(r.hits, "hits");
    case "resolve_metric": return count(r.matches, "metrics");
    case "get_discoveries": return count(r.discoveries, "discoveries");
    case "get_dataset": return count(r.records, "records");
    case "get_parameter_data": return count(r.indicators, "indicators");
    case "compare_countries": return count(r.rows, "rows");
    case "find_pilots": return count(r.pilots, "pilots");
    case "recommend_action": {
      const pilot = r.pilot as { name?: string } | null;
      if (!pilot) return undefined;
      const dm = Array.isArray(r.decision_makers) ? r.decision_makers.length : 0;
      return `${pilot.name ?? "pilot"}${dm ? ` · ${dm} ${lang === "en" ? "decision-makers" : lang === "pt" ? "decisores" : "decisores"}` : ""}`;
    }
    case "get_news": return count(r.items, "news");
    case "compute": {
      if (r.error) return undefined;
      if (r.projection === true && typeof r.projected_value === "number") return `→ ${r.projected_year}: ${r.projected_value}`;
      if (typeof r.cagr_pct_per_year === "number")
        return `${r.cagr_pct_per_year}${lang === "en" ? "%/yr" : lang === "pt" ? "%/ano" : "%/año"}`;
      if (typeof r.pct_change === "number") return `${r.pct_change}%`;
      // A change result whose pct is undefined (negative-base indicator) still
      // carries its absolute delta — show that instead of an empty trace.
      if (typeof r.abs_change === "number") return `Δ ${r.abs_change}`;
      if (typeof r.pearson_r === "number") return `r=${r.pearson_r}`;
      if (typeof r.gap_pct === "number") return `gap ${r.gap_pct}%`;
      if (Array.isArray(r.drivers)) return count(r.drivers, "drivers");
      if (Array.isArray(r.ranked)) return count(r.ranked, "rows");
      return undefined;
    }
    default: return undefined;
  }
}
