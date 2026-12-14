import { test, expect } from "bun:test";
import { aiGenerationProperties, chatGenerationProperties, emitChatAnalytics } from "./chat";
import type { ChatAnalyticsInput } from "./chat";

const input = (): ChatAnalyticsInput => ({
  req: {
    messages: [{ role: "user", content: "¿PIB de Chile?" }],
    lang: "es",
    mode: "full",
    generation_id: "g_abc",
    context: { route: "/atlas/CHL", country: "CHL" },
  },
  lang: "es",
  mode: "full",
  model: "anthropic/claude-sonnet-4.6",
  provider: "openrouter",
  sovereign: false,
  question: "¿PIB de Chile?",
  answer: "El PIB es 44.836 [[cite:wb-gdp-chl]].",
  status: "ok",
  usage: { input_tokens: 120, output_tokens: 80, cache_read_input_tokens: 10 },
  latencyMs: 1500,
  identity: { distinctId: "550e8400-e29b-41d4-a716-446655440000", sessionId: "sess_1" },
});

test("chat_generation carries the question and the join key", () => {
  const p = chatGenerationProperties(input());
  expect(p.question).toBe("¿PIB de Chile?");
  expect(p.generation_id).toBe("g_abc");
  expect(p.country).toBe("CHL");
  expect(p.status).toBe("ok");
  expect(p.latency_ms).toBe(1500);
});

test("$ai_generation uses official property names and the user turn as input", () => {
  const p = aiGenerationProperties(input());
  expect(p.$ai_trace_id).toBe("g_abc");
  expect(p.$ai_session_id).toBe("sess_1");
  expect(p.$ai_model).toBe("anthropic/claude-sonnet-4.6");
  expect(p.$ai_provider).toBe("openrouter");
  expect(p.$ai_input).toEqual([{ role: "user", content: "¿PIB de Chile?" }]);
  expect(p.$ai_output_tokens).toBe(80);
  expect(p.$ai_latency).toBe(1.5);
  expect(p.$ai_stream).toBe(true);
  expect(p.$ai_is_error).toBe(false);
});

test("error turns mark $ai_is_error and still keep the question", () => {
  const p = aiGenerationProperties({ ...input(), status: "error", errorCode: "upstream", answer: "" });
  expect(p.$ai_is_error).toBe(true);
  expect(p.$ai_error).toBe("upstream");
  expect(p.$ai_input).toEqual([{ role: "user", content: "¿PIB de Chile?" }]);
});

test("emit is a no-op off production", async () => {
  const calls: unknown[] = [];
  await emitChatAnalytics(input(), { VERCEL_ENV: "preview" }, async (url) => {
    calls.push(url);
    return { ok: true, status: 200 };
  });
  expect(calls).toEqual([]);
});

test("production emit sends chat_generation + $ai_generation", async () => {
  const events: string[] = [];
  await emitChatAnalytics(input(), { VERCEL_ENV: "production" }, async (_url, init) => {
    events.push((JSON.parse(String(init?.body ?? "{}")) as { event: string }).event);
    return { ok: true, status: 200 };
  });
  expect(events.sort()).toEqual(["$ai_generation", "chat_generation"]);
});
