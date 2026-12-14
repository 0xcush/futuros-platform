// Deterministic answer post-shaping tests: the DFI money-header enforcement
// and the first-use citation label assist, wired at the same layer as the
// cite salvage and the pilots fallback.
//
// The production remeasure found FULL_DFI_BLOCK is prompt-only in
// practice: of 17 majority-flagged missing_dfi_lens answers, only 2 carried
// the exact money header even when detectDfiIntent fired. These tests pin the
// server-side guarantee: dfi=true in full mode → the exact header ships, in
// the ANSWER's language, without doubling a subsection the model did write.
//
// Scripted fakes, no network. Run with `bun test`.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { parseChatRequest, runChat, type ChatClientLike } from "./handler.js";
import { MONEY_HEADERS } from "./dfi-money-header.js";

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

function scriptedClient(turns: Turn[]): ChatClientLike {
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
            return fakeMessage(turn.message ?? {});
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

const answerTurn = (text: string): Turn => ({
  text: [text],
  message: { stop_reason: "end_turn", content: [{ type: "text", text }] },
});

const run = async (body: Record<string, unknown>, turns: Turn[]) =>
  drain(
    await runChat(parseChatRequest(body), {
      data,
      apiKey: "test",
      createClient: () => scriptedClient(turns),
      followups: false,
    }),
  );

// A DFI opener (blended finance) whose scripted answer skips the money header
// entirely — the exact Q4 failure shape from the eval remeasure. No
// [[cite:]] tokens, so the grounding correction never enters the picture.
const DFI_Q_ES = "Estoy estructurando un vehículo de financiamiento combinado para adaptación climática en Centroamérica.";
const NO_HEADER_ES = "**Veredicto**\nEl corpus no registra instrumentos de primera pérdida para la región y esa es la respuesta honesta.";

test("dfi=true in full mode: a headerless answer ships WITH the exact es header", async () => {
  const events = await run({ messages: [{ role: "user", content: DFI_Q_ES }], lang: "es" }, [
    answerTurn(NO_HEADER_ES),
  ]);
  const visible = visibleAnswer(events);
  expect(visible).toContain(MONEY_HEADERS.es);
  // The model's own prose survives above the injected subsection.
  expect(visible.startsWith("**Veredicto**")).toBe(true);
  expect(visible).toContain("respuesta honesta");
  // The gap bullets admit, never invent: no digits in the injected section.
  const injected = visible.slice(visible.indexOf(MONEY_HEADERS.es));
  expect(/\d/.test(injected)).toBe(false);
  expect(events[events.length - 1].event).toBe("done");
});

test("the header language follows the ANSWER, not the UI locale", async () => {
  const q = "Benchmark our debt-to-GDP trajectory and interest burden against Uruguay and Panama.";
  const en = "**Verdict**\nThe corpus does not hold the comparison series, and this answer says so plainly.";
  // es locale on the wire, English answer: the English header must ship.
  const events = await run({ messages: [{ role: "user", content: q }], lang: "es" }, [answerTurn(en)]);
  const visible = visibleAnswer(events);
  expect(visible).toContain(MONEY_HEADERS.en);
  expect(visible).not.toContain(MONEY_HEADERS.es);
});

test("an answer that already carries the exact header with substance keeps one header and gains first-loss if missing", async () => {
  const withHeader = `**Veredicto**\nHay un instrumento en el catálogo.\n\n${MONEY_HEADERS.es}\n\n- Ticket: US$5M a US$20M del catálogo [[cite:fin-cat]].`;
  const events = await run({ messages: [{ role: "user", content: DFI_Q_ES }], lang: "es" }, [
    answerTurn(withHeader),
  ]);
  const visible = visibleAnswer(events);
  expect(visible.split(MONEY_HEADERS.es).length).toBe(2); // exactly one occurrence
  expect(visible).toContain("Ticket: US$5M a US$20M del catálogo"); // cite may salvage to [?]
  expect(visible).toContain("Primera pérdida"); // appended, not a full gap rewrite
  expect(visible).not.toContain("nunca financiamiento comprometido"); // gap bullets not injected
});

// The inject fired on 18/50 answers but critics still majority-
// flagged missing_dfi_lens — a header over boilerplate is a disclaimer, not a
// money read. The exact header over a thin body is now upgraded in place.
test("an exact header over boilerplate is upgraded to the allocator-shaped read, single header", async () => {
  const thin = `**Veredicto**\nHay una ventana para esto.\n\n${MONEY_HEADERS.es}\n\n- Futuros no tiene ticket ni instrumento para esto todavía.`;
  const events = await run({ messages: [{ role: "user", content: DFI_Q_ES }], lang: "es" }, [
    answerTurn(thin),
  ]);
  const visible = visibleAnswer(events);
  expect(visible.split(MONEY_HEADERS.es).length).toBe(2); // still exactly one header
  // Upgraded body: the first-loss ask and the issuer-document next step.
  expect(visible).toContain("Primera pérdida");
  expect(visible).toContain("tramo junior");
  expect(visible).not.toContain("no tiene ticket ni instrumento para esto todavía");
  // Still zero digits injected.
  expect(/\d/.test(visible.slice(visible.indexOf(MONEY_HEADERS.es)))).toBe(false);
});

test("a close variant (bold label) also suppresses injection", async () => {
  const variant =
    "**Veredicto**\nHay un instrumento en el catálogo.\n\n**Dinero / ticket / contraparte**\n\n- El ticket sale del catálogo.";
  const events = await run({ messages: [{ role: "user", content: DFI_Q_ES }], lang: "es" }, [
    answerTurn(variant),
  ]);
  expect(visibleAnswer(events)).not.toContain(MONEY_HEADERS.es);
});

test("brief mode never gets the injection: the enforcement is full-mode only", async () => {
  const events = await run(
    { messages: [{ role: "user", content: DFI_Q_ES }], lang: "es", mode: "brief" },
    [answerTurn(NO_HEADER_ES)],
  );
  expect(visibleAnswer(events)).not.toContain(MONEY_HEADERS.es);
});

test("a non-DFI question never gets the money header", async () => {
  const events = await run(
    { messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }], lang: "es" },
    [answerTurn("**Veredicto**\nEl corpus tiene la serie de educación y no hay pregunta de dinero aquí.")],
  );
  const visible = visibleAnswer(events);
  for (const h of Object.values(MONEY_HEADERS)) expect(visible).not.toContain(h);
});

test("first-use label assist: a bare tool-returned cite gains (source, year) in the final text", async () => {
  // Round 1: real tool round against the baked corpus (mints the real
  // citation record for the id below). Round 2: the answer cites it BARE.
  const bare = "**Veredicto**\nLa tasa de finalización primaria llegó a 95% [[cite:wb-se-prm-cmpt-zs-pry-2024]].";
  const events = await run(
    { messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }], lang: "es" },
    [
      {
        text: [],
        message: {
          stop_reason: "tool_use",
          content: [
            { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
          ],
        },
      },
      answerTurn(bare),
    ],
  );
  const visible = visibleAnswer(events);
  expect(visible).toContain("(World Bank Open Data, 2024) [[cite:wb-se-prm-cmpt-zs-pry-2024]]");
  expect(events[events.length - 1].event).toBe("done");
});

test("label assist defers to the model's own pairing: no doubled source name", async () => {
  const paired =
    "**Veredicto**\nSegún World Bank Open Data 2024, la tasa llegó a 95% [[cite:wb-se-prm-cmpt-zs-pry-2024]].";
  const events = await run(
    { messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }], lang: "es" },
    [
      {
        text: [],
        message: {
          stop_reason: "tool_use",
          content: [
            { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
          ],
        },
      },
      answerTurn(paired),
    ],
  );
  const visible = visibleAnswer(events);
  expect(visible.split("World Bank Open Data").length).toBe(2); // named once, by the model
});
