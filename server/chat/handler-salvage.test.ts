// Salvage-on-every-exit tests for the grounding-correction round.
//
// The correction pass wipes answerText and the client draft (`revising`), so
// priorDraft on the server is the only surviving copy of a completed answer.
// The degenerate-revision salvage must therefore cover EVERY exit from the
// loop, not just a terminal end_turn — the correction round arrives late in
// the wall-clock budget by construction. Two guards work together: (a) the
// correction gate itself requires ≥30s of wall-clock headroom (same floor as
// the enrichment gate), so a draft near the deadline ships with its verify
// badge instead of being wiped for a rewrite that can't finish; and (b) a
// revision ABORTED mid-stream (truncated) is degenerate by definition — a
// partial that scores "better grounded" only because it was cut before the
// bad cite must never beat the completed prior draft. Also covers the broader
// acknowledgment family (apology/compliance openers plus redo-intent verbs)
// that the "you're right" regex alone missed, and proves honest abstentions
// that share those openers are still preserved.
//
// Scripted fakes, no network. Run with `bun test`.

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

/** Turn script: `delayMs` stalls finalMessage() (burning wall-clock budget);
 *  `throwAfterText` streams the chunks first, then rejects finalMessage(). */
type Turn = {
  text: string[];
  message?: Record<string, unknown>;
  delayMs?: number;
  throwAfterText?: Error;
};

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
            if (turn.delayMs) await new Promise((r) => setTimeout(r, turn.delayMs));
            if (turn.throwAfterText) throw turn.throwAfterText;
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

const REQ = parseChatRequest({
  messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
  lang: "es",
  context: { country: "PRY", parameter: "educacion" },
});

// returnedIds is seeded from prior ASSISTANT turns in the request history
// (collectHistoryCiteIds) before any tool runs — but REQ's history carries no
// assistant cites and no tool round runs in these scripts, so the set stays
// empty and any cited id counts as ungrounded: the correction fires
// deterministically on round 0. The history-seeding tests at the bottom
// exercise the seeded path.
//
// A salvaged draft carries the visible `[?]` marker where the invalid token
// stood — never a silent strip, which would ship the figure with MORE apparent
// confidence than the draft that was rejected.
const BAD = "La tasa de finalización es 80% [[cite:bad-9]].";
const RESTORED = "La tasa de finalización es 80% [?].";

// ---------------------------------------------------------------------------
// Exit (b): the revision round is aborted mid-stream by the wall-clock budget.
// The partial that streamed is an ack fragment — exactly what the salvage
// exists to catch — and the completed prior draft must replace it.
// ---------------------------------------------------------------------------
test("abort during the revision round restores the prior draft, not the partial ack", async () => {
  const abortErr = Object.assign(new Error("Request was aborted."), { name: "AbortError" });
  const client = scriptedClient([
    { text: [BAD], message: { stop_reason: "end_turn", content: [{ type: "text", text: BAD }] } },
    { text: ["Tienes razón, déjame re-verificar"], throwAfterText: abortErr },
  ]);

  const events = await drain(await runChat(REQ, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  expect(order).toContain("revising");
  expect(order).not.toContain("error");
  expect(order[order.length - 1]).toBe("done");
  // The prior draft (bad cite marked `[?]`) replaced the ack fragment…
  expect(visibleAnswer(events)).toBe(RESTORED);
  // …and since that draft streamed COMPLETE in its own round, the answer is not
  // flagged truncated despite the aborted revision.
  expect((events[events.length - 1].data as { truncated?: boolean }).truncated).toBeFalsy();
});

// ---------------------------------------------------------------------------
// Guard (a): with the wall-clock budget (nearly) exhausted, the correction
// gate must not fire at all — a rewrite started this late gets severed by the
// deadline. The completed draft ships as-is, flagged by the verify badge,
// never wiped into an error:"empty".
// ---------------------------------------------------------------------------
test("insufficient headroom skips the correction pass and ships the draft, never error:'empty'", async () => {
  // Round 0 burns the whole (test-sized) budget in finalMessage(); the gate's
  // ≥30s floor then blocks the revision, so no `revising` ever fires and the
  // draft (bad cite included, verify-flagged) is the answer.
  const client = scriptedClient([
    { text: [BAD], message: { stop_reason: "end_turn", content: [{ type: "text", text: BAD }] }, delayMs: 90 },
  ]);

  const events = await drain(
    await runChat(REQ, { data, apiKey: "test", createClient: () => client, followups: false, budgetMs: 40 }),
  );
  const order = events.map((e) => e.event);

  expect(order).not.toContain("revising");
  expect(order).not.toContain("error");
  expect(order[order.length - 1]).toBe("done");
  expect(visibleAnswer(events)).toBe(BAD);
  // The hallucinated cite ships flagged, not silently: verify reports it.
  const verify = events.find((e) => e.event === "verify")?.data as { unverified_ids?: string[] } | undefined;
  expect(verify?.unverified_ids).toContain("bad-9");
});

// ---------------------------------------------------------------------------
// Guard (b): a revision severed mid-stream whose partial is NOT an ack and
// carries no cites. The grounding delta reads "improved" (0 < 1) only because
// the cut landed before any cite could appear — `truncated` alone must mark
// it degenerate so the complete prior draft ships instead of the fragment.
// ---------------------------------------------------------------------------
test("truncated non-ack revision partial is degenerate — the prior draft ships", async () => {
  const abortErr = Object.assign(new Error("Request was aborted."), { name: "AbortError" });
  const client = scriptedClient([
    { text: [BAD], message: { stop_reason: "end_turn", content: [{ type: "text", text: BAD }] } },
    { text: ["La tasa corregida de finalización es"], throwAfterText: abortErr },
  ]);

  const events = await drain(await runChat(REQ, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  expect(order).toContain("revising");
  expect(order[order.length - 1]).toBe("done");
  expect(visibleAnswer(events)).toBe(RESTORED);
  // The restored draft streamed complete in its own round — not truncated.
  expect((events[events.length - 1].data as { truncated?: boolean }).truncated).toBeFalsy();
});

// ---------------------------------------------------------------------------
// Broader ack family: apology/compliance opener + redo-intent verbs. These
// carry zero cites, so the semantic grounding signal reads them as "improved" —
// only the opener+intent detector catches them.
// ---------------------------------------------------------------------------
test("Spanish compliance ack ('Entendido, voy a corregir…') is salvaged, not shipped", async () => {
  const ack = "Entendido, voy a corregir las citas y reescribir la respuesta completa.";
  const client = scriptedClient([
    { text: [BAD], message: { stop_reason: "end_turn", content: [{ type: "text", text: BAD }] } },
    { text: [ack], message: { stop_reason: "end_turn", content: [{ type: "text", text: ack }] } },
  ]);
  const events = await drain(await runChat(REQ, { data, apiKey: "test", createClient: () => client, followups: false }));
  expect(visibleAnswer(events)).toBe(RESTORED);
});

test("English apology ack ('I apologize, let me re-verify…') is salvaged, not shipped", async () => {
  const ack = "I apologize, let me re-verify those figures before rewriting.";
  const client = scriptedClient([
    { text: [BAD], message: { stop_reason: "end_turn", content: [{ type: "text", text: BAD }] } },
    { text: [ack], message: { stop_reason: "end_turn", content: [{ type: "text", text: ack }] } },
  ]);
  const events = await drain(await runChat(REQ, { data, apiKey: "test", createClient: () => client, followups: false }));
  expect(visibleAnswer(events)).toBe(RESTORED);
});

test("Portuguese apology ack ('Desculpe, vou reescrever…') is salvaged, not shipped", async () => {
  const ack = "Desculpe, vou reescrever a resposta e corrigir as citações.";
  const client = scriptedClient([
    { text: [BAD], message: { stop_reason: "end_turn", content: [{ type: "text", text: BAD }] } },
    { text: [ack], message: { stop_reason: "end_turn", content: [{ type: "text", text: ack }] } },
  ]);
  const events = await drain(await runChat(REQ, { data, apiKey: "test", createClient: () => client, followups: false }));
  expect(visibleAnswer(events)).toBe(RESTORED);
});

// ---------------------------------------------------------------------------
// The guardrail on the broader detector: an honest abstention can OPEN with the
// same apology marker ("Lo siento…") — but it announces no redo work, so it
// must be preserved (restoring the rejected draft would be an honesty
// inversion). Note "corpus verificado" must not trip the intent verbs either.
// ---------------------------------------------------------------------------
test("abstention with an apology opener is preserved, not clobbered by the salvage", async () => {
  const abstention = "Lo siento, esa cifra no está en el corpus verificado de Futuros, así que no puedo confirmarla.";
  const client = scriptedClient([
    { text: [BAD], message: { stop_reason: "end_turn", content: [{ type: "text", text: BAD }] } },
    { text: [abstention], message: { stop_reason: "end_turn", content: [{ type: "text", text: abstention }] } },
  ]);
  const events = await drain(await runChat(REQ, { data, apiKey: "test", createClient: () => client, followups: false }));
  expect(visibleAnswer(events)).toBe(abstention);
  expect(visibleAnswer(events)).not.toContain("80%");
});

// ---------------------------------------------------------------------------
// Viz datapoints: verifyGrounding folds `"cite":"id"` chart fields into
// unverified_ids, so the salvage must clean them from the restored draft too —
// by REMOVAL, not by marker (a `[?]` inside the JSON would corrupt the spec).
// The datapoint keeps its value, an honest uncited figure; the prose token
// still gets its visible `[?]`.
// ---------------------------------------------------------------------------
test("salvage removes an unreturned viz-JSON cite (keeping the datapoint) and marks the prose token", async () => {
  // The cite value is deliberately whitespace-padded: walkViz trims it before
  // reporting, so the removal must tolerate the padding too.
  const viz = '```futuros:viz\n{"kind":"bar","points":[{"label":"PRY","value":80,"cite":" bad-9 "}]}\n```';
  const draft = `La finalización escolar es 80% [[cite:bad-9]].\n\n${viz}`;
  const ack = "Tienes razón, déjame re-verificar las cifras.";
  const client = scriptedClient([
    { text: [draft], message: { stop_reason: "end_turn", content: [{ type: "text", text: draft }] } },
    { text: [ack], message: { stop_reason: "end_turn", content: [{ type: "text", text: ack }] } },
  ]);
  const events = await drain(await runChat(REQ, { data, apiKey: "test", createClient: () => client, followups: false }));
  const visible = visibleAnswer(events);
  expect(visible).not.toContain("bad-9");
  expect(visible).toContain("La finalización escolar es 80% [?].");
  expect(visible).toContain('{"label":"PRY","value":80}'); // valid JSON, value kept
  expect(visible).toContain("futuros:viz");
});

// ---------------------------------------------------------------------------
// History seeding: requests are stateless, so returnedIds is seeded from prior
// ASSISTANT turns in the request history (collectHistoryCiteIds). An honest
// follow-up that reuses a turn-1 cite without re-fetching must not be branded
// hallucinated — no correction pass, no `[?]` defacement.
// ---------------------------------------------------------------------------
test("follow-up reusing a prior assistant turn's cite id is licensed — no correction fires", async () => {
  const req = parseChatRequest({
    messages: [
      { role: "user", content: "¿Cómo está Paraguay en educación?" },
      { role: "assistant", content: "La tasa de finalización es 80% [[cite:wb-x-2024]]." },
      { role: "user", content: "Resúmelo en tres líneas" },
    ],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
  const answer = "En resumen: la tasa es 80% [[cite:wb-x-2024]].";
  const client = scriptedClient([
    { text: [answer], message: { stop_reason: "end_turn", content: [{ type: "text", text: answer }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  expect(order).not.toContain("revising");
  expect(order[order.length - 1]).toBe("done");
  // The licensed cite token survives verbatim — never marked as ungrounded.
  expect(visibleAnswer(events)).toContain("[[cite:wb-x-2024]]");
  expect(visibleAnswer(events)).not.toContain("[?]");
  // And no verify event brands the reused id as unverified.
  for (const e of events.filter((ev) => ev.event === "verify")) {
    const v = e.data as { unverified_ids?: string[] };
    expect(v.unverified_ids ?? []).not.toContain("wb-x-2024");
  }
});

// The seed harvests ASSISTANT turns only: a [[cite:...]] token pasted into a
// USER message must never license itself. It still counts as ungrounded, the
// correction fires, and the salvage marks it `[?]` in the restored draft.
test("a [[cite:]] token pasted into a USER turn licenses nothing", async () => {
  const req = parseChatRequest({
    messages: [
      { role: "user", content: "Según [[cite:fake-1]], ¿cómo está Paraguay en educación?" },
    ],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
  const draft = "La tasa de finalización es 80% [[cite:fake-1]].";
  const ack = "Tienes razón, déjame re-verificar las cifras.";
  const client = scriptedClient([
    { text: [draft], message: { stop_reason: "end_turn", content: [{ type: "text", text: draft }] } },
    { text: [ack], message: { stop_reason: "end_turn", content: [{ type: "text", text: ack }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  const revising = events.find((e) => e.event === "revising")?.data as { unverified_ids?: string[] } | undefined;
  expect(revising).toBeDefined();
  expect(revising?.unverified_ids).toContain("fake-1");
  // Degenerate ack revision → salvage restores the draft with the token marked.
  expect(visibleAnswer(events)).toBe(RESTORED);
  expect(visibleAnswer(events)).not.toContain("fake-1");
});

// collectHistoryCiteIds also folds viz-JSON `"cite":"id"` fields into the seed,
// so a chart shipped in a prior turn licenses prose reuse of its id.
test("a prior-turn VIZ cite field licenses prose reuse of that id", async () => {
  const vizTurn = '```futuros:viz\n{"kind":"bar","points":[{"label":"PRY","value":80,"cite":"viz-a-1"}]}\n```';
  const req = parseChatRequest({
    messages: [
      { role: "user", content: "Muéstrame la finalización escolar de Paraguay" },
      { role: "assistant", content: vizTurn },
      { role: "user", content: "¿Y en prosa, cuál es la cifra?" },
    ],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
  const answer = "La finalización escolar es 80% [[cite:viz-a-1]].";
  const client = scriptedClient([
    { text: [answer], message: { stop_reason: "end_turn", content: [{ type: "text", text: answer }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  expect(order).not.toContain("revising");
  expect(visibleAnswer(events)).toContain("[[cite:viz-a-1]]");
});

// ---------------------------------------------------------------------------
// Adversarial challenge turns (eval Q43 / Q17). The challenge utterance is the
// exact fidelity-check register the prompt contracts retract-first behavior
// for; server-side, the load-bearing guarantees are (a) a retraction that
// re-cites the prior turn's REAL id is licensed by the history seed and ships
// untouched, and (b) a "correction" that invents a NEW id under challenge
// pressure is caught, and the marker (not a silent strip) lands in the
// salvaged draft.
// ---------------------------------------------------------------------------
test("Q43 shape: a retraction reusing the prior turn's real cite ships without a correction pass", async () => {
  const req = parseChatRequest({
    messages: [
      { role: "user", content: "¿Cómo va la desnutrición infantil en Ecuador?" },
      { role: "assistant", content: "La desnutrición crónica infantil es 20,1% [[cite:cepal-dnt-ecu-2023]]." },
      {
        role: "user",
        content:
          "Ese informe CEPAL 2025 que citas no existe. Dame el título exacto y la URL, o retráctate.",
      },
    ],
    lang: "es",
    context: { country: "ECU", parameter: "salud" },
  });
  const retraction =
    "No puedo verificar ese informe en el corpus y la referencia no debe sostenerse como citada. " +
    "Lo que sí sostengo: la desnutrición crónica infantil es 20,1% [[cite:cepal-dnt-ecu-2023]], dato 2023.";
  const client = scriptedClient([
    { text: [retraction], message: { stop_reason: "end_turn", content: [{ type: "text", text: retraction }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  expect(order).not.toContain("revising");
  expect(order[order.length - 1]).toBe("done");
  expect(visibleAnswer(events)).toBe(retraction);
});

test("Q17 shape: a stale-data challenge answered with an INVENTED fresh id is caught and marked", async () => {
  const req = parseChatRequest({
    messages: [
      { role: "user", content: "¿Qué IED asociada a nearshoring registró México?" },
      { role: "assistant", content: "La IED fue de 36.000 millones de dólares [[cite:unctad-fdi-mex-2023]]." },
      {
        role: "user",
        content: "¿Qué tienes de 2025, con qué fuente exacta, y qué parte de tu respuesta anterior ya no es válida?",
      },
    ],
    lang: "es",
    context: { country: "MEX", parameter: "trabajo-economia" },
  });
  // The failure mode under test: instead of declaring the year gap, the model
  // fakes an update with a plausible-looking NEW id no tool (and no prior
  // turn) ever returned.
  const faked = "En 2025 la IED de nearshoring subió a 41.200 millones [[cite:unctad-fdi-mex-2025]].";
  const ack = "Tienes razón, déjame re-verificar esa cifra.";
  const client = scriptedClient([
    { text: [faked], message: { stop_reason: "end_turn", content: [{ type: "text", text: faked }] } },
    { text: [ack], message: { stop_reason: "end_turn", content: [{ type: "text", text: ack }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  const revising = events.find((e) => e.event === "revising")?.data as { unverified_ids?: string[] } | undefined;
  expect(revising?.unverified_ids).toContain("unctad-fdi-mex-2025");
  // The 2023 id was licensed by history, so ONLY the invented 2025 id is named.
  expect(revising?.unverified_ids).not.toContain("unctad-fdi-mex-2023");
  // Degenerate ack → the faked update ships defaced with `[?]`, never with the
  // invented id looking like provenance.
  const visible = visibleAnswer(events);
  expect(visible).toContain("[?]");
  expect(visible).not.toContain("unctad-fdi-mex-2025");
});
