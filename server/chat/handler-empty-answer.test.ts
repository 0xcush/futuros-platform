// Empty-answer recovery for the chat loop.
//
// The production symptom (futuros.xyz, 2026-09-12): a turn logged
// `[chat] turn failed code=internal msg=empty_answer` after ~15s and the user
// got "No pude completar la respuesta. Probá de nuevo." The loop can reach its
// terminal round with `answerText === ""` in three ways that have nothing to do
// with the wall clock:
//
//   (a) the provider returns a DEGENERATE completion — `end_turn`, no content;
//   (b) the terminal turn is wholly inside the private ```futuros:reasoning
//       fence, which is stripped server-side (and must stay stripped);
//   (c) the terminal turn is a clarify fence whose JSON does not parse, which
//       `normalizeClarifyFence` maps to the empty string.
//
// In every case the handler conceded on the FIRST empty result. It has rounds
// and wall clock left; one bounded retry recovers the turn. These tests pin
// that: recover when there is headroom, concede honestly when there is not, and
// never retry more than once.
//
// Scripted fakes injected through RunChatDeps.providers, no network. `bun test`.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { parseChatRequest, runChat, type ChatClientLike } from "./handler.js";
import type { ChatProvider } from "./provider.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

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

type Turn = { text: string[]; message?: Record<string, unknown> };

/** Scripted client; repeats its LAST turn once the script runs out. */
function scriptedClient(turns: Turn[]) {
  let round = 0;
  const client: ChatClientLike = {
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
            return fakeMessage(turn.message ?? {});
          },
        };
      },
    },
  };
  return { client, rounds: () => round };
}

function fakeProvider(
  id: "sovereign" | "openrouter" | "anthropic",
  model: string,
  client: ChatClientLike,
): ChatProvider {
  return {
    info: { id, label: id, sovereign: id === "sovereign", model },
    createClient: () => client as never,
    answerModel: () => model,
    followupModel: () => `${model}-followup`,
  };
}

const REQ = parseChatRequest({
  messages: [{ role: "user", content: "¿Qué señales recientes explican el movimiento de Argentina en el índice?" }],
  lang: "es",
  context: { country: "ARG", route: "/pais/ARG" },
});

/** What the user ends up seeing (`text` appends, `reset_text`/`revising` wipe). */
function visibleAnswer(events: Array<{ event: string; data: unknown }>): string {
  let content = "";
  for (const e of events) {
    if (e.event === "text") content += (e.data as { d: string }).d;
    else if (e.event === "reset_text" || e.event === "revising") content = "";
  }
  return content;
}

const ok = (text: string) => ({
  text: [text],
  message: { stop_reason: "end_turn", content: [{ type: "text", text }] },
});

// ---------------------------------------------------------------------------
// (a) Degenerate empty completion → retried, not conceded.
// ---------------------------------------------------------------------------
test("a degenerate empty completion is retried once and the retry's answer ships", async () => {
  const primary = scriptedClient([
    { text: [], message: { stop_reason: "end_turn", content: [] } },
    ok("Argentina cayó en el índice compuesto por el componente de gobernanza."),
  ]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client)],
      followups: false,
    }),
  );

  expect(events.map((e) => e.event)).not.toContain("error");
  expect(visibleAnswer(events)).toContain("índice compuesto");
  expect(primary.rounds()).toBe(2);
  expect(events[events.length - 1].event).toBe("done");
});

// ---------------------------------------------------------------------------
// (b) A terminal turn that is ONLY the private reasoning fence.
// ---------------------------------------------------------------------------
test("a terminal turn wholly inside the reasoning fence is retried, and the scratchpad never ships", async () => {
  const scratch = "```futuros:reasoning\nLa pregunta es sobre el índice compuesto; voy a revisar gobernanza.\n```";
  const primary = scriptedClient([
    { text: [scratch], message: { stop_reason: "end_turn", content: [{ type: "text", text: scratch }] } },
    ok("El movimiento viene del componente de gobernanza democrática."),
  ]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client)],
      followups: false,
    }),
  );

  const visible = visibleAnswer(events);
  expect(events.map((e) => e.event)).not.toContain("error");
  expect(visible).not.toContain("futuros:reasoning");
  expect(visible).not.toContain("voy a revisar");
  expect(visible).toContain("gobernanza democrática");
});

// ---------------------------------------------------------------------------
// (c) A clarify fence whose JSON does not parse must not delete the questions.
// ---------------------------------------------------------------------------
test("a clarify fence with malformed JSON still ships the questions, never an empty answer", async () => {
  // Trailing comma — the single most common way a model's hand-written JSON
  // fails `JSON.parse`. The questions themselves are perfectly readable.
  const fence =
    '```futuros:clarify\n{"questions":[{"question":"¿Te referís al índice compuesto Futuros o al de gobernanza?","options":["Compuesto","Gobernanza"],},]}\n```';
  const primary = scriptedClient([
    { text: [fence], message: { stop_reason: "end_turn", content: [{ type: "text", text: fence }] } },
  ]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client)],
      followups: false,
    }),
  );

  expect(events.map((e) => e.event)).not.toContain("error");
  expect(visibleAnswer(events)).toContain("índice compuesto Futuros");
});

// ---------------------------------------------------------------------------
// The retry is bounded: still empty after one retry → the honest error stays.
// ---------------------------------------------------------------------------
test("an answer that stays empty after the retry still emits the honest error:'empty'", async () => {
  const primary = scriptedClient([{ text: [], message: { stop_reason: "end_turn", content: [] } }]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client)],
      followups: false,
    }),
  );

  const err = events.find((e) => e.event === "error")?.data as { code: string; message: string } | undefined;
  expect(err?.code).toBe("internal");
  expect(err?.message).toBe("empty");
  // Exactly one retry: the original terminal round plus one more, never a loop
  // that burns the whole round budget on a provider that returns nothing.
  expect(primary.rounds()).toBe(2);
  const order = events.map((e) => e.event);
  expect(order.indexOf("error")).toBeLessThan(order.indexOf("done"));
});

// ---------------------------------------------------------------------------
// A second provider is preferred for the retry: an empty completion is a
// provider-health signal, not a prompt problem.
// ---------------------------------------------------------------------------
test("with a chain, the empty-answer retry runs on the NEXT provider and re-badges", async () => {
  const primary = scriptedClient([{ text: [], message: { stop_reason: "end_turn", content: [] } }]);
  const fallback = scriptedClient([ok("Respuesta del proveedor de respaldo.")]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [
        fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client),
        fakeProvider("anthropic", "claude-sonnet-4-6", fallback.client),
      ],
      followups: false,
    }),
  );

  expect(events.map((e) => e.event)).not.toContain("error");
  expect(visibleAnswer(events)).toContain("proveedor de respaldo");
  expect(fallback.rounds()).toBe(1);
  const badges = events.filter((e) => e.event === "provider").map((e) => (e.data as { id: string }).id);
  expect(badges).toEqual(["openrouter", "anthropic"]);
});

// ---------------------------------------------------------------------------
// No headroom → no retry. A budget too small for another model turn concedes
// immediately rather than gambling the terminal `done`.
// ---------------------------------------------------------------------------
test("with no wall clock left for another turn, the empty answer concedes without retrying", async () => {
  const primary = scriptedClient([{ text: [], message: { stop_reason: "end_turn", content: [] } }]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client)],
      followups: false,
      budgetMs: 50,
    }),
  );

  const err = events.find((e) => e.event === "error")?.data as { code: string } | undefined;
  expect(err?.code).toBe("internal");
  expect(primary.rounds()).toBe(1);
});
