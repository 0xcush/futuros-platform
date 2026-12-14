// Loop-edge coverage: the paths a regression would hit hardest on deep research
// questions, previously untested.
//
// (1) Round exhaustion — a model that keeps asking for tools must be forced to
//     answer on the final allowed round: tool_choice flips to {type:"none"} and
//     that round's text is accepted as terminal even when the (stale) message
//     still carries tool_use blocks, with no further round started.
// (2) Deep Briefing budgets — the stream params must actually carry the raised
//     max_tokens (16384 vs 8192), not just the briefing prompt block.
// (3) reply_language — the volatile context hint (reply_language=pt etc.) must
//     ride the LAST user turn only, after the cached prefix.
//
// Scripted fakes, no network. Run with `bun test`.

import { test, expect } from "bun:test";
import type Anthropic from "@anthropic-ai/sdk";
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

type Turn = { text: string[]; message?: Record<string, unknown> };

/** Scripted client that records every round's full stream params. */
function capturingClient(turns: Turn[]) {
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
  return { client, params, rounds: () => round };
}

/** Reconstruct what the user ends up seeing (client's destructive semantics). */
function visibleAnswer(events: Array<{ event: string; data: unknown }>): string {
  let content = "";
  for (const e of events) {
    if (e.event === "text") content += (e.data as { d: string }).d;
    else if (e.event === "reset_text" || e.event === "revising") content = "";
  }
  return content;
}

const TOOL_TURN: Turn = {
  text: [],
  message: {
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }],
  },
};

test("round exhaustion: final round forbids tools and its text is accepted as terminal", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "investiga a fondo educación en Paraguay" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
  const finalText = "Con lo recuperado: la finalización primaria ronda 95%.";
  // Six tool rounds (0..5); the 7th script entry replays for every later round
  // and STILL tries to call a tool — but round 6 is the last allowed, so the
  // loop must accept its text as the answer despite stop_reason=tool_use.
  const { client, params, rounds } = capturingClient([
    TOOL_TURN, TOOL_TURN, TOOL_TURN, TOOL_TURN, TOOL_TURN, TOOL_TURN,
    {
      text: [finalText],
      message: {
        stop_reason: "tool_use",
        content: [
          { type: "text", text: finalText },
          { type: "tool_use", id: "tu_x", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
        ],
      },
    },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // Exactly maxRounds+1 model turns (rounds 0..6) — the loop never spun past
  // the cap even though every turn asked for more tools.
  expect(rounds()).toBe(7);
  // Rounds 0..5 offered tools freely; the final round forbade them.
  for (let i = 0; i < 6; i++) expect(params[i].tool_choice).toEqual({ type: "auto" });
  expect(params[6].tool_choice).toEqual({ type: "none" });
  // The final round's text shipped as the answer and the stream terminated.
  expect(order[order.length - 1]).toBe("done");
  expect(visibleAnswer(events)).toBe(finalText);
});

// The output ceiling is one of the three levers of the single budget decision
// (handler.ts § THE BUDGET DECISION): the explicit brief tier caps far lower;
// the product default is the thorough (`full`) ceiling.
test("each mode carries its own max_tokens on the wire", async () => {
  const answer: Turn = { text: ["ok."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "ok." }] } };
  const run = async (mode?: string) => {
    const c = capturingClient([answer]);
    await drain(
      await runChat(
        parseChatRequest({ messages: [{ role: "user", content: "hola" }], ...(mode ? { mode } : {}) }),
        { data, apiKey: "test", createClient: () => c.client, followups: false },
      ),
    );
    return c.params[0].max_tokens;
  };

  expect(await run("briefing")).toBe(16384);
  expect(await run("full")).toBe(8192);
  expect(await run()).toBe(8192); // full = the default
  expect(await run("brief")).toBe(4096);
});

test("em dashes are sanitized live in the stream, across delta boundaries", async () => {
  const req = parseChatRequest({ messages: [{ role: "user", content: "hola" }] });
  const full = "Brasil — líder regional — avanza.";
  // The dashes straddle delta edges on purpose: the per-round sanitizer must
  // resolve them across chunks, and roundText/answerText must match what the
  // client rendered (no dash ever on the wire, no reset needed).
  const { client } = capturingClient([
    {
      text: ["Brasil —", " líder regional ", "— avanza."],
      message: { stop_reason: "end_turn", content: [{ type: "text", text: full }] },
    },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  expect(visibleAnswer(events)).toBe("Brasil, líder regional, avanza.");
  expect(visibleAnswer(events)).not.toContain("—");
  expect(events.map((e) => e.event)).not.toContain("reset_text");
});

test("reply_language rides the LAST user turn only (pt reaches the model)", async () => {
  const req = parseChatRequest({
    messages: [
      { role: "user", content: "Como está o Brasil em educação?" },
      { role: "assistant", content: "O Brasil avança." },
      { role: "user", content: "E em infraestrutura?" },
    ],
    lang: "pt",
  });
  const { client, params } = capturingClient([
    { text: ["ok."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "ok." }] } },
  ]);
  await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  const messages = params[0].messages as Array<{ role: string; content: string }>;
  expect(messages).toHaveLength(3);
  // Earlier turns stay byte-identical (the cacheable prefix)…
  expect(messages[0].content).toBe("Como está o Brasil em educação?");
  expect(messages[0].content).not.toContain("reply_language");
  // …and only the latest user turn carries the volatile context hint.
  expect(messages[2].content).toContain("reply_language=pt");
  expect(messages[2].content.startsWith("E em infraestrutura?")).toBe(true);
});
