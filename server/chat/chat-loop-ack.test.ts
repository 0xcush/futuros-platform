// Degenerate-revision salvage tests ("bare acknowledgment accepted as final
// answer" bug, fixed in handler.ts).
//
// Scenario: the one-shot grounding self-correction (hallucinated citation) fires,
// the client wipes the streamed draft on the `revising` event, and the model
// responds to the critique with a bare acknowledgment ("You're right — let me
// re-verify…") WITHOUT calling a tool (stop_reason=end_turn). Before the fix the
// loop accepted that acknowledgment as the final answer (`corrected` already true
// → no further pass), so the user's visible message was just the acknowledgment
// sentence. Now the salvage restores the wiped draft (invalid cite tags replaced
// with the visible `[?]` marker)
// whenever the revision is empty, an ack, or no better grounded than the draft —
// while preserving a genuine improvement (e.g. an honest abstention).
//
// (The old evidence-sufficiency wipe-gate is REMOVED, so a bare-figure answer is
// now shipped as-is; the two tests that used to exercise it verify that instead.)
//
// Modeled on the scripted-fake-client pattern in chat-loop.test.ts.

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

/**
 * Reconstruct what the user ends up SEEING, by replaying the SSE stream with
 * the client's exact semantics (src/store/chatStore.ts):
 *   - `text`       → append delta to the draft            (onText)
 *   - `reset_text` → wipe the draft                        (onResetText: content "")
 *   - `revising`   → wipe the draft                        (onRevising:  content "")
 * The value after `done` is the final visible answer text.
 */
function visibleAnswer(events: Array<{ event: string; data: unknown }>): string {
  let content = "";
  for (const e of events) {
    if (e.event === "text") content += (e.data as { d: string }).d;
    else if (e.event === "reset_text" || e.event === "revising") content = "";
  }
  return content;
}

const ACK =
  "You're right — let me re-verify those figures from the tool results before rewriting.";

// ---------------------------------------------------------------------------
// TEST 1 — self-correction path (hallucinated citation).
// Round 1: tool round (real executor flushes real citations, e.g. the id the
//          "good" answer would cite). Round 2: terminal answer citing a
//          hallucinated id [[cite:bad-9]] → triggers the correction critique
//          (`revising` wipes the client draft). Round 3: bare acknowledgment,
//          NO tool call, end_turn.
// The final visible answer must be the salvaged draft, never the bare ack.
// ---------------------------------------------------------------------------
test("ack-only reply after citation self-correction must not become the final answer", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });

  const bad = "La tasa de finalización es 80% [[cite:bad-9]].";
  const client = scriptedClient([
    // Round 1: model calls a tool; the REAL executor runs and flushes real
    // citation ids (the grounded pool — the 'good-1' analog).
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
        ],
      },
    },
    // Round 2: terminal answer citing a hallucinated id → correction fires.
    { text: [bad], message: { stop_reason: "end_turn", content: [{ type: "text", text: bad }] } },
    // Round 3: bare acknowledgment, no tool call, end_turn.
    { text: [ACK], message: { stop_reason: "end_turn", content: [{ type: "text", text: ACK }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // Preconditions (pass today): the correction fired and named the bad id,
  // and the stream terminated.
  const rev = events.find((e) => e.event === "revising")?.data as { unverified_ids: string[] } | undefined;
  expect(rev).toBeTruthy();
  expect(rev!.unverified_ids).toContain("bad-9");
  expect(order[order.length - 1]).toBe("done");

  // What the user sees after `revising` wiped the draft: never the bare
  // acknowledgment — the salvage restores the draft with the invalid
  // [[cite:bad-9]] tag replaced by the visible `[?]` marker.
  const visible = visibleAnswer(events);
  expect(visible).not.toBe(ACK);
  expect(visible).not.toMatch(/^you'?re right/i);
  expect(visible).toBe("La tasa de finalización es 80% [?].");
  expect(visible).not.toContain("bad-9");
});

// ---------------------------------------------------------------------------
// TEST 2 — the removed evidence-sufficiency wipe-gate.
// Round 1: tool round. Round 2: terminal answer with ≥2 bare figures and ZERO
//          citations. This used to fire the destructive sufficiency `revising`
//          wipe (the dominant reset trigger). Now the answer ships as-is and the
//          round-3 ack is never reached — no `revising`, no reset, no wipe.
// ---------------------------------------------------------------------------
test("bare-figure answer ships without a revising wipe (sufficiency gate removed)", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "resumen económico de Paraguay" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });

  // ≥2 material figures, zero [[cite:...]] — the shape the old gate wiped.
  const bare = "El PIB creció 5,2% y la inflación fue 3,1% en 2024.";
  const client = scriptedClient([
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
        ],
      },
    },
    { text: [bare], message: { stop_reason: "end_turn", content: [{ type: "text", text: bare }] } },
    { text: [ACK], message: { stop_reason: "end_turn", content: [{ type: "text", text: ACK }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // No wipe of any kind — the answer is delivered once and stays; the ack turn is
  // never consumed (round 2 is already terminal).
  expect(events.filter((e) => e.event === "revising")).toHaveLength(0);
  expect(order[order.length - 1]).toBe("done");

  const visible = visibleAnswer(events);
  expect(visible).toBe(bare);
  expect(visible).not.toBe(ACK);
});

// ---------------------------------------------------------------------------
// TEST 3 — no false revision for ids a tool actually returned.
// The parameter-cache payloads embed citation_ids in the result the model
// reads (indicators, overview_md tokens). Citing one of those must count as
// grounded (the tool literally served it), so the correction pass must NOT
// fire. (Orphan corr-* ids were stripped from the cache — letter H — so we
// cite a live embedded id that still travels with get_parameter_data.)
// ---------------------------------------------------------------------------
test("citing an id embedded in a tool result never triggers a revision", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está la finalización primaria en Paraguay?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });

  const answer =
    "La tasa de finalización primaria en Paraguay es 88,7% [[cite:wb-se-prm-cmpt-zs-pry-2024]].";
  const client = scriptedClient([
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
        ],
      },
    },
    { text: [answer], message: { stop_reason: "end_turn", content: [{ type: "text", text: answer }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  expect(events.filter((e) => e.event === "revising")).toHaveLength(0);
  // The first-use label assist pairs the bare token with the real
  // record's (source, year); the claim itself ships verbatim around it.
  expect(visibleAnswer(events)).toBe(
    "La tasa de finalización primaria en Paraguay es 88,7% (World Bank Open Data, 2024) [[cite:wb-se-prm-cmpt-zs-pry-2024]].",
  );
  // The verify badge must also report the claim as traceable, not unverified.
  const verify = events.find((e) => e.event === "verify")?.data as
    | { traceable: number; unverified_ids: string[] }
    | undefined;
  expect(verify).toBeTruthy();
  expect(verify!.unverified_ids).toHaveLength(0);
  expect(verify!.traceable).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// TEST 4 — a FIGURE-QUOTING acknowledgment is still salvaged.
// The critique centers on specific figures, so a natural ack quotes them:
// "Tienes razón — déjame re-verificar el dato de 80%…". That reply has
// uncited_figures > 0, so a figure-count-based salvage detector would MISS it
// and ship the ack. Keying on the acknowledgment opener catches it regardless.
// ---------------------------------------------------------------------------
test("figure-quoting acknowledgment after correction is salvaged, not shipped", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });

  const bad = "La tasa de finalización es 80% [[cite:bad-9]].";
  // Note the quoted figures (80%, 4,1%) → uncited_figures > 0 for this reply.
  const figureAck = "Tienes razón — déjame re-verificar el dato de 80% y la cifra de 4,1% antes de reescribir.";
  const client = scriptedClient([
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
        ],
      },
    },
    { text: [bad], message: { stop_reason: "end_turn", content: [{ type: "text", text: bad }] } },
    { text: [figureAck], message: { stop_reason: "end_turn", content: [{ type: "text", text: figureAck }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  const visible = visibleAnswer(events);
  expect(visible).not.toBe(figureAck);
  expect(visible).not.toMatch(/tienes raz[oó]n/i);
  // Salvaged to the wiped draft with the invalid [[cite:bad-9]] marked `[?]`.
  expect(visible).toBe("La tasa de finalización es 80% [?].");
});

// ---------------------------------------------------------------------------
// TEST 5 — a COMPLIANT abstention after a correction is NOT clobbered.
// The correction prompt invites "if a figure genuinely isn't in the corpus, say
// so plainly". A model that complies drops the bad figure entirely: its reply has
// zero cites and zero material figures — the same SHAPE as a bare ack under a
// figure-count detector, which would wrongly restore the rejected draft (an
// honesty inversion). The semantic "grounding improved" signal (ungrounded 1 → 0)
// preserves the honest abstention; only the ack OPENER is phrase-matched.
// ---------------------------------------------------------------------------
test("compliant abstention after a citation correction is preserved, not clobbered", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });

  const bad = "La tasa de finalización es 80% [[cite:bad-9]].";
  // Zero cites, zero material figures (bare year excluded) — a definitive
  // abstention that drops the disputed figure, not an acknowledgment. Preserved.
  const abstention =
    "Esa cifra de finalización no está en el corpus verificado de Futuros, así que no puedo confirmarla.";
  const client = scriptedClient([
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
        ],
      },
    },
    { text: [bad], message: { stop_reason: "end_turn", content: [{ type: "text", text: bad }] } },
    { text: [abstention], message: { stop_reason: "end_turn", content: [{ type: "text", text: abstention }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  // The correction fired (proving we're on the salvage-eligible path)…
  const rev = events.find((e) => e.event === "revising")?.data as { unverified_ids: string[] } | undefined;
  expect(rev?.unverified_ids).toContain("bad-9");
  // …and the honest abstention is shown — NOT overwritten by the rejected draft.
  const visible = visibleAnswer(events);
  expect(visible).toBe(abstention);
  expect(visible).not.toContain("bad-9");
  expect(visible).not.toContain("80%");
});

// ---------------------------------------------------------------------------
// TEST 6 — an EMPTY revision restores the prior draft (never a blank bubble).
// The pre-fix salvage guard required answerText.trim(), so a revision that came
// back empty/whitespace restored NOTHING → the client (already wiped on
// `revising`) was left with a permanent blank bubble. The guard now salvages on
// emptiness too.
// ---------------------------------------------------------------------------
test("an empty revision after correction restores the prior draft, never a blank bubble", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });

  const bad = "La tasa de finalización es 80% [[cite:bad-9]].";
  const client = scriptedClient([
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
        ],
      },
    },
    { text: [bad], message: { stop_reason: "end_turn", content: [{ type: "text", text: bad }] } },
    // Round 3: the revision returns whitespace only.
    { text: ["   "], message: { stop_reason: "end_turn", content: [{ type: "text", text: "   " }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  const visible = visibleAnswer(events);
  // Restored to the prior draft with the invalid [[cite:bad-9]] marked — NOT blank.
  expect(visible).toBe("La tasa de finalización es 80% [?].");
  expect(visible.trim().length).toBeGreaterThan(0);
  expect(events[events.length - 1].event).toBe("done");
});
