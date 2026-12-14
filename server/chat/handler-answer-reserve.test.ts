// Answer reserve: tool rounds may never spend the clock the answer needs.
//
// Production 2026-12-03 ("¿Qué parámetro muestra la mayor dispersión entre
// países?"): `[chat] turn failed code=internal msg=empty_answer rounds=3/7
// tools=11 elapsed_ms=100910 truncated=true`. The model fanned out one search
// per pillar, the wall clock died inside a gathering round (whose text is never
// streamed), and the reader saw "No pude completar la respuesta" with eleven
// tool results in hand. These tests pin the fix: a gathering round is cut at
// the reserve and the next round is a forced, no-tools answer round.
//
// Scripted fakes, no network. `bun test`.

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

const TOOL_MSG = {
  stop_reason: "tool_use",
  content: [
    { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
  ],
};
const ANSWER = "Educación muestra la mayor dispersión entre países en el corpus disponible.";
const ANSWER_MSG = { stop_reason: "end_turn", content: [{ type: "text", text: ANSWER }] };

/** Each turn either returns at once, waits `delayMs`, or `hang`s until the
 *  round's abort signal fires (a stalled provider). Records tool_choice. */
type Turn = { hang?: boolean; delayMs?: number; text?: string[]; message?: Record<string, unknown> };
function scriptedClient(turns: Turn[]) {
  let round = 0;
  const toolChoices: string[] = [];
  const client = {
    messages: {
      stream(params: { tool_choice?: { type: string } }, opts?: { signal?: AbortSignal }) {
        const turn = turns[Math.min(round, turns.length - 1)];
        round++;
        toolChoices.push(params.tool_choice?.type ?? "unset");
        return {
          on(_event: "text", cb: (d: string) => void) {
            for (const chunk of turn.text ?? []) cb(chunk);
            return this;
          },
          async finalMessage() {
            if (turn.hang) {
              await new Promise<never>((_, reject) => {
                const sig = opts?.signal;
                const fail = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
                if (sig?.aborted) return fail();
                sig?.addEventListener("abort", fail, { once: true });
              });
            }
            if (turn.delayMs) {
              // A real provider stream honors the abort signal mid-wait.
              await new Promise<void>((res, reject) => {
                const t = setTimeout(res, turn.delayMs);
                opts?.signal?.addEventListener(
                  "abort",
                  () => {
                    clearTimeout(t);
                    reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
                  },
                  { once: true },
                );
              });
            }
            return fakeMessage(turn.message ?? {});
          },
        };
      },
    },
  } as unknown as ChatClientLike;
  return { client, rounds: () => round, toolChoices };
}

function fakeProvider(client: ChatClientLike): ChatProvider {
  return {
    info: { id: "openrouter", label: "openrouter", sovereign: false, model: "m" },
    createClient: () => client as never,
    answerModel: () => "m",
    followupModel: () => "m-followup",
  };
}

const REQ = parseChatRequest({
  messages: [{ role: "user", content: "¿Qué parámetro muestra la mayor dispersión entre países?" }],
  lang: "es",
});

function visibleAnswer(events: Array<{ event: string; data: unknown }>): string {
  let content = "";
  for (const e of events) {
    if (e.event === "text") content += (e.data as { d: string }).d;
    else if (e.event === "reset_text" || e.event === "revising") content = "";
  }
  return content;
}

test("a stalled gathering round is cut at the reserve and the answer still ships", async () => {
  const fake = scriptedClient([
    { message: TOOL_MSG }, // round 1 gathers
    { hang: true, text: ["Voy a buscar más pilares…"] }, // round 2 stalls: would run out the clock
    { text: [ANSWER], message: ANSWER_MSG },
  ]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider(fake.client)],
      followups: false,
      budgetMs: 600,
      answerReserveMs: 250,
    }),
  );

  expect(events.map((e) => e.event)).not.toContain("error");
  expect(visibleAnswer(events)).toContain("mayor dispersión");
  expect(visibleAnswer(events)).not.toContain("Voy a buscar");
  expect(fake.rounds()).toBe(3);
  // The recovery round answers: tools are forbidden there.
  expect(fake.toolChoices).toEqual(["auto", "auto", "none"]);
  const done = events[events.length - 1];
  expect(done.event).toBe("done");
  expect((done.data as { truncated?: boolean }).truncated).toBeUndefined();
});

test("with plenty of clock, gathering rounds are untouched (no forced answer)", async () => {
  const fake = scriptedClient([{ message: TOOL_MSG }, { message: TOOL_MSG }, { text: [ANSWER], message: ANSWER_MSG }]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider(fake.client)],
      followups: false,
    }),
  );
  expect(events.map((e) => e.event)).not.toContain("error");
  expect(fake.toolChoices).toEqual(["auto", "auto", "auto"]);
});

const LONG_ANSWER = `${ANSWER} `.repeat(8).trim();

test("an answer already being written when the reserve hits is promoted, not discarded", async () => {
  // The usual shape: tool rounds, then a tools-allowed round in which the model
  // simply answers. Its text is flowing when the reserve timer fires, so the
  // round is promoted to a live answer and finishes; no third round, no rerun.
  const fake = scriptedClient([
    { message: TOOL_MSG },
    {
      text: [LONG_ANSWER],
      message: { stop_reason: "end_turn", content: [{ type: "text", text: LONG_ANSWER }] },
      delayMs: 300,
    },
  ]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider(fake.client)],
      followups: false,
      budgetMs: 600,
      answerReserveMs: 400,
    }),
  );
  expect(events.map((e) => e.event)).not.toContain("error");
  expect(visibleAnswer(events)).toBe(LONG_ANSWER);
  expect(fake.toolChoices).toEqual(["auto", "auto"]);
  const done = events[events.length - 1];
  expect((done.data as { truncated?: boolean }).truncated).toBeUndefined();
});

test("tools requested under the reserve are refused so the answer round keeps its clock", async () => {
  // Round 1 asks for two tools with the clock above the reserve. The first
  // tool's execution (made slow through the eval observer) drops the clock
  // under the reserve: the second must not run, and round 2 must answer.
  const TWO_TOOLS = {
    stop_reason: "tool_use",
    content: [
      { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
      { type: "tool_use", id: "tu_2", name: "get_parameter_data", input: { parameter: "salud", country: "PRY" } },
    ],
  };
  const fake = scriptedClient([{ message: TWO_TOOLS, delayMs: 150 }, { text: [ANSWER], message: ANSWER_MSG }]);
  const executed: boolean[] = []; // true = the tool really ran
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider(fake.client)],
      followups: false,
      budgetMs: 600,
      answerReserveMs: 330,
      onTool: (ev) => {
        executed.push(!(ev.result as { error?: string })?.error);
        const until = Date.now() + 150; // a slow tool, synchronously
        while (Date.now() < until) {
          /* spin */
        }
      },
    }),
  );
  expect(executed).toEqual([true, false]);
  // Both tool_use blocks are still answered on the wire (protocol).
  expect(events.filter((e) => e.event === "tool").length).toBe(2);
  expect(events.map((e) => e.event)).not.toContain("error");
  expect(visibleAnswer(events)).toContain("mayor dispersión");
  expect(fake.toolChoices).toEqual(["auto", "none"]);
});

test("a first round that stalls with no tool results is never forced into an ungrounded answer", async () => {
  const fake = scriptedClient([{ hang: true }, { text: [ANSWER], message: ANSWER_MSG }]);
  await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider(fake.client)],
      followups: false,
      budgetMs: 300,
      answerReserveMs: 150,
    }),
  );
  // No reserve cut without data: the round runs to the budget, and no
  // tool_choice:none answer round is issued on zero tool results.
  expect(fake.toolChoices).not.toContain("none");
  expect(fake.rounds()).toBe(1);
});

test("a promoted answer that still ends asking for tools ships as the answer", async () => {
  const LONG = `${ANSWER} `.repeat(8).trim();
  const fake = scriptedClient([
    { message: TOOL_MSG },
    {
      text: [LONG],
      delayMs: 300,
      message: {
        stop_reason: "tool_use",
        content: [{ type: "text", text: LONG }, ...TOOL_MSG.content],
      },
    },
  ]);
  const events = await drain(
    await runChat(REQ, {
      data,
      apiKey: "test",
      providers: [fakeProvider(fake.client)],
      followups: false,
      budgetMs: 600,
      answerReserveMs: 400,
    }),
  );
  expect(events.map((e) => e.event)).not.toContain("error");
  expect(visibleAnswer(events)).toBe(LONG);
  expect(fake.rounds()).toBe(2);
});
