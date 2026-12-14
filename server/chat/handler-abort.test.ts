// Truncation + abort/disconnect tests for the chat server loop.
//
// (A) The "it cuts off the answer" symptom — the loop must never present a cutoff
//     as success: a `max_tokens` end_turn that stops mid-viz-fence → `done.truncated`
//     with the dangling fence stripped and NO spurious revision; an empty terminal
//     answer → an honest `error` ("empty") BEFORE `done`; an abort raised mid-stream
//     (our wall-clock/timeout, which the SDK surfaces as an AbortError — and note
//     APIUserAbortError extends APIError) finalizes the partial as truncated, never
//     an upstream failure to fail over from.
// (B) A closed client tab (ReadableStream.cancel) must stop the loop: the in-flight
//     turn is aborted and NO further round runs, so a disconnected client stops
//     billing tokens it will never read.
//
// Scripted fakes, no network, no API key. Run with `bun test`.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { parseChatRequest, runChat, type ChatClientLike } from "./handler.js";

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

/** Fake client replaying scripted (textChunks, message) turns, one per round. */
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

/** Reconstruct what the user ends up seeing: `text` appends, `reset_text`/
 *  `revising` wipe (the client's destructive semantics). */
function visibleAnswer(events: Array<{ event: string; data: unknown }>): string {
  let content = "";
  for (const e of events) {
    if (e.event === "text") content += (e.data as { d: string }).d;
    else if (e.event === "reset_text" || e.event === "revising") content = "";
  }
  return content;
}

// ---------------------------------------------------------------------------
// (A) max_tokens inside an unterminated ```futuros:viz fence.
// ---------------------------------------------------------------------------
test("max_tokens inside an unterminated viz fence → truncated, fence stripped, no revising", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "compara educación en la región" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
  // The model opened a viz block and ran out of output tokens before closing the
  // ``` fence — the classic silent cutoff that used to ship as "complete".
  const answer =
    'Costa Rica lidera la región en finalización primaria. Detalle:\n\n```futuros:viz\n{"type":"bar","title":"Finalización","data":[{"label":"CRI","value":97.1},{"label":"PRY","value":';
  const client = scriptedClient([
    { text: [answer], message: { stop_reason: "max_tokens", content: [{ type: "text", text: answer }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  // A cutoff is not a hallucination — never fire the grounding correction on it.
  expect(events.filter((e) => e.event === "revising")).toHaveLength(0);
  // Flagged truncated on the terminal `done`.
  const done = events[events.length - 1];
  expect(done.event).toBe("done");
  expect((done.data as { truncated?: boolean }).truncated).toBe(true);
  // The dangling fence (and its numbers) never survive into what the user sees.
  const visible = visibleAnswer(events);
  expect(visible).not.toContain("```");
  expect(visible).not.toContain("futuros:viz");
  expect(visible).not.toContain("97.1");
  expect(visible).toBe("Costa Rica lidera la región en finalización primaria. Detalle:");
});

// ---------------------------------------------------------------------------
// (A) Empty terminal answer → honest error before done.
// ---------------------------------------------------------------------------
test("an empty terminal answer emits error:'empty' before done, not a blank bubble", async () => {
  const req = parseChatRequest({ messages: [{ role: "user", content: "hola" }], lang: "es" });
  // Model returns end_turn with NO text at all (empty completion).
  const client = scriptedClient([{ text: [], message: { stop_reason: "end_turn", content: [] } }]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  const err = events.find((e) => e.event === "error")?.data as { code: string; message: string } | undefined;
  expect(err?.code).toBe("internal");
  expect(err?.message).toBe("empty");
  // The error arrives BEFORE done so the client renders its error+retry branch.
  expect(order.indexOf("error")).toBeGreaterThanOrEqual(0);
  expect(order.indexOf("error")).toBeLessThan(order.indexOf("done"));
  expect(order[order.length - 1]).toBe("done");
});

// ---------------------------------------------------------------------------
// (A) An abort raised mid-stream finalizes the partial — never a failover / error.
// This is the wall-clock-budget / provider-stall path: the SDK's AbortSignal.timeout
// (or our AbortController) surfaces as an AbortError from finalMessage(); the loop
// keeps the partial and flags it truncated rather than emitting an upstream error.
// ---------------------------------------------------------------------------
test("an abort during streaming finalizes the partial as truncated, not an upstream error", async () => {
  const req = parseChatRequest({ messages: [{ role: "user", content: "hola" }], lang: "es" });
  // The SDK raises an AbortError when our deadline aborts the request. Because
  // APIUserAbortError extends APIError, the loop must treat it as OUR abort, not a
  // provider outage to fail over from or classify as "upstream".
  const abortErr = Object.assign(new Error("Request was aborted."), { name: "AbortError" });
  const client: ChatClientLike = {
    messages: {
      stream() {
        return {
          on(_event: "text", cb: (d: string) => void) {
            cb("Respuesta a medio escribir");
            return this;
          },
          async finalMessage(): Promise<never> {
            throw abortErr;
          },
        };
      },
    },
  };

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // No error surfaced — the abort is finalized as a truncated answer.
  expect(order).not.toContain("error");
  expect(order[order.length - 1]).toBe("done");
  expect((events[events.length - 1].data as { truncated?: boolean }).truncated).toBe(true);
  // Whatever streamed before the abort is preserved, not discarded.
  expect(visibleAnswer(events)).toContain("Respuesta a medio escribir");
});

// ---------------------------------------------------------------------------
// (A) An abort that lands mid-scratchpad must not ship the model's private
// reasoning as the answer: the truncation path runs stripReasoningFence before
// flushing, so a dangling ```futuros:reasoning opener drops to end-of-string.
// ---------------------------------------------------------------------------
test("an abort inside a reasoning fence ships the prose before it, never the scratchpad", async () => {
  const req = parseChatRequest({ messages: [{ role: "user", content: "hola" }], lang: "es" });
  const abortErr = Object.assign(new Error("Request was aborted."), { name: "AbortError" });
  const client: ChatClientLike = {
    messages: {
      stream() {
        return {
          on(_event: "text", cb: (d: string) => void) {
            cb("Primera parte sólida.\n\n```futuros:reasoning\npensando en la red eléctrica");
            return this;
          },
          async finalMessage(): Promise<never> {
            throw abortErr;
          },
        };
      },
    },
  };

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  expect((events[events.length - 1].data as { truncated?: boolean }).truncated).toBe(true);
  const visible = visibleAnswer(events);
  expect(visible).toBe("Primera parte sólida.");
  expect(visible).not.toContain("futuros:reasoning");
  expect(visible).not.toContain("red eléctrica");
});

// ---------------------------------------------------------------------------
// (B) A closed client tab stops the loop — no further round, no billing.
// ---------------------------------------------------------------------------
const tick = () => new Promise((r) => setTimeout(r, 15));

/** A client whose finalMessage() never resolves on its own — it only REJECTS
 *  when the per-round AbortSignal fires. `stream()` records how many rounds the
 *  loop started, so we can prove none start after the abort. */
function hangingClient(): { client: ChatClientLike; rounds: () => number } {
  let calls = 0;
  const client: ChatClientLike = {
    messages: {
      stream(_params, options) {
        calls++;
        return {
          on() {
            return this;
          },
          finalMessage() {
            return new Promise((_resolve, reject) => {
              const sig = options?.signal;
              const fail = () => reject(new DOMException("aborted", "AbortError"));
              if (sig?.aborted) return fail();
              sig?.addEventListener("abort", fail);
            });
          },
        };
      },
    },
  };
  return { client, rounds: () => calls };
}

test("cancelling the stream aborts the in-flight turn and starts no further round", async () => {
  const req = parseChatRequest({ messages: [{ role: "user", content: "hola" }], lang: "es" });
  const { client, rounds } = hangingClient();

  const stream = await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false });
  const reader = stream.getReader();

  // First event is `provider`, emitted just before round 0 starts. Reading it
  // guarantees the loop has entered round 0 (stream() called, awaiting the turn).
  const first = await reader.read();
  expect(first.done).toBe(false);
  expect(rounds()).toBe(1);

  // Client disconnects: cancel() aborts the shared controller.
  await reader.cancel();
  await tick();

  // The in-flight turn was aborted and NO second round began — the loop stopped
  // rather than looping on to spend another model call after the disconnect.
  expect(rounds()).toBe(1);
});

test("cancelling mid-turn with followups enabled unwinds cleanly (no throw)", async () => {
  const req = parseChatRequest({ messages: [{ role: "user", content: "hola" }], lang: "es" });
  const { client } = hangingClient();

  // followups:true is the production default — the abort must not leave a dangling
  // Haiku call or an unhandled rejection when the controller is already closed.
  const stream = await runChat(req, { data, apiKey: "test", createClient: () => client, followups: true });
  const reader = stream.getReader();
  await reader.read(); // provider
  await expect(reader.cancel()).resolves.toBeUndefined();
  await tick();
});
