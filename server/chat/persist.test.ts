// Persistence core for account chat history. Pure + in-memory store;
// no network, no database. Idempotency and scope are the point of this file.
import { describe, expect, test } from "bun:test";
import type { ChatRequest } from "./types.js";
import {
  MemoryConversationStore,
  appendTurn,
  canEditConversation,
  canReadConversation,
  createTurnPersistence,
  fallbackTitle,
  hashUserId,
  parseConversationsPath,
  parsePersistTurnPayload,
  questionLogEntriesFromStore,
  turnLogEntriesFromStore,
  withDeadline,
  type Actor,
  type ConversationStore,
} from "./persist.js";

const alice: Actor = {
  userId: "u_alice",
  orgIds: ["org_1"],
  memberships: [{ organizationId: "org_1", role: "member" }],
  activeOrgId: "org_1",
};
const bob: Actor = {
  userId: "u_bob",
  orgIds: ["org_1"],
  memberships: [{ organizationId: "org_1", role: "member" }],
  activeOrgId: "org_1",
};
const carol: Actor = { userId: "u_carol", orgIds: [], memberships: [], activeOrgId: null };
const orgAdmin: Actor = {
  userId: "u_admin",
  orgIds: ["org_1"],
  memberships: [{ organizationId: "org_1", role: "admin" }],
  activeOrgId: "org_1",
};

const req = (conversationId?: string, content = "¿Cómo va la educación en Paraguay?"): ChatRequest => ({
  messages: [{ role: "user", content }],
  lang: "es",
  mode: "full",
  context: { route: "/atlas", country: "PRY" },
  corpusOnly: false,
  generation_id: "gen_1",
  ...(conversationId ? { conversationId } : {}),
});

describe("fallbackTitle", () => {
  test("short questions are kept whole; whitespace collapses", () => {
    expect(fallbackTitle("  ¿Cómo va\n Paraguay?  ")).toBe("¿Cómo va Paraguay?");
  });
  test("long questions cut at a word boundary within 60 chars", () => {
    const t = fallbackTitle("Compara la tasa de finalización de primaria entre Paraguay, Bolivia y Honduras desde 2010");
    expect(t.length).toBeLessThanOrEqual(60);
    expect(t.endsWith(" ")).toBe(false);
    expect(t).toBe("Compara la tasa de finalización de primaria entre Paraguay,");
  });
  test("empty input falls back to a per-language default", () => {
    expect(fallbackTitle("", "es")).toBe("Conversación");
    expect(fallbackTitle("   ", "en")).toBe("Conversation");
    expect(fallbackTitle("", "pt")).toBe("Conversa");
  });
});

describe("scope predicates", () => {
  const base = { id: "c1", ownerUserId: "u_alice", organizationId: null as string | null, title: "t", visibility: "private" as const, lastMessageAt: "2026-10-14T10:00:00.000Z", createdAt: "2026-10-14T10:00:00.000Z", updatedAt: "2026-10-14T10:00:00.000Z", deletedAt: null as string | null };
  test("owner reads and edits; a stranger does neither", () => {
    expect(canReadConversation(base, alice)).toBe(true);
    expect(canEditConversation(base, alice)).toBe(true);
    expect(canReadConversation(base, bob)).toBe(false);
    expect(canEditConversation(base, bob)).toBe(false);
  });
  test("org-shared rows are readable by org members; members cannot edit; org admin can", () => {
    const shared = { ...base, organizationId: "org_1", visibility: "org" as const };
    expect(canReadConversation(shared, bob)).toBe(true);
    expect(canEditConversation(shared, bob)).toBe(false);
    expect(canEditConversation(shared, orgAdmin)).toBe(true);
    expect(canReadConversation(shared, carol)).toBe(false);
  });
  test("an ex-member (no membership row) cannot read org-shared even with a stale activeOrgId", () => {
    const shared = { ...base, organizationId: "org_1", visibility: "org" as const };
    const ex: Actor = { userId: "u_ex", orgIds: [], memberships: [], activeOrgId: "org_1" };
    expect(canReadConversation(shared, ex)).toBe(false);
    expect(canEditConversation(shared, ex)).toBe(false);
  });
  test("a deleted row is invisible to everyone", () => {
    expect(canReadConversation({ ...base, deletedAt: "2026-10-14T11:00:00.000Z" }, alice)).toBe(false);
  });
});

describe("parsePersistTurnPayload", () => {
  test("accepts a full payload and clamps lists", () => {
    const p = parsePersistTurnPayload({
      generation_id: "gen_9",
      lang: "pt",
      mode: "briefing",
      context: { route: "/sala", country: "bra" },
      user: { content: "pergunta" },
      assistant: {
        content: "resposta [[cite:wb-x]]",
        citations: [{ id: "wb-x", source: "World Bank", title: "X", url: "https://example.org", year: 2024 }, { id: "", source: "", title: "", url: "" }],
        followups: ["a", "b", "c", "d", "e", "f", "g", "h"],
        model: "anthropic/claude-sonnet-5",
        truncated: false,
        meta: { status: "ok", provider: "openrouter", tools: [{ name: "search_corpus", detail: "x" }], secret: "nope" } as never,
      },
    });
    expect(p.context?.country).toBe("BRA");
    expect(p.assistant?.citations?.length).toBe(1);
    expect(p.assistant?.followups?.length).toBe(6);
    expect((p.assistant?.meta as Record<string, unknown>).secret).toBeUndefined();
    expect(p.assistant?.meta?.provider).toBe("openrouter");
  });
  test("rejects a missing generation_id or user content", () => {
    expect(() => parsePersistTurnPayload({ user: { content: "x" } })).toThrow(/generation_id/);
    expect(() => parsePersistTurnPayload({ generation_id: "g", user: { content: "   " } })).toThrow(/user/);
    expect(() => parsePersistTurnPayload(null)).toThrow();
  });
});

describe("appendTurn idempotency", () => {
  async function seeded(): Promise<{ store: MemoryConversationStore; id: string }> {
    const store = new MemoryConversationStore();
    const c = await store.createConversation({ ownerUserId: alice.userId, organizationId: null, title: "t" });
    return { store, id: c.id };
  }
  const payload = { generation_id: "gen_a", user: { content: "q" }, assistant: { content: "a" } };

  test("the same payload twice yields one user row and one assistant row", async () => {
    const { store, id } = await seeded();
    const r1 = await appendTurn(store, id, payload);
    const r2 = await appendTurn(store, id, payload);
    expect(r1).toEqual({ userSeq: 1, assistantSeq: 2, deduped: { user: false, assistant: false } });
    expect(r2).toEqual({ userSeq: 1, assistantSeq: 2, deduped: { user: true, assistant: true } });
    expect((await store.listMessages(id)).length).toBe(2);
  });
  test("a user turn persisted alone is completed by a later retry with the assistant", async () => {
    const { store, id } = await seeded();
    await appendTurn(store, id, { generation_id: "gen_b", user: { content: "q" } });
    const r = await appendTurn(store, id, { generation_id: "gen_b", user: { content: "q" }, assistant: { content: "a" } });
    expect(r.deduped.user).toBe(true);
    expect(r.assistantSeq).toBe(2);
  });
  test("a dangling identical user turn is reused by a retry with a NEW generation_id", async () => {
    const { store, id } = await seeded();
    await appendTurn(store, id, { generation_id: "gen_c", user: { content: "misma pregunta" } });
    const r = await appendTurn(store, id, { generation_id: "gen_d", user: { content: "misma pregunta" }, assistant: { content: "a" } });
    expect(r.userSeq).toBe(1);
    expect(r.assistantSeq).toBe(2);
    expect((await store.listMessages(id)).map((m) => m.role)).toEqual(["user", "assistant"]);
  });
  test("an empty assistant answer writes no assistant row", async () => {
    const { store, id } = await seeded();
    const r = await appendTurn(store, id, { generation_id: "gen_e", user: { content: "q" }, assistant: { content: "   " } });
    expect(r.assistantSeq).toBeNull();
    expect((await store.listMessages(id)).length).toBe(1);
  });
  test("seq is strictly increasing across turns", async () => {
    const { store, id } = await seeded();
    await appendTurn(store, id, { generation_id: "g1", user: { content: "q1" }, assistant: { content: "a1" } });
    const r = await appendTurn(store, id, { generation_id: "g2", user: { content: "q2" }, assistant: { content: "a2" } });
    expect(r.userSeq).toBe(3);
    expect(r.assistantSeq).toBe(4);
  });
});

describe("createTurnPersistence", () => {
  test("begin() creates the conversation lazily with the 60-char fallback title; complete() appends and titles", async () => {
    const store = new MemoryConversationStore();
    const p = createTurnPersistence({ store, actor: alice, request: req() });
    const begun = await p.begin();
    expect(begun?.isNew).toBe(true);
    expect(begun?.userSeq).toBe(1);
    const conv = await store.getConversation(begun!.conversationId, alice);
    expect(conv?.title).toBe("¿Cómo va la educación en Paraguay?");
    const done = await p.complete({ answer: "Respuesta [[cite:wb-1]]", citations: [{ id: "wb-1", source: "WB", title: "T", url: "https://x" }], followups: ["¿Y Bolivia?"], model: "m", provider: "openrouter", sovereign: false, truncated: false, status: "ok", tools: [{ name: "search_corpus", detail: "x", found: "3" }], usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0 }, title: "Educación en Paraguay" });
    expect(done).toEqual({ persisted: true, seq: 2, title: "Educación en Paraguay" });
    const msgs = await store.listMessages(begun!.conversationId);
    expect(msgs[1].citations[0].id).toBe("wb-1");
    expect(msgs[1].meta?.tools?.[0].found).toBe("3");
    expect(msgs[0].meta?.context?.country).toBe("PRY");
    expect((await store.getConversation(begun!.conversationId, alice))?.title).toBe("Educación en Paraguay");
  });
  test("initialTitle (headless API chat) names a new conversation and is never replaced by the model title", async () => {
    const store = new MemoryConversationStore();
    const p = createTurnPersistence({ store, actor: alice, request: req(), initialTitle: "Informe Q4" });
    const begun = await p.begin();
    expect((await store.getConversation(begun!.conversationId, alice))?.title).toBe("Informe Q4");
    const done = await p.complete({ answer: "a", citations: [], truncated: false, status: "ok", title: "Título Haiku" });
    expect(done).toEqual({ persisted: true, seq: 2 });
    expect((await store.getConversation(begun!.conversationId, alice))?.title).toBe("Informe Q4");
  });
  test("a second turn on an existing conversation is not new and keeps the title", async () => {
    const store = new MemoryConversationStore();
    const first = createTurnPersistence({ store, actor: alice, request: req() });
    const b1 = await first.begin();
    await first.complete({ answer: "a", citations: [], truncated: false, status: "ok", title: "Título Haiku" });
    const second = createTurnPersistence({ store, actor: alice, request: { ...req(b1!.conversationId, "¿Y Bolivia?"), generation_id: "gen_2" } });
    const b2 = await second.begin();
    expect(b2?.conversationId).toBe(b1!.conversationId);
    expect(b2?.isNew).toBe(false);
    expect(b2?.userSeq).toBe(3);
    await second.complete({ answer: "b", citations: [], truncated: false, status: "ok", title: "otro" });
    expect((await store.getConversation(b1!.conversationId, alice))?.title).toBe("Título Haiku");
  });
  test("begin() with a conversationId the actor cannot edit creates a fresh conversation", async () => {
    const store = new MemoryConversationStore();
    const theirs = await store.createConversation({ ownerUserId: bob.userId, organizationId: "org_1", title: "de Bob" });
    await store.updateConversation(theirs.id, { visibility: "org" });
    const p = createTurnPersistence({ store, actor: alice, request: req(theirs.id) });
    const begun = await p.begin();
    expect(begun?.isNew).toBe(true);
    expect(begun?.conversationId).not.toBe(theirs.id);
    expect((await store.listMessages(theirs.id)).length).toBe(0);
    const deleted = await store.createConversation({ ownerUserId: alice.userId, organizationId: null, title: "x" });
    await store.softDeleteConversation(deleted.id);
    const p2 = createTurnPersistence({ store, actor: alice, request: req(deleted.id) });
    expect((await p2.begin())?.conversationId).not.toBe(deleted.id);
  });
  test("complete() with an empty answer still reports persisted (user turn only)", async () => {
    const store = new MemoryConversationStore();
    const p = createTurnPersistence({ store, actor: alice, request: req() });
    const begun = await p.begin();
    const done = await p.complete({ answer: "", citations: [], truncated: false, status: "aborted", errorCode: "aborted" });
    expect(done).toEqual({ persisted: true, seq: 1 });
    expect((await store.listMessages(begun!.conversationId)).length).toBe(1);
  });
  test("begin() returns null when the store never resolves, inside its deadline", async () => {
    const hanging = new MemoryConversationStore();
    const stuck = Object.assign(Object.create(Object.getPrototypeOf(hanging)), hanging, {
      createConversation: () => new Promise<never>(() => {}),
      getConversation: () => new Promise<never>(() => {}),
    }) as ConversationStore;
    const errors: string[] = [];
    const p = createTurnPersistence({ store: stuck, actor: alice, request: req(), deadlineMs: 20, onError: (stage) => errors.push(stage) });
    const t0 = Date.now();
    expect(await p.begin()).toBeNull();
    expect(Date.now() - t0).toBeLessThan(500);
    expect(errors).toEqual(["begin"]);
    expect(await p.complete({ answer: "a", citations: [], truncated: false, status: "ok" })).toEqual({ persisted: false });
  });
  test("a store that throws never throws out of begin()", async () => {
    const base = new MemoryConversationStore();
    const broken = Object.assign(Object.create(Object.getPrototypeOf(base)), base, {
      createConversation: async () => {
        throw new Error("boom");
      },
    }) as ConversationStore;
    const p = createTurnPersistence({ store: broken, actor: alice, request: req(), onError: () => {} });
    expect(await p.begin()).toBeNull();
  });
  test("complete() is a no-op when begin() was never called", async () => {
    const p = createTurnPersistence({ store: new MemoryConversationStore(), actor: alice, request: req() });
    expect(await p.complete({ answer: "a", citations: [], truncated: false, status: "ok" })).toEqual({ persisted: false });
  });
});

describe("withDeadline", () => {
  test("resolves the value when it wins and the fallback when it does not", async () => {
    expect(await withDeadline(Promise.resolve(1), 50, 0)).toBe(1);
    expect(await withDeadline(new Promise<number>(() => {}), 10, 0)).toBe(0);
    expect(await withDeadline(Promise.reject(new Error("x")), 10, -1)).toBe(-1);
  });
});

describe("memory store listing + scope", () => {
  test("personal lists only mine; all adds org-shared; search is diacritic-insensitive", async () => {
    const store = new MemoryConversationStore();
    const mine = await store.createConversation({ ownerUserId: alice.userId, organizationId: null, title: "Educación en Paraguay" });
    const bobsShared = await store.createConversation({ ownerUserId: bob.userId, organizationId: "org_1", title: "Energía" });
    await store.updateConversation(bobsShared.id, { visibility: "org" });
    await store.createConversation({ ownerUserId: bob.userId, organizationId: null, title: "privado de Bob" });
    const personal = await store.listConversations(alice, { scope: "personal", limit: 50 });
    expect(personal.map((c) => c.id)).toEqual([mine.id]);
    const all = await store.listConversations(alice, { scope: "all", limit: 50 });
    expect(all.map((c) => c.id).sort()).toEqual([mine.id, bobsShared.id].sort());
    const q = await store.listConversations(alice, { scope: "all", q: "educacion", limit: 50 });
    expect(q.map((c) => c.id)).toEqual([mine.id]);
    expect(await store.getConversation(bobsShared.id, carol)).toBeNull();
  });
  test("findConversationByGeneration finds the owner's conversation holding that generation_id", async () => {
    const store = new MemoryConversationStore();
    const c = await store.createConversation({ ownerUserId: alice.userId, organizationId: null, title: "t" });
    await appendTurn(store, c.id, { generation_id: "gen_z", user: { content: "q" } });
    expect((await store.findConversationByGeneration(alice.userId, "gen_z"))?.id).toBe(c.id);
    expect(await store.findConversationByGeneration(bob.userId, "gen_z")).toBeNull();
  });
});

describe("log entries from the store (QUESTION_LOG_TOKEN endpoints)", () => {
  test("hashUserId is stable, salted and 16 hex chars", () => {
    const env = { SCRAPE_HASH_SALT: "s" };
    expect(hashUserId("u_alice", env)).toMatch(/^[0-9a-f]{16}$/);
    expect(hashUserId("u_alice", env)).toBe(hashUserId("u_alice", env));
    expect(hashUserId("u_alice", env)).not.toBe(hashUserId("u_alice", { SCRAPE_HASH_SALT: "other" }));
  });
  test("turn + question entries keep the Redis shapes plus user_hash, newest first", async () => {
    const store = new MemoryConversationStore();
    const p = createTurnPersistence({ store, actor: alice, request: req() });
    await p.begin();
    await p.complete({ answer: "Respuesta", citations: [{ id: "wb-1", source: "WB", title: "T", url: "https://x" }], followups: ["f"], model: "m", provider: "openrouter", truncated: false, status: "ok", verification: { claims: 2, traceable: 2, sources: 1, unverified_ids: [], uncited_figures: 0, contradictions: 0, values_confirmed: 1, values_checked: 1 }, usage: { input_tokens: 5, output_tokens: 6, cache_read_input_tokens: 0 } });
    const turns = await turnLogEntriesFromStore(store, 10, { SCRAPE_HASH_SALT: "s" });
    expect(turns.length).toBe(1);
    expect(turns[0].question).toBe("¿Cómo va la educación en Paraguay?");
    expect(turns[0].answer).toBe("Respuesta");
    expect(turns[0].country).toBe("PRY");
    expect(turns[0].generation_id).toBe("gen_1");
    expect(turns[0].citation_ids).toEqual(["wb-1"]);
    expect(turns[0].verify?.verified).toBe(2);
    expect(turns[0].status).toBe("ok");
    expect(turns[0].user_hash).toBe(hashUserId("u_alice", { SCRAPE_HASH_SALT: "s" }));
    expect((turns[0] as Record<string, unknown>).owner_user_id).toBeUndefined();
    const qs = await questionLogEntriesFromStore(store, 10, { SCRAPE_HASH_SALT: "s" });
    expect(qs[0].id).toBe("gen_1");
    expect(qs[0].route).toBe("/atlas");
    expect(qs[0].user_hash).toBe(turns[0].user_hash);
  });
});

describe("parseConversationsPath", () => {
  test("path ids, Vercel ?id= fallback, the messages sub-route and malformed ids", () => {
    expect(parseConversationsPath(new URL("https://f.xyz/api/conversations"))).toEqual({ id: null, sub: null, malformed: false });
    expect(parseConversationsPath(new URL("https://f.xyz/api/conversations/"))).toEqual({ id: null, sub: null, malformed: false });
    expect(parseConversationsPath(new URL("https://f.xyz/api/conversations/conv_00000001abcdef"))).toEqual({ id: "conv_00000001abcdef", sub: null, malformed: false });
    expect(parseConversationsPath(new URL("https://f.xyz/api/conversations/conv_00000001abcdef/messages"))).toEqual({ id: "conv_00000001abcdef", sub: "messages", malformed: false });
    expect(parseConversationsPath(new URL("https://f.xyz/api/conversations?id=conv_00000001abcdef"))).toEqual({ id: "conv_00000001abcdef", sub: null, malformed: false });
    expect(parseConversationsPath(new URL("https://f.xyz/api/conversations/x%20y"))).toEqual({ id: null, sub: null, malformed: true });
    expect(parseConversationsPath(new URL("https://f.xyz/api/conversations/conv_00000001abcdef/other"))).toEqual({ id: null, sub: null, malformed: true });
  });
});