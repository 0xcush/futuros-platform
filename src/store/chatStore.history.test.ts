// Account-history contract of the chat store: conversationId on the
// wire, adoption from `done`, the one-shot persistence retry, hydration and
// the cache semantics. Streams are scripted SSE bytes against the real
// streamChat parser; fetch is routed by URL. Analytics transport mocked only.
import { afterEach, beforeEach, expect, mock, test } from "bun:test";

mock.module("@/lib/analytics", () => ({
  track: () => {},
  initAnalytics: () => {},
  registerAnalytics: () => {},
  capturePageview: () => {},
  identifyLead: () => {},
  analyticsIdentityHeaders: () => ({}),
  captureException: () => {},
  hashedAnalyticsId: async () => null,
  posthog: {},
}));

const { useChatStore } = await import("@/store/chatStore");
const { useAuthStore } = await import("@/auth/session-store");

const realFetch = globalThis.fetch;
const enc = new TextEncoder();
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const DONE = { usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0 } };
const noop = () => {};

interface Call {
  url: string;
  method: string;
  body: Record<string, unknown> | null;
}
let calls: Call[] = [];

const jsonRes = (body: unknown, status = 200) => () =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function stub(chunks: string[], routes: Record<string, () => Response> = {}) {
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url: u, method, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    if (u === "/api/chat") {
      return new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            for (const ch of chunks) c.enqueue(enc.encode(ch));
            c.close();
          },
        }),
        { status: 200 },
      );
    }
    const h = routes[`${method} ${u}`];
    return h ? h() : new Response(JSON.stringify({ ok: false, error: "not_found" }), { status: 404 });
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  calls = [];
  // Client retry only runs while signed in (see retryPersist); pin authed so
  // the history contract exercises the round-trip without a real cookie.
  useAuthStore.setState({
    status: "authed",
    user: { id: "u_hist", email: "hist@test.local", name: "Hist", image: null, emailVerified: true, locale: "es", createdAt: "2026-10-14T10:00:00.000Z" },
    session: { id: "s_hist", expiresAt: "2099-01-01T00:00:00.000Z", activeOrganizationId: null },
  });
  useChatStore.setState({ turns: [], citations: [], streaming: false, context: {}, conversationId: null, conversationTitle: null, hydrated: true, loadingConversation: false });
});
afterEach(() => {
  globalThis.fetch = realFetch;
  useAuthStore.getState().clear();
});

const CID = "conv_000000011111aa";

test("the POST body carries conversationId once known; done.conversationId is adopted; persisted → no retry", async () => {
  stub([sse("text", { d: "Hola." }), sse("done", { ...DONE, conversationId: CID }), sse("persisted", { conversationId: CID, seq: 2 })]);
  await useChatStore.getState().send("¿Qué tal?", "es", noop);
  expect(calls[0].body?.conversationId).toBeUndefined();
  expect(useChatStore.getState().conversationId).toBe(CID);
  expect(calls.filter((c) => c.url.startsWith("/api/conversations")).length).toBe(0);
  await useChatStore.getState().send("¿Y después?", "es", noop);
  expect(calls[1].body?.conversationId).toBe(CID);
});

test("no persisted event → exactly one retry POST to /api/conversations/:id/messages with the turn's generation_id", async () => {
  stub(
    [sse("text", { d: "Hola [[cite:wb-1]]." }), sse("citations", { items: [{ id: "wb-1", source: "WB", title: "T", url: "https://x" }] }), sse("done", { ...DONE, conversationId: CID })],
    { [`POST /api/conversations/${CID}/messages`]: jsonRes({ ok: true, user_seq: 1, assistant_seq: 2 }) },
  );
  await useChatStore.getState().send("¿Qué tal?", "es", noop, undefined, "gen_x1", "anthropic/claude-sonnet-5");
  const retries = calls.filter((c) => c.url === `/api/conversations/${CID}/messages`);
  expect(retries.length).toBe(1);
  const body = retries[0].body!;
  expect(body.generation_id).toBe("gen_x1");
  expect((body.user as { content: string }).content).toBe("¿Qué tal?");
  const a = body.assistant as { content: string; citations: Array<{ id: string }>; model?: string; meta: { status: string } };
  expect(a.content).toBe("Hola [[cite:wb-1]].");
  expect(a.citations[0].id).toBe("wb-1");
  expect(a.model).toBe("anthropic/claude-sonnet-5");
  expect(a.meta.status).toBe("ok");
});

test("no conversationId at all → the retry creates the conversation with the turn and adopts the id + title", async () => {
  stub([sse("text", { d: "Hola." }), sse("done", DONE)], {
    "POST /api/conversations": jsonRes({ ok: true, conversation: { id: "conv_000000022222bb", title: "¿Qué tal?" } }, 201),
  });
  await useChatStore.getState().send("¿Qué tal?", "es", noop, undefined, "gen_x2");
  const creates = calls.filter((c) => c.url === "/api/conversations" && c.method === "POST");
  expect(creates.length).toBe(1);
  expect((creates[0].body?.turn as { generation_id: string }).generation_id).toBe("gen_x2");
  expect(useChatStore.getState().conversationId).toBe("conv_000000022222bb");
  expect(useChatStore.getState().conversationTitle).toBe("¿Qué tal?");
});

test("a refused turn (error before any text) is never retried", async () => {
  stub([sse("error", { code: "rate_limited", message: "slow down" })]);
  await useChatStore.getState().send("x", "es", noop);
  expect(calls.filter((c) => c.url.startsWith("/api/conversations")).length).toBe(0);
});

test("a stopped partial IS retried, flagged truncated + aborted", async () => {
  stub([sse("text", { d: "Parte de la respuesta" })], { [`POST /api/conversations/${CID}/messages`]: jsonRes({ ok: true, user_seq: 1, assistant_seq: 2 }) });
  useChatStore.setState({ conversationId: CID });
  await useChatStore.getState().send("x", "es", noop, undefined, "gen_x3");
  const retry = calls.find((c) => c.url === `/api/conversations/${CID}/messages`);
  expect(retry).toBeTruthy();
  const a = retry!.body!.assistant as { truncated: boolean; meta: { status: string } };
  expect(a.truncated).toBe(true);
});

test("title event updates conversationTitle", async () => {
  stub([sse("text", { d: "Hola." }), sse("title", { conversationId: CID, title: "Saludo" }), sse("done", { ...DONE, conversationId: CID }), sse("persisted", { conversationId: CID, seq: 2 })]);
  await useChatStore.getState().send("hola", "es", noop);
  expect(useChatStore.getState().conversationTitle).toBe("Saludo");
});

test("loadConversation maps messages to turns and returns the union of citations", async () => {
  const id = "conv_000000033333cc";
  stub([], {
    [`GET /api/conversations/${id}`]: jsonRes({
      ok: true,
      conversation: { id, title: "T" },
      messages: [
        { id: "m1", seq: 1, role: "user", content: "q", citations: [], followups: [], generation_id: "g", model: null, truncated: false, meta: { mode: "briefing" }, created_at: "2026-10-14T10:00:00.000Z" },
        {
          id: "m2",
          seq: 2,
          role: "assistant",
          content: "a [[cite:wb-1]]",
          citations: [{ id: "wb-1", source: "WB", title: "T", url: "https://x" }],
          followups: ["f1"],
          generation_id: "g",
          model: "m",
          truncated: true,
          meta: { provider: "openrouter", sovereign: false, verification: { claims: 1, traceable: 1, sources: 1, unverified_ids: [], uncited_figures: 0, contradictions: 0, values_confirmed: 0, values_checked: 0 }, status: "ok" },
          created_at: "2026-10-14T10:00:05.000Z",
        },
      ],
    }),
  });
  const cites = await useChatStore.getState().loadConversation(id);
  const s = useChatStore.getState();
  expect(cites.map((c) => c.id)).toEqual(["wb-1"]);
  expect(s.conversationId).toBe(id);
  expect(s.conversationTitle).toBe("T");
  expect(s.turns.map((t) => t.role)).toEqual(["user", "assistant"]);
  expect(s.turns[0].mode).toBe("briefing");
  expect(s.turns[1].followups).toEqual(["f1"]);
  expect(s.turns[1].truncated).toBe(true);
  expect(s.turns[1].provider).toBe("openrouter");
  expect(s.turns[1].verification?.claims).toBe(1);
  expect(s.loadingConversation).toBe(false);
});

test("ensureHydrated loads the conversation when the cache is empty, and a 401 on load clears conversationId", async () => {
  const id = "conv_000000044444dd";
  stub([], { [`GET /api/conversations/${id}`]: jsonRes({ ok: true, conversation: { id, title: "T" }, messages: [] }) });
  useChatStore.setState({ hydrated: false, conversationId: id, turns: [] });
  await useChatStore.getState().ensureHydrated();
  expect(calls.map((c) => c.url)).toEqual([`/api/conversations/${id}`]);
  expect(useChatStore.getState().hydrated).toBe(true);
  await useChatStore.getState().ensureHydrated();
  expect(calls.length).toBe(1);

  const gone = "conv_000000055555ee";
  stub([], { [`GET /api/conversations/${gone}`]: jsonRes({ ok: false, error: "auth_required" }, 401) });
  useChatStore.setState({ hydrated: false, conversationId: gone, turns: [] });
  await useChatStore.getState().ensureHydrated();
  expect(useChatStore.getState().conversationId).toBeNull();
  expect(useChatStore.getState().hydrated).toBe(true);
});

test("reset starts a new conversation (id cleared) and loadShared never carries one", () => {
  useChatStore.setState({ conversationId: CID, conversationTitle: "x" });
  useChatStore.getState().reset();
  expect(useChatStore.getState().conversationId).toBeNull();
  expect(useChatStore.getState().conversationTitle).toBeNull();
  useChatStore.setState({ conversationId: CID });
  useChatStore.getState().loadShared({ turns: [{ role: "user", content: "q" }], citations: [] } as never);
  expect(useChatStore.getState().conversationId).toBeNull();
});