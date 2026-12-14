// Transport-agnostic chat agent loop. Produces an SSE byte stream (named
// events) given a parsed request and a DataSource. Both the Vercel function
// and the Vite dev middleware call runChat() — they only differ in how they
// obtain the DataSource and wire the Web ReadableStream to their response.
//
// Loop shape: stream a turn → if the model asked for tools, execute them
// against the static corpus, append results, stream the next turn → repeat
// until end_turn. Citations gathered across all tool calls are flushed to the
// client once, before the final text, so chips resolve as the answer renders.

import Anthropic from "@anthropic-ai/sdk";
import type { DataSource } from "./data.js";
import { buildSystemPrompt } from "./prompt.js";
import { generateFollowups } from "./followups.js";
import { collectHistoryCiteIds, collectReturnedIds, collectSourceValues, confirmValues, countContradictions, detectFinancialTerms, verifyGrounding } from "./faithfulness.js";
import { activeProviderInfo, answerModel, createChatClient, providerChainForRequest, type ChatProvider } from "./provider.js";
import { resolveChatModel } from "./models.js";
import { CHAT_TOOLS, describeToolCall, describeToolResult, executeTool, type ToolOutcome } from "./tools.js";
import { applyPageCountry } from "./page-country.js";
import { isExternalTool } from "./tools-external.js";
import { isPerplexityTool } from "./tools-perplexity.js";
import { resolveGlobal } from "./pilot-citations.js";
import {
  assessCompleteness,
  buildCompletenessInstruction,
  createTracker,
  duplicatesBase,
  isAckLike,
  recordToolOutcome,
  SPEND_LABEL_RE,
  synthesizePilotsBlock,
} from "./completeness.js";
import { createDeltaSanitizer, sanitizeDashes, tidyTruncatedTail } from "./sanitize.js";
import { hasClarifyFence, normalizeClarifyFence, stripReasoningFence } from "./clarify.js";
import { detectGap, recordGap } from "../backlog/gaps.js";
import { annotateEmptyResult } from "./empty-note.js";
import { detectDfiIntent } from "./dfi-intent.js";
import { ensureMoneySection } from "./dfi-money-header.js";
import { assistCiteLabels } from "./cite-label-assist.js";
import { recordQuestion } from "../backlog/questions.js";
import { recordTurn, type TurnToolTrace, type TurnVerifySummary } from "../backlog/turns.js";
import { generateTitle } from "./title.js";
import type { TurnPersistence } from "./persist.js";
import type {
  ChatCitation,
  ChatLang,
  ChatMode,
  ChatRequest,
  ChatRequestMessage,
  SseDoneEnrichment,
  SseErrorEvent,
  SseGapEvent,
  SseVerifyEvent,
} from "./types.js";
import { emitChatAnalytics } from "../analytics/chat.js";
import type { AnalyticsIdentity } from "../analytics/identity.js";

// Answer model + provider (OpenRouter vs Anthropic) resolve from env in
// provider.ts; CHAT_MODEL overrides the default Sonnet. See that file and
// server/chat/README.md § Provider / Model selection.
// 6 rounds: search_corpus → get_dataset discovery chains need one more hop than
// the original direct-lookup tools did. The grounding-correction and
// completeness-enrichment continuations SHARE this cap (each requires ≥2 rounds
// of remaining headroom to fire) — they never extend it.
const MAX_TOOL_ROUNDS = 6;
// Higher than a pure-prose chat: answers now also emit grounded `futuros:viz`
// JSON blocks (charts/matrices) plus a fully-cited table + a "how to improve"
// pilots block + follow-ups, which stack output tokens. Raised to 8192 (from
// 4096) so a rich multi-country comparison finishes its table, analysis, and
// closing instead of hitting `max_tokens` mid-answer — paired with the larger
// wall-clock budget below (a token ceiling alone is moot if the clock cuts first).
const MAX_OUTPUT_TOKENS = 8192;
const MAX_HISTORY_TURNS = 12;
const MAX_MESSAGE_CHARS = 2000;

/* ── THE BUDGET DECISION (one decision, all consumers) ─────────────────────
 *
 * Wall clock is the scarcest resource in this loop and three features now want
 * it: the grounding self-correction, the completeness enrichment, and (new) a
 * web-research round. Left uncoordinated, a late web call would silently eat the
 * self-correction floor and ship an ungrounded answer that merely LOOKS fine.
 * So the envelope is fixed once, here, and everything else is derived from it:
 *
 *   maxDuration (api/chat.ts)                             120_000 ms
 *   OVERALL_BUDGET_MS  loop stops and finalizes at         100_000 ms
 *   reserved for verify + follow-ups after the answer   ~= 20_000 ms
 *
 *   Floors, measured against `deadline - now` at the moment the feature starts:
 *   - grounding self-correction   >= 30_000 (35_000 in briefing)  [unchanged]
 *   - completeness enrichment     >= 30_000 (35_000 in briefing)  [unchanged]
 *   - an EXTERNAL web tool        >= 60_000                       [new]
 *   - the empty-answer retry      >= 15_000                       [new]
 *
 * 60s for the web gate is not a guess, it is the arithmetic that keeps the other
 * two whole: one external call costs up to 20s (the fixed per-tool timeouts in
 * tools-external.ts / tools-perplexity.ts), the model turn that consumes its
 * result costs ~10s, and the self-correction floor is 30s. 20 + 10 + 30 = 60.
 * Above the gate every downstream feature still fits; below it we refuse the web
 * call with a structured result the model routes around, rather than letting it
 * cannibalise verification. In practice a web round is requested in round 2, at
 * ~85s remaining, so the gate passes exactly when it should: early, once.
 *
 * The explicit brief tier still exists for API callers that ask for it: those
 * answers are ~120-220 words instead of ~600, the output ceiling is a third of
 * the default, and only the pilots closing is enforced. The product default is
 * the thorough (`full`) answer, so first-shot turns spend the larger ceiling.
 */
const OVERALL_BUDGET_MS = 100_000;
/** Wall clock a feature must still see to be allowed to start. */
const CORRECTION_FLOOR_MS = 30_000;
const BRIEFING_CORRECTION_FLOOR_MS = 35_000;
/** = max external tool cost (20s) + the turn that reads it (10s) + the
 *  correction floor (30s). Below this, external tools are refused. */
const WEB_TOOL_FLOOR_MS = 60_000;
/** One more model turn (~10s) plus headroom for the terminal `done`. The
 *  empty-answer retry is the CHEAPEST correction in the loop (no tools are
 *  required of it), so its floor is the smallest one here. */
const EMPTY_ANSWER_RETRY_FLOOR_MS = 15_000;
/** Wall clock held back for the ANSWER itself. Tool rounds used to be able to
 *  spend the whole envelope: production 2026-12-03 logged `empty_answer
 *  rounds=3/7 tools=11 elapsed_ms=100910 truncated=true`. The model fanned out
 *  one search per pillar, the budget died inside round 3 (a tool round, whose
 *  text is never streamed), and the reader got "No pude completar la respuesta"
 *  with eleven tool results already in hand. Now a non-final round is cut at
 *  `deadline - ANSWER_RESERVE_MS`, and any round that starts with less than the
 *  reserve is FORCED final (`tool_choice: none`): the model writes the answer
 *  from what it has, streamed live, so even a later cutoff leaves a partial
 *  answer on screen instead of nothing. 30s ~= one full-mode answer turn. */
const ANSWER_RESERVE_MS = 30_000;
/** A tools-allowed round already this deep in text when the reserve timer
 *  fires is writing the ANSWER, not a "let me look that up" preamble (those are
 *  a sentence or two): it is promoted to a live answer instead of being cut. */
const PROMOTE_MIN_CHARS = 400;

/** Sent when a terminal turn came back with nothing shippable. Names all three
 *  ways that happens so the model can tell which one it just did, and forbids
 *  the fence that causes two of them. */
const EMPTY_ANSWER_RETRY_INSTRUCTION =
  "Your previous turn produced no usable answer text: it was empty, or it contained only a private " +
  "```futuros:reasoning fence, or a ```futuros:clarify block that could not be read. " +
  "Answer the user's question NOW, in the user's language, as plain prose following the answer contract. " +
  "Do not open a ```futuros:reasoning fence in this turn. If you genuinely need to ask clarifying questions " +
  "instead, write them as ordinary numbered prose, never as a fence.";

/** Per-mode retrieval + output ceilings. A brief needs the same discovery hops
 *  (a search chain is a search chain) but a much smaller output ceiling: 4096 is
 *  ~4x the length a brief should ever reach, so it never truncates a legitimate
 *  answer while still capping a runaway one before it eats the clock. */
const MODE_LIMITS: Record<ChatMode, { rounds: number; tokens: number }> = {
  brief: { rounds: MAX_TOOL_ROUNDS, tokens: 4096 },
  full: { rounds: MAX_TOOL_ROUNDS, tokens: MAX_OUTPUT_TOKENS },
  briefing: { rounds: 9, tokens: 16384 },
};

/** An abort/timeout-shaped error (the SDK's user-abort, or a raw AbortSignal
 *  timeout surfacing as a DOMException). Used to map a provider stall to a
 *  terminal `timeout` event instead of a generic `internal`. */
function isAbortLike(e: unknown): boolean {
  if (e instanceof Anthropic.APIUserAbortError) return true;
  return e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
}

/** Remove a dangling / unterminated ```…``` code fence — the case where a
 *  `max_tokens` (or wall-clock) cutoff stopped the model mid-`futuros:viz` block,
 *  before its closing fence. An ODD number of ``` markers means the last opener
 *  never closed; drop from that opener to end-of-string so the truncated JSON
 *  neither renders as broken markdown nor leaks its numbers into the uncited-figure
 *  count. Complete (even-count) fences are left untouched. Pure. */
function stripDanglingFence(text: string): string {
  const fences = text.match(/```/g);
  if (!fences || fences.length % 2 === 0) return text;
  return text.slice(0, text.lastIndexOf("```")).replace(/\s+$/, "");
}

/** A cutoff (max_tokens or wall clock) can sever the stream mid `[[cite:…]]`
 *  token; the unclosed fragment then renders as literal bracket noise at the
 *  very end of the answer. Drop the fragment and the sentence stub it started
 *  in has already lost its citation, so trim back to the last terminator. */
function stripDanglingCite(text: string): string {
  const cut = text.replace(/\[\[cite:[^\]]*$/, "");
  if (cut === text) return text;
  // Trim the now-uncited sentence stub back to the last real terminator — one
  // followed by whitespace, so decimals ("11.8%") and abbreviations don't count.
  const m = cut.match(/[\s\S]*[.!?](?=\s)/);
  return (m ? m[0] : cut).replace(/\s+$/, "");
}

// Acknowledgment openers the model emits when it "replies to" the internal
// revision critique instead of the user ("You're right — let me re-verify…",
// "Tienes razón, déjame reescribir…", "Você tem razão…"). Used by the
// degenerate-revision salvage. Deliberately high-precision: a data answer, an
// honest abstention ("esas cifras no están en el corpus"), and a policy
// recommendation ("el gobierno debería re-examinar los subsidios") never OPEN
// by telling the user they are right — so keying on the acknowledgment avoids
// clobbering a real answer, which matters more here than catching every exotic
// ack phrasing (a missed ack just degrades to the rare ack-shown case).
const REVISION_ACK_RE =
  /\b(you'?re right|you are right|tienes raz[oó]n|ten[eé]s raz[oó]n|voc[eê]s?\s*tem raz[aã]o|tem raz[aã]o)\b/iu;

// The other common ack family OPENS with an apology / compliance marker instead
// ("I apologize — let me re-verify those figures", "Entendido, voy a corregir
// las citas", "Disculpa, déjame reescribir"). Unlike the "you're right" family,
// these openers ALSO begin honest abstentions ("Lo siento, esa cifra no está en
// el corpus"), which the salvage must never clobber — an abstention that drops
// the disputed figure is the compliant outcome. So this detector requires BOTH
// signals: the opener at the very start AND a rewrite/re-verify intent verb —
// i.e. meta-discourse about redoing the answer, which no abstention and no data
// answer contains. Opener alone or verb alone never trips it.
const REVISION_APOLOGY_OPENER_RE =
  /^["'“¡¿(\s]*(?:(?:mis\s+)?disculpas|mil\s+desculpas|disculp[ae]\w*|perd[oó]n\w*|lo\s+siento|sinto\s+muito|pe[çc]o\s+desculpas?|desculp[ae]\w*|entendido|comprendido|entendi|compreendi|understood|i\s+understand|(?:i\s+)?apologi[sz]e|my\s+apologies|i'?m\s+sorry|sorry)\b/iu;
// Intent verbs stay prefix-anchored (`re-verific…`, `reescrib…`, `correg…`) so
// a passing mention of "el corpus verificado" can never match — only the model
// announcing it will re-do work does.
const REVISION_INTENT_RE =
  /\b(?:re-?\s?(?:verific\w*|verify\w*|check\w*|examin\w*|escrib\w*|escrev\w*|visar\w*|sourc\w*)|reescrib\w*|reescrev\w*|rewrit\w*|correg\w*|corrig\w*)\b/iu;

/** A revision that acknowledges the internal critique instead of answering the
 *  user — either the classic "you're right" family (matched anywhere) or an
 *  apology/compliance opener combined with redo-intent verbs. */
function isRevisionAck(t: string): boolean {
  return REVISION_ACK_RE.test(t) || (REVISION_APOLOGY_OPENER_RE.test(t) && REVISION_INTENT_RE.test(t));
}

/** Case-insensitive citation-id set. Ids are minted lowercase (icr-bra) but
 *  the model sometimes upcases the ISO tail (icr-BRA); an exact-case Set
 *  flagged those honest cites as hallucinated, and the correction/strip pass
 *  then deleted the token, leaving empty brackets and an orphan uncited
 *  figure. Stores lowercase and lowercases every probe, so consumers like
 *  verifyGrounding's `validIds.has(id)` see through case unchanged. */
class CaseInsensitiveIdSet extends Set<string> {
  override add(id: string): this {
    return super.add(id.toLowerCase());
  }
  override has(id: string): boolean {
    return super.has(id.toLowerCase());
  }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The visible stand-in for an invalid citation token. A silent strip converts
 *  "cited figure" into "confident uncited figure", which reads BETTER than the
 *  defect it hides; the marker keeps the figure honest at the point of claim
 *  (the same unresolved-cite surface language PR #810's citation appendix
 *  uses). Applied only where an invalid token is already being removed, never
 *  to answers that ship with their verify badge intact. */
const UNVERIFIED_CITE_MARKER = "[?]";

/** Replace the given invalid [[cite:id]] tags with the visible `[?]` marker,
 *  and remove the matching viz-JSON `"cite":"id"` datapoint fields (a marker
 *  inside the JSON would corrupt the spec; the datapoint keeps its value, an
 *  honest uncited figure, and loses only the false provenance) — shared by the
 *  degenerate-revision salvage and the completeness-delta validation (only ids
 *  a tool returned, or a prior assistant turn licensed, may survive). Ids
 *  match exactly as written (verifyGrounding reports each raw-cased variant)
 *  but tolerate whitespace padding inside viz quotes, which walkViz trims. */
function markCiteIds(text: string, ids: Iterable<string>): string {
  let out = text;
  for (const id of ids) {
    out = out.split(`[[cite:${id}]]`).join(UNVERIFIED_CITE_MARKER);
    const cite = `"cite"\\s*:\\s*"\\s*${escapeRe(id)}\\s*"`;
    out = out
      .replace(new RegExp(`,\\s*${cite}`, "g"), "")
      .replace(new RegExp(`${cite}\\s*,`, "g"), "")
      .replace(new RegExp(cite, "g"), "");
  }
  // Adjacent markers collapse: two invalid cites on one figure are one gap.
  return out
    .replace(/\[\?\](?:\s*\[\?\])+/g, UNVERIFIED_CITE_MARKER)
    .replace(/ {2,}/g, " ")
    .trim();
}

/** Env gate for the completeness correction round. This codebase's env flags are
 *  key-presence gates (PERPLEXITY_API_KEY, EXA_API_KEY…) with no prior on/off
 *  boolean convention, so this one is DEFAULT-ON and any of the usual falsey
 *  spellings — "off", "0", "false", "no" (trimmed, case-insensitive) — disable
 *  it. Kept in sync with server/chat/README.md § Completeness. */
const CORRECTION_OFF_VALUES = new Set(["off", "0", "false", "no"]);
function completenessCorrectionEnabled(): boolean {
  const v =
    typeof process !== "undefined" ? process.env?.CHAT_COMPLETENESS_CORRECTION?.trim().toLowerCase() : undefined;
  return v === undefined || !CORRECTION_OFF_VALUES.has(v);
}

// The registry read below is a per-request network/FS fetch of a 319 KB file on
// the terminal round. A hung origin there would stall the answer straight into
// the platform's kill (no `done`, no verify, no follow-ups), so the read races
// this timeout; losing the race resolves `undefined`, which suppresses
// spend-metric-based enforcement rather than delaying the answer.
const SPEND_REGISTRY_TIMEOUT_MS = 3_000;

/** Minimal registry shape for the spend-metric predicate. */
interface SpendRegistryFile {
  metrics?: Array<{ label?: unknown; label_en?: unknown; label_pt?: unknown; pillars?: unknown }>;
}

// Memoized per-DataSource "does pillar X carry a governed spend metric?"
// predicate over public/data/metrics/registry.json (the resolve_metric corpus).
// Resolves to undefined when the registry is unreadable OR too slow — the
// spend-metric path then contributes nothing to the investment grade (the
// screener path still does).
const spendPredicateCache = new WeakMap<DataSource, Promise<((pillar: string) => boolean) | undefined>>();
function getSpendMetricExists(data: DataSource): Promise<((pillar: string) => boolean) | undefined> {
  let p = spendPredicateCache.get(data);
  if (!p) {
    p = (async () => {
      try {
        const timeout = new Promise<undefined>((resolve) => {
          const t: unknown = setTimeout(() => resolve(undefined), SPEND_REGISTRY_TIMEOUT_MS);
          // Don't hold the process (or a test runner) open for the timeout.
          (t as { unref?: () => void } | null)?.unref?.();
        });
        const file = await Promise.race([data.readJson<SpendRegistryFile>("metrics/registry.json"), timeout]);
        if (!file || !Array.isArray(file.metrics)) return undefined;
        const spendPillars = new Set<string>();
        for (const m of file.metrics) {
          if (!m || typeof m !== "object") continue;
          const labels = [m.label, m.label_en, m.label_pt].filter((l): l is string => typeof l === "string");
          if (!labels.some((l) => SPEND_LABEL_RE.test(l))) continue;
          if (Array.isArray(m.pillars))
            for (const pl of m.pillars) if (typeof pl === "string") spendPillars.add(pl.toLowerCase());
        }
        return (pillar: string) => spendPillars.has(pillar.toLowerCase());
      } catch {
        return undefined;
      }
    })();
    spendPredicateCache.set(data, p);
  }
  return p;
}

/** Minimal shape of the Anthropic streaming client the loop depends on. The
 *  default uses the real SDK; tests inject a scripted fake (see
 *  tests/chat-loop.test.ts) to exercise the loop without a network call. */
export interface ChatStreamLike {
  on(event: "text", cb: (delta: string) => void): unknown;
  finalMessage(): Promise<Anthropic.Message>;
}
/** Per-request options threaded to the SDK — carries the AbortSignal so a closed
 *  client tab (or a per-round timeout) aborts the in-flight model request and its
 *  `finalMessage()` wait. The real SDK's `stream(body, options)` accepts this as
 *  `RequestOptions`; scripted test fakes simply ignore it. */
export interface ChatStreamOptions {
  signal?: AbortSignal;
}
export interface ChatClientLike {
  messages: { stream(params: Anthropic.MessageStreamParams, options?: ChatStreamOptions): ChatStreamLike };
}

export interface RunChatDeps {
  data: DataSource;
  apiKey: string;
  /** Ordered failover chain (api/chat.ts / dev middleware pass
   *  `providerChainForRequest(parsed.model)` so a composer selection is
   *  honored). Omitted → resolved from env here via
   *  `providerChainForRequest(req.model)`. Ignored when `createClient` is
   *  injected: a scripted test client is a single fixed target with nothing
   *  to fail over to. */
  providers?: ChatProvider[];
  /** Override the client (tests). Defaults to the real Anthropic SDK. */
  createClient?: (apiKey: string) => ChatClientLike;
  /** Override the wall-clock budget in ms (tests only — lets the budget-cutoff
   *  paths run in milliseconds instead of 100s). Defaults to OVERALL_BUDGET_MS. */
  budgetMs?: number;
  /** Override the answer reserve in ms (tests). Defaults to ANSWER_RESERVE_MS,
   *  capped at 30% of the budget so tiny test budgets keep their shape. */
  answerReserveMs?: number;
  /** Generate Haiku follow-up suggestions after the answer. Default true;
   *  set false in tests to avoid the auxiliary network call. */
  followups?: boolean;
  /** Override the follow-up generator (tests): lets a test observe the `followups`
   *  event without a network call, since generateFollowups builds its own client
   *  internally (so deps.createClient can't reach it). Defaults to the real call. */
  makeFollowups?: typeof generateFollowups;
  /** Eval-only observer: fires after each tool executes with the EXACT result
   *  the model will see next. Inert in production — only the faithfulness eval
   *  (scripts/chat-faithfulness.ts) passes it, to judge each cited claim against
   *  the evidence actually retrieved. Must not throw. */
  onTool?: (ev: { name: string; input: unknown; result: unknown; citations: ChatCitation[] }) => void;
  /** Browser PostHog distinct_id / session id, forwarded as opaque headers. */
  identity?: AnalyticsIdentity;
  /** Account history (PR C). `begin()` runs before the stream opens and its
   *  result rides `done.conversationId`; `complete()` runs in `finally` and,
   *  when it persisted, replaces the Redis question/turn logs for this turn.
   *  Absent → the pre-history behaviour, byte for byte. */
  persist?: TurnPersistence;
  /** Override the Haiku title generator (tests). Runs only when `persist.begin()`
   *  reported a NEW conversation, concurrently with the follow-ups call. */
  makeTitle?: typeof generateTitle;
}

export class ChatConfigError extends Error {}
export class ChatBadRequest extends Error {}

/** Validate + clamp the untrusted request body. Throws ChatBadRequest. */
export function parseChatRequest(body: unknown): ChatRequest {
  if (!body || typeof body !== "object") throw new ChatBadRequest("missing body");
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.messages) || b.messages.length === 0)
    throw new ChatBadRequest("messages must be a non-empty array");

  const messages: ChatRequestMessage[] = [];
  for (const raw of b.messages.slice(-MAX_HISTORY_TURNS)) {
    if (!raw || typeof raw !== "object") continue;
    const m = raw as Record<string, unknown>;
    const role = m.role === "assistant" ? "assistant" : "user";
    const content = typeof m.content === "string" ? m.content.slice(0, MAX_MESSAGE_CHARS) : "";
    if (content.trim()) messages.push({ role, content });
  }
  if (!messages.length || messages[messages.length - 1].role !== "user")
    throw new ChatBadRequest("last message must be a non-empty user turn");

  const lang: ChatLang =
    b.lang === "en" || b.lang === "pt" ? b.lang : "es";

  const ctxRaw = (b.context ?? {}) as Record<string, unknown>;
  const context = {
    // Route is a path-shaped hint (`/atlas`, `/pais/BRA`) — validate its charset,
    // not just its length. detectGap copies it into the durable gap ticket, so a
    // free-text route would let a hostile client smuggle up to 120 chars of
    // arbitrary text (spam/phishing) into the backlog; a path-shaped guard drops
    // anything that is not a leading-slash path. Same posture as generation_id.
    route:
      typeof ctxRaw.route === "string" && /^\/[A-Za-z0-9/_.-]{0,119}$/.test(ctxRaw.route)
        ? ctxRaw.route
        : undefined,
    country:
      typeof ctxRaw.country === "string" && /^[A-Za-z]{3}$/.test(ctxRaw.country)
        ? ctxRaw.country.toUpperCase()
        : undefined,
    parameter:
      typeof ctxRaw.parameter === "string" && /^[a-z0-9-]{2,40}$/.test(ctxRaw.parameter)
        ? ctxRaw.parameter
        : undefined,
  };

  // The thorough (`full`) answer is the DEFAULT, so an absent, retired
  // ("normal"), or unrecognized mode resolves to "full". Explicit "brief"
  // stays available for API callers. "expand" remains an alias of "full".
  const rawMode = typeof b.mode === "string" ? b.mode : "";
  const mode: ChatMode =
    rawMode === "briefing"
      ? "briefing"
      : rawMode === "brief"
        ? "brief"
        : "full";
  const corpusOnly = b.corpusOnly === true;

  // Join key for the private question log ↔ PostHog `chat_query`. Constrained to
  // an opaque token charset and length so a hostile client cannot smuggle
  // arbitrary text (or a second question) into the log through this field.
  const rawGen = typeof b.generation_id === "string" ? b.generation_id.trim() : "";
  const generation_id = /^[A-Za-z0-9._-]{1,64}$/.test(rawGen) ? rawGen : undefined;

  // Composer model selector — allowlisted OpenRouter slugs only; anything else
  // is dropped so a hostile client cannot steer traffic to an arbitrary model.
  const model = resolveChatModel(b.model);

  // Account history (PR C): opaque id charset, length-bounded. Authorization is
  // NOT decided here — persist.ts re-checks ownership and falls back to a new
  // conversation, so a forged value can never append to another user's thread.
  const rawConv = typeof b.conversationId === "string" ? b.conversationId.trim() : "";
  const conversationId = /^[A-Za-z0-9_-]{8,64}$/.test(rawConv) ? rawConv : undefined;

  return {
    messages,
    lang,
    context,
    mode,
    corpusOnly,
    ...(generation_id ? { generation_id } : {}),
    ...(model ? { model } : {}),
    ...(conversationId ? { conversationId } : {}),
  };
}

function sse(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** Secret-free sub-classification of an upstream APIError for the SSE `error`
 *  event. Derived from HTTP status (and connection-class errors with no
 *  status) plus a short scrubbed `detail` from the provider body so a single
 *  reproduction distinguishes "invalid key" from "Cloudflare denied" without
 *  reading Vercel logs. */
export function classifyUpstream(e: InstanceType<typeof Anthropic.APIError>): {
  reason: NonNullable<SseErrorEvent["reason"]>;
  status?: number;
  detail?: string;
} {
  const status = typeof e.status === "number" ? e.status : undefined;
  const detail = scrubUpstreamDetail(e);
  const withDetail = detail ? { detail } : {};
  // Cloudflare / WAF denials arrive as 403 with a security-policy body — they
  // are NOT a bad key, and "fix the credential" copy would send the operator
  // on a wild goose chase. Route them to unavailable (retry may help; rotating
  // the key will not).
  if (status === 403 && detail && /security policy|access denied|cloudflare|cf-ray|bot.?fight/i.test(detail)) {
    return { reason: "unavailable", status, ...withDetail };
  }
  // An exhausted spend cap is a credits condition whatever status the gateway
  // picked. OpenRouter answers a VALID key past its per-key limit with 403
  // `permission_error: Key limit exceeded (total limit)` (2026-09-15: every
  // production turn, while the auth/key probe still returned 200). Calling that
  // "auth" told users the key was invalid or expired and sent the operator
  // rotating a credential that was fine; the fix is raising the cap / topping up.
  if ((status === 401 || status === 403) && detail && /key limit exceeded|insufficient credits|credit limit|spend(ing)? limit/i.test(detail)) {
    return { reason: "credits", status, ...withDetail };
  }
  if (status === 401 || status === 403) return { reason: "auth", status, ...withDetail };
  if (status === 402) return { reason: "credits", status, ...withDetail };
  // 408/429/5xx and connection/timeout errors (often status-less) are the
  // transient class where "retry shortly" is honest advice.
  if (status === undefined || status === 408 || status === 429 || status >= 500) {
    return { reason: "unavailable", ...(status !== undefined ? { status } : {}), ...withDetail };
  }
  // Remaining 4xx (400 invalid request, etc.) — not retryable as-is.
  return { reason: "upstream", status, ...withDetail };
}

/** Pull a short, secret-free phrasing out of an Anthropic/OpenRouter APIError.
 *  Prefers structured `error.message` / `error.type` on the body; falls back to
 *  a trimmed `e.message`. Scrubs anything key-shaped before it reaches the wire. */
export function scrubUpstreamDetail(e: InstanceType<typeof Anthropic.APIError>): string | undefined {
  const body = (e as { error?: unknown }).error;
  const parts: string[] = [];
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    const nested = b.error && typeof b.error === "object" ? (b.error as Record<string, unknown>) : null;
    for (const src of [nested, b]) {
      if (!src) continue;
      if (typeof src.type === "string") parts.push(src.type);
      if (typeof src.message === "string") parts.push(src.message);
      if (typeof src.code === "string" || typeof src.code === "number") parts.push(String(src.code));
    }
  }
  if (!parts.length && typeof e.message === "string") parts.push(e.message);
  let raw = parts.filter(Boolean).join(": ").replace(/\s+/g, " ").trim();
  if (!raw) return undefined;
  // Drop anything that looks like a bearer/api key before it can leave the server.
  raw = raw
    .replace(/sk-(?:or-v1-|ant-|proj-)?[A-Za-z0-9_-]{8,}/g, "[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/key[=:]\s*[A-Za-z0-9._-]{8,}/gi, "key=[redacted]");
  return raw.slice(0, 160) || undefined;
}

/** OpenRouter (and some Anthropic-Messages shims) reject `cache_control` when
 *  no routed endpoint supports Anthropic prompt caching / context management.
 *  That surfaces as a fast 400 and used to kill every turn with a bare
 *  `upstream` error. Any pre-answer 400 while the cache breakpoint is still on
 *  earns one strip-and-retry: a real schema/auth 400 fails again immediately
 *  (one wasted round), while a cache rejection recovers the product. Matching
 *  on `e.message` is unreliable — the SDK rebuilds message from status+body. */
function isCacheControlRejection(e: InstanceType<typeof Anthropic.APIError>): boolean {
  return e.status === 400;
}

/** Volatile per-request context goes in the latest user turn (after the cached
 *  prefix), never in the system prompt — keeps the cache prefix byte-stable. */
function withContext(messages: ChatRequestMessage[], req: ChatRequest): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = messages.map((m) => ({ role: m.role, content: m.content }));
  const ctx = req.context ?? {};
  const hints: string[] = [];
  if (ctx.country) {
    hints.push(`country=${ctx.country}`);
    hints.push(
      `page_country=${ctx.country}: bias first-round tools to this ISO3 unless the question names a different country or asks about the region as a whole; pass country=${ctx.country} on get_parameter_data, search_corpus, get_dataset, find_pilots, recommend_action`,
    );
  }
  if (ctx.parameter) hints.push(`parameter=${ctx.parameter}`);
  hints.push(`reply_language=${req.lang}`);
  // First user turn of the thread → prompt.ts clarify-back decides: a
  // decision-scoped opener is answered first, and only a materially
  // under-specified one clarifies. Count only role=user messages so a prior
  // assistant clarify does not clear the flag mid-opener.
  const userTurns = messages.filter((m) => m.role === "user").length;
  if (userTurns <= 1) hints.push("first_question=true");
  const last = out[out.length - 1];
  if (last && typeof last.content === "string") {
    last.content = `${last.content}\n\n[context: ${hints.join(" ")}; resolve names via the catalog]`;
  }
  return out;
}

export async function runChat(req: ChatRequest, deps: RunChatDeps): Promise<ReadableStream<Uint8Array>> {
  const startedAt = Date.now();
  // Failover chain: the primary answers every request; the other configured
  // providers stand by for a pre-answer upstream failure (see the round catch
  // below). An injected test client pins a single target — no chain. A chain
  // that resolves empty (mis-set env the caller didn't gate on) falls back to
  // the legacy single-client path so behavior is unchanged for those callers.
  // A selected allowlisted model pins the chain to OpenRouter (overrides
  // sovereign). Injected test clients / explicit deps.providers skip this.
  const chain: ChatProvider[] = deps.createClient
    ? []
    : deps.providers ?? providerChainForRequest(req.model);
  let providerIdx = 0;
  let active: ChatProvider | undefined = chain[0];
  let client: ChatClientLike = deps.createClient
    ? deps.createClient(deps.apiKey)
    : active
      ? active.createClient()
      : createChatClient(deps.apiKey);
  // Model ids are provider-namespaced (`anthropic/claude-sonnet-4.6` via
  // OpenRouter vs `claude-sonnet-4-6` direct), so the model MUST re-resolve
  // with the client on every failover — hence `let`, not `const`.
  let model = active ? active.answerModel() : answerModel();
  // Answer tier. "full" (the default) is the thorough first-shot answer;
  // "brief" is the explicit short tier; "briefing" is the Deep Briefing
  // deliverable, which needs a broader retrieval budget and more output tokens.
  const mode: ChatMode = req.mode ?? "full";
  const briefing = mode === "briefing";
  // Does this question serve a financing decision? Deterministic, derived
  // server-side from the last user turn (parseChatRequest guarantees the last
  // turn is a user turn), so there is no new wire field and no client change.
  // Computed for EVERY mode (the classifier is a pure regex pass, no latency):
  // brief restores the money read its tier dropped, full reshapes it into the
  // Money / ticket / counterpart subsection, and briefing ignores the flag
  // (its fixed section list already carries the money read). modeBlock owns
  // that per-mode decision.
  const dfi = detectDfiIntent(req.messages[req.messages.length - 1]?.content ?? "").dfi;
  const system = await buildSystemPrompt(deps.data, { mode, dfi });
  const { rounds: maxRounds, tokens: maxTokens } = MODE_LIMITS[mode] ?? MODE_LIMITS.full;
  // Source scope: in corpus-only mode the external web tools are withheld
  // entirely, so the model can answer ONLY from the verified corpus (or decline).
  const tools = req.corpusOnly ? CHAT_TOOLS.filter((t) => !isExternalTool(t.name) && !isPerplexityTool(t.name)) : CHAT_TOOLS;
  const lang: ChatLang = req.lang ?? "es";
  const convo = withContext(req.messages, req);

  // ── Private question log ────────────────────────────────────────────────────
  // Fired HERE, before the stream opens, rather than next to the gap ticket at
  // the end. Two reasons: every turn gets logged including the ones that abort,
  // error or get refused (exactly the turns worth studying), and nothing is
  // added to the terminal `done` path. Fire-and-forget — `recordQuestion` is
  // timeout-raced and never throws, and the `.catch` is belt-and-braces so an
  // unexpected rejection can never surface as an unhandled rejection.
  //
  // This store keeps the user's words; the PUBLIC backlog still never does (see
  // `sanitizeTicket` in server/backlog/gaps.ts, untouched). The two live under
  // different keys and different read paths on purpose.
  //
  // Account history (PR C): open (or create) the conversation and store the
  // user turn BEFORE the stream, so `done` can carry the id. begin() never
  // throws and races its own deadline; the belt-and-braces catch covers a
  // non-conforming injected implementation. Only an unpersisted turn goes to
  // the anonymous Redis question log — once a message row exists, that log
  // stops being written (spec §5.1).
  const begun = deps.persist ? await deps.persist.begin().catch(() => null) : null;
  if (!begun) {
    void recordQuestion({
      question: req.messages[req.messages.length - 1]?.content ?? "",
      lang,
      mode,
      ...(req.context?.country ? { country: req.context.country } : {}),
      ...(req.context?.parameter ? { pillar: req.context.parameter } : {}),
      ...(req.context?.route ? { route: req.context.route } : {}),
      ...(req.generation_id ? { generation_id: req.generation_id } : {}),
    }).catch(() => {
      /* the question log is an enrichment, never a failure mode for the answer */
    });
  }

  // A closed client tab (ReadableStream.cancel) or an exhausted time budget aborts
  // this controller; its signal is threaded into every model turn so the in-flight
  // request + its finalMessage() wait unwind, and the loop checks `aborted` before
  // each new round/tool/followup so no further model, tool, or Haiku work runs.
  const ac = new AbortController();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      // Enqueue guarded: after a client cancel the controller is torn down and
      // enqueue throws — swallow it so an abort never surfaces as an error.
      const enc = (event: string, data: unknown) => {
        try {
          controller.enqueue(sse(event, data));
        } catch {
          /* controller closed (client disconnected) — drop */
        }
      };
      const budgetMs = deps.budgetMs ?? OVERALL_BUDGET_MS;
      const deadline = Date.now() + budgetMs;
      const answerReserveMs = deps.answerReserveMs ?? Math.min(ANSWER_RESERVE_MS, Math.floor(budgetMs * 0.3));
      // Set once the remaining clock falls under the answer reserve: every
      // later round is a no-tools answer round (see ANSWER_RESERVE_MS).
      let forceAnswer = false;

      // Case-insensitive for the same reason `returnedIds` is: the model upcases
      // ISO tails (`icr-BRA`). This set is now the judge of whether an inline
      // marker may survive (see the reconciliation pass before `verify`), so an
      // exact-case Set would strip honest, chip-resolvable cites. The dedupe in
      // `flushCitations` becomes case-insensitive with it, which is correct —
      // two case-variants of one id are one citation.
      const emittedCitationIds = new CaseInsensitiveIdSet();
      // Every citation id ANY tool result carried — including ids embedded in
      // result payloads that never resolved to a citations.json record and so
      // were never emitted as chips. Grounding must judge the model against
      // what it could actually read out of tool results: if an id a tool
      // literally served counts as "hallucinated" just because the registry
      // lacks it, the correction pass fires on honest answers and the user can
      // end up seeing the model's acknowledgment instead of the answer.
      const returnedIds = new CaseInsensitiveIdSet();
      // The prompt licenses reusing any id "a tool result in THIS conversation
      // gave you" (grounding rule 2) and orders "never re-fetch what a tool
      // already returned in this conversation" — but requests are stateless and
      // the client resends only {role, content}. Without this seed, the honest
      // follow-up ("Resúmelo en tres líneas") that reuses turn-1 cites without
      // re-fetching had every id branded hallucinated, and the correction /
      // salvage pass then defaced a correct answer with `[?]` markers.
      // Harvest from ASSISTANT turns only (a [[cite:...]] token pasted into a
      // user message must never license itself); the harvest reads exactly the
      // clamped text the model re-reads, so licence and model view stay
      // symmetric. A client fabricating assistant history only un-brands ids in
      // its own session — the server never mints citation records from this set.
      const priorTurnIds = new CaseInsensitiveIdSet();
      for (const m of req.messages) {
        if (m.role !== "assistant") continue;
        for (const id of collectHistoryCiteIds(m.content)) {
          priorTurnIds.add(id);
          returnedIds.add(id);
        }
      }
      // citation_id (lowercased) → EVERY source value observed behind it, for
      // value-level grounding (does the cited NUMBER match the source?). A
      // list, not first-write-wins: compute tools emit two endpoint values
      // under one id, and confirmValues must be able to match either.
      const sourceValues = new Map<string, number[]>();
      // Every external (web-…) citation any tool returned this turn — the gap
      // ticket's candidate primary sources (ACT-12). Bounded by the tool round
      // cap, so no clamp is needed here.
      const externalCitations: ChatCitation[] = [];
      // citation_id (lowercased) → the full citation record a tool returned
      // for it this turn. The post-answer first-use label assist reads source
      // + year from here; first-write-wins so a later duplicate can never
      // silently replace the record whose figures the model actually read.
      const citationRecords = new Map<string, ChatCitation>();
      const rememberCitationRecords = (citations: ChatCitation[]) => {
        for (const c of citations) {
          if (!c?.id) continue;
          const key = c.id.toLowerCase();
          if (!citationRecords.has(key)) citationRecords.set(key, c);
        }
      };
      // True once the model emitted a clarify fence: the fence may be rewritten
      // to prose by the normalizer below, so the FACT has to be carried, not
      // re-derived from the shipped text.
      let clarified = false;
      let totalInput = 0;
      let totalOutput = 0;
      let totalCacheRead = 0;
      let answerText = "";
      let refused = false;
      // True when the answer was cut short server-side — the model hit `max_tokens`
      // or the wall-clock budget forced a terminal answer / aborted streaming. Rides
      // the `done` event so the client shows a "truncada" affordance instead of
      // badging a stub as complete.
      let truncated = false;
      // Private full-turn log (learning). Accumulated across the loop; flushed
      // once in `finally` so aborted / errored / declined turns are kept too.
      const toolTrace: TurnToolTrace[] = [];
      let verifySnapshot: TurnVerifySummary | undefined;
      let followupsSaved: string[] | undefined;
      let turnStatus: "ok" | "error" | "declined" | "empty" | "aborted" = "ok";
      let turnErrorCode: string | undefined;
      let loggedCitationIds: string[] = [];
      // Account history (PR C): what complete() needs beyond answerText.
      let verifyEvent: SseVerifyEvent | undefined;
      let gapEvent: SseGapEvent | undefined;
      let generatedTitle: string | null = null;
      /** Every citation record flushed to the client this turn, in order —
       *  stored on the assistant row so a resumed thread re-renders its chips. */
      const persistedCitations: ChatCitation[] = [];
      // One self-correction is allowed: if the model's final answer cites an id
      // no tool returned, we feed the critique back and let it re-source or drop
      // the claim instead of shipping an unfaithful answer. Capped at one pass.
      let corrected = false;
      // One empty-answer retry is allowed per request: a terminal turn that
      // yields nothing shippable gets a second attempt (on the next provider
      // when there is one) instead of conceding to `error: empty` on the spot.
      let emptyRetried = false;
      // One cache_control strip is allowed per request: OpenRouter (and some
      // Messages shims) 400 when no routed endpoint supports Anthropic prompt
      // caching. Retry the same round without the cache breakpoint rather than
      // failing the product over a cost optimization.
      let cacheControlDisabled = false;
      // Diagnostics for the empty-answer log line. `[chat] turn failed
      // code=internal msg=empty_answer` used to carry NO state, so a production
      // occurrence could not be attributed to any of the paths that produce it
      // (degenerate completion / reasoning fence / clarify fence / wall clock)
      // without re-deriving it from surrounding request timings. These two make
      // the next one readable off one log line.
      let roundsUsed = 0;
      let shapingEmptied = false;
      // The draft wiped by a correction pass, kept for the degenerate-revision
      // salvage below (the client discarded it on `revising`, so the server is the
      // only place it still exists), with the ids that made it ungrounded.
      let priorDraft = "";
      let priorUngrounded: string[] = [];
      // Completeness provenance (always on): classifies every executed tool and
      // the citation ids it returned by tool/dataset of origin. Feeds the
      // `done` enrichment telemetry, the deterministic pilots fallback, and the
      // (env-gated) completeness correction round. See completeness.ts.
      const tracker = createTracker();
      // Completeness correction state. `enriched` caps the correction at one
      // per request (surfaced as `corrected` in telemetry); `enrichBase` is the
      // accepted answer preserved VERBATIM (append-only protocol); `enriching`
      // marks the in-flight continuation, whose text must NOT stream live and
      // must never emit reset_text — the client's visible draft is exactly the
      // base answer and must survive no matter how the continuation ends.
      let enriched = false;
      let enrichBase = "";
      let enriching = false;

      const flushCitations = (citations: ChatCitation[]) => {
        const fresh = citations.filter((c) => c && c.id && !emittedCitationIds.has(c.id));
        if (!fresh.length) return;
        fresh.forEach((c) => emittedCitationIds.add(c.id));
        persistedCitations.push(...fresh);
        enc("citations", { items: fresh });
      };

      // Announce the active provider first so the client can badge sovereign mode
      // (query + corpus stay in-region) before any answer text streams. Re-emitted
      // on failover so the badge always names the host that actually answered.
      enc("provider", active ? active.info : activeProviderInfo());

      try {
        for (let round = 0; round <= maxRounds; round++) {
          // The client disconnected (tab closed): do no further model/tool/followup
          // work. The controller is already torn down by cancel(), so just stop.
          if (ac.signal.aborted) return;
          // Budget exhausted before this round could start → finalize whatever we
          // have as a truncated answer, never a generic error (which would wipe the
          // partial the client is reading).
          const remaining = deadline - Date.now();
          if (remaining <= 0) {
            // Budget died during the enrichment continuation: the base answer is
            // complete — keep it and never flag it truncated.
            if (enriching) {
              answerText = enrichBase;
              enriching = false;
            } else {
              truncated = true;
            }
            break;
          }

          roundsUsed = round + 1;
          // Under the answer reserve, stop gathering and answer now. The
          // enrichment continuation keeps its own protocol (its abort keeps the
          // complete base answer), so it is never forced.
          // Only once tools have returned something: a forced answer with no
          // tool results would be an ungrounded one.
          if (!enriching && toolTrace.length > 0 && remaining < answerReserveMs) forceAnswer = true;
          const lastRound = round === maxRounds || (forceAnswer && !enriching);
          // Text streamed THIS round only. The model often narrates before a
          // tool call ("Let me re-examine…", "I need to fetch detail records…");
          // that preamble is interstitial reasoning, not the answer. We stream it
          // live for responsiveness but keep it per-round so a round that ends in
          // a tool call can discard it instead of concatenating it into the final
          // answer. `answerText` only ever holds the accepted terminal turn.
          let roundText = "";
          let roundStreamedLive = false;
          // Never stream a reasoning fence live (ACT-14): once its opener
          // appears in the round's text, every further delta is held. The
          // terminal shaping (or the truncation path below) re-streams the
          // STRIPPED text, so the scratchpad never reaches the wire at all —
          // stripping only at the end still flashed it on screen first.
          let liveHeld = false;
          // Per-round dash sanitizer: every delta is scrubbed BEFORE both the
          // roundText accumulation and the wire, so server state and screen
          // always agree; the carry is flushed when the round's stream ends.
          const dashes = createDeltaSanitizer();

          // Abort this model turn on EITHER a client disconnect (ac) OR the
          // remaining time budget — so a silent provider stall can't hang past
          // maxDuration; whichever fires first unwinds stream()/finalMessage().
          // A gathering round (tools allowed) may only spend the clock ABOVE
          // the answer reserve; when that timer fires the round is dropped and
          // the next one answers from the tool results already in hand.
          // But a round with tools allowed is also where the model normally
          // writes its answer: if text is already flowing when the reserve
          // timer fires, the round is PROMOTED to a live answer round (its
          // text so far is flushed and the rest streams) and runs to the full
          // deadline. A round with no text or only a short preamble (generating
          // tool calls, or a stalled provider) is cut.
          // Like forcing, the cut only applies once tools have returned
          // something: a first round with no data keeps the plain budget path.
          const reserveCutMs = !lastRound && !enriching && toolTrace.length > 0 ? remaining - answerReserveMs : 0;
          const reserveAc = new AbortController();
          const reserveSignal = reserveCutMs > 0 ? reserveAc.signal : undefined;
          let promoted = false;
          const reserveTimer =
            reserveCutMs > 0
              ? setTimeout(() => {
                  if (roundText.trim().length < PROMOTE_MIN_CHARS) {
                    reserveAc.abort(Object.assign(new Error("answer reserve"), { name: "AbortError" }));
                    return;
                  }
                  promoted = true;
                  if (liveHeld || roundText.includes("```futuros:reasoning")) {
                    liveHeld = true; // the terminal shaping re-streams the stripped text
                  } else {
                    enc("text", { d: roundText });
                  }
                  roundStreamedLive = true;
                }, reserveCutMs)
              : undefined;
          const roundSignal = AbortSignal.any([
            ac.signal,
            AbortSignal.timeout(remaining),
            ...(reserveSignal ? [reserveSignal] : []),
          ]);

          let message: Anthropic.Message;
          try {
            const stream = client.messages.stream(
              {
                model,
                max_tokens: maxTokens,
                // Drop `cache_control` after a confirmed rejection — see
                // `cacheControlDisabled` / `isCacheControlRejection`. The
                // uncached shape is byte-identical otherwise so failover and
                // empty-answer retries keep working.
                system: cacheControlDisabled
                  ? [{ type: "text", text: system }]
                  : [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
                tools,
                // On the final allowed round, forbid further tools so the model must
                // answer with what it has rather than looping.
                tool_choice: lastRound ? { type: "none" } : { type: "auto" },
                messages: convo,
              },
              { signal: roundSignal },
            );

            stream.on("text", (delta) => {
              if (delta) {
                // May return "" while a split dash pattern is held in carry.
                const clean = dashes.push(delta);
                if (!clean) return;
                roundText += clean;
                // Tool-round narration is never user-facing. Stream live only on the
                // last allowed round (the model must answer); earlier rounds buffer
                // until we know they end in tool_use, then discard via reset_text.
                if (!enriching && (lastRound || promoted)) {
                  if (liveHeld || roundText.includes("```futuros:reasoning")) {
                    liveHeld = true; // held for the rest of the round; a reset_text re-syncs
                    return;
                  }
                  enc("text", { d: clean });
                  roundStreamedLive = true;
                }
              }
            });

            message = await stream.finalMessage();
            clearTimeout(reserveTimer);
            // A promoted round IS the answer: its text is on screen. If it still
            // ended asking for tools, drop those blocks (they would wipe the
            // answer and run inside the reserve) and treat it as terminal. The
            // blocks are removed from the message itself so no later path can
            // echo a tool_use without its tool_result.
            if (promoted && message.stop_reason === "tool_use") {
              message = {
                ...message,
                stop_reason: "end_turn",
                content: message.content.filter((b) => b.type !== "tool_use"),
              };
            }
          } catch (e) {
            clearTimeout(reserveTimer);
            // Our own abort. A closed client tab (ac) means no one is reading — stop
            // silently. The wall-clock budget/timeout firing mid-answer means we ran
            // out of time: keep whatever streamed (drop a cut-off viz fence), flag it
            // truncated, and fall through to a clean terminal `done` rather than a
            // generic error that would wipe the partial. A real error re-throws.
            if (ac.signal.aborted) return;
            if (isAbortLike(e) && reserveSignal?.aborted && !enriching) {
              // The gathering round hit the answer reserve. Its text was never
              // streamed (only final rounds stream live) and its tool_use blocks
              // are incomplete, so drop it whole and spend the reserve on the
              // answer. A failover/cache retry must not consume this either.
              console.error(
                `[chat] gathering round cut at answer reserve round=${round + 1} tools=${toolTrace.length}` +
                  ` elapsed_ms=${Date.now() - startedAt} provider=${active?.info.id ?? "default"}`,
              );
              forceAnswer = true;
              if (roundText.trim()) enc("reset_text", {});
              continue;
            }
            if (isAbortLike(e)) {
              // Continuation cut off mid-flight: drop the partial delta and keep
              // the complete base answer — nothing streamed, nothing to reset,
              // and the base was whole so `truncated` stays false.
              if (enriching) {
                answerText = enrichBase;
                enriching = false;
                break;
              }
              // The client saw the sanitized deltas streamed so far (all of
              // them, unless a reasoning opener started holding the stream);
              // fold in the sanitizer's carry before tidying the severed tail.
              // stripReasoningFence runs FIRST: a budget cut mid-scratchpad
              // used to ship the model's private reasoning as the answer, and
              // a dangling reasoning opener must drop to end-of-string before
              // stripDanglingFence can misread it as a cut-off viz block.
              const streamed = roundText;
              roundText += dashes.flush();
              const stripped = sanitizeDashes(
                tidyTruncatedTail(stripDanglingCite(stripDanglingFence(stripReasoningFence(roundText)))),
              );
              if (stripped) {
                if (roundStreamedLive) {
                  if (stripped !== streamed) {
                    enc("reset_text", {});
                    enc("text", { d: stripped });
                  }
                } else {
                  enc("text", { d: stripped });
                }
              }
              answerText = stripped;
              truncated = true;
              break;
            }
            // Provider failover: an upstream failure (connect/TTFB timeout, auth or
            // credits 4xx, 5xx after the SDK's own in-place retries — all APIError
            // subclasses; our own abort was already handled above) switches to the
            // next configured provider and retries the SAME round. Gated on this
            // round having streamed no text yet: every earlier round's interstitial
            // narration was already wiped client-side (`reset_text`/`revising`), so
            // an empty roundText means the visible draft is blank and a retry cannot
            // duplicate anything. Once tokens are on screen we never fail over — a
            // second provider re-streaming the answer would double the visible text.
            // `enriching` widens the gate: a continuation's text is suppressed
            // (never streamed live), so nothing is on screen to duplicate even
            // when roundText is non-empty — failing over there is always safe.
            //
            // Before consuming a failover slot, retry ONCE without `cache_control`
            // when OpenRouter (or a Messages shim) rejected the cache breakpoint —
            // that 400 is a request-shape issue, not a dead provider, and stripping
            // the cost optimization recovers the turn on the same host.
            if (
              e instanceof Anthropic.APIError &&
              !cacheControlDisabled &&
              isCacheControlRejection(e) &&
              (!roundText || enriching)
            ) {
              cacheControlDisabled = true;
              console.error(
                "[chat] pre-answer 400; retrying same round without prompt cache" +
                  ` provider=${active?.info.id ?? "default"} status=${e.status}` +
                  ` msg=${String(e.message ?? "").slice(0, 200)}`,
              );
              round -= 1;
              continue;
            }
            if (e instanceof Anthropic.APIError && (!roundText || enriching) && providerIdx + 1 < chain.length) {
              providerIdx += 1;
              active = chain[providerIdx];
              client = active.createClient();
              model = active.answerModel();
              enc("provider", active.info);
              round -= 1; // retry this round; a failover must not consume retrieval budget
              continue;
            }
            // Nothing left to fail over to, and the failure hit the ENRICHMENT
            // continuation: the base answer is already complete and accepted, so
            // an error here must never turn an accepted answer into a failed
            // request. Restore the base and finalize normally — same guard the
            // abort and refusal paths above apply.
            if (enriching) {
              answerText = enrichBase;
              enriching = false;
              break;
            }
            throw e;
          }
          // Round streamed to completion: flush the sanitizer's held suffix so
          // roundText (and the screen) carry the round's full sanitized text.
          {
            const tail = dashes.flush();
            if (tail) {
              roundText += tail;
              // A held stream is out of sync with the screen; the terminal
              // shaping's reset_text re-delivers everything, tail included.
              if (!enriching && !liveHeld) enc("text", { d: tail });
            }
          }
          totalInput += message.usage.input_tokens ?? 0;
          totalOutput += message.usage.output_tokens ?? 0;
          totalCacheRead += message.usage.cache_read_input_tokens ?? 0;

          if (message.stop_reason === "refusal") {
            // A refusal DURING the enrichment continuation must not wipe the
            // complete, already-accepted base answer — treat it as a degenerate
            // (empty) delta instead of a request-level refusal.
            if (enriching) {
              answerText = enrichBase;
              enriching = false;
              break;
            }
            refused = true;
            turnStatus = "declined";
            turnErrorCode = "declined";
            enc("error", { code: "declined", message: "request_declined" });
            break;
          }

          const toolUses = message.content.filter(
            (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
          );

          if (message.stop_reason !== "tool_use" || toolUses.length === 0 || lastRound) {
            // ── Enrichment-continuation terminal round: append-only protocol ──
            // The continuation's text is a DELTA, never a replacement. Validate
            // it (mark un-returned cite ids with the visible `[?]` + strip a
            // dangling fence; reject an empty / acknowledgment /
            // base-duplicating delta) and either append it as ONE text event —
            // the client's draft is exactly the base, so it appends cleanly —
            // or keep the base untouched. NO reset_text on any path. Citations
            // from the continuation's tool rounds already flushed via the
            // per-round flush below, before this text event.
            if (enriching) {
              enriching = false;
              let delta = stripReasoningFence(roundText);
              if (message.stop_reason === "max_tokens") delta = stripDanglingFence(delta);
              delta = markCiteIds(delta, verifyGrounding(delta, returnedIds).unverified_ids);
              delta = sanitizeDashes(stripDanglingFence(delta)).trim();
              if (!delta || isAckLike(delta) || duplicatesBase(delta, enrichBase)) {
                answerText = enrichBase; // degenerate delta — base survives verbatim
              } else {
                answerText = `${enrichBase}\n\n${delta}`;
                enc("text", { d: `\n\n${delta}` });
              }
              break;
            }
            // The model produced its final answer. It is exactly this terminal
            // round's text — any narration from earlier tool rounds was already
            // discarded client-side via `reset_text`, so it must not be carried
            // over here.
            answerText = roundText;
            // First-round answer without tools: nothing streamed live yet — flush once.
            if (!roundStreamedLive && answerText.trim() && !enriching) {
              const initial = stripReasoningFence(answerText);
              if (initial) {
                enc("text", { d: initial });
                roundStreamedLive = true;
              }
            }
            // ── Answer shaping (deterministic, before grounding) ────────────
            // (a) The private reasoning fence (ACT-14) belongs to a tool round
            //     and is wiped there; a model that opens its TERMINAL turn with
            //     one would ship its own scratchpad as the answer. Strip it
            //     unconditionally, in every mode and language.
            // (b) The clarify fence (ACT-16) grew to up to three
            //     clarifying-or-specifying questions; normalize it to the
            //     canonical shape (and to prose when no question carries
            //     options, so a client that cannot render an option-less block
            //     shows text instead of an empty bubble).
            // Both run BEFORE verifyGrounding, so what is verified, graded and
            // shipped is one and the same string. The raw text already streamed,
            // so re-stream when shaping changed it.
            if (hasClarifyFence(answerText)) clarified = true;
            {
              const shaped = normalizeClarifyFence(stripReasoningFence(answerText));
              if (shaped !== answerText) {
                enc("reset_text", {});
                if (shaped) enc("text", { d: shaped });
                if (answerText.trim() && !shaped.trim()) shapingEmptied = true;
                answerText = shaped;
              }
            }
            // ── Empty terminal answer: retry ONCE before conceding ───────────
            // Three ways to arrive here with nothing to ship, none of them the
            // wall clock: the provider returned a DEGENERATE completion
            // (`end_turn`, no content — OpenRouter does this when its upstream
            // is degraded), the terminal turn was wholly inside the private
            // ```futuros:reasoning fence (stripped, and it must stay stripped),
            // or its ```futuros:clarify block did not survive normalization.
            // The loop used to concede on the first one and ship
            // `error: internal/empty` — the user reads "No pude completar la
            // respuesta" while rounds and wall clock are still on the table.
            // Spend one — exactly one — extra round on it, preferring the NEXT
            // provider when the chain has one (an empty completion is a
            // provider-health signal, not a prompt problem). Safe by
            // construction: an empty answer never reached `enc("text")`, and a
            // shaping that emptied a draft already sent `reset_text`, so the
            // screen is blank and a retry cannot duplicate anything.
            if (
              !refused &&
              !emptyRetried &&
              !answerText.trim() &&
              round < maxRounds &&
              deadline - Date.now() >= EMPTY_ANSWER_RETRY_FLOOR_MS
            ) {
              emptyRetried = true;
              if (providerIdx + 1 < chain.length) {
                providerIdx += 1;
                active = chain[providerIdx];
                client = active.createClient();
                model = active.answerModel();
                enc("provider", active.info);
              }
              // A degenerate completion has NO content blocks, and the API
              // rejects both an empty assistant turn and two consecutive user
              // turns — so re-issue the identical conversation instead. When the
              // turn did carry text (a fence), echo it and name the problem.
              if (message.content.length) {
                convo.push({ role: "assistant", content: message.content });
                convo.push({ role: "user", content: EMPTY_ANSWER_RETRY_INSTRUCTION });
              }
              clarified = false;
              continue;
            }
            // Truncation: the model hit the output-token ceiling. Strip a dangling
            // ```futuros:viz fence BEFORE grounding — so the cut-off JSON neither
            // inflates the uncited-figure count nor renders as broken markdown —
            // flag it, and skip the correction pass below (a truncated draft's
            // "ungrounded" ids are a cutoff artifact, not a hallucination to
            // re-source; correcting it would just re-truncate). The dangling fence
            // already streamed live, so re-stream the cleaned text when it changed.
            if (message.stop_reason === "max_tokens") {
              truncated = true;
              const stripped = sanitizeDashes(tidyTruncatedTail(stripDanglingCite(stripDanglingFence(answerText))));
              if (stripped !== answerText) {
                enc("reset_text", {});
                enc("text", { d: stripped });
              }
              answerText = stripped;
            }
            const ungrounded = verifyGrounding(answerText, returnedIds).unverified_ids;
            // Grounding self-correction: if the answer cited an id no tool returned
            // (a hallucinated citation), give it ONE chance to re-source the figure
            // or drop the claim rather than shipping an unfaithful answer with only
            // a warning badge — self-correction, not just self-reporting. The
            // `revising` event tells the client a revision is coming; the client
            // keeps the prior draft visible until the replacement lands.
            // Same wall-clock floor as the enrichment gate below: a rewrite
            // started with less headroom gets severed by the budget and ships a
            // partial that only *looks* better grounded (it was cut before the
            // bad cite) — with too little time left, ship the complete draft
            // with its verify badge instead of gambling the whole answer.
            const correctionMinMs = briefing ? BRIEFING_CORRECTION_FLOOR_MS : CORRECTION_FLOOR_MS;
            if (
              !corrected &&
              !lastRound &&
              !truncated &&
              answerText.trim() &&
              ungrounded.length > 0 &&
              deadline - Date.now() >= correctionMinMs
            ) {
              corrected = true;
              priorDraft = answerText;
              priorUngrounded = ungrounded;
              enc("revising", { unverified_ids: ungrounded });
              convo.push({ role: "assistant", content: message.content });
              convo.push({
                role: "user",
                content:
                  `Stop. Your previous answer cited source id(s) [${ungrounded.join(", ")}] that no tool returned in this conversation, so those citations are invalid and must not appear. ` +
                  `Rewrite the FULL answer from scratch: for each affected figure, either call the right tool to re-source it (and cite the id that tool returns) or remove the figure together with its [[cite:...]] tag. ` +
                  `Every [[cite:id]] in the new answer must reuse an id a tool actually returned. ` +
                  `Respond with ONLY the rewritten answer (or tool calls) — never an acknowledgment of this instruction or a description of what you are about to do.`,
              });
              answerText = "";
              continue; // spend one round on the correction
            }
            // end_turn — answer accepted. If a grounding revision just landed
            // DEGENERATE (empty / acknowledgment / grounding not improved), stop
            // here: the post-loop salvage will restore the prior draft, and an
            // enrichment continuation would enrich text about to be replaced.
            if (corrected && priorDraft.trim()) {
              const t = answerText.trim();
              const revUngrounded = verifyGrounding(answerText, returnedIds).unverified_ids;
              if (!t || isRevisionAck(t) || revUngrounded.length >= priorUngrounded.length) break;
            }
            // ── Completeness correction round (env-gated, default ON) ────────
            // A substantive answer missing regulation / investment / pilots gets
            // ONE append-only continuation with tools re-enabled — ordered AFTER
            // the grounding correction, max one of each per request, and only
            // with ≥2 rounds of headroom and enough wall-clock left that the
            // continuation cannot eat the terminal `done`.
            if (!enriched && completenessCorrectionEnabled() && round + 2 <= maxRounds) {
              const minRemainingMs = briefing ? BRIEFING_CORRECTION_FLOOR_MS : CORRECTION_FLOOR_MS;
              if (deadline - Date.now() >= minRemainingMs) {
                const report = assessCompleteness(
                  answerText,
                  tracker,
                  { refused, truncated, mode, clarified },
                  await getSpendMetricExists(deps.data),
                );
                if (report.missing.length > 0) {
                  enriched = true;
                  enrichBase = answerText;
                  enriching = true;
                  enc("enriching", { missing: report.missing });
                  convo.push({ role: "assistant", content: message.content });
                  // The user's own words for the problem ride along, so the
                  // correction round's recommend_action / find_pilots calls rank
                  // pilots against THEIR problem instead of the pillar average
                  // (ACT-25).
                  convo.push({
                    role: "user",
                    content: buildCompletenessInstruction(report, req.messages[req.messages.length - 1]?.content),
                  });
                  continue; // spend the remaining rounds on the additions
                }
              }
            }
            break; // answer accepted (salvage runs after the loop)
          }

          // This round ends in a tool call, so anything the model streamed here
          // was interstitial "thinking out loud" preamble, not the answer. Tell
          // the client to drop the text it rendered live for this round so it can
          // never survive into the final message; the answer will stream fresh in
          // a later terminal round. During the enrichment continuation nothing
          // streamed live, so a reset_text would wrongly wipe the base answer.
          if (roundText.trim() && !enriching) enc("reset_text", {});

          // Echo the assistant turn (with tool_use blocks) into history.
          convo.push({ role: "assistant", content: message.content });

          // Execute every requested tool against the static corpus.
          const toolResults: Anthropic.ToolResultBlockParam[] = [];
          const roundCitations: ChatCitation[] = [];
          for (const tu of toolUses) {
            // Client disconnected mid-round: stop before running any more tools.
            if (ac.signal.aborted) return;
            // The wall-clock budget governs tool execution too, not just model
            // turns: external tools carry FIXED timeouts (12-20s each) that run
            // serially, so a tool_use round returned near the deadline could
            // legally stack minutes past the platform's maxDuration — a silent
            // kill mid-stream with no terminal `done`. The Messages protocol
            // still requires one result per tool_use, so an exhausted budget
            // downgrades the remaining tools to an is_error result the model
            // (and the next round's budget check) can wind down from.
            let outcome: ToolOutcome;
            const remainingMs = deadline - Date.now();
            // The web-research round (ACT-14) shares one wall clock with the
            // grounding self-correction and the completeness enrichment. An
            // external call costs up to 20s of fixed timeout plus the ~10s turn
            // that reads its result, so allowing one below WEB_TOOL_FLOOR_MS
            // would silently consume the 30s correction floor and ship an
            // unverified answer that merely looks complete. Refuse it instead,
            // with a result the model routes around: it still has the corpus.
            const isWebTool = isExternalTool(tu.name) || isPerplexityTool(tu.name);
            if (remainingMs <= 0 || (!enriching && toolTrace.length > 0 && remainingMs < answerReserveMs)) {
              // Under the answer reserve no further tool runs: the reserve is
              // the answer's, and the next round is forced to write it.
              outcome = { result: { error: "time budget exhausted; answer with the tool results you already have" }, citations: [], isError: true };
            } else if (isWebTool && remainingMs < WEB_TOOL_FLOOR_MS) {
              outcome = {
                result: {
                  error:
                    "external web research is not available this late in the turn: the remaining time budget is reserved for verifying and completing the answer. Answer from the corpus results you already have, and if the corpus genuinely lacks the data, say so and name the primary source that would close the gap.",
                },
                citations: [],
                isError: true,
              };
            } else {
              try {
                const lastQ = req.messages[req.messages.length - 1]?.content ?? "";
                outcome = await executeTool(
                  tu.name,
                  applyPageCountry(tu.name, tu.input, req.context?.country, lastQ),
                  deps.data,
                  lang,
                );
              } catch {
                // One throwing executor (a malformed baked file, an unexpected
                // payload shape) degrades to a tool-level error the model can
                // route around — never an outer-catch `internal` that discards
                // the whole turn. The external tools already prove the model
                // recovers from is_error results.
                outcome = { result: { error: "tool execution failed" }, citations: [], isError: true };
              }
            }
            // Emit the trace step AFTER execution so it can carry WHAT was found
            // (deterministic, from the real result) — the "show the working" signal.
            enc("tool", {
              name: tu.name,
              detail: describeToolCall(tu.name, tu.input),
              found: describeToolResult(tu.name, outcome.result, lang),
            });
            toolTrace.push({
              name: tu.name,
              detail: describeToolCall(tu.name, tu.input),
              found: describeToolResult(tu.name, outcome.result, lang),
              ...(outcome.isError ? { is_error: true } : {}),
            });
            roundCitations.push(...outcome.citations);
            // External (web-…) citations are the ONLY honest shortlist of
            // primary sources a gap ticket may name: a URL a tool actually
            // returned this turn, never a source recalled from memory (ACT-12).
            for (const c of outcome.citations) if (c?.external === true && c.url) externalCitations.push(c);
            // Record every id this result could teach the model — both the
            // resolved citations and any citation_id embedded in the payload.
            for (const c of outcome.citations) if (c?.id) returnedIds.add(c.id);
            for (const id of collectReturnedIds(outcome.result)) returnedIds.add(id);
            rememberCitationRecords(outcome.citations);
            // Harvest the ground-truth values behind each citation for value-level
            // verification of the figures the model will write.
            for (const { id, value } of collectSourceValues(outcome.result)) {
              const key = id.toLowerCase();
              const prev = sourceValues.get(key);
              if (prev) prev.push(value);
              else sourceValues.set(key, [value]);
            }
            // Completeness provenance — the SAME four values deps.onTool sees.
            // Guarded like the observer: the tracker must never break the stream.
            // ERRORED outcomes (throwing executor, exhausted budget) are NOT
            // recorded: a failed regulation call is not evidence that the corpus
            // has nothing, and recording it would grade the ingredient "n/a"
            // (enforcement suppressed) instead of "missing" (retried).
            if (!outcome.isError) {
              try {
                recordToolOutcome(tracker, tu.name, tu.input, outcome.result, outcome.citations);
              } catch {
                /* provenance is best-effort */
              }
            }
            if (deps.onTool) {
              try {
                deps.onTool({ name: tu.name, input: tu.input, result: outcome.result, citations: outcome.citations });
              } catch {
                /* observer must never break the answer stream */
              }
            }
            // A zero-record result goes to the model with an explicit note: the
            // emptiness now reaches GENERATION, not just the telemetry, the
            // backlog and the client chip. Wired here, at the ONE funnel every
            // tool_result flows through, so a tool added later cannot forget it.
            // isError rides along: it is the same gate recordToolOutcome sits
            // behind, so a failed call reads as "could not retrieve", never as
            // the corpus-absence note (which would license "Futuros no tiene
            // ese dato" over an outage or an argument typo).
            //
            // `outcome.result` itself is never mutated — recordToolOutcome,
            // collectReturnedIds and collectSourceValues above must keep seeing
            // the unmodified result. Only the copy on the wire is annotated.
            toolResults.push({
              type: "tool_result",
              tool_use_id: tu.id,
              content: JSON.stringify(annotateEmptyResult(tu.name, tu.input, outcome.result, outcome.isError === true)),
              ...(outcome.isError ? { is_error: true } : {}),
            });
          }

          // Flush this round's citations BEFORE the next text turn streams, so
          // [[cite:id]] chips resolve as soon as the answer renders.
          flushCitations(roundCitations);
          convo.push({ role: "user", content: toolResults });
        }

        // Degenerate-revision salvage — the server half of the non-destructive
        // revision protocol: guarantee the final answer is NEVER blank and NEVER
        // worse than the draft the correction wiped. The revision round can come
        // back (a) empty/whitespace, (b) as a bare acknowledgment of the critique
        // ("You're right, let me re-verify…" / "Entendido, voy a corregir…" and
        // their EN/PT forms, sometimes even quoting the disputed figures), or
        // (c) no better grounded than the prior draft. The client kept the prior
        // draft visible until `revising`, so in every such case restore it with
        // the invalid [[cite:id]] tags replaced by the visible `[?]` marker —
        // the rewrite the model was asked for, minus the false confidence a
        // silent strip would fake. Prefer the SEMANTIC "grounding not improved" signal over
        // phrase-matching: a genuine improvement (even an honest abstention that
        // re-grounds by DROPPING the bad figure) shrinks the ungrounded set,
        // reads as improved, and is kept.
        //
        // Runs AFTER the loop, not just on a terminal end_turn, because the
        // correction pass by construction adds a late extra round — the budget
        // paths are its likeliest exits: the wall clock can expire BEFORE the
        // revision round starts (answerText still empty) or ABORT it mid-stream
        // (shipping a partial ack fragment as the whole answer). Both break out
        // of the loop directly and must still restore the completed prior draft.
        // A refusal during the revision keeps its `declined` semantics untouched.
        if (!refused && corrected && priorDraft.trim()) {
          const t = answerText.trim();
          const ungrounded = verifyGrounding(answerText, returnedIds).unverified_ids;
          const groundingImproved = ungrounded.length < priorUngrounded.length;
          // A TRUNCATED rewrite is degenerate too: severed mid-stream it scores
          // "better grounded" only because the clock cut it before the bad cite
          // could appear — the complete prior draft always beats that partial.
          const degenerate = !t || truncated || isRevisionAck(t) || !groundingImproved;
          if (degenerate) {
            const restored = sanitizeDashes(markCiteIds(priorDraft, priorUngrounded));
            if (restored) {
              enc("reset_text", {});
              enc("text", { d: restored });
              answerText = restored;
              // priorDraft streamed fully in an earlier round, so the shipped
              // answer is complete even if the revision itself was cut short.
              truncated = false;
            }
          }
        }

        // ── Completeness: telemetry + deterministic pilots fallback ──────────
        // Recomputed AFTER the salvage / correction rounds so it grades the
        // answer actually shipped. Pure except the memoized registry read and
        // the (millisecond, baked-JSON) fallback tool execution. Skipped after a
        // client disconnect (nobody is reading) and on an empty answer (nothing
        // to grade — the empty case already surfaces as error:"empty" below,
        // and skipping keeps this block from touching the corpus at all).
        let enrichment: SseDoneEnrichment | undefined;
        // Kept outside the block so the gap ticket below can reuse the target
        // (country/pillar) the tracker derived, instead of re-deriving it.
        let finalTarget: { country?: string; pillar?: string } = {};
        let finalSubstantive = false;
        if (!ac.signal.aborted && answerText.trim()) {
          const report = assessCompleteness(
            answerText,
            tracker,
            { refused, truncated, mode, clarified },
            await getSpendMetricExists(deps.data),
          );
          finalTarget = report.target;
          finalSubstantive = report.substantive;
          let pilotsStatus: SseDoneEnrichment["pilots"] =
            report.pilots === "model" ? "model" : report.substantive ? "missing" : "n/a";
          // Deterministic pilots fallback (always on, zero model calls): a
          // substantive answer with no valid pilots close gets the slugs-only
          // block synthesized from slugs a pilots tool actually returned — the
          // "cómo mejorar" closing the user demanded, enforced. Gated on the
          // GRADE alone: `pilots === "model"` already means a parseable fence
          // names ≥1 slug a pilots tool returned, so the only fences that reach
          // here name invented/stale slugs — and ChatPilots renders those as
          // nothing (it drops every slug missing from the pilot index and
          // returns null when none survive). Suppressing the fallback on such a
          // fence shipped a substantive answer with no working closing at all.
          // Runs even on truncated answers (the base streamed; the block is tiny).
          if (answerText.trim() && report.substantive && report.pilots === "missing") {
            let slugs = [...tracker.returnedPilotSlugs].slice(0, 2);
            if (!slugs.length) {
              // No pilots tool ran this request: execute one server-side against
              // the baked corpus using the dominant country/pillar the tracker
              // derived — same executor, same deps, no model in the loop.
              const { country, pillar } = report.target;
              try {
                const fpInput = { ...(country ? { country } : {}), ...(pillar ? { parameter: pillar } : {}), limit: 3 };
                const fp = await executeTool("find_pilots", fpInput, deps.data, lang);
                recordToolOutcome(tracker, "find_pilots", fpInput, fp.result, fp.citations);
                // Emit them too. These server-side executions were tracked but
                // never flushed, so the synthesized pilots block shipped with no
                // sources — and now that markers are reconciled against the
                // emitted set, an unflushed citation would get its footnote
                // stripped instead of merely rendering unlinked.
                for (const id of collectReturnedIds(fp.result)) returnedIds.add(id);
                rememberCitationRecords(fp.citations);
                flushCitations(fp.citations);
                slugs = [...tracker.returnedPilotSlugs].slice(0, 2);
                if (!slugs.length && country && pillar) {
                  const raInput = { country, pillar };
                  const ra = await executeTool("recommend_action", raInput, deps.data, lang);
                  recordToolOutcome(tracker, "recommend_action", raInput, ra.result, ra.citations);
                  for (const id of collectReturnedIds(ra.result)) returnedIds.add(id);
                  rememberCitationRecords(ra.citations);
                  flushCitations(ra.citations);
                  slugs = [...tracker.returnedPilotSlugs].slice(0, 2);
                }
              } catch {
                /* fallback is best-effort — skip silently */
              }
            }
            const block = synthesizePilotsBlock(slugs);
            if (block) {
              const d = `\n\n${block}`;
              answerText += d;
              // Emitted as a text delta too, so the stream and final text agree.
              enc("text", { d });
              pilotsStatus = "synthesized";
            }
          }
          enrichment = {
            substantive: report.substantive,
            regulation: report.regulation,
            investment: report.investment,
            pilots: pilotsStatus,
            corrected: enriched,
            ingredients: report.ingredients,
          };
        }

        // ── Deterministic answer post-shaping (labels + money header) ───────
        // Two enforcement passes at the same layer as the cite salvage and the
        // pilots fallback, on the fully assembled answer and BEFORE the verify
        // block, so what is verified, logged and shipped is one string:
        //
        // (a) First-use citation label assist. Grounding rule 2 asks the model
        //     to pair every first-use [[cite:id]] with a human-readable source
        //     label + year; post-#826 critics still majority-flagged answers
        //     whose only pointer was the opaque slug. The handler holds the
        //     real citation records the tools returned, so the pairing is
        //     enforced from those records (and ONLY those records — an id with
        //     no source behind it is never dressed up).
        // (b) DFI money-header enforcement. FULL_DFI_BLOCK mandates the exact
        //     `### Dinero / ticket / contraparte` heading, but the post-#826
        //     remeasure found it on only 2 of 17 majority-flagged answers even
        //     when detectDfiIntent fired. When the flag is set and the full-
        //     mode answer lacks the heading (or a close variant), inject the
        //     honest-gap subsection: exact language-matched heading, three
        //     bullets admitting what the corpus does not hold, zero figures.
        //
        // Skipped for clarify turns (there is no answer to enforce) and after
        // refusal/disconnect like every other post-pass. The answer already
        // streamed, so a change re-streams via reset_text, the same protocol
        // the terminal shaping uses.
        if (!refused && !ac.signal.aborted && !clarified && answerText.trim()) {
          let shaped = assistCiteLabels(answerText, citationRecords);
          if (dfi && mode === "full") shaped = ensureMoneySection(shaped, lang);
          if (shaped !== answerText) {
            enc("reset_text", {});
            enc("text", { d: shaped });
            answerText = shaped;
          }
        }

        // ── Orphan-marker salvage + accounting ──────────────────────────────
        // Letter F removed CiteRef's syntheticCitation fallback: a marker with
        // no emitted catalog record now shows "Referencia no disponible". An id
        // that travelled inside a tool payload (or a prior-turn reuse) is still
        // HONEST — do not strip it — but if citations.json holds the real
        // record, emit it now so the chip resolves instead of dangling.
        // Remaining orphans (no catalog row) stay visible and are counted for
        // the verify / confidence signal; quietly deleting the text would trade
        // a visible warning for an invisible edit.
        let citationOrphans = 0;
        if (!refused && !ac.signal.aborted && answerText.trim()) {
          const citedIds = [
            ...new Set(
              [...answerText.matchAll(/\[\[cite:([a-zA-Z0-9_\-:.]+)\]\]/g)].map((m) => m[1]),
            ),
          ];
          const missing = citedIds.filter((id) => !emittedCitationIds.has(id));
          if (missing.length) {
            flushCitations(await resolveGlobal(deps.data, missing));
          }
          // A reused prior-turn id that still has no catalog row is not an
          // orphan for telemetry: its record lived in the client's session
          // registry from the turn that first returned it (and rehydrates from
          // sessionStorage / the share payload).
          citationOrphans = new Set(
            citedIds.filter((id) => !emittedCitationIds.has(id) && !priorTurnIds.has(id)),
          ).size;
        }

        // Deterministic grounding verification (no extra model call): every
        // [[cite:id]] the model emitted must be an id a tool actually returned.
        // Surfaces a traceability signal — and any unverified (hallucinated)
        // citation id — to the client as a per-answer trust badge.
        // Skipped after a disconnect: nobody is reading, and the raw enqueue
        // this block used to make would throw into the catch on a torn-down
        // controller (the guarded enc() swallows that race everywhere else).
        if (!refused && !ac.signal.aborted && answerText.trim()) {
          const fabricatedTerms = detectFinancialTerms(answerText);
          const v = {
            ...verifyGrounding(answerText, returnedIds),
            contradictions: countContradictions(answerText),
            ...confirmValues(answerText, sourceValues),
            ...(fabricatedTerms.length ? { fabricated_terms: fabricatedTerms } : {}),
            ...(citationOrphans ? { citation_orphans: citationOrphans } : {}),
          };
          verifySnapshot = {
            claims: v.claims,
            verified: v.traceable,
            ...(v.unverified_ids?.length ? { unverified_ids: v.unverified_ids } : {}),
            ...(typeof v.uncited_figures === "number" ? { uncited_figures: v.uncited_figures } : {}),
            ...(typeof v.contradictions === "number" ? { contradictions: v.contradictions } : {}),
            ...(fabricatedTerms.length ? { fabricated_terms: fabricatedTerms } : {}),
          };
          // The wire shape is what enc("verify", v) already sends the typed
          // client; the double cast spares a structural re-declaration here.
          verifyEvent = v as unknown as SseVerifyEvent;
          if (v.claims > 0 || v.uncited_figures > 0 || v.contradictions > 0 || fabricatedTerms.length > 0)
            enc("verify", v);
        }

        // Account history (PR C): ONE title call, only for a NEW conversation,
        // started here so it overlaps the follow-ups call below and never adds
        // latency to `done`. Any failure keeps the 60-char fallback title.
        const titlePromise: Promise<string | null> =
          begun?.isNew && !refused && !ac.signal.aborted && answerText.trim()
            ? (deps.makeTitle ?? generateTitle)({
                apiKey: deps.apiKey,
                ...(active ? { provider: active } : {}),
                question: req.messages[req.messages.length - 1]?.content ?? "",
                answer: answerText,
                lang,
              }).catch(() => null)
            : Promise.resolve(null);

        // Suggest follow-ups (cheap Haiku call) once we have a real answer — even on
        // a truncated one (the user still wants somewhere to go next, and the
        // wall-clock budget reserves ~20s under maxDuration for this bounded call).
        // Skip only when the client disconnected (no one is waiting) or the answer is
        // a refusal / empty (nothing to follow up on).
        if (!refused && deps.followups !== false && !ac.signal.aborted && answerText.trim()) {
          const lastUser = req.messages[req.messages.length - 1]?.content ?? "";
          const followups = await (deps.makeFollowups ?? generateFollowups)({
            apiKey: deps.apiKey,
            // The provider that actually answered — after a failover the primary
            // is dead, so follow-ups must run on the surviving host (and in its
            // model namespace), not on env-resolved defaults.
            ...(active ? { provider: active } : {}),
            question: lastUser,
            answer: answerText,
            lang,
          });
          if (followups.length) {
            followupsSaved = followups;
            enc("followups", { items: followups });
          }
        }

        generatedTitle = await titlePromise;
        if (generatedTitle && begun) enc("title", { conversationId: begun.conversationId, title: generatedTitle });

        // ── Automatic data-gap ticket (ACT-12) ──────────────────────────────
        // The detection signal was already computed on every request and thrown
        // away: `tracker.returnedEmpty` is a TRUE corpus-empty set (the handler
        // never records an is_error outcome, so an outage cannot masquerade as
        // "the corpus has nothing"). Turn it into a durable, deduplicated ticket
        // so "no tenemos ese dato" stops being ephemeral and becomes a known
        // unknown with a shortlist of primary sources attached. Best-effort by
        // construction: the store call is timeout-raced inside recordGap, and
        // any failure here must never cost the user their answer.
        if (!refused && !ac.signal.aborted && answerText.trim()) {
          try {
            const ticket = detectGap({
              tracker,
              question: req.messages[req.messages.length - 1]?.content ?? "",
              lang,
              target: finalTarget,
              route: req.context?.route,
              externalCitations,
            });
            if (ticket) {
              const stored = await recordGap(ticket);
              const gapPayload: SseGapEvent = {
                id: ticket.id,
                ...(ticket.country ? { country: ticket.country } : {}),
                ...(ticket.pillar ? { pillar: ticket.pillar } : {}),
                empty: ticket.empty,
                persisted: stored.persisted,
              };
              gapEvent = gapPayload;
              enc("gap", gapPayload);
            }
          } catch {
            /* the backlog is an enrichment, never a failure mode for the answer */
          }
        }

        // Empty terminal answer (not a refusal) → an honest error before `done`, so
        // the client renders its error+retry branch instead of a silent blank
        // bubble. Covers a model returning empty end_turn and a budget cutoff that
        // aborted before anything streamed — but only AFTER the one-shot retry
        // above has also come back empty, so reaching this line means the turn is
        // genuinely unanswerable rather than merely unlucky.
        //
        // The diagnostics are the point of the line: `truncated` separates the
        // wall-clock path from the model-output paths, `shaping_emptied` says the
        // model DID write something that the reasoning/clarify normalizers
        // removed, and rounds/tools/elapsed bound where in the loop it died.
        if (!refused && !answerText.trim()) {
          console.error(
            "[chat] turn failed code=internal msg=empty_answer" +
              ` rounds=${roundsUsed}/${maxRounds + 1} tools=${toolTrace.length}` +
              ` elapsed_ms=${Date.now() - startedAt} truncated=${truncated}` +
              ` shaping_emptied=${shapingEmptied} retried=${emptyRetried}` +
              ` provider=${active?.info.id ?? "default"} mode=${mode} lang=${lang}`,
          );
          turnStatus = "empty";
          turnErrorCode = "empty";
          enc("error", { code: "internal", message: "empty" });
        }

        // The product UI no longer offers Expand: first-shot answers already
        // run at `full`. The flag stays on the wire for an explicit brief so
        // an API client can still re-ask the same turn at `mode:"full"`.
        const expandable = mode === "brief" && finalSubstantive && !truncated && !clarified && !refused;

        loggedCitationIds = [...emittedCitationIds];

        enc("done", {
          usage: {
            input_tokens: totalInput,
            output_tokens: totalOutput,
            cache_read_input_tokens: totalCacheRead,
          },
          mode,
          ...(expandable ? { expandable: true } : {}),
          ...(truncated ? { truncated: true } : {}),
          ...(enrichment ? { enrichment } : {}),
          ...(begun ? { conversationId: begun.conversationId } : {}),
        });
      } catch (e) {
        const code =
          e instanceof Anthropic.RateLimitError
            ? "rate_limited"
            : e instanceof Anthropic.APIError
              ? "upstream"
              : "internal";
        // A failed turn leaves the platform at HTTP 200 (the error rides the SSE
        // stream), so without this line a user-visible failure is invisible in
        // Vercel logs — `--level error` comes back empty while the product is
        // broken. Log the classification and the upstream shape, never the
        // request or the key.
        console.error(
          `[chat] turn failed code=${code} kind=${(e as Error)?.name ?? "unknown"}` +
            (e instanceof Anthropic.APIError ? ` status=${e.status}` : "") +
            ` msg=${String((e as Error)?.message ?? e).slice(0, 300)}`,
        );
        turnStatus = "error";
        turnErrorCode = code;
        if (code === "upstream" && e instanceof Anthropic.APIError) {
          const classified = classifyUpstream(e);
          enc("error", { code, message: code, ...classified });
        } else {
          enc("error", { code, message: code });
        }
      } finally {
        // Full-turn private log for learning. Best-effort; never blocks close.
        // Aborted client tabs still land here (cancel → abort → early return → finally).
        if (ac.signal.aborted && turnStatus === "ok" && !answerText.trim()) {
          turnStatus = "aborted";
          turnErrorCode = turnErrorCode ?? "aborted";
        }
        const providerInfo = active ? active.info : undefined;
        const usage = {
          input_tokens: totalInput,
          output_tokens: totalOutput,
          cache_read_input_tokens: totalCacheRead,
        };

        // Account history (PR C): the assistant row is written AFTER `done` so
        // Postgres never sits between the reader and the answer; the client
        // already has everything. The await is bounded (persist.ts deadline)
        // and only delays the stream's close. A persisted turn emits
        // `persisted` (the client's "no retry needed" signal) and skips the
        // anonymous Redis turn log; anything else falls back to that log.
        let persisted = false;
        if (deps.persist && begun) {
          const completed = await deps.persist
            .complete({
              answer: answerText,
              citations: persistedCitations,
              ...(followupsSaved?.length ? { followups: followupsSaved } : {}),
              model,
              ...(providerInfo ? { provider: providerInfo.id, sovereign: providerInfo.sovereign } : {}),
              truncated,
              status: turnStatus,
              ...(turnErrorCode ? { errorCode: turnErrorCode } : {}),
              tools: toolTrace,
              ...(verifyEvent ? { verification: verifyEvent } : {}),
              ...(gapEvent ? { gap: gapEvent } : {}),
              usage,
              title: generatedTitle,
            })
            .catch(() => ({ persisted: false as const }));
          if (completed.persisted) {
            persisted = true;
            enc("persisted", { conversationId: begun.conversationId, seq: completed.seq });
          }
        }

        if (!persisted) {
          void recordTurn({
            question: req.messages[req.messages.length - 1]?.content ?? "",
            answer: answerText,
            lang,
            mode,
            ...(req.context?.country ? { country: req.context.country } : {}),
            ...(req.context?.parameter ? { pillar: req.context.parameter } : {}),
            ...(req.context?.route ? { route: req.context.route } : {}),
            ...(req.generation_id ? { generation_id: req.generation_id } : {}),
            model,
            ...(providerInfo ? { provider: providerInfo.id, sovereign: providerInfo.sovereign } : {}),
            ...(req.corpusOnly ? { corpus_only: true } : {}),
            tools: toolTrace,
            citation_ids: loggedCitationIds.length ? loggedCitationIds : [...emittedCitationIds],
            ...(verifySnapshot ? { verify: verifySnapshot } : {}),
            ...(followupsSaved?.length ? { followups: followupsSaved } : {}),
            truncated,
            clarified,
            usage,
            status: turnStatus,
            ...(turnErrorCode ? { error_code: turnErrorCode } : {}),
          }).catch(() => {
            /* turn log is an enrichment, never a failure mode for the answer */
          });
        }

        void emitChatAnalytics({
          req,
          lang,
          mode,
          model,
          ...(providerInfo ? { provider: providerInfo.id, sovereign: providerInfo.sovereign } : {}),
          question: req.messages[req.messages.length - 1]?.content ?? "",
          answer: answerText,
          status: turnStatus,
          ...(turnErrorCode ? { errorCode: turnErrorCode } : {}),
          usage,
          latencyMs: Date.now() - startedAt,
          identity: deps.identity,
        }).catch(() => {
          /* analytics is an enrichment */
        });

        // After a client cancel the controller is already closed — close() would
        // throw. Guard it so a disconnect never surfaces as an unhandled error.
        try {
          controller.close();
        } catch {
          /* already closed (client disconnected) */
        }
      }
    },
    // A closed client tab / aborted fetch makes the platform call cancel(). Abort
    // the shared controller so the in-flight model turn, its finalMessage() wait,
    // and any remaining rounds/tools/followups unwind at once instead of running
    // to completion and billing tokens for a response no one is reading.
    cancel() {
      ac.abort();
    },
  });
}
