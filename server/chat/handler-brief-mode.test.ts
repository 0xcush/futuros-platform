// Wiring tests for the four call items that reshape the answer itself:
//   ACT-15  the thorough (`full`) answer is the DEFAULT first shot
//   ACT-14  the private reasoning fence never reaches the user, and the web
//           round cannot eat the wall clock the self-correction needs
//   ACT-16  up to three clarifying/specifying questions, safely rendered
//   ACT-12  an empty corpus retrieval files a structured gap ticket
//
// Scripted fakes over the REAL baked corpus (FsDataSource), no network. Run with
// `bun test`.

import { test, expect, beforeEach, afterEach } from "bun:test";
import type Anthropic from "@anthropic-ai/sdk";
import { FsDataSource } from "./data-fs.js";
import { parseChatRequest, runChat, type ChatClientLike } from "./handler.js";
import { executeTool } from "./tools.js";
import { resetMemoryGaps } from "../backlog/gaps.js";
import type { ChatMode, SseDoneEnrichment } from "./types.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

// Real corpus fixtures, derived so data churn cannot rot them.
const gpProbe = await executeTool("get_parameter_data", { parameter: "educacion", country: "PRY" }, data, "es");
const [ID1, ID2] = gpProbe.citations.map((c) => c.id);

const savedFlag = process.env.CHAT_COMPLETENESS_CORRECTION;
const savedUpstash = process.env.UPSTASH_REDIS_REST_URL;
beforeEach(() => {
  delete process.env.CHAT_COMPLETENESS_CORRECTION;
  // Keep the gap sink on its in-memory path: these tests assert detection and
  // the honest persisted:false, never a network write.
  delete process.env.UPSTASH_REDIS_REST_URL;
  resetMemoryGaps();
});
afterEach(() => {
  if (savedFlag === undefined) delete process.env.CHAT_COMPLETENESS_CORRECTION;
  else process.env.CHAT_COMPLETENESS_CORRECTION = savedFlag;
  if (savedUpstash === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
  else process.env.UPSTASH_REDIS_REST_URL = savedUpstash;
});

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

type Turn = { text: string[]; message: Record<string, unknown> };

function capturingClient(turns: Turn[]) {
  let round = 0;
  const params: Anthropic.MessageStreamParams[] = [];
  const client: ChatClientLike = {
    messages: {
      stream(p) {
        params.push({ ...p, messages: [...p.messages] });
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
  return { client, params };
}

/** Replay the client's destructive semantics: `text` appends, `reset_text` and
 *  `revising` wipe. What the user actually ends up seeing. */
function visibleAnswer(events: Array<{ event: string; data: unknown }>): string {
  let content = "";
  for (const e of events) {
    if (e.event === "text") content += (e.data as { d: string }).d;
    else if (e.event === "reset_text" || e.event === "revising") content = "";
  }
  return content;
}

const doneOf = (events: Array<{ event: string; data: unknown }>) =>
  events.find((e) => e.event === "done")!.data as {
    mode?: ChatMode;
    expandable?: boolean;
    truncated?: boolean;
    enrichment?: SseDoneEnrichment;
  };

const REQ = (mode?: string) =>
  parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion", route: "/atlas" },
    ...(mode ? { mode } : {}),
  });

const ANSWER = () => `La tasa es 95% [[cite:${ID1}]]. La secundaria alcanza 78% [[cite:${ID2}]].`;

const T_DATA: Turn = {
  text: [],
  message: {
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }],
  },
};
const T_PILOTS_TOOL: Turn = {
  text: [],
  message: {
    stop_reason: "tool_use",
    content: [
      { type: "tool_use", id: "tu_2", name: "find_pilots", input: { country: "PRY", parameter: "educacion", limit: 3 } },
    ],
  },
};
const T_ANSWER = (text: string, stop = "end_turn"): Turn => ({
  text: [text],
  message: { stop_reason: stop, content: [{ type: "text", text }] },
});

/* ── ACT-15 · full is the default; the short tier is explicit ─────────────── */

test("DEFAULT mode is the thorough answer: regulation, money and the closing are enforced", async () => {
  const { client } = capturingClient([T_DATA, T_PILOTS_TOOL, T_ANSWER(ANSWER())]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));

  const enriching = events.find((e) => e.event === "enriching")?.data as { missing: string[] } | undefined;
  // First-shot answers used to leave regulation and money to Expand. They are
  // now required on the default turn, same contract the expanded pass had.
  expect(enriching!.missing).toEqual(["regulation", "investment", "pilots"]);

  const done = doneOf(events);
  expect(done.mode).toBe("full");
  expect(done.expandable).toBeUndefined();
  // GRADING is unaffected by mode: both ingredients are still reported as gaps.
  expect(done.enrichment!.regulation).toBe("missing");
  expect(done.enrichment!.investment).toBe("retrieved_uncited");
});

test("explicit brief still only enforces the pilots closing, never the money read", async () => {
  const { client } = capturingClient([T_DATA, T_PILOTS_TOOL, T_ANSWER(ANSWER())]);
  const events = await drain(
    await runChat(REQ("brief"), { data, apiKey: "test", createClient: () => client, followups: false }),
  );

  const enriching = events.find((e) => e.event === "enriching")?.data as { missing: string[] } | undefined;
  expect(enriching?.missing ?? []).toEqual(["pilots"]);
  expect(doneOf(events).mode).toBe("brief");
});

test("a substantive explicit brief is expandable; a first-shot full answer is not", async () => {
  const brief = capturingClient([T_DATA, T_PILOTS_TOOL, T_ANSWER(ANSWER())]);
  const a = await drain(
    await runChat(REQ("brief"), { data, apiKey: "test", createClient: () => brief.client, followups: false }),
  );
  expect(doneOf(a).expandable).toBe(true);

  const full = capturingClient([T_DATA, T_PILOTS_TOOL, T_ANSWER(ANSWER())]);
  const b = await drain(
    await runChat(REQ(), { data, apiKey: "test", createClient: () => full.client, followups: false }),
  );
  expect(doneOf(b).expandable).toBeUndefined();

  // A definitional answer with no retrieval behind it has nothing to expand into.
  const thin = capturingClient([T_ANSWER("Soy el asistente de datos de Futuros.")]);
  const c = await drain(
    await runChat(parseChatRequest({ messages: [{ role: "user", content: "¿Qué es Futuros?" }] }), {
      data,
      apiKey: "test",
      createClient: () => thin.client,
      followups: false,
    }),
  );
  expect(doneOf(c).expandable).toBeUndefined();
});

/* ── ACT-14 · the reasoning fence, and the shared wall clock ─────────────── */

test("a reasoning fence in the TERMINAL turn is stripped before the answer ships", async () => {
  const leaked =
    "```futuros:reasoning\nDebo probar la red eléctrica, no los desarrolladores.\n```\n\n" + ANSWER();
  process.env.CHAT_COMPLETENESS_CORRECTION = "off"; // isolate the shaping
  const { client } = capturingClient([T_DATA, T_PILOTS_TOOL, T_ANSWER(leaked)]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));

  const visible = visibleAnswer(events);
  expect(visible).not.toContain("futuros:reasoning");
  expect(visible).not.toContain("Debo probar la red eléctrica");
  expect(visible.startsWith("La tasa es 95%")).toBe(true);
  // The raw text had already streamed, so the shaping re-streams the clean one.
  expect(events.map((e) => e.event)).toContain("reset_text");
  // …and the grounding badge is computed on the SHIPPED text, so it stays clean.
  const verify = events.find((e) => e.event === "verify")?.data as { unverified_ids: string[] } | undefined;
  expect(verify?.unverified_ids ?? []).toHaveLength(0);
});

test("a web tool requested below the 60s floor is refused, so self-correction keeps its budget", async () => {
  const T_WEB: Turn = {
    text: [],
    message: {
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id: "tu_w", name: "web_search", input: { query: "minería ilegal Ecuador 2026" } }],
    },
  };
  const { client, params } = capturingClient([T_WEB, T_ANSWER("Sin datos externos.")]);
  // 45s remaining: above the 30s correction floor, below the 60s web floor.
  await drain(
    await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false, budgetMs: 45_000 }),
  );

  // The tool_result the model saw is the refusal, not a web payload.
  const toolTurn = params[1].messages[params[1].messages.length - 1];
  const content = JSON.stringify(toolTurn.content);
  expect(content).toContain("external web research is not available this late");
  expect(content).toContain("name the primary source that would close the gap");
});

test("a web tool requested with the full budget is NOT refused by the clock", async () => {
  const T_WEB: Turn = {
    text: [],
    message: {
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id: "tu_w", name: "web_search", input: { query: "x" } }],
    },
  };
  const { client, params } = capturingClient([T_WEB, T_ANSWER("ok.")]);
  await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));
  const content = JSON.stringify(params[1].messages[params[1].messages.length - 1].content);
  expect(content).not.toContain("external web research is not available this late");
});

/* ── ACT-16 · the clarify fence is safe for BOTH clients ─────────────────── */

test("an all-free-text clarify ships as prose, so no client renders an empty bubble", async () => {
  const fence =
    "```futuros:clarify\n" +
    JSON.stringify({ questions: [{ question: "¿Qué periodo te interesa?" }, { question: "¿Solo la frontera norte?" }] }) +
    "\n```";
  const { client } = capturingClient([T_ANSWER(fence)]);
  const events = await drain(
    await runChat(parseChatRequest({ messages: [{ role: "user", content: "seguridad" }] }), {
      data,
      apiKey: "test",
      createClient: () => client,
      followups: false,
    }),
  );
  const visible = visibleAnswer(events);
  expect(visible).not.toContain("futuros:clarify");
  expect(visible).toContain("1. ¿Qué periodo te interesa?");
  expect(visible).toContain("2. ¿Solo la frontera norte?");
  // A clarify-back is not an answer, so there is nothing to expand.
  expect(doneOf(events).expandable).toBeUndefined();
});

test("a clarify with options keeps the legacy {question, options} mirror on the wire", async () => {
  const fence =
    "```futuros:clarify\n" +
    JSON.stringify({
      questions: [{ question: "¿Algún ámbito concreto?" }, { question: "¿Qué país?", options: ["México", "Brasil"] }],
    }) +
    "\n```";
  const { client } = capturingClient([T_ANSWER(fence)]);
  const events = await drain(
    await runChat(parseChatRequest({ messages: [{ role: "user", content: "seguridad" }] }), {
      data,
      apiKey: "test",
      createClient: () => client,
      followups: false,
    }),
  );
  const visible = visibleAnswer(events);
  const body = JSON.parse(visible.replace(/```futuros:clarify\s*/, "").replace(/```\s*$/, "").trim());
  expect(body.question).toBe("¿Qué país?");
  expect(body.options).toEqual(["México", "Brasil"]);
  expect(body.questions.length).toBe(2);
});

/* ── ACT-12 · the gap ticket ─────────────────────────────────────────────── */

test("an empty corpus retrieval files a gap ticket and reports it on the wire", async () => {
  process.env.CHAT_COMPLETENESS_CORRECTION = "off";
  // Ecuador has 84 legal instruments and not one on mining: the call's example.
  const T_EMPTY_REG: Turn = {
    text: [],
    message: {
      stop_reason: "tool_use",
      content: [
        {
          type: "tool_use",
          id: "tu_r",
          name: "get_dataset",
          input: { dataset_id: "regulation-instruments", country: "ECU", query: "miner" },
        },
      ],
    },
  };
  const { client } = capturingClient([
    T_EMPTY_REG,
    T_ANSWER("Futuros no tiene ese dato todavía. Registramos el vacío."),
  ]);
  const events = await drain(
    await runChat(
      parseChatRequest({
        messages: [{ role: "user", content: "¿Cuánta minería ilegal hay en Ecuador?" }],
        lang: "es",
        context: { country: "ECU", parameter: "medio-ambiente-clima", route: "/atlas" },
      }),
      { data, apiKey: "test", createClient: () => client, followups: false },
    ),
  );

  const gap = events.find((e) => e.event === "gap")?.data as
    | { id: string; country?: string; empty: string[]; persisted: boolean }
    | undefined;
  expect(gap).toBeTruthy();
  expect(gap!.empty).toContain("get_dataset:regulation-instruments");
  expect(gap!.id).toContain("ecu");
  // Honest when the durable store is unwired: detected and reported, not faked.
  expect(gap!.persisted).toBe(false);
  // The ticket rides BEFORE the terminal done, so a client can render it.
  const order = events.map((e) => e.event);
  expect(order.indexOf("gap")).toBeLessThan(order.indexOf("done"));
});

test("an answer whose retrieval succeeded files no gap", async () => {
  process.env.CHAT_COMPLETENESS_CORRECTION = "off";
  const { client } = capturingClient([T_DATA, T_PILOTS_TOOL, T_ANSWER(ANSWER())]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));
  expect(events.map((e) => e.event)).not.toContain("gap");
});

test("an empty retrieval reaches the MODEL, not only the backlog and the chip", async () => {
  // The ticket test above passes both before and after this wiring, because its
  // answer text is hardcoded — so it was never a safety net for the failure that
  // actually shipped: a financing question logged `get_dataset(financing) -> 0
  // records` TWICE, filed a ticket, and then printed a fully specified six-row
  // instrument table with tenors, rates and concessionality grades anyway. On the
  // wire the model had received 68 bytes of `{"total_matches":0,"records":[]}`
  // with no prose and no prohibition. This asserts on what the model SAW.
  process.env.CHAT_COMPLETENESS_CORRECTION = "off";
  const T_EMPTY_FIN: Turn = {
    text: [],
    message: {
      stop_reason: "tool_use",
      content: [
        {
          type: "tool_use",
          id: "tu_f",
          name: "get_dataset",
          input: { dataset_id: "financing", type: "equity", sector: "cohesion-social-inclusion" },
        },
      ],
    },
  };
  const { client, params } = capturingClient([T_EMPTY_FIN, T_ANSWER("Futuros no tiene ese dato todavía.")]);
  await drain(
    await runChat(
      parseChatRequest({
        messages: [{ role: "user", content: "¿Qué instrumentos de equity hay para inclusión social?" }],
        lang: "es",
        context: { country: "ECU", parameter: "cohesion-social-inclusion", route: "/atlas" },
      }),
      { data, apiKey: "test", createClient: () => client, followups: false },
    ),
  );

  // Round two is the turn carrying the tool_result the model actually reads.
  const secondRound = params[1];
  expect(secondRound).toBeTruthy();
  const lastTurn = secondRound.messages[secondRound.messages.length - 1];
  const block = (lastTurn.content as unknown as Array<{ type: string; content?: string }>)[0];
  expect(block.type).toBe("tool_result");
  const seen = String(block.content);
  expect(seen).toContain('"empty":true');
  expect(seen).toContain("ZERO RECORDS");
  // The exact fabrication that happened has to be named.
  expect(seen).toContain("do not produce a table");
  expect(seen).toContain("tenor");
  // And the false self-claim has to be forbidden.
  expect(seen).toContain("Do NOT claim the gap was logged");
  // The filters are echoed, so the model can tell WHICH call came back empty when
  // several ran in the same round.
  expect(seen).toContain("dataset_id=financing");
});

test("a POPULATED retrieval carries no empty-note (a hedge on good data teaches hedging)", async () => {
  process.env.CHAT_COMPLETENESS_CORRECTION = "off";
  const { client, params } = capturingClient([T_DATA, T_ANSWER(ANSWER())]);
  await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));
  const secondRound = params[1];
  const lastTurn = secondRound.messages[secondRound.messages.length - 1];
  const seen = String((lastTurn.content as unknown as Array<{ type: string; content?: string }>)[0].content);
  expect(seen).not.toContain("corpus_empty_note");
  expect(seen).not.toContain('"empty":true');
});
