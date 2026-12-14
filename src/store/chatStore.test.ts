// Funnel-contract tests for the chat store's send path. PostHog showed
// chat_generation 2511 vs chat_submit 6 and chat_fail 14 > submits: send paths
// that never tracked a submit, fail events without a join key, and a tracked
// mode ("normal") the server never runs. These pin the contract:
//   - EVERY turn that leaves the client carries a chat_submit/chat_query pair,
//     even a programmatic send (tour) that supplied no generationId;
//   - one generation_id is minted per turn and is byte-identical across
//     chat_submit, chat_query, the POST body and chat_fail;
//   - a stream that ends blank (no content, no error, not stopped) is a
//     tracked failure, not a silent empty bubble.
// Streams are scripted as raw SSE bytes against the real streamChat parser
// (same technique as chat-client.test.ts); only the analytics transport is
// mocked, so the real chat-analytics shape code runs.

import { afterEach, beforeEach, expect, mock, test } from "bun:test";

const captured: Array<{ event: string; props: Record<string, unknown> }> = [];
mock.module("@/lib/analytics", () => ({
  track: (event: string, props?: Record<string, unknown>) => {
    captured.push({ event, props: props ?? {} });
  },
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

const realFetch = globalThis.fetch;
const enc = new TextEncoder();
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

let lastBody: Record<string, unknown> | null = null;

/** Stub fetch with a scripted SSE response, capturing the POST body. */
function fetchStreaming(chunks: string[], status = 200) {
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    lastBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    return new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const ch of chunks) c.enqueue(enc.encode(ch));
          c.close();
        },
      }),
      { status },
    );
  }) as unknown as typeof fetch;
}

const events = (name: string) => captured.filter((e) => e.event === name);
const noop = () => {};
const DONE = { usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0 } };

beforeEach(() => {
  captured.length = 0;
  lastBody = null;
  useChatStore.setState({ turns: [], citations: [], streaming: false, context: {} });
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("a programmatic send with no generationId still tracks submit, sharing the POST body's id", async () => {
  fetchStreaming([sse("text", { d: "Respuesta." }), sse("done", DONE)]);
  useChatStore.setState({ context: { route: "/atlas", country: "BRA" } });
  await useChatStore.getState().send("¿Cómo va Brasil?", "es", noop);

  const submits = events("chat_submit");
  const queries = events("chat_query");
  expect(submits.length).toBe(1);
  expect(queries.length).toBe(1);
  expect(submits[0].props.via).toBe("programmatic");
  expect(submits[0].props.country).toBe("BRA");
  // The tracked mode is the product default, never the retired "normal".
  expect(submits[0].props.mode).toBe("full");
  const id = submits[0].props.generation_id;
  expect(typeof id).toBe("string");
  expect(queries[0].props.generation_id).toBe(id);
  expect(lastBody?.generation_id).toBe(id);
});

test("a pre-tracked send (panel path) does not double-track and keeps the caller's id everywhere", async () => {
  fetchStreaming([sse("text", { d: "Listo." }), sse("done", DONE)]);
  await useChatStore.getState().send("¿Y México?", "es", noop, undefined, "g_panel_1");

  expect(events("chat_submit").length).toBe(0); // the caller already tracked it
  expect(lastBody?.generation_id).toBe("g_panel_1");
});

test("chat_fail always carries the turn's generation_id, including on untracked sends", async () => {
  fetchStreaming([sse("error", { code: "upstream", message: "http_500", reason: "unavailable", status: 500 })]);
  await useChatStore.getState().send("pergunta", "pt", noop);

  const fails = events("chat_fail");
  expect(fails.length).toBe(1);
  expect(fails[0].props.code).toBe("upstream");
  const id = fails[0].props.generation_id;
  expect(typeof id).toBe("string");
  expect(id).toBe(events("chat_submit")[0].props.generation_id);
  expect(id).toBe(lastBody?.generation_id);
});

test("a stream that ends blank with a clean done is tracked as chat_fail code 'empty'", async () => {
  fetchStreaming([sse("done", DONE)]);
  await useChatStore.getState().send("hola", "es", noop, undefined, "g_blank_1");

  const fails = events("chat_fail");
  expect(fails.length).toBe(1);
  expect(fails[0].props.code).toBe("empty");
  expect(fails[0].props.generation_id).toBe("g_blank_1");
});

test("a turn that streamed real content is not an 'empty' fail, and an errored one is not double-counted", async () => {
  fetchStreaming([sse("text", { d: "Contenido real." }), sse("done", DONE)]);
  await useChatStore.getState().send("hola", "es", noop);
  expect(events("chat_fail").length).toBe(0);

  captured.length = 0;
  fetchStreaming([sse("error", { code: "rate_limited", message: "slow down" })]);
  await useChatStore.getState().send("hola otra vez", "es", noop);
  // Exactly one fail (the error), not error + empty for the same blank turn.
  expect(events("chat_fail").length).toBe(1);
  expect(events("chat_fail")[0].props.code).toBe("rate_limited");
});

test("stop is not counted as chat_fail", () => {
  useChatStore.getState().stop();
  expect(events("chat_fail").length).toBe(0);
  expect(events("chat_stop").length).toBe(1);
});

test("feedback joins the turn: chat_feedback carries the submit's generation_id + country/mode/model", async () => {
  fetchStreaming([sse("text", { d: "Respuesta." }), sse("done", DONE)]);
  useChatStore.setState({ context: { route: "/atlas", country: "PER" } });
  await useChatStore.getState().send("¿Cómo va Perú?", "es", noop, undefined, undefined, "anthropic/claude-sonnet-4.6");

  const turns = useChatStore.getState().turns;
  const assistant = turns[turns.length - 1];
  expect(assistant.role).toBe("assistant");
  useChatStore.getState().setFeedback(assistant.id, "up");

  const fb = events("chat_feedback");
  expect(fb.length).toBe(1);
  expect(fb[0].props.value).toBe("up");
  // The one human quality label joins the server's chat_generation via the
  // SAME id the submit tracked and the POST body carried.
  const id = events("chat_submit")[0].props.generation_id;
  expect(fb[0].props.generation_id).toBe(id);
  expect(fb[0].props.generation_id).toBe(lastBody?.generation_id);
  expect(fb[0].props.country).toBe("PER");
  expect(fb[0].props.mode).toBe("full");
  expect(fb[0].props.model).toBe("anthropic/claude-sonnet-4.6");

  // Feedback fires later — a route change must not rewrite the snapshot.
  useChatStore.setState({ context: { route: "/mercados", country: "CHL" } });
  useChatStore.getState().setFeedback(assistant.id, "up"); // toggle off
  expect(events("chat_feedback")[1].props.value).toBe("cleared");
  expect(events("chat_feedback")[1].props.generation_id).toBe(id);
  expect(events("chat_feedback")[1].props.country).toBe("PER");
});

test("feedback on a turn without a snapshot (shared/legacy) emits value only", () => {
  useChatStore.setState({ turns: [{ id: "t_legacy", role: "assistant", content: "hola" }] });
  useChatStore.getState().setFeedback("t_legacy", "down");
  const fb = events("chat_feedback");
  expect(fb.length).toBe(1);
  expect(fb[0].props.value).toBe("down");
  expect("generation_id" in fb[0].props).toBe(false);
  expect("country" in fb[0].props).toBe(false);
});

// ── code=internal is five different failures; the funnel must tell them apart ─
// The 2026-09-10 signal was `chat_fail code=internal` on /atlas and
// /atlas/ARG, with no way to know which of the five conditions minted it. The
// wire `message` is what separates them, and the store used to drop it.

test("a server EMPTY answer is reported as internal but carries cause 'empty', not a crash", async () => {
  // What handler.ts emits when the model returns no answer text at all.
  fetchStreaming([sse("error", { code: "internal", message: "empty" }), sse("done", DONE)]);
  await useChatStore.getState().send("¿y esto?", "es", noop, undefined, "g_cause_empty");

  const fails = events("chat_fail");
  expect(fails.length).toBe(1);
  expect(fails[0].props.code).toBe("internal");
  expect(fails[0].props.cause).toBe("empty");
  expect(fails[0].props.generation_id).toBe("g_cause_empty");
});

test("a server EXCEPTION carries cause 'server' — the same code, a different failure", async () => {
  fetchStreaming([sse("error", { code: "internal", message: "internal" })]);
  await useChatStore.getState().send("¿y esto?", "es", noop, undefined, "g_cause_server");

  const fails = events("chat_fail");
  expect(fails.length).toBe(1);
  expect(fails[0].props.code).toBe("internal");
  expect(fails[0].props.cause).toBe("server");
});

test("a browser-side transport failure is separable from both, on the same code", async () => {
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  await useChatStore.getState().send("sin red", "es", noop, undefined, "g_cause_net");

  const fails = events("chat_fail").filter((f) => f.props.code === "internal");
  expect(fails.length).toBe(1);
  expect(fails[0].props.cause).toBe("network");
});

test("a severed stream mid-answer reports cause 'stream'", async () => {
  globalThis.fetch = (async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.encode(sse("text", { d: "Parcial" })));
          c.error(new Error("connection reset"));
        },
      }),
      { status: 200 },
    )) as unknown as typeof fetch;
  await useChatStore.getState().send("se corta", "es", noop, undefined, "g_cause_stream");

  const fails = events("chat_fail").filter((f) => f.props.code === "internal");
  expect(fails.length).toBe(1);
  expect(fails[0].props.cause).toBe("stream");
});

test("the cause never carries free text from a rate-limit or validation message", async () => {
  fetchStreaming([sse("error", { code: "rate_limited", message: "too many requests; retry after 42s" })]);
  await useChatStore.getState().send("rápido", "es", noop, undefined, "g_cause_free");

  const fails = events("chat_fail");
  expect(fails[0].props.cause).toBe("other");
  expect(JSON.stringify(fails[0].props)).not.toContain("42s");
});
