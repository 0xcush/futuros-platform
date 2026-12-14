// Wire protocol shared between the chat API (server/, api/) and the SPA
// client (src/components/chat, src/store/chatStore). Type-only — safe to
// import from either side.

/** The UI locale tier — the three languages the SPA chrome ships in. This is
 *  NOT a cap on answer language: the assistant mirrors the language of the
 *  user's question, whatever it is (Dutch for Suriname, French/Kreyòl for
 *  Haiti, …), and follow-ups mirror the answer. The locale travels to the
 *  server only as the fallback for genuinely ambiguous input (the
 *  `reply_language` context hint, defined in server/chat/prompt.ts) and to
 *  localize tool-trace strings. */
export type ChatLang = "es" | "en" | "pt";

export interface ChatRequestMessage {
  role: "user" | "assistant";
  /** Plain text; assistant turns may contain [[cite:id]] tokens. */
  content: string;
}

export interface ChatPageContext {
  /** SPA pathname, e.g. /atlas or /pilotos/ai-tutor-arg-eeduc */
  route?: string;
  /** ISO3 of the country the user is currently looking at, if any. */
  country?: string;
  /** Parameter slug the user is currently looking at, if any. */
  parameter?: string;
}

/** Answer length/enforcement tier.
 *
 *  - `brief` — **the DEFAULT**. A concise executive/policy brief: the same block
 *    order and voice as a full answer (verdict → the few cited figures that
 *    settle it → one-line improvement close), just scoped to what a minister
 *    reads in 30 seconds. Only the pilots closing is server-enforced; the
 *    regulation and money-read continuations do NOT run, because they inflate a
 *    brief and were the mechanism that pushed an off-topic screener figure into
 *    every answer.
 *  - `full` — the expanded version of the SAME question. The client re-sends the
 *    identical turn with `mode:"full"` when the user presses "Expand"; the full
 *    answer contract (mandatory regulation frame, money read, precedent) and the
 *    completeness continuations apply.
 *  - `briefing` — Deep Briefing: a structured, board-ready long-form deliverable
 *    with its own prompt block, wider retrieval budget and 16k output ceiling.
 *
 *  Wire compatibility: the retired `"normal"` value is accepted by
 *  `parseChatRequest` and normalized to `"full"` (full IS the product default),
 *  and `"expand"` is accepted as an alias of `"full"`. Explicit `"brief"` stays
 *  on the wire for API callers that still want the short tier. */
export type ChatMode = "brief" | "full" | "briefing";

export interface ChatRequest {
  messages: ChatRequestMessage[];
  /** UI locale (fallback language only — see ChatLang). */
  lang?: ChatLang;
  context?: ChatPageContext;
  /** Answer tier — see ChatMode. Absent → "full". */
  mode?: ChatMode;
  /** true → answer ONLY from the verified corpus; the external web tools are
   *  withheld entirely (Perplexity "Choose Sources: Org Files only" stance). */
  corpusOnly?: boolean;
  /** Client-minted id for THIS turn. Its only job is to join the private
   *  question log (server/backlog/questions.ts) to the shape-only PostHog
   *  `chat_query` event, so the analytics pipeline never carries the user's
   *  words. Opaque, non-secret, and never used for authorization — a forged
   *  value can only mislabel its own row. */
  generation_id?: string;
  /** Allowlisted OpenRouter answer-model slug from the composer selector
   *  (`server/chat/models.ts`). When set, the request is forced onto OpenRouter
   *  with this model (overrides sovereign). Absent/invalid → provider-chain
   *  default. Follow-ups stay on Haiku. */
  model?: string;
  /** Account history: the conversation to append this turn to. Absent/null on
   *  the first turn (the server creates one lazily and returns its id on
   *  `done`). Validated to an opaque id charset; a value the user cannot edit
   *  never appends — the server opens a new conversation instead. */
  conversationId?: string;
}

/** The `futuros:clarify` fence contract (ACT-16).
 *
 *  The model may ask UP TO THREE short questions before answering, and only when
 *  the question is genuinely ambiguous or complex — never on a simple lookup.
 *  Questions are clarifying (which country? which metric?) OR **specifying**
 *  (let the user narrow the scope: "solo la frontera norte"), and a specifying
 *  question legitimately carries NO options.
 *
 *  The server normalizes every fence before it ships (server/chat/clarify.ts):
 *  - `questions` always holds the full ordered list (1-3 items).
 *  - `question`/`options` mirror the FIRST option-bearing question, so a client
 *    that only understands the legacy single-question shape still renders chips.
 *  - When NO question carries options the fence is replaced by plain prose, so a
 *    legacy client shows the questions as text instead of an empty bubble. */
export interface ChatClarifySpec {
  /** Legacy mirror of `questions[0]` (or the first option-bearing question). */
  question?: string;
  /** Legacy mirror of that question's options. Always ≥2 when present. */
  options?: string[];
  /** The full list, 1-3 items, in the order the model asked them. */
  questions?: Array<{
    question: string;
    /** 2-4 concrete choices. Absent = free-text specifying question. */
    options?: string[];
  }>;
}

/** Mirrors src/types/parameter Citation — the chat panel registers these
 *  into the app-wide citation registry so [[cite:id]] chips resolve. */
export interface ChatCitation {
  id: string;
  source: string;
  title: string;
  url: string;
  year?: number;
  /** Full ISO date when known (e.g. news articles). Prefer over year in UI. */
  date?: string;
  retrieved_at?: string;
  /** True for web_search / fetch_url results — rendered with an "external
   *  source" badge and never mixed with corpus citations. External ids are
   *  namespaced `web-…`. */
  external?: boolean;
}

/* ── SSE events (named events, JSON payloads) ─────────────────────────── */

export interface SseTextEvent {
  /** Incremental text delta of the assistant answer. */
  d: string;
}

export interface SseToolEvent {
  name: string;
  /** Compact human-readable summary of the tool input, e.g. "educación · PRY". */
  detail: string;
  /** What the tool found, derived from the real result, e.g. "8 resultados".
   *  Powers the "show the working" trace. Absent for count-less tools/errors. */
  found?: string;
}

export interface SseCitationsEvent {
  items: ChatCitation[];
}

/** Suggested follow-up questions, generated by a cheap Haiku call once the
 *  answer completes — turns one-shot Q&A into exploration. */
export interface SseFollowupsEvent {
  items: string[];
}

/** Deterministic per-answer grounding check, emitted once the answer is
 *  complete: how many cited claims trace to a source a tool actually returned,
 *  and any citation ids the model emitted that no tool returned (unverified).
 *  Powers the answer's "traceable" trust badge. */
export interface SseVerifyEvent {
  claims: number;
  traceable: number;
  sources: number;
  unverified_ids: string[];
  uncited_figures: number;
  /** Material figures inside cited claims — same unit as uncited_figures, so
   *  the client's "X/Y cifras con fuente" coverage stat compares like with
   *  like (claims counts UNITS, not figures, and must never be the numerator).
   *  Optional on the wire type only for persisted turns that predate it. */
  cited_figures?: number;
  /** Source contradictions the answer surfaced (contradiction viz blocks) —
   *  honest disagreement made visible rather than flattened. */
  contradictions: number;
  /** Value-level grounding: cited figures whose NUMBER matches the cited
   *  source's actual value, of those checkable. */
  values_confirmed: number;
  values_checked: number;
  /** Claims stating a financing term the corpus cannot hold — a rate, spread,
   *  tenor, grace period, concessionality grade or credit rating. The financing
   *  catalog carries none of those fields, so such a figure is unsourceable by
   *  construction and no tool could ever confirm it. Advisory: it caps the
   *  confidence chip rather than rewriting the answer. Optional on the wire for
   *  persisted turns that predate it. */
  fabricated_terms?: string[];
  /** Distinct inline [[cite:id]] markers for which NO citation record was ever
   *  emitted, so the chip can only have rendered from the client's synthetic
   *  fallback (reconstructed from the id string, sometimes a bare institution
   *  homepage). Measured, never silently stripped: an id that travelled inside a
   *  tool result is honest even without a registry record, and an unverified id is
   *  a signal the user should see rather than text that quietly vanishes. */
  citation_orphans?: number;
}

/** Emitted when the deterministic grounding check caught a hallucinated citation
 *  in the model's final answer and the loop is re-running it for one correction
 *  pass. Tells the client to discard the answer streamed so far so the revised
 *  answer replaces it in place. */
export interface SseRevisingEvent {
  /** The citation ids that no tool returned — the reason for the revision. */
  unverified_ids: string[];
}

/** Status of an ENFORCED answer ingredient (regulation / investment) —
 *  mirrors completeness.ts's IngredientStatus (kept inline so this wire
 *  contract stays self-contained for the client bundle). */
export type SseEnrichmentStatus = "cited" | "retrieved_uncited" | "missing" | "n/a";

/** Per-answer completeness telemetry riding the terminal `done` event —
 *  deterministic (server-side provenance + [[cite:]]/fence tokens, never
 *  answer-language matching). Observability first: clients may ignore it. */
export interface SseDoneEnrichment {
  /** The answer was a substantive data answer (≥2 cited ids, a core data tool
   *  ran, a dominant pillar was derivable, no clarify fence, not refused). */
  substantive: boolean;
  regulation: SseEnrichmentStatus;
  investment: SseEnrichmentStatus;
  /** "model" = the model closed with a valid futuros:pilots fence naming a
   *  returned slug; "synthesized" = the server appended the deterministic
   *  slugs-only fallback block; "missing" = substantive but no pilots close
   *  could be produced; "n/a" = not a substantive answer, nothing expected. */
  pilots: "model" | "synthesized" | "missing" | "n/a";
  /** True when the completeness correction round ran for this answer. */
  corrected: boolean;
  /** Discretionary ingredient classes (cases, personas, elections, …):
   *  cited / retrieved / absent. Reported, never enforced. */
  ingredients: Partial<Record<string, "cited" | "retrieved" | "absent">>;
}

/** Emitted when the terminal answer was substantive but missing required
 *  ingredient(s) (regulation / investment / pilots) and the loop is running ONE
 *  append-only enrichment continuation. Unlike `revising`, the client must NOT
 *  discard anything: the base answer stays and the additions arrive as a normal
 *  `text` delta. Informational — clients that don't know it ignore it. */
export interface SseEnrichingEvent {
  /** The missing ingredient kinds, e.g. ["investment", "pilots"]. */
  missing: string[];
}

/** Emitted once, right before `done`, when the corpus came back EMPTY for what
 *  the user asked and the server recorded a structured data-gap ticket (ACT-12).
 *  The answer says so in prose; this event lets the client link the gap to the
 *  public backlog (`GET /api/backlog`). Clients that don't know it ignore it. */
export interface SseGapEvent {
  /** Stable dedupe id — the same question shape re-raises the same ticket. */
  id: string;
  /** ISO3 / pillar slug the retrieval was aimed at, when derivable. */
  country?: string;
  pillar?: string;
  /** The tool keys whose call came back with nothing (e.g. "get_dataset:regulation"). */
  empty: string[];
  /** True when the ticket reached the durable store (Upstash). false → the gap
   *  was detected and reported but only held in this instance's memory. */
  persisted: boolean;
}

export interface SseDoneEvent {
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number };
  /** The tier that produced this answer (echoes the normalized request mode). */
  mode?: ChatMode;
  /** True when a longer, fully-enforced version of THIS answer is available:
   *  re-send the identical turn with `mode:"full"`. Set only on a substantive
   *  explicit brief that was not truncated and did not end in a clarify-back.
   *  The product UI no longer surfaces an Expand control; first-shot answers
   *  already run at `full`. */
  expandable?: boolean;
  /** True when the answer was cut short server-side — the model hit the output
   *  token ceiling (`stop_reason: "max_tokens"`) or the wall-clock budget forced a
   *  terminal answer. The client renders a "respuesta truncada — reintentar"
   *  affordance and never stamps a truncated stub as a complete, verified answer. */
  truncated?: boolean;
  /** Completeness telemetry for this answer. Absent after a client disconnect
   *  or when no answer text survived (the empty case rides error:"empty"). */
  enrichment?: SseDoneEnrichment;
  /** Account history: the conversation this turn was recorded in. Absent when
   *  the caller has no session or the history store is unconfigured/down. */
  conversationId?: string;
}

export interface SseErrorEvent {
  code: "bad_request" | "rate_limited" | "upstream" | "internal" | "not_configured" | "declined";
  message: string;
  /** Secret-free sub-classification of an `upstream` failure, derived purely from
   *  the HTTP status: "auth" (401/403 — bad/expired key), "credits" (402 — account
   *  out of credits), "unavailable" (5xx / connection / timeout). Lets the client
   *  show honest per-cause copy (only "retry" when a retry could actually succeed)
   *  and makes the real cause visible from a single reproduction. Never contains
   *  key material or request bodies. */
  reason?: "auth" | "credits" | "unavailable" | "upstream";
  /** Upstream HTTP status code (e.g. 401, 402, 429, 529) when known — non-secret. */
  status?: number;
  /** Short, secret-free upstream error phrasing (e.g. OpenRouter/Anthropic
   *  `error.message` / `error.type`), capped and scrubbed of key-shaped tokens.
   *  Lets a single reproduction distinguish "invalid key" from "Cloudflare
   *  denied" / "payment required" without reading Vercel logs. */
  detail?: string;
}

/** Emitted once at stream start: which provider is answering and whether inference
 *  runs on a sovereign/in-region host. Drives the chat "sovereign mode" badge. */
export interface SseProviderEvent {
  id: "sovereign" | "openrouter" | "anthropic";
  sovereign: boolean;
  inRegion?: boolean;
  model: string;
}

/* ── Persisted history ─────────────────────────────────────────── */

/** Per-message render/learning metadata, stored in the `message.viz` jsonb
 *  column. The spec names that column for viz payloads and is silent on where
 *  verification, provider and tool traces live; this is the one place they
 *  live, so a resumed thread re-renders with its trust badge and trace.
 *  User turns carry the request context; assistant turns carry the outcome. */
export interface MessageMeta {
  lang?: ChatLang;
  mode?: ChatMode;
  context?: ChatPageContext;
  corpus_only?: boolean;
  verification?: SseVerifyEvent;
  provider?: SseProviderEvent["id"];
  sovereign?: boolean;
  tools?: Array<{ name: string; detail: string; found?: string }>;
  gap?: SseGapEvent;
  status?: "ok" | "error" | "declined" | "empty" | "aborted";
  error_code?: string;
  usage?: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number };
}

/** Body of `POST /api/conversations/:id/messages` (and the optional `turn` of
 *  `POST /api/conversations`): the client's one-shot persistence retry. The
 *  `generation_id` is the idempotency key — the same payload twice yields the
 *  same rows. */
export interface PersistTurnPayload {
  generation_id: string;
  lang?: ChatLang;
  mode?: ChatMode;
  context?: ChatPageContext;
  corpus_only?: boolean;
  user: { content: string };
  assistant?: {
    content: string;
    citations?: ChatCitation[];
    followups?: string[];
    model?: string;
    truncated?: boolean;
    meta?: MessageMeta;
  };
}

/** One row of `GET /api/conversations`. */
export interface ConversationSummary {
  id: string;
  title: string;
  visibility: "private" | "org";
  organization_id: string | null;
  owner_user_id: string | null;
  /** True when the requesting user may edit/delete (owner, or org owner/admin). */
  mine: boolean;
  last_message_at: string;
  created_at: string;
}

/** One message of `GET /api/conversations/:id`, ordered by `seq`. */
export interface ConversationMessage {
  id: string;
  seq: number;
  role: "user" | "assistant";
  content: string;
  citations: ChatCitation[];
  followups: string[];
  generation_id: string | null;
  model: string | null;
  truncated: boolean;
  meta: MessageMeta | null;
  created_at: string;
}

/** Emitted AFTER `done`, once the turn's rows are in Postgres. Its absence is
 *  what tells the client to retry persistence once. */
export interface SsePersistedEvent {
  conversationId: string;
  /** seq of the last row written this turn (assistant when it exists). */
  seq: number;
}

/** Emitted before `done` on the FIRST answer of a conversation only: the
 *  Haiku-generated title that replaces the 60-char fallback. */
export interface SseTitleEvent {
  conversationId: string;
  title: string;
}
