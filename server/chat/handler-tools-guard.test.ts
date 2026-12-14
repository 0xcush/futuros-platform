// Tool-execution guard tests for the agent loop.
//
// (1) A throwing executor (malformed baked file, unexpected payload shape —
//     the corpus executors carry no internal try/catch) must degrade to an
//     is_error tool_result the model can route around, never propagate to the
//     outer catch and replace the whole turn with a generic `internal` error.
// (2) Tool execution must respect the wall-clock deadline: external tools carry
//     fixed timeouts and run serially, so once the budget is spent the loop
//     answers each remaining tool_use with an is_error result instead of
//     executing (the Messages protocol still requires one result per tool_use),
//     keeping the turn inside the platform's maxDuration so the client always
//     gets a terminal `done`.
//
// Scripted fakes, no network. Run with `bun test`.

import { test, expect } from "bun:test";
import type { DataSource } from "./data.js";
import { parseChatRequest, runChat, type ChatClientLike } from "./handler.js";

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

type Turn = { text: string[]; message?: Record<string, unknown>; delayMs?: number };

/** Scripted client that also records each round's tool_result content, so the
 *  tests can assert exactly what the model would read back. */
function scriptedClient(turns: Turn[]) {
  let round = 0;
  const requests: Array<Array<{ role: string; content: unknown }>> = [];
  const client: ChatClientLike = {
    messages: {
      stream(params) {
        requests.push(params.messages as never);
        const turn = turns[Math.min(round, turns.length - 1)];
        round++;
        return {
          on(_event: "text", cb: (d: string) => void) {
            for (const chunk of turn.text) cb(chunk);
            return this;
          },
          async finalMessage() {
            if (turn.delayMs) await new Promise((r) => setTimeout(r, turn.delayMs));
            return fakeMessage(turn.message ?? {});
          },
        };
      },
    },
  };
  return { client, requests };
}

/** DataSource whose CATALOG reads degrade to null (prompt/arg-normalization
 *  tolerate that) while every tool-level read counts and then throws — the
 *  malformed-baked-file shape. */
function throwingData() {
  let toolReads = 0;
  const data: DataSource = {
    async readJson<T>(relPath: string): Promise<T | null> {
      if (relPath === "geographies.json" || relPath === "parameters.json") return null;
      toolReads++;
      throw new Error("corrupt baked file");
    },
  };
  return { data, toolReads: () => toolReads };
}

/** The tool_result blocks the model received in a given captured request. */
function toolResultsOf(request: Array<{ role: string; content: unknown }>) {
  const last = request[request.length - 1];
  return (Array.isArray(last?.content) ? last.content : []) as Array<{
    type: string;
    is_error?: boolean;
    content: string;
  }>;
}

const REQ = parseChatRequest({
  messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
  lang: "es",
  context: { country: "PRY", parameter: "educacion" },
});

const TOOL_TURN: Turn = {
  text: [],
  message: {
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }],
  },
};

test("a throwing tool executor degrades to an is_error tool_result, not a lost turn", async () => {
  const { data, toolReads } = throwingData();
  const { client, requests } = scriptedClient([
    TOOL_TURN,
    { text: ["Sin ese dato, ok."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "Sin ese dato, ok." }] } },
  ]);

  const events = await drain(await runChat(REQ, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // The executor really threw (it read and died on the tool file)…
  expect(toolReads()).toBeGreaterThan(0);
  // …but the turn survived: no error event, the loop ran the recovery round and
  // finished cleanly.
  expect(order).not.toContain("error");
  expect(order[order.length - 1]).toBe("done");
  const text = events.filter((e) => e.event === "text").map((e) => (e.data as { d: string }).d).join("");
  expect(text).toBe("Sin ese dato, ok.");
  // The model received an is_error tool_result it can route around.
  const results = toolResultsOf(requests[1]);
  expect(results).toHaveLength(1);
  expect(results[0].type).toBe("tool_result");
  expect(results[0].is_error).toBe(true);
  expect(results[0].content).toContain("tool execution failed");
});

test("an exhausted wall-clock budget skips tool execution with an is_error result", async () => {
  const { data, toolReads } = throwingData();
  // The model turn burns the whole (test-sized) budget, THEN asks for a tool:
  // executing it would run past the deadline, so the loop must answer the
  // tool_use protocol-correctly without ever invoking the executor.
  const { client } = scriptedClient([{ ...TOOL_TURN, delayMs: 80 }]);

  const events = await drain(
    await runChat(REQ, { data, apiKey: "test", createClient: () => client, followups: false, budgetMs: 30 }),
  );
  const order = events.map((e) => e.event);

  // The executor never ran — no tool-level read happened after the deadline.
  expect(toolReads()).toBe(0);
  // The tool_use was still answered (trace event emitted) and the stream
  // finalized with a clean terminal done flagged truncated, not a silent hang.
  expect(order).toContain("tool");
  const done = events[events.length - 1];
  expect(done.event).toBe("done");
  expect((done.data as { truncated?: boolean }).truncated).toBe(true);
});
