// questions.ts — the PRIVATE question log.
//
// Sibling of gaps.ts, and deliberately its opposite in one respect: this store
// keeps the user's actual words. That is the whole point (you cannot improve
// retrieval against question shapes you never see), and it is exactly why it
// must never share a surface with the public backlog.
//
// The separation is structural, not conventional:
//
//  - **Different key.** `chat:questions:v1`, never `backlog:gaps:v1`. Nothing
//    that reads the backlog can reach this list even by accident, and the two
//    can be flushed independently.
//  - **The public read path is untouched.** `sanitizeTicket` in gaps.ts still
//    reconstructs every published ticket field by field, so a question can never
//    ride out through `GET /api/backlog` or `/vacios`. This module adds a store;
//    it removes no guarantee.
//  - **The private read is fail-closed.** `GET /api/questions` requires
//    `Authorization: Bearer $QUESTION_LOG_TOKEN` and REFUSES when the token is
//    unset (the api/alerts-digest.ts posture). An unconfigured deployment
//    therefore cannot accidentally serve question text to the internet.
//  - **Telemetry stays shape-only.** The PostHog `chat_query` event carries the
//    query's shape plus a `generation_id`; the text lives only here. The id is
//    what joins the two without ever putting words in the analytics pipeline.
//
// Operationally it follows gaps.ts exactly: best-effort, timeout-raced, never
// throws, never blocks the terminal `done` event. A question that fails to log
// is a lost datum, never a lost answer.

/** Append-only list of logged questions. NOT the public backlog key. */
export const QUESTIONS_KEY = "chat:questions:v1";
/** Hard ceiling on the stored list; older entries are trimmed away by LTRIM so a
 *  busy deployment cannot grow Redis without bound. */
export const MAX_QUESTIONS = 20_000;
/** Upstash must never delay the terminal `done`. */
const STORE_TIMEOUT_MS = 1_500;
/** Longest question text kept. Matches the request-side cap closely enough that
 *  a normal turn is stored whole while a pathological one is bounded. */
const MAX_QUESTION_CHARS = 2_000;

import { readUpstashEnv, upstashConfigured, type UpstashEnv } from "../trust/store.js";

export interface QuestionLogEntry {
  /** Row id. The client-supplied `generation_id` when present (so the analytics
   *  join key and the row id are the same string), else a minted fallback. */
  id: string;
  /** The user's actual question, verbatim, capped. The private field — this is
   *  the reason the store is token-gated. */
  question: string;
  created_at: string;
  /** Reply language of the turn ("es" | "en" | "pt"). */
  lang: string;
  /** Where the retrieval was aimed, when the request carried it. */
  country?: string;
  pillar?: string;
  /** SPA route the question was asked from. */
  route?: string;
  /** Answer tier the turn ran at ("brief" | "full" | "briefing"). */
  mode?: string;
  /** Join key against the PostHog `chat_query` event. */
  generation_id?: string;
}

export interface RecordQuestionInput {
  question: string;
  lang: string;
  country?: string;
  pillar?: string;
  route?: string;
  mode?: string;
  generation_id?: string;
}

/** Monotonic-ish fallback id for a turn that arrived without a generation_id
 *  (an old client, or a direct API caller). Never used as a security token. */
function mintId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `q-${Date.now().toString(36)}-${rand}`;
}

/** Build the row. Pure, so the shape is testable without a store. Returns null
 *  when there is no question to log — an empty turn is not a datum. */
export function buildQuestionEntry(input: RecordQuestionInput): QuestionLogEntry | null {
  const question = (input.question ?? "").trim();
  if (!question) return null;
  const gen = typeof input.generation_id === "string" && input.generation_id.trim() ? input.generation_id.slice(0, 64) : undefined;
  return {
    id: gen ?? mintId(),
    question: question.slice(0, MAX_QUESTION_CHARS),
    created_at: new Date().toISOString(),
    lang: (input.lang || "es").slice(0, 5),
    ...(input.country ? { country: input.country.slice(0, 3) } : {}),
    ...(input.pillar ? { pillar: input.pillar.slice(0, 80) } : {}),
    ...(input.route ? { route: input.route.slice(0, 120) } : {}),
    ...(input.mode ? { mode: input.mode.slice(0, 16) } : {}),
    ...(gen ? { generation_id: gen } : {}),
  };
}

/* ── sink ─────────────────────────────────────────────────────────────────── */

/** Bounded in-memory fallback, so the capability is observable on a deployment
 *  with no Upstash env (and in tests) without growing without bound. Reachable
 *  only through the token-gated read, same as the durable list. */
const MEMORY_LIMIT = 200;
const memory: QuestionLogEntry[] = [];

/** Test/ops seam. */
export function memoryQuestions(): QuestionLogEntry[] {
  return [...memory].reverse();
}
export function resetMemoryQuestions(): void {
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

export interface RecordQuestionResult {
  persisted: boolean;
  reason?: string;
}

/** Log one question. Best-effort by construction: every failure path returns
 *  `persisted:false` and NONE of them throw, so a caller can `await` this on the
 *  answer path without risking the turn. */
export async function recordQuestion(
  input: RecordQuestionInput,
  env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
  fetchImpl: FetchLike = fetch,
): Promise<RecordQuestionResult> {
  const entry = buildQuestionEntry(input);
  if (!entry) return { persisted: false, reason: "empty_question" };

  const e = readUpstashEnv(env);
  if (!upstashConfigured(e)) {
    memory.push(entry);
    if (memory.length > MEMORY_LIMIT) memory.shift();
    return { persisted: false, reason: "store_not_configured" };
  }
  try {
    await cmd(e, ["RPUSH", QUESTIONS_KEY, JSON.stringify(entry)], fetchImpl);
    // Trim to the newest MAX_QUESTIONS. Cheap (O(removed)) and keeps the list
    // bounded without a separate sweeper.
    await cmd(e, ["LTRIM", QUESTIONS_KEY, -MAX_QUESTIONS, -1], fetchImpl);
    return { persisted: true };
  } catch (err) {
    return { persisted: false, reason: err instanceof Error ? err.message : "append_failed" };
  }
}

/** Rebuild a stored row as an ALLOW-LISTED entry.
 *
 *  Same discipline as `sanitizeTicket` in gaps.ts and for the same reason: the
 *  store outlives the deploy, so a field added to the entry later cannot reach
 *  a response by accident — it has to be added here on purpose. */
function sanitizeEntry(raw: unknown): QuestionLogEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== "string" || !t.id) return null;
  if (typeof t.question !== "string" || !t.question.trim()) return null;

  const str = (v: unknown, max: number): string | undefined =>
    typeof v === "string" && v.trim() ? v.slice(0, max) : undefined;

  return {
    id: t.id.slice(0, 200),
    question: t.question.slice(0, MAX_QUESTION_CHARS),
    created_at: str(t.created_at, 40) ?? new Date(0).toISOString(),
    lang: str(t.lang, 5) ?? "es",
    ...(str(t.country, 3) ? { country: str(t.country, 3)! } : {}),
    ...(str(t.pillar, 80) ? { pillar: str(t.pillar, 80)! } : {}),
    ...(str(t.route, 120) ? { route: str(t.route, 120)! } : {}),
    ...(str(t.mode, 16) ? { mode: str(t.mode, 16)! } : {}),
    ...(str(t.generation_id, 64) ? { generation_id: str(t.generation_id, 64)! } : {}),
  };
}

/** Read the log, newest first. PRIVATE — every caller must have authenticated
 *  first; this function does no authorization of its own. */
export async function readQuestions(
  limit = 200,
  env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
  fetchImpl: FetchLike = fetch,
): Promise<{ configured: boolean; questions: QuestionLogEntry[] }> {
  const e = readUpstashEnv(env);
  const cap = Math.min(Math.max(limit, 1), 1_000);
  if (!upstashConfigured(e)) {
    return {
      configured: false,
      questions: memoryQuestions()
        .slice(0, cap)
        .map((q) => sanitizeEntry(q))
        .filter((q): q is QuestionLogEntry => q !== null),
    };
  }
  try {
    const rows = await cmd(e, ["LRANGE", QUESTIONS_KEY, -cap, -1], fetchImpl);
    if (!Array.isArray(rows)) return { configured: true, questions: [] };
    const out: QuestionLogEntry[] = [];
    for (const row of rows) {
      if (typeof row !== "string") continue;
      try {
        const q = sanitizeEntry(JSON.parse(row));
        if (q) out.push(q);
      } catch {
        /* skip a corrupt row */
      }
    }
    out.reverse();
    return { configured: true, questions: out };
  } catch {
    return { configured: true, questions: [] };
  }
}
