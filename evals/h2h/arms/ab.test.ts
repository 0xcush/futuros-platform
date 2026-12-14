// SSE drain + arm A/B driver tests. All scripted — no network, no API key.
// The drain tests exercise the wire-format replay (including the destructive
// reset_text semantics); the arm tests inject fake clients following the same
// ChatClientLike pattern as server/chat/chat-loop.test.ts.

import { expect, test } from "bun:test";
import type Anthropic from "@anthropic-ai/sdk";
import { FsDataSource } from "../../../server/chat/data-fs.js";
import type { ChatClientLike } from "../../../server/chat/handler.js";
import { drain } from "../sse.js";
import { runArm } from "./ab.js";

function sse(events: Array<[string, unknown]>): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const [e, d] of events) c.enqueue(enc.encode(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`));
      c.close();
    },
  });
}

test("drain accumulates text and citation ids", async () => {
  const r = await drain(sse([
    ["citations", { items: [{ id: "wb-le-col-2024" }] }],
    ["text", { d: "Colombia: 77.8 años" }],
    ["text", { d: " [[cite:wb-le-col-2024]]." }],
    ["done", { truncated: false }],
  ]));
  expect(r.text).toBe("Colombia: 77.8 años [[cite:wb-le-col-2024]].");
  expect([...r.citeIds]).toEqual(["wb-le-col-2024"]);
  expect(r.hadDone).toBe(true);
  expect(r.truncated).toBe(false);
});

test("reset_text discards interstitial narration, matching what the user sees", async () => {
  const r = await drain(sse([
    ["text", { d: "Déjame revisar..." }],
    ["reset_text", {}],
    ["text", { d: "La respuesta." }],
    ["done", { truncated: true }],
  ]));
  expect(r.text).toBe("La respuesta.");
  expect(r.truncated).toBe(true);
});

// ── Arm drivers ─────────────────────────────────────────────────────────────

const data = new FsDataSource(`${import.meta.dir}/../../../public/data`);

function fakeMessage(partial: Record<string, unknown>): Anthropic.Message {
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

/** Fake for arm A: records the single stream() call's params, replays text
 *  deltas, returns a scripted final message. */
function directClient(opts: {
  chunks: string[];
  message?: Record<string, unknown>;
  onParams?: (p: Anthropic.MessageStreamParams) => void;
}): ChatClientLike {
  return {
    messages: {
      stream(params) {
        opts.onParams?.(params);
        return {
          on(_event: "text", cb: (d: string) => void) {
            for (const chunk of opts.chunks) cb(chunk);
            return this;
          },
          async finalMessage() {
            return fakeMessage(opts.message ?? {});
          },
        };
      },
    },
  };
}

test("arm A is a bare direct call: no tools, no system prompt, text captured", async () => {
  let params: Anthropic.MessageStreamParams | undefined;
  const client = directClient({
    chunks: ["Bogotá ", "es la capital."],
    message: { stop_reason: "end_turn", content: [{ type: "text", text: "Bogotá es la capital." }] },
    onParams: (p) => { params = p; },
  });
  const r = await runArm({
    arm: "A",
    framing: "native",
    question: "¿Cuál es la capital de Colombia?",
    lang: "es",
    apiKey: "test",
    data,
    createClient: () => client,
  });
  // The bare-model control: a single request with nothing but the question.
  expect(params).toBeTruthy();
  expect((params as never as Record<string, unknown>).tools).toBeUndefined();
  expect((params as never as Record<string, unknown>).system).toBeUndefined();
  expect(params!.messages).toEqual([{ role: "user", content: "¿Cuál es la capital de Colombia?" }]);
  expect(params!.max_tokens).toBe(8192);
  // No tool ever fires, so provenance is structurally empty.
  expect(r.text).toBe("Bogotá es la capital.");
  expect(r.tools).toEqual([]);
  expect([...r.returnedIds]).toEqual([]);
  expect(r.sourceValues.size).toBe(0);
  expect(r.evidence).toBe("");
  expect(r.truncated).toBe(false);
  expect(r.hadDone).toBe(true);
});

test("arm A maps stop_reason max_tokens to truncated and honors maxTokens override", async () => {
  let params: Anthropic.MessageStreamParams | undefined;
  const client = directClient({
    chunks: ["Respuesta cortada"],
    message: { stop_reason: "max_tokens", content: [{ type: "text", text: "Respuesta cortada" }] },
    onParams: (p) => { params = p; },
  });
  const r = await runArm({
    arm: "A",
    framing: "matched",
    question: "q",
    lang: "es",
    apiKey: "test",
    data,
    createClient: () => client,
    maxTokens: 600,
  });
  expect(params!.max_tokens).toBe(600);
  expect(r.truncated).toBe(true);
  expect(r.hadDone).toBe(true);
});

/** Scripted multi-round fake for arm B — same pattern as chat-loop.test.ts. */
function scriptedClient(turns: Array<{ text: string[]; message: Record<string, unknown> }>): ChatClientLike {
  let round = 0;
  return {
    messages: {
      stream() {
        const turn = turns[Math.min(round, turns.length - 1)];
        round++;
        return {
          on(_event: "text", cb: (d: string) => void) {
            for (const chunk of turn.text) cb(chunk);
            return this;
          },
          async finalMessage() {
            return fakeMessage(turn.message);
          },
        };
      },
    },
  };
}

test("arm B runs the real loop and captures returnedIds + evidence from tools", async () => {
  const cited = "wb-se-prm-cmpt-zs-pry-2024";
  const client = scriptedClient([
    // Round 1: model calls a tool (real executor runs against the real corpus).
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
        ],
      },
    },
    // Round 2: model answers with a cited figure.
    {
      text: ["La tasa es 95% ", `[[cite:${cited}]].`],
      message: { stop_reason: "end_turn", content: [{ type: "text", text: `La tasa es 95% [[cite:${cited}]].` }] },
    },
  ]);
  const r = await runArm({
    arm: "B",
    framing: "native",
    question: "¿Cómo está Paraguay en educación?",
    lang: "es",
    apiKey: "test",
    data,
    createClient: () => client,
  });
  expect(r.text).toContain("95%");
  expect(r.tools).toContain("get_parameter_data");
  // The tool's returned ids were harvested — the cited id is among them.
  expect(r.returnedIds.has(cited)).toBe(true);
  expect(r.sourceValues.size).toBeGreaterThan(0);
  // Evidence is the concatenated tool results the model actually saw.
  expect(r.evidence).toContain("=== get_parameter_data ===");
  expect(r.hadDone).toBe(true);
  expect(r.truncated).toBe(false);
});
