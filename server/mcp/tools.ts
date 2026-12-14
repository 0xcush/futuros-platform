// MCP-ONLY corpus tools — exposed on /api/mcp and deliberately NOT in CHAT_TOOLS.
//
// The chat toolset truncates by design: get_parameter_data returns series_tail
// (the last 6 points) and compare_countries no series at all, because a chat
// turn pays for every token twice (model context + answer budget). An external
// MCP client has the opposite need — it is building its own analysis and wants
// the FULL country-year panel, and it may hold a citation_id from an earlier
// session that it must resolve without leaving MCP for the file API. These two
// tools close exactly those gaps.
//
// Same contract as every corpus tool: read-only, deterministic, no LLM, no
// paid API, and every figure returned already exists in the baked corpus with
// its citation — nothing is computed into existence here, only re-shaped.
// Keeping them out of CHAT_TOOLS keeps the chat's token economy and its evals
// untouched, and the handler's fail-closed exposure rule intact: a tool reaches
// MCP only by being named either in the chat-tool ALLOWLIST or in this module.

import type Anthropic from "@anthropic-ai/sdk";
import type { DataSource } from "../chat/data.js";
import type { ChatCitation, ChatLang } from "../chat/types.js";
import type { ToolOutcome } from "../chat/tools.js"; // type-only → erased, no cycle
import { loadCatalog, fixCountry, fixParameter } from "../chat/tools-validate.js";
import { resolveGlobal } from "../chat/pilot-citations.js";

/* ── corpus shapes (the slices we read; not exhaustive) ───────────────── */

interface SeriesPoint {
  year: number;
  value: number;
}
interface Indicator {
  id: string;
  label: string;
  unit?: string;
  value: number | null;
  citation_id?: string;
  vintage_year?: number | null;
  series?: SeriesPoint[];
  source?: string;
  source_url?: string;
}
interface Envelope {
  status?: string;
  payload?: { indicators?: Indicator[]; geography_label?: string; citations?: ChatCitation[] };
}
interface RegistryMetric {
  id: string;
  label_en?: string;
  label_pt?: string;
}

const SLUG_RE = /^[a-z0-9-]{2,40}$/;
const ISO_RE = /^[A-Z]{3}$/;
const ID_RE = /^[a-zA-Z0-9_]{2,60}$/;
const MAX_SERIES_COUNTRIES = 8;
const MAX_CITATION_IDS = 50;

const err = (message: string): ToolOutcome => ({ result: { error: message }, citations: [], isError: true });

/* ── tool definitions ─────────────────────────────────────────────────── */

export const MCP_EXTRA_TOOLS: Anthropic.Tool[] = [
  {
    name: "get_series",
    description:
      "The FULL year-by-year series (country-year panel) for one governed indicator across 1-8 countries, every point cited. This is the panel-data tool: get_parameter_data returns only the last 6 points (series_tail), this returns every year the corpus holds (typically ~2000 onward). Discover the indicator id via resolve_metric or get_parameter_data first. Each country block carries the source name, deep-link URL and citation_id its figures resolve to; countries whose cell lacks the indicator are listed under `missing`, never silently dropped or filled in. Use from_year/to_year to window the panel.",
    input_schema: {
      type: "object",
      properties: {
        parameter: { type: "string", description: "Pillar slug, e.g. 'salud', 'educacion', 'seguridad'" },
        indicator: { type: "string", description: "Governed indicator id, e.g. 'sp_dyn_le00_in' (from resolve_metric)" },
        countries: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: MAX_SERIES_COUNTRIES,
          description: "ISO3 codes, e.g. ['MEX','COL']",
        },
        from_year: { type: "integer", description: "Inclusive window start (optional)" },
        to_year: { type: "integer", description: "Inclusive window end (optional)" },
      },
      required: ["parameter", "indicator", "countries"],
      additionalProperties: false,
    },
  },
  {
    name: "resolve_citations",
    description:
      "Resolve stored citation_ids against the global citation registry (the same registry as the public /api/v1/citations.json): source name, title, deep-link URL, year, retrieved_at. Up to 50 ids per call. Ids the global registry does not hold come back under `unresolved` — either synthetic per-response ids (news-*, pulse-*, civic-*), which only exist inside the response that minted them, or ids whose record travels inline within a dataset payload; re-calling the tool that returned such an id (get_series, get_parameter_data, …) yields its record in that response's citations array.",
    input_schema: {
      type: "object",
      properties: {
        ids: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: MAX_CITATION_IDS,
          description: "citation_id values to resolve",
        },
      },
      required: ["ids"],
      additionalProperties: false,
    },
  },
];

const EXTRA_NAMES = new Set(MCP_EXTRA_TOOLS.map((t) => t.name));

export function isMcpExtraTool(name: string): boolean {
  return EXTRA_NAMES.has(name);
}

/* ── execution ────────────────────────────────────────────────────────── */

const intOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);

/** EN/PT label for a governed indicator, from the metrics registry. Returns null
 *  for es (the corpus source language), an unknown id, or a registry gap — the
 *  caller then keeps the corpus label rather than inventing a translation. */
async function localizedLabel(data: DataSource, lang: ChatLang, indicator: string): Promise<string | null> {
  if (lang === "es") return null;
  const reg = await data.readJson<{ metrics?: RegistryMetric[] }>("metrics/registry.json");
  const m = reg?.metrics?.find((r) => r.id === indicator);
  const label = lang === "en" ? m?.label_en : m?.label_pt;
  return label || null;
}

async function executeGetSeries(args: Record<string, unknown>, data: DataSource, lang: ChatLang): Promise<ToolOutcome> {
  // Same purely-corrective catalog normalization the chat dispatch applies:
  // "Brasil" → BRA, "Educación" → educacion; unresolvable values pass through
  // so the honest not-found path below reports them.
  let parameter = typeof args.parameter === "string" ? args.parameter : "";
  let countries = Array.isArray(args.countries) ? args.countries.filter((c): c is string => typeof c === "string") : [];
  try {
    const cat = await loadCatalog(data);
    parameter = String(fixParameter(cat, parameter));
    countries = countries.map((c) => String(fixCountry(cat, c)));
  } catch {
    /* catalog unavailable → keep raw args */
  }
  const indicator = typeof args.indicator === "string" ? args.indicator : "";
  const fromYear = intOrNull(args.from_year);
  const toYear = intOrNull(args.to_year);

  if (!SLUG_RE.test(parameter)) return err(`unknown parameter: ${parameter || "(none)"}`);
  if (!ID_RE.test(indicator)) return err(`invalid indicator id: ${indicator || "(none)"}`);
  if (!countries.length) return err("countries[] required: 1-8 ISO3 codes");
  if (countries.length > MAX_SERIES_COUNTRIES) return err(`too many countries: max ${MAX_SERIES_COUNTRIES} per call`);
  if (fromYear != null && toYear != null && fromYear > toYear) return err(`empty year window: from_year ${fromYear} > to_year ${toYear}`);

  const panel: Array<Record<string, unknown>> = [];
  const missing: Array<{ country: string; note: string }> = [];
  const citationIds: string[] = [];
  // Some citation_ids exist only inline in a cell's payload.citations, not in
  // the global registry (the same drift chat's get_parameter_data compensates
  // for) — collect the inline records so every figure's citation resolves.
  const inline = new Map<string, ChatCitation>();
  const langLabel = await localizedLabel(data, lang, indicator);

  for (const iso of [...new Set(countries.map((c) => c.toUpperCase()))]) {
    if (!ISO_RE.test(iso)) {
      missing.push({ country: iso, note: "not an ISO3 code" });
      continue;
    }
    const env = await data.readJson<Envelope>(`parameter-cache/${parameter}__${iso}.json`);
    if (!env || env.status !== "ready" || !env.payload?.indicators) {
      missing.push({ country: iso, note: `no ${parameter} cell for ${iso}` });
      continue;
    }
    const ind = env.payload.indicators.find((i) => i.id === indicator);
    if (!ind) {
      missing.push({ country: iso, note: `indicator ${indicator} not in the ${parameter} cell for ${iso}` });
      continue;
    }
    const rows = (ind.series ?? [])
      .filter((p) => Number.isFinite(p?.value) && Number.isInteger(p?.year))
      .filter((p) => (fromYear == null || p.year >= fromYear) && (toYear == null || p.year <= toYear))
      .sort((a, b) => a.year - b.year)
      .map((p) => ({ year: p.year, value: p.value }));
    if (!rows.length) {
      missing.push({ country: iso, note: `no series points${fromYear != null || toYear != null ? " in the requested window" : ""} for ${indicator} in ${iso}` });
      continue;
    }
    if (ind.citation_id) {
      citationIds.push(ind.citation_id);
      const rec = env.payload.citations?.find((c) => c.id === ind.citation_id);
      if (rec) inline.set(rec.id, rec);
    }
    panel.push({
      country: iso,
      geography: env.payload.geography_label ?? iso,
      indicator: ind.id,
      label: langLabel ?? ind.label,
      unit: ind.unit ?? null,
      source: ind.source ?? null,
      source_url: ind.source_url ?? null,
      citation_id: ind.citation_id ?? null,
      vintage_year: ind.vintage_year ?? null,
      rows,
    });
  }

  if (!panel.length) {
    return {
      result: { error: `no series for ${indicator} (${parameter}) in ${countries.join(", ")}`, missing },
      citations: [],
      isError: true,
    };
  }
  // Inline records take precedence (same order as chat's collectCitations);
  // ids the payload didn't carry are resolved against the global registry.
  const needGlobal = [...new Set(citationIds)].filter((id) => !inline.has(id));
  const citations = [...inline.values(), ...(await resolveGlobal(data, needGlobal))];
  return {
    result: { parameter, indicator, panel, ...(missing.length ? { missing } : {}) },
    citations,
  };
}

async function executeResolveCitations(args: Record<string, unknown>, data: DataSource): Promise<ToolOutcome> {
  const raw = Array.isArray(args.ids) ? args.ids : [];
  const ids = [...new Set(raw.filter((v): v is string => typeof v === "string" && !!v.trim() && v.length <= 200).map((v) => v.trim()))];
  if (!ids.length) return err("ids[] required: 1-50 citation_id strings");
  if (ids.length > MAX_CITATION_IDS) return err(`too many ids: max ${MAX_CITATION_IDS} per call`);

  const all = await data.readJson<ChatCitation[]>("citations.json");
  if (!all) return err("citation registry unavailable");
  const byId = new Map(all.map((c) => [c.id, c]));

  const resolved: ChatCitation[] = [];
  const unresolved: string[] = [];
  for (const id of ids) {
    const c = byId.get(id);
    if (c) resolved.push(c);
    else unresolved.push(id);
  }
  return {
    result: {
      resolved,
      unresolved,
      ...(unresolved.length
        ? {
            note:
              "unresolved ids are not in the global registry — either synthetic per-response ids (news-*, pulse-*, civic-*, attn-*, persona-*-src-*), which only exist inside the response that minted them, or ids whose record travels inline within a dataset payload; re-call the tool that returned the id (get_series, get_parameter_data, …) to receive its record in that response's citations array",
          }
        : {}),
    },
    citations: resolved,
  };
}

export async function executeMcpExtraTool(name: string, args: Record<string, unknown>, data: DataSource, lang: ChatLang): Promise<ToolOutcome> {
  switch (name) {
    case "get_series":
      return executeGetSeries(args, data, lang);
    case "resolve_citations":
      // Citation records are language-independent (registry passthrough) — lang
      // is accepted for surface uniformity but has no prose to localize here.
      return executeResolveCitations(args, data);
    default:
      return err(`unknown tool: ${name}`);
  }
}
