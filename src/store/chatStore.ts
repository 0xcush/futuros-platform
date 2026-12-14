import { create } from "zustand";
import type { ChatCitation, ChatMode, ChatPageContext, SseGapEvent, SseVerifyEvent } from "@server/chat/types";
import { streamChat } from "@/lib/chat-client";
import { beginTrackedChatTurn, chatFailCause, trackChatComposerOpen, trackChatFail, trackChatFeedback, trackChatRetry, trackChatStop, type ChatComposerSurface, type ChatFeedbackJoin } from "@/lib/chat-analytics";
import type { SharePayload } from "@/lib/chat-export";
import type { Lang } from "@/i18n/I18nProvider";
import type { ConversationMessage, MessageMeta, PersistTurnPayload } from "@server/chat/types";
import { ConversationsApiError, createConversation, getConversation, persistTurn } from "@/lib/conversations-api";
import { useAuthStore } from "@/auth/session-store";

export interface ToolTrace {
  name: string;
  detail: string;
  /** What the tool found (e.g. "8 resultados") — the "show the working" signal. */
  found?: string;
}

export type Feedback = "up" | "down";

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  /** Assistant text may contain [[cite:id]] tokens (rendered by ChatMessage). */
  content: string;
  /** Tool calls the assistant made while producing this turn. */
  tools?: ToolTrace[];
  /** Suggested follow-up questions (Haiku) shown after the answer. */
  followups?: string[];
  /** Per-answer rating, persisted to seed the eval set. */
  feedback?: Feedback;
  /** The tier this turn was asked at ("full" by default, "briefing" for the
   *  board-ready deliverable). Set on the USER turn at send time and echoed
   *  onto the assistant turn from the server's terminal `done`, which is the
   *  authority on what actually ran. */
  mode?: ChatMode;
  /** Allowlisted OpenRouter answer-model slug chosen for this turn (user turns). */
  model?: string;
  /** Server-set on `done` for an explicit brief that could be re-asked at
   *  `mode:"full"`. The product UI no longer surfaces this; first-shot answers
   *  already run at the thorough tier. Kept so a restored session stays typed. */
  expandable?: boolean;
  /** The corpus came back empty for part of what was asked and the server filed
   *  a data-gap ticket. Drives the chip linking to the /vacios backlog. */
  gap?: SseGapEvent;
  /** Deterministic grounding check: how many cited claims trace to a real
   *  retrieved source, and any unverified citation ids. Drives the trust badge. */
  verification?: SseVerifyEvent;
  /** Set when this turn ended in an error instead of a normal answer. */
  error?: string;
  /** Secret-free sub-cause of an `upstream` error (auth / credits / unavailable) —
   *  lets the UI show honest per-cause copy instead of a generic "try again". */
  errorReason?: string;
  /** Upstream HTTP status behind the error (e.g. 402), shown as a muted diagnostic. */
  errorStatus?: number;
  /** True when the answer was re-run once because its first draft cited a source
   *  id no tool returned — surfaced as a small "revised for accuracy" note. */
  revised?: boolean;
  /** Which inference provider answered this turn. */
  provider?: "sovereign" | "openrouter" | "anthropic";
  /** True when inference ran on a sovereign/in-region host — drives the badge. */
  sovereign?: boolean;
  /** An in-flight accuracy re-check is running: keep the prior draft visible
   *  (dimmed, via `shadow`) and show a "verificando…" chip. Distinct from the
   *  post-hoc `revised` note; cleared when the stream ends. */
  revising?: boolean;
  /** The prior visible draft, preserved during a mid-stream wipe — a `reset_text`
   *  tool-preamble/failover or a `revising` correction — so it keeps showing dimmed
   *  (never blanking back to the thinking-dots) until replacement text arrives.
   *  Discarded on the first replacement token. */
  shadow?: string;
  /** The answer was cut short: the server `done` carried `truncated`, or the client
   *  saw a `done`-less EOF (severed stream). The partial stays visible and is never
   *  stamped complete/verified. */
  truncated?: boolean;
  /** The user pressed Detener mid-stream. A restored partial shows a
   *  "detenido/incompleto" state instead of a confidence badge. */
  stopped?: boolean;
  /** Send-time snapshot of the join props chat_query/chat_submit tracked
   *  (generation_id, country, mode, model), so a later 👍/👎 emits a
   *  chat_feedback that joins chat_generation — even after a route change or a
   *  sessionStorage restore. Absent on shared/legacy turns, whose feedback
   *  stays value-only. */
  analytics?: ChatFeedbackJoin;
}

interface ChatState {
  open: boolean;
  turns: ChatTurn[];
  streaming: boolean;
  /** Registered citations from this session, for the [[cite:id]] chips. */
  citations: ChatCitation[];
  context: ChatPageContext;
  /** Source scope: when true, answer ONLY from the verified corpus (no web). */
  corpusOnly: boolean;
  /** Rotation seed for the starter-question pools; re-rolled on reset() so a
   *  cleared chat shows a fresh set. */
  suggestSeed: number;
  /** Account history: the conversation the next turn appends to; null
   *  until the server creates one on the first message (`done.conversationId`). */
  conversationId: string | null;
  conversationTitle: string | null;
  /** True once the boot-time session cache has been reconciled with the server
   *  (see ensureHydrated). Starts true when the cache held turns or no id. */
  hydrated: boolean;
  loadingConversation: boolean;

  openPanel: (surface?: ChatComposerSurface) => void;
  closePanel: () => void;
  togglePanel: () => void;
  setContext: (ctx: ChatPageContext) => void;
  toggleCorpusOnly: () => void;
  reset: () => void;
  /** Send a user message and stream the grounded answer. `mode` "briefing" → a
   *  structured, board-ready long-form cited deliverable. */
  send: (
    text: string,
    lang: Lang,
    onCitations: (c: ChatCitation[]) => void,
    mode?: ChatMode,
    generationId?: string,
    model?: string,
  ) => Promise<void>;
  /** Re-run the most recent user turn (after an error). */
  retryLast: (lang: Lang, onCitations: (c: ChatCitation[]) => void) => Promise<void>;
  stop: () => void;
  setFeedback: (turnId: string, value: Feedback) => void;
  /** Hydrate from a shared conversation; returns its citations to register. */
  loadShared: (payload: SharePayload) => ChatCitation[];
  /** Replace the thread with a persisted conversation; returns its citations so
   *  the caller can register them. A 401/404 clears the id (stale cache). */
  loadConversation: (id: string) => Promise<ChatCitation[]>;
  /** Boot-time reconciliation: with an id and no cached turns, fetch the thread. */
  ensureHydrated: () => Promise<void>;
  setConversationTitle: (title: string | null) => void;
}

let seq = 0;
const nextId = () => `t${++seq}`;
let abort: AbortController | null = null;

const SESSION_KEY = "futuros_chat_session";
const FEEDBACK_KEY = "futuros_chat_feedback";

interface PersistedSession {
  turns: ChatTurn[];
  citations: ChatCitation[];
  conversationId?: string | null;
  title?: string | null;
}

/** True once every turn on screen has a Postgres row. While true the cache
 *  stores NO turns (the cache is crash recovery only, cleared on
 *  successful persistence); a reload rehydrates from the API instead. Flips
 *  false the moment a new turn starts streaming. */
let turnsPersisted = false;
/** A 503 (no DATABASE_URL on this deployment) stops further retries this page load. */
let historyUnavailable = false;

function loadSession(): PersistedSession {
  if (typeof window === "undefined") return { turns: [], citations: [] };
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return { turns: [], citations: [] };
    const p = JSON.parse(raw) as PersistedSession;
    if (Array.isArray(p?.turns) && Array.isArray(p?.citations)) {
      // keep the id counter ahead of restored ids
      for (const t of p.turns) {
        const n = Number(String(t.id).replace(/^t/, ""));
        if (Number.isFinite(n) && n > seq) seq = n;
      }
      return {
        turns: p.turns,
        citations: p.citations,
        conversationId: typeof p.conversationId === "string" ? p.conversationId : null,
        title: typeof p.title === "string" ? p.title : null,
      };
    }
  } catch {
    /* ignore */
  }
  return { turns: [], citations: [] };
}

function saveSession(turns: ChatTurn[], citations: ChatCitation[], conversationId: string | null, title: string | null) {
  if (typeof window === "undefined") return;
  try {
    // Drop a trailing assistant turn that is wholly blank — no content, no error,
    // no preserved draft — so a severed or aborted stream that produced nothing
    // isn't restored as an empty bubble. Errored, stopped, and truncated turns
    // carry real state and are always kept.
    let toSave = turns;
    const last = turns[turns.length - 1];
    if (
      last &&
      last.role === "assistant" &&
      !last.content.trim() &&
      !last.error &&
      !last.shadow &&
      !last.stopped &&
      !last.truncated
    ) {
      toSave = turns.slice(0, -1);
    }
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ turns: toSave, citations, conversationId, title }));
  } catch {
    /* quota / disabled — non-fatal */
  }
}

/** Write the cache honoring the persisted flag: turns only while unpersisted. */
function persistSession(s: Pick<ChatState, "turns" | "citations" | "conversationId" | "conversationTitle">) {
  saveSession(turnsPersisted ? [] : s.turns, turnsPersisted ? [] : s.citations, s.conversationId, s.conversationTitle);
}

function dedupeCitations(items: ChatCitation[]): ChatCitation[] {
  const seen = new Set<string>();
  const out: ChatCitation[] = [];
  for (const c of items) {
    const k = c.id.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

/** A persisted row → the on-screen turn shape, trust badge and trace included. */
function messageToTurn(m: ConversationMessage): ChatTurn {
  const meta: MessageMeta | undefined = m.meta ?? undefined;
  return {
    id: nextId(),
    role: m.role,
    content: m.content,
    ...(m.followups.length ? { followups: m.followups } : {}),
    ...(m.model ? { model: m.model } : {}),
    ...(m.truncated ? { truncated: true } : {}),
    ...(meta?.mode ? { mode: meta.mode } : {}),
    ...(meta?.verification ? { verification: meta.verification } : {}),
    ...(meta?.provider ? { provider: meta.provider } : {}),
    ...(meta?.sovereign ? { sovereign: true } : {}),
    ...(meta?.tools?.length ? { tools: meta.tools } : {}),
    ...(meta?.gap ? { gap: meta.gap } : {}),
    ...(meta?.status === "aborted" ? { stopped: true } : {}),
    ...(meta?.status === "error" && meta.error_code ? { error: meta.error_code } : {}),
  };
}

function persistFeedback(turnId: string, value: Feedback, turn?: ChatTurn) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(FEEDBACK_KEY);
    const log = raw ? (JSON.parse(raw) as unknown[]) : [];
    log.push({
      turnId,
      generationId: turn?.analytics?.generationId,
      value,
      question: turn?.content?.slice(0, 200),
      at: new Date().toISOString(),
    });
    window.localStorage.setItem(FEEDBACK_KEY, JSON.stringify(log.slice(-500)));
  } catch {
    /* non-fatal */
  }
}

const restored = loadSession();

export const useChatStore = create<ChatState>((set, get) => ({
  open: false,
  turns: restored.turns,
  streaming: false,
  citations: restored.citations,
  context: {},
  corpusOnly: false,
  suggestSeed: Math.random(),
  conversationId: restored.conversationId ?? null,
  conversationTitle: restored.title ?? null,
  // Cached turns mean we already have a thread; no id means nothing to fetch.
  hydrated: restored.turns.length > 0 || !restored.conversationId,
  loadingConversation: false,

  openPanel: (surface) => {
    const was = get().open;
    if (!was) trackChatComposerOpen(surface ?? "launcher");
    set({ open: true });
  },
  closePanel: () => set({ open: false }),
  togglePanel: () => set((s) => ({ open: !s.open })),
  setContext: (context) => set({ context }),
  toggleCorpusOnly: () => set((s) => ({ corpusOnly: !s.corpusOnly })),
  reset: () => {
    abort?.abort();
    abort = null;
    turnsPersisted = false;
    set({ turns: [], citations: [], streaming: false, suggestSeed: Math.random(), conversationId: null, conversationTitle: null, hydrated: true, loadingConversation: false });
    saveSession([], [], null, null);
  },

  stop: () => {
    trackChatStop();
    abort?.abort();
    abort = null;
    // Mark the in-flight assistant turn stopped so a restored partial shows a
    // "detenido/incompleto" state, not a confidence badge. If a mid-stream wipe had
    // moved the draft into `shadow`, restore it so the stopped turn isn't blank.
    set((s) => {
      const turns = s.turns.slice();
      const last = turns[turns.length - 1];
      if (last && last.role === "assistant") {
        const content = last.content.trim() ? last.content : (last.shadow ?? last.content);
        turns[turns.length - 1] = { ...last, content, shadow: undefined, stopped: true, revising: false };
      }
      return { turns, streaming: false };
    });
    persistSession(get());
  },

  setFeedback: (turnId, value) => {
    let target: ChatTurn | undefined;
    set((s) => ({
      turns: s.turns.map((t) => {
        if (t.id !== turnId) return t;
        target = t;
        return { ...t, feedback: t.feedback === value ? undefined : value };
      }),
    }));
    persistFeedback(turnId, value, target);
    trackChatFeedback(target?.feedback === value ? undefined : value, target?.analytics);
    persistSession(get());
  },

  loadShared: (payload) => {
    const turns: ChatTurn[] = payload.turns.map((t) => ({ id: nextId(), role: t.role, content: t.content }));
    turnsPersisted = false;
    set({ turns, citations: payload.citations, open: true, streaming: false, conversationId: null, conversationTitle: null, hydrated: true });
    saveSession(turns, payload.citations, null, null);
    return payload.citations;
  },

  send: (text, lang, onCitations, mode, generationId, model) =>
    runTurn(set, get, { text, lang, onCitations, mode, generationId, model }),

  retryLast: (lang, onCitations) => {
    const turns = get().turns;
    // Find the last user turn and drop everything after it.
    let i = turns.length - 1;
    while (i >= 0 && turns[i].role !== "user") i--;
    if (i < 0) return Promise.resolve();
    const userText = turns[i].content;
    const mode = turns[i].mode;
    const model = turns[i].model;
    set({ turns: turns.slice(0, i) });
    trackChatRetry();
    const generationId = beginTrackedChatTurn(
      {
        length: userText.length,
        lang,
        follow_up: i > 0,
        mode,
        route: get().context.route,
        country: get().context.country,
        parameter: get().context.parameter,
        model,
      },
      { retry: true, via: "retry" },
    );
    return runTurn(set, get, { text: userText, lang, onCitations, mode, model, generationId });
  },

setConversationTitle: (title) => {
    set({ conversationTitle: title });
    persistSession(get());
  },

  loadConversation: async (id) => {
    abort?.abort();
    abort = null;
    set({ loadingConversation: true, streaming: false });
    try {
      const { conversation, messages } = await getConversation(id);
      const turns = messages.map(messageToTurn);
      const citations = dedupeCitations(messages.flatMap((m) => m.citations ?? []));
      turnsPersisted = true;
      set({ conversationId: id, conversationTitle: conversation.title, turns, citations, loadingConversation: false, hydrated: true, suggestSeed: Math.random() });
      saveSession([], [], id, conversation.title);
      return citations;
    } catch (e) {
      // Signed out or deleted elsewhere: forget the id so a reload stops
      // chasing it. Anything else (network, 5xx) keeps the id for a later try.
      const stale = e instanceof ConversationsApiError && (e.status === 401 || e.status === 404);
      set({ loadingConversation: false, hydrated: true, ...(stale ? { conversationId: null, conversationTitle: null } : {}) });
      if (stale) saveSession(get().turns, get().citations, null, null);
      return [];
    }
  },

  ensureHydrated: async () => {
    const s = get();
    if (s.hydrated || s.streaming || s.loadingConversation) return;
    if (!s.conversationId) {
      set({ hydrated: true });
      return;
    }
    await get().loadConversation(s.conversationId);
  },
}));

/* ── Shared streaming routine for send + retry ────────────────────────── */

interface TurnArgs {
  text: string;
  lang: Lang;
  onCitations: (c: ChatCitation[]) => void;
  mode?: ChatMode;
  /** Supplied by the caller that already tracked `chat_query` with this id, so
   *  the analytics event and the private question-log row share a key. Retry
   *  mints its own (it is a separate turn and tracks a separate event). */
  generationId?: string;
  /** Allowlisted OpenRouter answer-model slug from the composer selector. */
  model?: string;
}

type SetState = (partial: Partial<ChatState> | ((s: ChatState) => Partial<ChatState>)) => void;
type GetState = () => ChatState;

async function runTurn(set: SetState, get: GetState, args: TurnArgs): Promise<void> {
  const trimmed = args.text.trim();
  if (!trimmed || get().streaming) return;

  // A new turn means the screen is no longer fully persisted until the
  // server says so (`persisted`) or the retry succeeds.
  turnsPersisted = false;
  let persistedSeen = false;
  /** Citations this turn emitted — stored on the assistant row on retry. */
  const turnCitations: ChatCitation[] = [];

  // ONE join key per turn, shared verbatim by chat_query/chat_submit, the POST
  // body, chat_fail and the server-side question log. A caller that already
  // tracked the submit supplies it; any other path (tour seed, future
  // programmatic senders) is fallback-tracked HERE, after the drop guard, so a
  // turn that reaches the server can never be missing its submit event and a
  // dropped turn can never leave a phantom one.
  const generationId =
    args.generationId ??
    beginTrackedChatTurn(
      {
        length: trimmed.length,
        lang: args.lang,
        follow_up: get().turns.length > 0,
        mode: args.mode,
        route: get().context.route,
        country: get().context.country,
        parameter: get().context.parameter,
        model: args.model,
      },
      { via: "programmatic" },
    );

  // Snapshot the join props chat_query/chat_submit tracked for this turn (same
  // sources: the caller's mode/model + the store context at send time). Feedback
  // fires much later — the route may have changed or the session been restored —
  // so the turn, not live context, is the source of truth for the join.
  const analytics: ChatFeedbackJoin = {
    generationId,
    country: get().context.country,
    mode: args.mode ?? "full",
    model: args.model,
  };

  const userTurn: ChatTurn = { id: nextId(), role: "user", content: trimmed, mode: args.mode, model: args.model };
  const assistantTurn: ChatTurn = { id: nextId(), role: "assistant", content: "", tools: [], analytics };

  const history = [...get().turns, userTurn].map((t) => ({ role: t.role, content: t.content }));
  set((s) => ({ turns: [...s.turns, userTurn, assistantTurn], streaming: true }));

  abort = new AbortController();
  const patch = (fn: (t: ChatTurn) => ChatTurn) =>
    set((s) => ({ turns: s.turns.map((t) => (t.id === assistantTurn.id ? fn(t) : t)) }));

  await streamChat(
    {
      messages: history,
      lang: args.lang,
      context: get().context,
      mode: args.mode,
      corpusOnly: get().corpusOnly,
      generationId,
      model: args.model,
      conversationId: get().conversationId,
      signal: abort.signal,
    },
    {
      // First replacement token after a wipe discards the shadow and starts the
      // fresh answer; otherwise append the delta to what's already streamed.
      onText: (delta) =>
        patch((t) => (t.shadow ? { ...t, content: delta, shadow: undefined } : { ...t, content: t.content + delta })),
      onTool: (name, detail, found) => patch((t) => ({ ...t, tools: [...(t.tools ?? []), { name, detail, found }] })),
      onCitations: (items) => {
        turnCitations.push(...items);
        set((s) => {
          const known = new Set(s.citations.map((c) => c.id));
          const fresh = items.filter((c) => !known.has(c.id));
          return fresh.length ? { citations: [...s.citations, ...fresh] } : {};
        });
        args.onCitations(items);
      },
      onFollowups: (items) => patch((t) => ({ ...t, followups: items })),
      onVerify: (v) => patch((t) => ({ ...t, verification: v })),
      onProvider: (p) => patch((t) => ({ ...t, provider: p.id, sovereign: p.sovereign })),
      // Tool-round narration is interstitial, not the answer — discard it instead
      // of keeping it dimmed in `shadow` (the user should never read scratchpad).
      onResetText: () => patch((t) => ({ ...t, content: "" })),
      // The first draft cited an ungrounded id; the server is re-streaming a
      // corrected answer. Keep the prior draft visible (dimmed) via `shadow` and
      // flag `revising` for the "verificando…" chip — non-destructive, so the user
      // never sees answer → dots → answer. Still flag the turn self-corrected.
      onRevising: () =>
        patch((t) => ({
          ...t,
          revising: true,
          shadow: t.content || t.shadow,
          content: "",
          verification: undefined,
          followups: undefined,
          revised: true,
        })),
      // The stream was cut short (server max_tokens/budget, or a done-less EOF).
      // Keep the partial visible; never let a truncated stub stand as complete.
      onTruncated: () => patch((t) => ({ ...t, truncated: true, revising: false })),
      // A corpus hole was detected and filed. Attach it to the turn so the answer
      // can link to the public backlog — the point is that "no
      // tenemos ese dato" stops being ephemeral.
      onGap: (gap) => patch((t) => ({ ...t, gap })),
      // Keep the streamed answer on screen and attach the error inline — the render
      // layer decides whether to show the partial alongside it. Never wipe content.
      onError: (err) => {
        // `cause` is what makes a `code:"internal"` triageable: the same code
        // is minted by a browser-side fetch failure, a severed stream, an
        // empty answer and a server exception. See chatFailCause.
        trackChatFail(err.code, {
          reason: err.reason,
          status: err.status,
          cause: chatFailCause(err.message),
          generation_id: generationId,
        });
        patch((t) => ({ ...t, error: err.code, errorReason: err.reason, errorStatus: err.status, revising: false }));
      },
      // Clear the in-flight re-check. Floor: if the turn ended blank but a prior
      // draft was shadowed (e.g. a revision produced nothing), restore it so a turn
      // never ends empty when earlier text existed.
      onDone: (done) => {
        if (done.conversationId && get().conversationId !== done.conversationId) set({ conversationId: done.conversationId });
        patch((t) => {
          const tail = {
            revising: false,
            mode: done.mode ?? t.mode,
            expandable: done.expandable === true && done.truncated !== true,
          };
          return !t.content.trim() && t.shadow
            ? { ...t, ...tail, content: t.shadow, shadow: undefined }
            : { ...t, ...tail };
        });
      },
      onPersisted: (p) => {
        persistedSeen = true;
        turnsPersisted = true;
        if (get().conversationId !== p.conversationId) set({ conversationId: p.conversationId });
      },
      onTitle: (t) => set({ conversationTitle: t.title }),
    },
  );

  abort = null;
  // Terminal floor for a stream that ended WITHOUT a `done` event (a severed
  // connection): the client deliberately does not synthesize one, so finalize
  // here. Without this a turn cut mid-revision keeps its in-flight
  // "verificando…" chip forever and never gets its shadowed draft back.
  set((s) => {
    const turns = s.turns.slice();
    const last = turns[turns.length - 1];
    if (last && last.role === "assistant" && (last.revising || (!last.content.trim() && last.shadow))) {
      turns[turns.length - 1] = {
        ...last,
        revising: false,
        ...(last.content.trim() ? {} : last.shadow ? { content: last.shadow, shadow: undefined } : {}),
      };
    }
    return { turns, streaming: false };
  });
  const { turns, citations } = get();
  // A turn that ended BLANK without an error is still a failure: the reader got
  // nothing. The bubble already shows the honest empty-answer fallback with a
  // Retry (ChatMessage), but without this event the funnel counts it as a
  // success. Stopped turns are the user's own doing and errored turns were
  // already counted by onError; neither is double-counted here.
  const last = turns[turns.length - 1];
  if (
    last &&
    last.id === assistantTurn.id &&
    !last.content.trim() &&
    !last.error &&
    !last.stopped
  ) {
    trackChatFail("empty", { generation_id: generationId, ...(last.truncated ? { truncated: true } : {}) });
  }
  if (!persistedSeen) {
    await retryPersist(set, get, {
      generationId,
      userText: trimmed,
      assistantId: assistantTurn.id,
      lang: args.lang,
      mode: args.mode,
      model: args.model,
      turnCitations: dedupeCitations(turnCitations),
    });
  }
  persistSession(get());
}

/* ── One-shot persistence retry ───────────────────────────── */

async function retryPersist(
  set: SetState,
  get: GetState,
  args: { generationId: string; userText: string; assistantId: string; lang: Lang; mode?: ChatMode; model?: string; turnCitations: ChatCitation[] },
): Promise<void> {
  if (historyUnavailable) return;
  // Anonymous / still-loading: the server will 401 and there is nothing to
  // recover. Skip the round-trip so scripted SSE tests (and the signed-out
  // SPA) are not blocked on a doomed fetch after every turn.
  if (useAuthStore.getState().status !== "authed") return;
  const st = get();
  const a = st.turns.find((t) => t.id === args.assistantId);
  // Nothing worth a row: the turn was refused before any answer (rate limit,
  // not configured, bad request) or produced no text at all.
  if (!a || !a.content.trim()) return;
  const meta: MessageMeta = {
    ...(a.verification ? { verification: a.verification } : {}),
    ...(a.provider ? { provider: a.provider } : {}),
    ...(a.sovereign ? { sovereign: true } : {}),
    ...(a.tools?.length ? { tools: a.tools } : {}),
    ...(a.gap ? { gap: a.gap } : {}),
    status: a.stopped ? "aborted" : a.error ? "error" : "ok",
    ...(a.error ? { error_code: a.error } : {}),
  };
  const payload: PersistTurnPayload = {
    generation_id: args.generationId,
    lang: args.lang,
    mode: args.mode ?? "full",
    ...(st.context.route || st.context.country || st.context.parameter ? { context: st.context } : {}),
    ...(st.corpusOnly ? { corpus_only: true } : {}),
    user: { content: args.userText },
    assistant: {
      content: a.content,
      citations: args.turnCitations,
      ...(a.followups?.length ? { followups: a.followups } : {}),
      ...(args.model ? { model: args.model } : {}),
      truncated: !!(a.truncated || a.stopped),
      meta,
    },
  };
  try {
    if (st.conversationId) {
      await persistTurn(st.conversationId, payload);
    } else {
      const { conversation } = await createConversation({ turn: payload });
      set({ conversationId: conversation.id, conversationTitle: conversation.title });
    }
    turnsPersisted = true;
  } catch (e) {
    if (e instanceof ConversationsApiError && e.status === 503) historyUnavailable = true;
    // 401 (signed out), 404 (deleted elsewhere), network: the session cache
    // keeps this turn as the crash-recovery copy; nothing else to do here.
  }
}