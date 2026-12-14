
// persist.ts — account chat history, the pure core.
//
// Everything a persisted conversation needs that is NOT a database call lives
// here: the store interface both implementations satisfy, the in-memory store
// (tests + `bun run dev` without Postgres), the scope predicates, the
// idempotent turn append, and the TurnPersistence object the chat loop drives.
//
// Three invariants, each with a test in persist.test.ts:
//  - A persistence failure never fails the answer: begin()/complete() swallow
//    every error, race a deadline, and report `null` / `persisted:false`.
//  - Idempotent on generation_id: the same turn twice yields the same rows.
//  - Scope is enforced here AND in SQL: a conversationId the actor cannot edit
//    opens a new conversation instead of appending.

import { createHash } from "node:crypto";
import type { QuestionLogEntry } from "../backlog/questions.js";
import type { TurnLogEntry, TurnToolTrace } from "../backlog/turns.js";
import type {
  ChatCitation,
  ChatLang,
  ChatMode,
  ChatPageContext,
  ChatRequest,
  ConversationMessage,
  ConversationSummary,
  MessageMeta,
  PersistTurnPayload,
  SseGapEvent,
  SseVerifyEvent,
} from "./types.js";

export const CONVERSATION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const GENERATION_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
export const TITLE_MAX_CHARS = 60;
export const MAX_CONTENT_CHARS = 48_000;
export const MAX_CITATIONS = 120;
export const MAX_FOLLOWUPS = 6;
export const MAX_TOOLS = 24;
/** Postgres must never delay the answer: begin() runs before the stream opens
 *  and complete() runs after `done`, both raced against this. */
export const PERSIST_DEADLINE_MS = 2_500;
export const LIST_LIMIT_DEFAULT = 50;
export const LIST_LIMIT_MAX = 200;

/* ── types ──────────────────────────────────────────────────────────────── */

export type OrgRole = "owner" | "admin" | "member";

export interface ActorMembership {
  organizationId: string;
  role: OrgRole;
}

export interface Actor {
  userId: string;
  /** Organizations the actor belongs to (from `member` rows — never from the
   *  session's activeOrganizationId pointer alone). */
  orgIds: string[];
  /** Memberships with roles; drives canEdit for org-shared rows (owner/admin). */
  memberships: ActorMembership[];
  /** Default share target only; sharing must still verify membership. */
  activeOrgId: string | null;
}

export type Visibility = "private" | "org";
export type MessageRole = "user" | "assistant";

export interface ConversationRow {
  id: string;
  /** Nullable: SET NULL when the owner account is deleted (former-member rows). */
  ownerUserId: string | null;
  organizationId: string | null;
  title: string;
  visibility: Visibility;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface MessageRow {
  id: string;
  conversationId: string;
  seq: number;
  role: MessageRole;
  content: string;
  citations: ChatCitation[];
  followups: string[];
  generationId: string | null;
  model: string | null;
  truncated: boolean;
  /** Stored in the `message.viz` jsonb column — see MessageMeta in types.ts. */
  meta: MessageMeta | null;
  createdAt: string;
}

export interface NewMessage {
  conversationId: string;
  role: MessageRole;
  content: string;
  citations: ChatCitation[];
  followups: string[];
  generationId: string | null;
  model: string | null;
  truncated: boolean;
  meta: MessageMeta | null;
}

export type ListScope = "personal" | "all";

export interface ListOptions {
  /** personal = owner is me (including rows I shared); all = everything
   *  visibleTo(me, my orgs). */
  scope: ListScope;
  q?: string;
  limit: number;
}

export interface RecentTurn {
  user: MessageRow;
  assistant: MessageRow | null;
  ownerUserId: string | null;
}

export interface ConversationStore {
  createConversation(input: { ownerUserId: string; organizationId: string | null; title: string }): Promise<ConversationRow>;
  /** Visible to the actor (owner, or org-shared in one of their orgs). null
   *  when absent, soft-deleted or out of scope — the caller cannot tell which. */
  getConversation(id: string, actor: Actor): Promise<ConversationRow | null>;
  listConversations(actor: Actor, opts: ListOptions): Promise<ConversationRow[]>;
  updateConversation(
    id: string,
    patch: Partial<Pick<ConversationRow, "title" | "visibility" | "organizationId" | "lastMessageAt">>,
  ): Promise<ConversationRow | null>;
  softDeleteConversation(id: string): Promise<boolean>;
  listMessages(conversationId: string): Promise<MessageRow[]>;
  /** Assigns seq = max(seq)+1 within the conversation. */
  appendMessage(input: NewMessage): Promise<MessageRow>;
  findConversationByGeneration(ownerUserId: string, generationId: string): Promise<ConversationRow | null>;
  /** Newest user turns first, each paired with the assistant row at seq+1. */
  readRecentTurns(limit: number): Promise<RecentTurn[]>;
}

/* ── scope ──────────────────────────────────────────────────────────────── */

export function canReadConversation(row: ConversationRow, actor: Actor): boolean {
  if (row.deletedAt) return false;
  if (row.ownerUserId !== null && row.ownerUserId === actor.userId) return true;
  return row.visibility === "org" && !!row.organizationId && actor.orgIds.includes(row.organizationId);
}

/** Owner edits their own rows; org owner/admin edit any org-visible row in an
 *  org they still belong to (implemented here, not deferred). */
export function canEditConversation(row: ConversationRow, actor: Actor): boolean {
  if (row.deletedAt) return false;
  if (row.ownerUserId !== null && row.ownerUserId === actor.userId) return true;
  if (row.visibility !== "org" || !row.organizationId) return false;
  const m = actor.memberships.find((x) => x.organizationId === row.organizationId);
  return m !== undefined && (m.role === "owner" || m.role === "admin");
}

/* ── titles ─────────────────────────────────────────────────────────────── */

const DEFAULT_TITLE: Record<ChatLang, string> = { es: "Conversación", en: "Conversation", pt: "Conversa" };

/** First 60 characters of the first user message, cut at a word boundary when
 *  one exists past the midpoint; never a trailing space; never empty. */
export function fallbackTitle(firstUserMessage: string, lang: ChatLang = "es"): string {
  const clean = (firstUserMessage ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return DEFAULT_TITLE[lang] ?? DEFAULT_TITLE.es;
  if (clean.length <= TITLE_MAX_CHARS) return clean;
  const cut = clean.slice(0, TITLE_MAX_CHARS);
  const sp = cut.lastIndexOf(" ");
  return (sp > TITLE_MAX_CHARS / 2 ? cut.slice(0, sp) : cut).trim();
}

/** Normalize a user-supplied title (rename / create). null when unusable. */
export function cleanTitleInput(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX_CHARS).trim();
  return t.length ? t : null;
}

/* ── payload validation ─────────────────────────────────────────────────── */

export class PersistBadRequest extends Error {}

const str = (v: unknown, max: number): string | undefined =>
  typeof v === "string" && v.trim() ? v.slice(0, max) : undefined;

export function sanitizeCitations(raw: unknown): ChatCitation[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatCitation[] = [];
  const seen = new Set<string>();
  for (const c of raw) {
    if (!c || typeof c !== "object") continue;
    const r = c as Record<string, unknown>;
    const id = str(r.id, 120);
    const source = str(r.source, 200);
    const title = str(r.title, 400);
    const url = str(r.url, 2000);
    if (!id || !source || !title || !url) continue;
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id,
      source,
      title,
      url,
      ...(typeof r.year === "number" && Number.isFinite(r.year) ? { year: Math.floor(r.year) } : {}),
      ...(str(r.date, 40) ? { date: str(r.date, 40)! } : {}),
      ...(str(r.retrieved_at, 40) ? { retrieved_at: str(r.retrieved_at, 40)! } : {}),
      ...(r.external === true ? { external: true } : {}),
    });
    if (out.length >= MAX_CITATIONS) break;
  }
  return out;
}

function sanitizeContext(raw: unknown): ChatPageContext | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const ctx: ChatPageContext = {
    ...(typeof r.route === "string" && /^\/[A-Za-z0-9/_.-]{0,119}$/.test(r.route) ? { route: r.route } : {}),
    ...(typeof r.country === "string" && /^[A-Za-z]{3}$/.test(r.country) ? { country: r.country.toUpperCase() } : {}),
    ...(typeof r.parameter === "string" && /^[a-z0-9-]{2,40}$/.test(r.parameter) ? { parameter: r.parameter } : {}),
  };
  return Object.keys(ctx).length ? ctx : undefined;
}

const PROVIDERS = new Set(["sovereign", "openrouter", "anthropic"]);
const STATUSES = new Set(["ok", "error", "declined", "empty", "aborted"]);

function sanitizeVerify(raw: unknown): SseVerifyEvent | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
  return {
    claims: n(r.claims),
    traceable: n(r.traceable),
    sources: n(r.sources),
    unverified_ids: Array.isArray(r.unverified_ids) ? r.unverified_ids.map((x) => String(x).slice(0, 120)).slice(0, 40) : [],
    uncited_figures: n(r.uncited_figures),
    ...(typeof r.cited_figures === "number" ? { cited_figures: n(r.cited_figures) } : {}),
    contradictions: n(r.contradictions),
    values_confirmed: n(r.values_confirmed),
    values_checked: n(r.values_checked),
    ...(Array.isArray(r.fabricated_terms) && r.fabricated_terms.length
      ? { fabricated_terms: r.fabricated_terms.map((x) => String(x).slice(0, 80)).slice(0, 20) }
      : {}),
    ...(typeof r.citation_orphans === "number" ? { citation_orphans: n(r.citation_orphans) } : {}),
  };
}

function sanitizeGap(raw: unknown): SseGapEvent | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const id = str(r.id, 120);
  if (!id) return undefined;
  return {
    id,
    ...(str(r.country, 3) ? { country: str(r.country, 3)! } : {}),
    ...(str(r.pillar, 80) ? { pillar: str(r.pillar, 80)! } : {}),
    empty: Array.isArray(r.empty) ? r.empty.map((x) => String(x).slice(0, 80)).slice(0, 20) : [],
    persisted: r.persisted === true,
  };
}

/** Allow-listed rebuild of MessageMeta — a client (or an old row) can never
 *  smuggle an unknown field into the column or back out to the UI. */
export function sanitizeMeta(raw: unknown): MessageMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const tools = Array.isArray(r.tools)
    ? r.tools
        .filter((t): t is Record<string, unknown> => !!t && typeof t === "object")
        .map((t) => ({
          name: String(t.name ?? "").slice(0, 64),
          detail: String(t.detail ?? "").slice(0, 240),
          ...(typeof t.found === "string" && t.found ? { found: t.found.slice(0, 160) } : {}),
        }))
        .filter((t) => t.name)
        .slice(0, MAX_TOOLS)
    : [];
  const usage =
    r.usage && typeof r.usage === "object"
      ? {
          input_tokens: Math.max(0, Math.floor(Number((r.usage as { input_tokens?: number }).input_tokens) || 0)),
          output_tokens: Math.max(0, Math.floor(Number((r.usage as { output_tokens?: number }).output_tokens) || 0)),
          cache_read_input_tokens: Math.max(0, Math.floor(Number((r.usage as { cache_read_input_tokens?: number }).cache_read_input_tokens) || 0)),
        }
      : undefined;
  const context = sanitizeContext(r.context);
  const verification = sanitizeVerify(r.verification);
  const gap = sanitizeGap(r.gap);
  const meta: MessageMeta = {
    ...(r.lang === "es" || r.lang === "en" || r.lang === "pt" ? { lang: r.lang } : {}),
    ...(r.mode === "brief" || r.mode === "full" || r.mode === "briefing" ? { mode: r.mode } : {}),
    ...(context ? { context } : {}),
    ...(r.corpus_only === true ? { corpus_only: true } : {}),
    ...(verification ? { verification } : {}),
    ...(typeof r.provider === "string" && PROVIDERS.has(r.provider) ? { provider: r.provider as MessageMeta["provider"] } : {}),
    ...(r.sovereign === true ? { sovereign: true } : {}),
    ...(tools.length ? { tools } : {}),
    ...(gap ? { gap } : {}),
    ...(typeof r.status === "string" && STATUSES.has(r.status) ? { status: r.status as MessageMeta["status"] } : {}),
    ...(str(r.error_code, 40) ? { error_code: str(r.error_code, 40)! } : {}),
    ...(usage ? { usage } : {}),
  };
  return Object.keys(meta).length ? meta : null;
}

/** Validate the client's persistence-retry body. Throws PersistBadRequest. */
export function parsePersistTurnPayload(body: unknown): PersistTurnPayload {
  if (!body || typeof body !== "object") throw new PersistBadRequest("missing body");
  const b = body as Record<string, unknown>;
  const gen = typeof b.generation_id === "string" ? b.generation_id.trim() : "";
  if (!GENERATION_ID_RE.test(gen)) throw new PersistBadRequest("generation_id is required");
  const user = b.user && typeof b.user === "object" ? (b.user as Record<string, unknown>) : null;
  const userContent = typeof user?.content === "string" ? user.content.slice(0, MAX_CONTENT_CHARS) : "";
  if (!userContent.trim()) throw new PersistBadRequest("user.content must be a non-empty string");
  const lang: ChatLang | undefined = b.lang === "es" || b.lang === "en" || b.lang === "pt" ? b.lang : undefined;
  const mode: ChatMode | undefined = b.mode === "brief" || b.mode === "full" || b.mode === "briefing" ? b.mode : undefined;
  const context = sanitizeContext(b.context);
  let assistant: PersistTurnPayload["assistant"];
  if (b.assistant && typeof b.assistant === "object") {
    const a = b.assistant as Record<string, unknown>;
    const content = typeof a.content === "string" ? a.content.slice(0, MAX_CONTENT_CHARS) : "";
    const followups = Array.isArray(a.followups)
      ? a.followups.map((f) => String(f).slice(0, 240)).filter(Boolean).slice(0, MAX_FOLLOWUPS)
      : [];
    const meta = sanitizeMeta(a.meta);
    assistant = {
      content,
      citations: sanitizeCitations(a.citations),
      followups,
      ...(str(a.model, 120) ? { model: str(a.model, 120)! } : {}),
      truncated: a.truncated === true,
      ...(meta ? { meta } : {}),
    };
  }
  return {
    generation_id: gen,
    ...(lang ? { lang } : {}),
    ...(mode ? { mode } : {}),
    ...(context ? { context } : {}),
    ...(b.corpus_only === true ? { corpus_only: true } : {}),
    user: { content: userContent },
    ...(assistant ? { assistant } : {}),
  };
}

/* ── in-memory store ────────────────────────────────────────────────────── */

export function normalizeForSearch(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export class MemoryConversationStore implements ConversationStore {
  private convos = new Map<string, ConversationRow>();
  private msgs = new Map<string, MessageRow[]>();
  private counter = 0;

  constructor(private readonly now: () => Date = () => new Date()) {}

  private mint(prefix: string): string {
    this.counter++;
    return `${prefix}_${this.counter.toString(36).padStart(8, "0")}${Math.random().toString(36).slice(2, 8)}`;
  }

  async createConversation(input: { ownerUserId: string; organizationId: string | null; title: string }): Promise<ConversationRow> {
    const ts = this.now().toISOString();
    const row: ConversationRow = {
      id: this.mint("conv"),
      ownerUserId: input.ownerUserId,
      organizationId: input.organizationId,
      title: input.title,
      visibility: "private",
      lastMessageAt: ts,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    };
    this.convos.set(row.id, row);
    this.msgs.set(row.id, []);
    return { ...row };
  }

  async getConversation(id: string, actor: Actor): Promise<ConversationRow | null> {
    const row = this.convos.get(id);
    if (!row || !canReadConversation(row, actor)) return null;
    return { ...row };
  }

  async listConversations(actor: Actor, opts: ListOptions): Promise<ConversationRow[]> {
    const q = normalizeForSearch(opts.q ?? "");
    return [...this.convos.values()]
      .filter((r) => !r.deletedAt)
      .filter((r) => (opts.scope === "personal" ? r.ownerUserId === actor.userId : canReadConversation(r, actor)))
      .filter((r) => !q || normalizeForSearch(r.title).includes(q))
      .sort((a, b) => (a.lastMessageAt < b.lastMessageAt ? 1 : a.lastMessageAt > b.lastMessageAt ? -1 : 0))
      .slice(0, opts.limit)
      .map((r) => ({ ...r }));
  }

  async updateConversation(
    id: string,
    patch: Partial<Pick<ConversationRow, "title" | "visibility" | "organizationId" | "lastMessageAt">>,
  ): Promise<ConversationRow | null> {
    const row = this.convos.get(id);
    if (!row || row.deletedAt) return null;
    Object.assign(row, patch, { updatedAt: this.now().toISOString() });
    return { ...row };
  }

  async softDeleteConversation(id: string): Promise<boolean> {
    const row = this.convos.get(id);
    if (!row || row.deletedAt) return false;
    row.deletedAt = this.now().toISOString();
    return true;
  }

  async listMessages(conversationId: string): Promise<MessageRow[]> {
    return (this.msgs.get(conversationId) ?? []).map((m) => ({ ...m }));
  }

  async appendMessage(input: NewMessage): Promise<MessageRow> {
    const list = this.msgs.get(input.conversationId);
    if (!list) throw new Error("conversation_missing");
    const seq = (list[list.length - 1]?.seq ?? 0) + 1;
    const row: MessageRow = { id: this.mint("msg"), ...input, seq, createdAt: this.now().toISOString() };
    list.push(row);
    return { ...row };
  }

  async findConversationByGeneration(ownerUserId: string, generationId: string): Promise<ConversationRow | null> {
    for (const [cid, list] of this.msgs) {
      if (!list.some((m) => m.generationId === generationId)) continue;
      const c = this.convos.get(cid);
      if (c && !c.deletedAt && c.ownerUserId === ownerUserId) return { ...c };
    }
    return null;
  }

  async readRecentTurns(limit: number): Promise<RecentTurn[]> {
    const out: RecentTurn[] = [];
    for (const [cid, list] of this.msgs) {
      const c = this.convos.get(cid);
      if (!c) continue;
      for (const m of list) {
        if (m.role !== "user") continue;
        out.push({ user: { ...m }, assistant: list.find((a) => a.role === "assistant" && a.seq === m.seq + 1) ?? null, ownerUserId: c.ownerUserId });
      }
    }
    return out
      .sort((a, b) => (a.user.createdAt < b.user.createdAt ? 1 : a.user.createdAt > b.user.createdAt ? -1 : b.user.seq - a.user.seq))
      .slice(0, Math.max(1, limit));
  }
}

/* ── deadline ───────────────────────────────────────────────────────────── */

/** Resolve `p`, or `fallback` after `ms` (or on rejection). Never throws. */
export function withDeadline<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    (t as { unref?: () => void }).unref?.();
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(fallback);
      },
    );
  });
}

/* ── idempotent append ──────────────────────────────────────────────────── */

export interface AppendTurnResult {
  userSeq: number;
  assistantSeq: number | null;
  deduped: { user: boolean; assistant: boolean };
}

/** Append one (user, assistant?) pair, idempotent on generation_id.
 *  Rules, in order: a user row with this generation_id is reused; else a
 *  trailing user row with identical content and no assistant after it is
 *  reused (a retry after a failed answer); else a user row is appended. An
 *  assistant row is written only when its content is non-blank and no
 *  assistant row carries this generation_id yet. */
export async function appendTurn(
  store: ConversationStore,
  conversationId: string,
  payload: PersistTurnPayload,
  now: () => Date = () => new Date(),
): Promise<AppendTurnResult> {
  const existing = await store.listMessages(conversationId);
  let user = existing.find((m) => m.role === "user" && m.generationId === payload.generation_id);
  let userDeduped = !!user;
  if (!user) {
    const last = existing[existing.length - 1];
    if (last && last.role === "user" && last.content === payload.user.content) {
      user = last;
      userDeduped = true;
    }
  }
  if (!user) {
    const meta: MessageMeta | null = sanitizeMeta({
      lang: payload.lang,
      mode: payload.mode,
      context: payload.context,
      corpus_only: payload.corpus_only,
    });
    user = await store.appendMessage({
      conversationId,
      role: "user",
      content: payload.user.content,
      citations: [],
      followups: [],
      generationId: payload.generation_id,
      model: null,
      truncated: false,
      meta,
    });
  }

  let assistant: MessageRow | null = null;
  let assistantDeduped = false;
  if (payload.assistant && payload.assistant.content.trim()) {
    assistant = existing.find((m) => m.role === "assistant" && m.generationId === payload.generation_id) ?? null;
    assistantDeduped = !!assistant;
    if (!assistant) {
      assistant = await store.appendMessage({
        conversationId,
        role: "assistant",
        content: payload.assistant.content,
        citations: payload.assistant.citations ?? [],
        followups: payload.assistant.followups ?? [],
        generationId: payload.generation_id,
        model: payload.assistant.model ?? null,
        truncated: payload.assistant.truncated === true,
        meta: payload.assistant.meta ?? null,
      });
    }
  }
  if (!userDeduped || (assistant && !assistantDeduped)) {
    await store.updateConversation(conversationId, { lastMessageAt: now().toISOString() });
  }
  return { userSeq: user.seq, assistantSeq: assistant ? assistant.seq : null, deduped: { user: userDeduped, assistant: assistantDeduped } };
}

/* ── the object the chat loop drives ───────────────────────────────────── */

export interface BeginTurnResult {
  conversationId: string;
  isNew: boolean;
  userSeq: number;
}

export interface CompleteTurnInput {
  answer: string;
  citations: ChatCitation[];
  followups?: string[];
  model?: string;
  provider?: "sovereign" | "openrouter" | "anthropic";
  sovereign?: boolean;
  truncated: boolean;
  status: NonNullable<MessageMeta["status"]>;
  errorCode?: string;
  tools?: TurnToolTrace[];
  verification?: SseVerifyEvent;
  gap?: SseGapEvent;
  usage?: MessageMeta["usage"];
  /** Haiku title for a NEW conversation; ignored on later turns. */
  title?: string | null;
}

export type CompleteTurnResult = { persisted: true; seq: number; title?: string } | { persisted: false };

export interface TurnPersistence {
  /** Before the stream opens. Never throws; null = this turn is not persisted. */
  begin(): Promise<BeginTurnResult | null>;
  /** After the terminal `done`. Never throws. */
  complete(input: CompleteTurnInput): Promise<CompleteTurnResult>;
}

function mintGenerationId(): string {
  return `gen-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createTurnPersistence(opts: {
  store: ConversationStore;
  actor: Actor;
  request: ChatRequest;
  /** Fixed title for a NEW conversation (headless API chat: the client's title
   *  or "API"). Skips the first-message fallback and the model-generated title. */
  initialTitle?: string;
  deadlineMs?: number;
  now?: () => Date;
  onError?: (stage: "begin" | "complete", err: unknown) => void;
}): TurnPersistence {
  const deadline = opts.deadlineMs ?? PERSIST_DEADLINE_MS;
  const now = opts.now ?? (() => new Date());
  const onError =
    opts.onError ??
    ((stage: "begin" | "complete", err: unknown) => {
      console.error(`[chat] history ${stage} failed: ${String((err as Error)?.message ?? err).slice(0, 200)}`);
    });
  const lang: ChatLang = opts.request.lang ?? "es";
  const question = opts.request.messages[opts.request.messages.length - 1]?.content ?? "";
  const generationId = opts.request.generation_id ?? mintGenerationId();

  let conversationId: string | null = null;
  let isNew = false;

  async function doBegin(): Promise<BeginTurnResult> {
    let conv: ConversationRow | null = null;
    if (opts.request.conversationId) {
      conv = await opts.store.getConversation(opts.request.conversationId, opts.actor);
      // Readable-but-not-mine (org-shared), deleted or foreign → a new thread.
      if (conv && !canEditConversation(conv, opts.actor)) conv = null;
    }
    if (!conv) {
      conv = await opts.store.createConversation({
        ownerUserId: opts.actor.userId,
        organizationId: null,
        title: opts.initialTitle ?? fallbackTitle(question, lang),
      });
      isNew = true;
    }
    const r = await appendTurn(
      opts.store,
      conv.id,
      {
        generation_id: generationId,
        lang,
        mode: opts.request.mode ?? "full",
        ...(opts.request.context ? { context: opts.request.context } : {}),
        ...(opts.request.corpusOnly ? { corpus_only: true } : {}),
        user: { content: question },
      },
      now,
    );
    conversationId = conv.id;
    return { conversationId: conv.id, isNew, userSeq: r.userSeq };
  }

  async function doComplete(input: CompleteTurnInput): Promise<CompleteTurnResult> {
    if (!conversationId) return { persisted: false };
    const meta = sanitizeMeta({
      verification: input.verification,
      provider: input.provider,
      sovereign: input.sovereign,
      tools: input.tools,
      gap: input.gap,
      status: input.status,
      error_code: input.errorCode,
      usage: input.usage,
    });
    const r = await appendTurn(
      opts.store,
      conversationId,
      {
        generation_id: generationId,
        user: { content: question },
        assistant: {
          content: input.answer,
          citations: sanitizeCitations(input.citations),
          followups: (input.followups ?? []).slice(0, MAX_FOLLOWUPS),
          ...(input.model ? { model: input.model.slice(0, 120) } : {}),
          truncated: input.truncated,
          ...(meta ? { meta } : {}),
        },
      },
      now,
    );
    let title: string | undefined;
    if (isNew && input.title && !opts.initialTitle) {
      const clean = cleanTitleInput(input.title);
      if (clean) {
        await opts.store.updateConversation(conversationId, { title: clean });
        title = clean;
      }
    }
    return { persisted: true, seq: r.assistantSeq ?? r.userSeq, ...(title ? { title } : {}) };
  }

  const DEADLINE = Symbol("deadline");

  return {
    async begin() {
      const result = await withDeadline<BeginTurnResult | null | typeof DEADLINE>(
        doBegin().catch((err) => {
          onError("begin", err);
          return null;
        }),
        deadline,
        DEADLINE,
      );
      if (result === DEADLINE) {
        onError("begin", new Error(`deadline ${deadline}ms`));
        return null;
      }
      return result;
    },
    async complete(input) {
      const result = await withDeadline<CompleteTurnResult | typeof DEADLINE>(
        doComplete(input).catch((err) => {
          onError("complete", err);
          return { persisted: false as const };
        }),
        deadline,
        DEADLINE,
      );
      if (result === DEADLINE) {
        onError("complete", new Error(`deadline ${deadline}ms`));
        return { persisted: false };
      }
      return result;
    },
  };
}

/* ── DTOs ───────────────────────────────────────────────────────────────── */

export function toSummary(row: ConversationRow, actor: Actor): ConversationSummary {
  return {
    id: row.id,
    title: row.title,
    visibility: row.visibility,
    organization_id: row.organizationId,
    owner_user_id: row.ownerUserId,
    mine: canEditConversation(row, actor),
    last_message_at: row.lastMessageAt,
    created_at: row.createdAt,
  };
}

export function toMessage(row: MessageRow): ConversationMessage {
  return {
    id: row.id,
    seq: row.seq,
    role: row.role,
    content: row.content,
    citations: row.citations ?? [],
    followups: row.followups ?? [],
    generation_id: row.generationId,
    model: row.model,
    truncated: row.truncated === true,
    meta: sanitizeMeta(row.meta),
    created_at: row.createdAt,
  };
}

/* ── QUESTION_LOG_TOKEN read path ───────────────────────────────────────── */

export function hashUserId(userId: string, env: Record<string, string | undefined> = process.env): string {
  const salt = env.QUESTION_LOG_HASH_SALT || env.SCRAPE_HASH_SALT || "futuros-history-v1";
  return createHash("sha256").update(`${salt}:${userId}`).digest("hex").slice(0, 16);
}

export type HashedTurnLogEntry = TurnLogEntry & { user_hash: string };
export type HashedQuestionLogEntry = QuestionLogEntry & { user_hash: string };

export function turnLogEntriesFromTurns(turns: RecentTurn[], env: Record<string, string | undefined> = process.env): HashedTurnLogEntry[] {
  return turns.map(({ user, assistant, ownerUserId }) => {
    const uid = ownerUserId ?? "deleted";
    const um: MessageMeta = user.meta ?? {};
    const am: MessageMeta = assistant?.meta ?? {};
    const v = am.verification;
    return {
      id: user.generationId ?? user.id,
      question: user.content.slice(0, 2_000),
      ...(assistant?.content ? { answer: assistant.content.slice(0, MAX_CONTENT_CHARS) } : {}),
      created_at: user.createdAt,
      lang: um.lang ?? "es",
      ...(um.context?.country ? { country: um.context.country } : {}),
      ...(um.context?.parameter ? { pillar: um.context.parameter } : {}),
      ...(um.context?.route ? { route: um.context.route } : {}),
      ...(um.mode ? { mode: um.mode } : {}),
      ...(user.generationId ? { generation_id: user.generationId } : {}),
      ...(assistant?.model ? { model: assistant.model } : {}),
      ...(am.provider ? { provider: am.provider } : {}),
      ...(am.sovereign ? { sovereign: true } : {}),
      ...(um.corpus_only ? { corpus_only: true } : {}),
      ...(am.tools?.length ? { tools: am.tools } : {}),
      ...(assistant?.citations?.length ? { citation_ids: assistant.citations.map((c) => c.id) } : {}),
      ...(v
        ? {
            verify: {
              claims: v.claims,
              verified: v.traceable,
              ...(v.unverified_ids?.length ? { unverified_ids: v.unverified_ids } : {}),
              uncited_figures: v.uncited_figures,
              contradictions: v.contradictions,
              ...(v.fabricated_terms?.length ? { fabricated_terms: v.fabricated_terms } : {}),
            },
          }
        : {}),
      ...(assistant?.followups?.length ? { followups: assistant.followups } : {}),
      ...(assistant?.truncated ? { truncated: true } : {}),
      ...(am.usage ? { usage: am.usage } : {}),
      status: am.status ?? (assistant ? "ok" : "aborted"),
      ...(am.error_code ? { error_code: am.error_code } : {}),
      user_hash: hashUserId(uid, env),
    };
  });
}

export function questionLogEntriesFromTurns(turns: RecentTurn[], env: Record<string, string | undefined> = process.env): HashedQuestionLogEntry[] {
  return turns.map(({ user, ownerUserId }) => {
    const um: MessageMeta = user.meta ?? {};
    return {
      id: user.generationId ?? user.id,
      question: user.content.slice(0, 2_000),
      created_at: user.createdAt,
      lang: um.lang ?? "es",
      ...(um.context?.country ? { country: um.context.country } : {}),
      ...(um.context?.parameter ? { pillar: um.context.parameter } : {}),
      ...(um.context?.route ? { route: um.context.route } : {}),
      ...(um.mode ? { mode: um.mode } : {}),
      ...(user.generationId ? { generation_id: user.generationId } : {}),
      user_hash: hashUserId(ownerUserId ?? "deleted", env),
    };
  });
}

export async function turnLogEntriesFromStore(store: ConversationStore, limit: number, env: Record<string, string | undefined> = process.env): Promise<HashedTurnLogEntry[]> {
  return turnLogEntriesFromTurns(await store.readRecentTurns(limit), env);
}

export async function questionLogEntriesFromStore(store: ConversationStore, limit: number, env: Record<string, string | undefined> = process.env): Promise<HashedQuestionLogEntry[]> {
  return questionLogEntriesFromTurns(await store.readRecentTurns(limit), env);
}

/* ── URL parsing for api/conversations* ─────────────────────────────────── */

/** `/api/conversations[/:id[/messages]]`. Vercel's `[id].ts` functions also
 *  surface the segment as `?id=`, so that is accepted when the path has none. */
export function parseConversationsPath(url: URL): { id: string | null; sub: "messages" | null; malformed: boolean } {
  const m = /^\/api\/conversations(?:\/([^/]+))?(?:\/([^/]+))?\/?$/.exec(url.pathname);
  if (!m) return { id: null, sub: null, malformed: true };
  const rawId = m[1] ? decodeURIComponent(m[1]) : url.searchParams.get("id") ?? "";
  const sub = m[2] ?? null;
  if (sub !== null && sub !== "messages") return { id: null, sub: null, malformed: true };
  if (!rawId) return sub ? { id: null, sub: null, malformed: true } : { id: null, sub: null, malformed: false };
  if (!CONVERSATION_ID_RE.test(rawId)) return { id: null, sub: null, malformed: true };
  return { id: rawId, sub: sub as "messages" | null, malformed: false };
}