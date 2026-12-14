// Provider-failover tests for the agent loop: a pre-answer upstream failure on
// the primary (connect, auth, 5xx — anything the SDK surfaces as an APIError
// that is not our own abort) switches to the next provider in the chain,
// re-resolves the model into THAT provider's namespace, re-badges the client
// via a second `provider` event, and threads the surviving provider into the
// follow-up generator. Once answer text has streamed, failover is forbidden —
// a second provider re-streaming would duplicate the visible answer.
//
// Scripted fakes injected through RunChatDeps.providers, no network. Run with
// `bun test`.

import { test, expect } from "bun:test";
import Anthropic from "@anthropic-ai/sdk";
import { FsDataSource } from "./data-fs.js";
import { parseChatRequest, runChat, type ChatClientLike } from "./handler.js";
import type { ChatProvider } from "./provider.js";
import type { generateFollowups } from "./followups.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

/** Collect the SSE stream into parsed { event, data } records. */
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

function fakeMessage(partial: Record<string, unknown>) {
  return {
    id: "msg_x",
    type: "message",
    role: "assistant",
    model: "fake",
    content: [],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0 },
    ...partial,
  } as never;
}

/** Turn script: `failBeforeText` rejects finalMessage() before any text streams
 *  (the pre-answer upstream failure shape); `failAfterText` streams the chunks
 *  first, then rejects (a mid-answer death). */
type Turn = {
  text: string[];
  message?: Record<string, unknown>;
  failBeforeText?: Error;
  failAfterText?: Error;
};

/** Scripted client that also counts stream() calls and records each call's params. */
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
            if (!turn.failBeforeText) for (const chunk of turn.text) cb(chunk);
            return this;
          },
          async finalMessage() {
            if (turn.failBeforeText) throw turn.failBeforeText;
            if (turn.failAfterText) throw turn.failAfterText;
            return fakeMessage(turn.message ?? {});
          },
        };
      },
    },
  };
  return { client, params, rounds: () => round };
}

/** A ChatProvider whose createClient returns the given scripted fake. */
function fakeProvider(id: "sovereign" | "openrouter" | "anthropic", model: string, client: ChatClientLike): ChatProvider {
  return {
    info: { id, label: id, sovereign: id === "sovereign", model },
    createClient: () => client as never,
    answerModel: () => model,
    followupModel: () => `${model}-followup`,
  };
}

const REQ = parseChatRequest({ messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }], lang: "es" });

const connectError = () => new Anthropic.APIConnectionError({ message: "Connection error." });
const authError = () => new Anthropic.APIError(401, { type: "error" }, "invalid x-api-key", undefined);
const serverError = () => new Anthropic.APIError(500, { type: "error" }, "overloaded", undefined);

test("primary connect failure before any text → failover answers, model re-resolved, provider re-badged", async () => {
  const primary = scriptedClient([{ text: [], failBeforeText: connectError() }]);
  const fallback = scriptedClient([
    { text: ["Respuesta ", "del fallback."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "Respuesta del fallback." }] } },
  ]);
  const providers = [
    fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client),
    fakeProvider("anthropic", "claude-sonnet-4-6", fallback.client),
  ];

  const events = await drain(await runChat(REQ, { data, apiKey: "test", providers, followups: false }));
  const order = events.map((e) => e.event);

  // No error surfaced — the outage was absorbed by the fallback.
  expect(order).not.toContain("error");
  expect(order[order.length - 1]).toBe("done");
  // Both providers were announced, primary first, fallback after the switch.
  const badges = events.filter((e) => e.event === "provider").map((e) => (e.data as { id: string }).id);
  expect(badges).toEqual(["openrouter", "anthropic"]);
  // The retried round ran on the fallback with the fallback's OWN model id —
  // reusing the OpenRouter slug against api.anthropic.com would 404.
  expect(fallback.params[0].model).toBe("claude-sonnet-4-6");
  expect(primary.rounds()).toBe(1);
  expect(fallback.rounds()).toBe(1);
  // The answer text is the fallback's.
  const text = events.filter((e) => e.event === "text").map((e) => (e.data as { d: string }).d).join("");
  expect(text).toBe("Respuesta del fallback.");
});

test("auth/credits failure (401) also fails over — the SDK does not retry those in place", async () => {
  const primary = scriptedClient([{ text: [], failBeforeText: authError() }]);
  const fallback = scriptedClient([
    { text: ["ok."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "ok." }] } },
  ]);
  const providers = [
    fakeProvider("sovereign", "qwen2.5-72b", primary.client),
    fakeProvider("anthropic", "claude-sonnet-4-6", fallback.client),
  ];
  const events = await drain(await runChat(REQ, { data, apiKey: "test", providers, followups: false }));
  expect(events.map((e) => e.event)).not.toContain("error");
  expect(events[events.length - 1].event).toBe("done");
  expect(fallback.rounds()).toBe(1);
});

test("failover still allowed after a TOOL round, while no answer text has streamed", async () => {
  // Round 1 succeeds on the primary (tool_use, no text). Round 2's request dies
  // with a 5xx — the client draft is still blank (interstitial text was never
  // streamed), so the fallback retries round 2 with the tool results in history.
  const primary = scriptedClient([
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }],
      },
    },
    { text: [], failBeforeText: serverError() },
  ]);
  const fallback = scriptedClient([
    { text: ["Con datos."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "Con datos." }] } },
  ]);
  const providers = [
    fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client),
    fakeProvider("anthropic", "claude-sonnet-4-6", fallback.client),
  ];

  const events = await drain(await runChat(REQ, { data, apiKey: "test", providers, followups: false }));
  const order = events.map((e) => e.event);
  expect(order).toContain("tool");
  expect(order).not.toContain("error");
  expect(order[order.length - 1]).toBe("done");
  expect(primary.rounds()).toBe(2);
  expect(fallback.rounds()).toBe(1);
  // The fallback's request carries the tool_result history from the primary's round.
  const roles = (fallback.params[0].messages as Array<{ role: string }>).map((m) => m.role);
  expect(roles).toEqual(["user", "assistant", "user"]);
});

test("NO failover once answer text has streamed — a mid-answer death stays an upstream error", async () => {
  // The primary streams part of the answer, then the stream dies with a 5xx.
  // Failing over would re-stream the answer after tokens are already on screen,
  // duplicating visible text — so the loop must surface the upstream error.
  const primary = scriptedClient([
    { text: ["Respuesta a medias"], failAfterText: serverError() },
  ]);
  const fallback = scriptedClient([
    { text: ["nunca."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "nunca." }] } },
  ]);
  const providers = [
    fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client),
    fakeProvider("anthropic", "claude-sonnet-4-6", fallback.client),
  ];

  const events = await drain(await runChat(REQ, { data, apiKey: "test", providers, followups: false }));
  const err = events.find((e) => e.event === "error")?.data as { code: string } | undefined;
  expect(err?.code).toBe("upstream");
  // The fallback was never consulted and never re-badged.
  expect(fallback.rounds()).toBe(0);
  const badges = events.filter((e) => e.event === "provider").map((e) => (e.data as { id: string }).id);
  expect(badges).toEqual(["openrouter"]);
});

test("chain exhausted (every provider fails pre-answer) → honest upstream error", async () => {
  const primary = scriptedClient([{ text: [], failBeforeText: connectError() }]);
  const fallback = scriptedClient([{ text: [], failBeforeText: serverError() }]);
  const providers = [
    fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client),
    fakeProvider("anthropic", "claude-sonnet-4-6", fallback.client),
  ];
  const events = await drain(await runChat(REQ, { data, apiKey: "test", providers, followups: false }));
  const err = events.find((e) => e.event === "error")?.data as { code: string; reason?: string; status?: number } | undefined;
  expect(err?.code).toBe("upstream");
  // Last failure was the fallback's 500 — classify as unavailable so the UI
  // advises a real retry instead of the generic "no answer" line.
  expect(err?.reason).toBe("unavailable");
  expect(err?.status).toBe(500);
  expect(primary.rounds()).toBe(1);
  expect(fallback.rounds()).toBe(1);
});

test("follow-ups run on the provider that actually answered, not the dead primary", async () => {
  const primary = scriptedClient([{ text: [], failBeforeText: connectError() }]);
  const fallback = scriptedClient([
    { text: ["ok."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "ok." }] } },
  ]);
  const providers = [
    fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client),
    fakeProvider("anthropic", "claude-sonnet-4-6", fallback.client),
  ];

  let seenProvider: ChatProvider | undefined;
  const makeFollowups: typeof generateFollowups = async (opts) => {
    seenProvider = opts.provider;
    return ["¿Y la tendencia?"];
  };
  const events = await drain(await runChat(REQ, { data, apiKey: "test", providers, makeFollowups }));
  expect(events.find((e) => e.event === "followups")).toBeTruthy();
  expect(seenProvider?.info.id).toBe("anthropic");
});

test("single-provider chain preserves today's behavior: failure → upstream error, one badge", async () => {
  const only = scriptedClient([{ text: [], failBeforeText: serverError() }]);
  const providers = [fakeProvider("anthropic", "claude-sonnet-4-6", only.client)];
  const events = await drain(await runChat(REQ, { data, apiKey: "test", providers, followups: false }));
  const err = events.find((e) => e.event === "error")?.data as { code: string; reason?: string; status?: number } | undefined;
  expect(err?.code).toBe("upstream");
  expect(err?.reason).toBe("unavailable");
  expect(err?.status).toBe(500);
  expect(events.filter((e) => e.event === "provider")).toHaveLength(1);
});
