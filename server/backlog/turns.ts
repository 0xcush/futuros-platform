// turns.ts — the PRIVATE full-turn chat log (for learning / eval).
//
// Sibling of questions.ts. That store keeps only the user's words (fired at
// stream open). This one keeps the whole turn outcome once the answer finishes
// (or fails): question + answer + model/provider + tool trace + citation ids +
// verify summary + errors. Same privacy posture:
//
//  - **Different key.** `chat:turns:v1`, never `backlog:gaps:v1` or
//    `chat:questions:v1`. Flush independently; nothing that reads the public
//    backlog can reach this list.
//  - **Fail-closed read.** `GET /api/chat-turns` requires the same
//    `Authorization: Bearer $QUESTION_LOG_TOKEN` and refuses when unset.
//  - **No raw tool payloads.** Tool *names / detail / found* only — full result
//    JSON would blow Redis and is rarely what we learn from.
//  - **Best-effort write.** Timeout-raced, never throws, never blocks `done`.
//
// The question-only log stays: it fires earlier (covers aborted streams before
// any answer) and existing tooling already reads it. Turns are the learning
// store; questions remain the early-signal store.

/** Append-only list of logged turns. NOT the public backlog / questions keys. */
export const TURNS_KEY = "chat:turns:v1";
/** Hard ceiling; older entries trimmed by LTRIM. */
export const MAX_TURNS = 10_000;
const STORE_TIMEOUT_MS = 1_500;
const MAX_QUESTION_CHARS = 2_000;
/** Briefing answers can be long; keep a hard bound so one row cannot bloat Redis. */
const MAX_ANSWER_CHARS = 48_000;
const MAX_TOOLS = 24;
const MAX_CITATION_IDS = 80;
const MAX_FOLLOWUPS = 6;

import { readUpstashEnv, upstashConfigured, type UpstashEnv } from "../trust/store.js";

export interface TurnToolTrace {
  name: string;
  detail: string;
  found?: string;
  is_error?: boolean;
}

export interface TurnVerifySummary {
  claims: number;
  /** Claims whose every citation id was returned by a tool (`traceable` on the wire). */
  verified: number;
  unverified_ids?: string[];
  uncited_figures?: number;
  contradictions?: number;
  fabricated_terms?: string[];
}

export interface TurnLogEntry {
  id: string;
  question: string;
  /** Final assistant text (capped). Absent when the turn never produced an answer. */
  answer?: string;
  created_at: string;
  lang: string;
  country?: string;
  pillar?: string;
  route?: string;
  mode?: string;
  generation_id?: string;
  /** OpenRouter / provider answer-model id that ran. */
  model?: string;
  provider?: "sovereign" | "openrouter" | "anthropic";
  sovereign?: boolean;
  corpus_only?: boolean;
  tools?: TurnToolTrace[];
  citation_ids?: string[];
  verify?: TurnVerifySummary;
  followups?: string[];
  truncated?: boolean;
  clarified?: boolean;
  usage?: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens: number;
  };
  /** How the turn ended. */
  status: "ok" | "error" | "declined" | "empty" | "aborted";
  error_code?: string;
}

export interface RecordTurnInput {
  question: string;
  answer?: string;
  lang: string;
  country?: string;
  pillar?: string;
  route?: string;
  mode?: string;
  generation_id?: string;
  model?: string;
  provider?: "sovereign" | "openrouter" | "anthropic";
  sovereign?: boolean;
  corpus_only?: boolean;
  tools?: TurnToolTrace[];
  citation_ids?: string[];
  verify?: TurnVerifySummary;
  followups?: string[];
  truncated?: boolean;
  clarified?: boolean;
  usage?: TurnLogEntry["usage"];
  status: TurnLogEntry["status"];
  error_code?: string;
}

function mintId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `t-${Date.now().toString(36)}-${rand}`;
}

function clampTools(tools: TurnToolTrace[] | undefined): TurnToolTrace[] | undefined {
  if (!tools?.length) return undefined;
  return tools.slice(0, MAX_TOOLS).map((t) => ({
    name: String(t.name ?? "").slice(0, 64),
    detail: String(t.detail ?? "").slice(0, 240),
    ...(t.found ? { found: String(t.found).slice(0, 160) } : {}),
    ...(t.is_error ? { is_error: true } : {}),
  }));
}

function clampVerify(v: TurnVerifySummary | undefined): TurnVerifySummary | undefined {
  if (!v) return undefined;
  return {
    claims: Math.max(0, Math.floor(Number(v.claims) || 0)),
    verified: Math.max(0, Math.floor(Number(v.verified) || 0)),
    ...(Array.isArray(v.unverified_ids) && v.unverified_ids.length
      ? { unverified_ids: v.unverified_ids.slice(0, 40).map((id) => String(id).slice(0, 120)) }
      : {}),
    ...(typeof v.uncited_figures === "number" ? { uncited_figures: Math.max(0, Math.floor(v.uncited_figures)) } : {}),
    ...(typeof v.contradictions === "number" ? { contradictions: Math.max(0, Math.floor(v.contradictions)) } : {}),
    ...(Array.isArray(v.fabricated_terms) && v.fabricated_terms.length
      ? { fabricated_terms: v.fabricated_terms.slice(0, 20).map((t) => String(t).slice(0, 80)) }
      : {}),
  };
}

/** Build the row. Pure. Returns null when there is no question to anchor the turn. */
export function buildTurnEntry(input: RecordTurnInput): TurnLogEntry | null {
  const question = (input.question ?? "").trim();
  if (!question) return null;
  const gen =
    typeof input.generation_id === "string" && input.generation_id.trim()
      ? input.generation_id.slice(0, 64)
      : undefined;
  const answer = typeof input.answer === "string" ? input.answer.trim() : "";
  const tools = clampTools(input.tools);
  const verify = clampVerify(input.verify);
  const citation_ids = Array.isArray(input.citation_ids)
    ? [...new Set(input.citation_ids.map((id) => String(id).slice(0, 120)).filter(Boolean))].slice(0, MAX_CITATION_IDS)
    : undefined;
  const followups = Array.isArray(input.followups)
    ? input.followups.map((f) => String(f).slice(0, 240)).filter(Boolean).slice(0, MAX_FOLLOWUPS)
    : undefined;

  return {
    id: gen ?? mintId(),
    question: question.slice(0, MAX_QUESTION_CHARS),
    ...(answer ? { answer: answer.slice(0, MAX_ANSWER_CHARS) } : {}),
    created_at: new Date().toISOString(),
    lang: (input.lang || "es").slice(0, 5),
    ...(input.country ? { country: input.country.slice(0, 3) } : {}),
    ...(input.pillar ? { pillar: input.pillar.slice(0, 80) } : {}),
    ...(input.route ? { route: input.route.slice(0, 120) } : {}),
    ...(input.mode ? { mode: input.mode.slice(0, 16) } : {}),
    ...(gen ? { generation_id: gen } : {}),
    ...(input.model ? { model: input.model.slice(0, 120) } : {}),
    ...(input.provider ? { provider: input.provider } : {}),
    ...(input.sovereign ? { sovereign: true } : {}),
    ...(input.corpus_only ? { corpus_only: true } : {}),
    ...(tools?.length ? { tools } : {}),
    ...(citation_ids?.length ? { citation_ids } : {}),
    ...(verify ? { verify } : {}),
    ...(followups?.length ? { followups } : {}),
    ...(input.truncated ? { truncated: true } : {}),
    ...(input.clarified ? { clarified: true } : {}),
    ...(input.usage
      ? {
          usage: {
            input_tokens: Math.max(0, Math.floor(input.usage.input_tokens || 0)),
            output_tokens: Math.max(0, Math.floor(input.usage.output_tokens || 0)),
            cache_read_input_tokens: Math.max(0, Math.floor(input.usage.cache_read_input_tokens || 0)),
          },
        }
      : {}),
    status: input.status,
    ...(input.error_code ? { error_code: input.error_code.slice(0, 40) } : {}),
  };
}

const MEMORY_LIMIT = 100;
const memory: TurnLogEntry[] = [];

export function memoryTurns(): TurnLogEntry[] {
  return [...memory].reverse();
}
export function resetMemoryTurns(): void {
  memory.length = 0;
}

type FetchLike = typeof fetch;

async function cmd(e: UpstashEnv, command: (string | number)[], fetchImpl: FetchLike): Promise<unknown> {
  const res = await fetchImpl(e.url!, {
    method: "POST",
    headers: { Authorization: `Bearer ${e.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(STORE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`upstash ${res.status}`);
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data && typeof data === "object" && data.error) throw new Error(String(data.error));
  return data?.result;
}

export interface RecordTurnResult {
  persisted: boolean;
  reason?: string;
}

/** Log one finished turn. Best-effort: never throws. */
export async function recordTurn(
  input: RecordTurnInput,
  env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
  fetchImpl: FetchLike = fetch,
): Promise<RecordTurnResult> {
  const entry = buildTurnEntry(input);
  if (!entry) return { persisted: false, reason: "empty_question" };

  const e = readUpstashEnv(env);
  if (!upstashConfigured(e)) {
    memory.push(entry);
    if (memory.length > MEMORY_LIMIT) memory.shift();
    return { persisted: false, reason: "store_not_configured" };
  }
  try {
    await cmd(e, ["RPUSH", TURNS_KEY, JSON.stringify(entry)], fetchImpl);
    await cmd(e, ["LTRIM", TURNS_KEY, -MAX_TURNS, -1], fetchImpl);
    return { persisted: true };
  } catch (err) {
    return { persisted: false, reason: err instanceof Error ? err.message : "append_failed" };
  }
}

/** Rebuild a stored row as an ALLOW-LISTED entry (same discipline as questions). */
function sanitizeEntry(raw: unknown): TurnLogEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== "string" || !t.id) return null;
  if (typeof t.question !== "string" || !t.question.trim()) return null;
  const status =
    t.status === "error" || t.status === "declined" || t.status === "empty" || t.status === "aborted"
      ? t.status
      : "ok";

  const str = (v: unknown, max: number): string | undefined =>
    typeof v === "string" && v.trim() ? v.slice(0, max) : undefined;

  const tools = Array.isArray(t.tools)
    ? clampTools(
        t.tools
          .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
          .map((x) => ({
            name: String(x.name ?? ""),
            detail: String(x.detail ?? ""),
            ...(typeof x.found === "string" ? { found: x.found } : {}),
            ...(x.is_error === true ? { is_error: true } : {}),
          })),
      )
    : undefined;

  const provider =
    t.provider === "sovereign" || t.provider === "openrouter" || t.provider === "anthropic"
      ? t.provider
      : undefined;

  const verify =
    t.verify && typeof t.verify === "object"
      ? clampVerify(t.verify as TurnVerifySummary)
      : undefined;

  const usage =
    t.usage && typeof t.usage === "object"
      ? {
          input_tokens: Math.max(0, Math.floor(Number((t.usage as { input_tokens?: number }).input_tokens) || 0)),
          output_tokens: Math.max(0, Math.floor(Number((t.usage as { output_tokens?: number }).output_tokens) || 0)),
          cache_read_input_tokens: Math.max(
            0,
            Math.floor(Number((t.usage as { cache_read_input_tokens?: number }).cache_read_input_tokens) || 0),
          ),
        }
      : undefined;

  return {
    id: t.id.slice(0, 200),
    question: t.question.slice(0, MAX_QUESTION_CHARS),
    ...(str(t.answer, MAX_ANSWER_CHARS) ? { answer: str(t.answer, MAX_ANSWER_CHARS) } : {}),
    created_at: str(t.created_at, 40) ?? new Date(0).toISOString(),
    lang: str(t.lang, 5) ?? "es",
    ...(str(t.country, 3) ? { country: str(t.country, 3)! } : {}),
    ...(str(t.pillar, 80) ? { pillar: str(t.pillar, 80)! } : {}),
    ...(str(t.route, 120) ? { route: str(t.route, 120)! } : {}),
    ...(str(t.mode, 16) ? { mode: str(t.mode, 16)! } : {}),
    ...(str(t.generation_id, 64) ? { generation_id: str(t.generation_id, 64)! } : {}),
    ...(str(t.model, 120) ? { model: str(t.model, 120)! } : {}),
    ...(provider ? { provider } : {}),
    ...(t.sovereign === true ? { sovereign: true } : {}),
    ...(t.corpus_only === true ? { corpus_only: true } : {}),
    ...(tools?.length ? { tools } : {}),
    ...(Array.isArray(t.citation_ids)
      ? {
          citation_ids: [...new Set(t.citation_ids.map((id) => String(id).slice(0, 120)).filter(Boolean))].slice(
            0,
            MAX_CITATION_IDS,
          ),
        }
      : {}),
    ...(verify ? { verify } : {}),
    ...(Array.isArray(t.followups)
      ? { followups: t.followups.map((f) => String(f).slice(0, 240)).filter(Boolean).slice(0, MAX_FOLLOWUPS) }
      : {}),
    ...(t.truncated === true ? { truncated: true } : {}),
    ...(t.clarified === true ? { clarified: true } : {}),
    ...(usage ? { usage } : {}),
    status,
    ...(str(t.error_code, 40) ? { error_code: str(t.error_code, 40)! } : {}),
  };
}

/** Read the log, newest first. PRIVATE — caller must authenticate first. */
export async function readTurns(
  limit = 100,
  env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
  fetchImpl: FetchLike = fetch,
): Promise<{ configured: boolean; turns: TurnLogEntry[] }> {
  const e = readUpstashEnv(env);
  const cap = Math.min(Math.max(limit, 1), 500);
  if (!upstashConfigured(e)) {
    return {
      configured: false,
      turns: memoryTurns()
        .slice(0, cap)
        .map((q) => sanitizeEntry(q))
        .filter((q): q is TurnLogEntry => q !== null),
    };
  }
  try {
    const rows = await cmd(e, ["LRANGE", TURNS_KEY, -cap, -1], fetchImpl);
    if (!Array.isArray(rows)) return { configured: true, turns: [] };
    const out: TurnLogEntry[] = [];
    for (const row of rows) {
      if (typeof row !== "string") continue;
      try {
        const t = sanitizeEntry(JSON.parse(row));
        if (t) out.push(t);
      } catch {
        /* skip corrupt */
      }
    }
    out.reverse();
    return { configured: true, turns: out };
  } catch {
    return { configured: true, turns: [] };
  }
}
