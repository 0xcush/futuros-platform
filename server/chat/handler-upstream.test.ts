// Upstream error classification + cache_control rejection recovery.
//
// Production symptom (futuros.xyz, 2026-09-15): every turn returned bare SSE
// `error {code:"upstream"}` in ~0.5s with the generic ES copy "El proveedor de
// inferencia no devolvió respuesta". Two gaps made that opaque and sticky:
//
//   1. The outer catch never attached `reason`/`status`, so auth vs credits vs
//      unavailable all rendered as the same "retry in a moment" line.
//   2. A 400 from OpenRouter rejecting `cache_control` (no routed endpoint
//      supports Anthropic prompt caching) was treated as a dead provider with
//      nowhere to fail over to — one key, one request shape, permanent outage.
//
// These tests pin both: classification is status-derived and secret-free, and a
// cache_control 400 retries the same round once without the cache breakpoint.
// Scripted fakes, no network. `bun test`.

import { test, expect } from "bun:test";
import Anthropic from "@anthropic-ai/sdk";
import { FsDataSource } from "./data-fs.js";
import { classifyUpstream, parseChatRequest, runChat, type ChatClientLike } from "./handler.js";
import type { ChatProvider } from "./provider.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);
const REQ = parseChatRequest({ messages: [{ role: "user", content: "ping" }], lang: "es" });

async function drain(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const events: Array<{ event: string; data: unknown }> = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message";
      const dataLines: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
      }
      if (dataLines.length) events.push({ event, data: JSON.parse(dataLines.join("\n")) });
    }
  }
  return events;
}

function fakeMessage(partial: Record<string, unknown> = {}) {
  return {
    id: "msg_x",
    type: "message",
    role: "assistant",
    model: "fake",
    content: [{ type: "text", text: "ok." }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0 },
    ...partial,
  } as never;
}

type Turn = {
  text?: string[];
  message?: Record<string, unknown>;
  failBeforeText?: Error;
};

function scriptedClient(turns: Turn[]) {
  let round = 0;
  const params: Anthropic.MessageStreamParams[] = [];
  const client: ChatClientLike = {
    messages: {
      stream(p) {
        params.push(p);
        const turn = turns[Math.min(round, turns.length - 1)];
        round++;
        return {
          on(_event: "text", cb: (d: string) => void) {
            if (!turn.failBeforeText) for (const chunk of turn.text ?? ["ok."]) cb(chunk);
            return this;
          },
          async finalMessage() {
            if (turn.failBeforeText) throw turn.failBeforeText;
            return fakeMessage(turn.message ?? {});
          },
        };
      },
    },
  };
  return { client, params, rounds: () => round };
}

function fakeProvider(id: "sovereign" | "openrouter" | "anthropic", model: string, client: ChatClientLike): ChatProvider {
  return {
    info: { id, label: id, sovereign: id === "sovereign", model },
    createClient: () => client as never,
    answerModel: () => model,
    followupModel: () => model,
  };
}

test("classifyUpstream maps status to the documented reason codes", () => {
  expect(classifyUpstream(new Anthropic.APIError(401, {}, "bad key", undefined))).toMatchObject({
    reason: "auth",
    status: 401,
  });
  expect(classifyUpstream(new Anthropic.APIError(403, {}, "forbidden", undefined))).toMatchObject({
    reason: "auth",
    status: 403,
  });
  expect(
    classifyUpstream(
      new Anthropic.APIError(
        403,
        { error: { type: "forbidden", message: "Access denied by security policy" } },
        undefined,
        undefined,
      ),
    ),
  ).toMatchObject({
    reason: "unavailable",
    status: 403,
  });
  expect(classifyUpstream(new Anthropic.APIError(402, {}, "payment required", undefined))).toMatchObject({
    reason: "credits",
    status: 402,
  });
  expect(classifyUpstream(new Anthropic.APIError(503, {}, "overloaded", undefined))).toMatchObject({
    reason: "unavailable",
    status: 503,
  });
  expect(classifyUpstream(new Anthropic.APIConnectionError({ message: "Connection error." }))).toMatchObject({
    reason: "unavailable",
  });
  expect(classifyUpstream(new Anthropic.APIError(400, {}, "bad request", undefined))).toMatchObject({
    reason: "upstream",
    status: 400,
  });
});

test("exhausted chain surfaces reason+status on the upstream error event", async () => {
  const only = scriptedClient([
    { text: [], failBeforeText: new Anthropic.APIError(401, {}, "invalid x-api-key", undefined) },
  ]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", only.client)],
      followups: false,
    }),
  );
  const err = events.find((e) => e.event === "error")?.data as {
    code: string;
    reason?: string;
    status?: number;
  };
  expect(err).toMatchObject({ code: "upstream", message: "upstream", reason: "auth", status: 401 });
});

test("cache_control rejection retries once without the cache breakpoint and answers", async () => {
  // SDK rebuilds `message` from status+body; the body text is what operators
  // see in logs, but the retry trigger is status===400 (see handler).
  const cacheErr = new Anthropic.APIError(
    400,
    {
      type: "error",
      error: {
        type: "invalid_request_error",
        message: "No endpoints available that support Anthropic's context management features",
      },
    },
    undefined,
    undefined,
  );
  const client = scriptedClient([
    { text: [], failBeforeText: cacheErr },
    { text: ["recuperado."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "recuperado." }] } },
  ]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", client.client)],
      followups: false,
    }),
  );
  expect(events.find((e) => e.event === "error")).toBeUndefined();
  expect(events[events.length - 1]?.event).toBe("done");
  expect(client.rounds()).toBe(2);
  // First attempt used the cache breakpoint; the retry did not.
  const sys0 = client.params[0]?.system;
  const sys1 = client.params[1]?.system;
  expect(Array.isArray(sys0) && sys0[0] && "cache_control" in sys0[0]).toBe(true);
  expect(Array.isArray(sys1) && sys1[0] && !("cache_control" in sys1[0])).toBe(true);
  const text = events
    .filter((e) => e.event === "text")
    .map((e) => (e.data as { d: string }).d)
    .join("");
  expect(text).toBe("recuperado.");
});

test("a persistent 400 still fails after the one cache_control strip retry", async () => {
  const other = scriptedClient([
    { text: [], failBeforeText: new Anthropic.APIError(400, { type: "error" }, undefined, undefined) },
    { text: [], failBeforeText: new Anthropic.APIError(400, { type: "error" }, undefined, undefined) },
  ]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", other.client)],
      followups: false,
    }),
  );
  const err = events.find((e) => e.event === "error")?.data as { reason?: string; status?: number };
  expect(err?.reason).toBe("upstream");
  expect(err?.status).toBe(400);
  // One strip retry, then concede — never loop.
  expect(other.rounds()).toBe(2);
  expect(other.params[0]?.system && Array.isArray(other.params[0].system) && "cache_control" in (other.params[0].system[0] as object)).toBe(true);
  expect(other.params[1]?.system && Array.isArray(other.params[1].system) && !("cache_control" in (other.params[1].system[0] as object))).toBe(true);
});

// 2026-09-15 (second wave): production 403'd on every turn with OpenRouter's
// `permission_error: Key limit exceeded (total limit)`. The key was VALID (the
// auth/key probe returned 200) — its spend cap was exhausted. Mapping that 403
// to "auth" told the user the key was invalid or expired and sent the operator
// hunting for a credential problem that did not exist. A spend-cap body is a
// credits condition regardless of the status the gateway chose.
test("classifyUpstream reads an exhausted spend cap (403 'Key limit exceeded') as credits, not auth", () => {
  const capped = new Anthropic.APIError(
    403,
    {
      type: "error",
      error: {
        type: "permission_error",
        message: "Key limit exceeded (total limit). Manage it using https://openrouter.ai/settings/keys",
        error_type: "permission_denied",
      },
    },
    undefined,
    undefined,
  );
  expect(classifyUpstream(capped)).toMatchObject({ reason: "credits", status: 403 });
  // Gateway phrasing of the same condition.
  const insufficient = new Anthropic.APIError(
    403,
    { type: "error", error: { type: "permission_error", message: "Your account or API key has insufficient credits." } },
    undefined,
    undefined,
  );
  expect(classifyUpstream(insufficient)).toMatchObject({ reason: "credits", status: 403 });
  // A plain 403 with no spend-cap phrasing still reads as auth.
  expect(classifyUpstream(new Anthropic.APIError(403, {}, "forbidden", undefined))).toMatchObject({ reason: "auth" });
});
