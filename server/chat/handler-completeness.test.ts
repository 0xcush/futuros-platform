// Completeness-enforcement wiring tests (handler.ts × completeness.ts):
// the three graduated layers on top of the agent loop —
//   (1) provenance recording (always on, zero behavior change),
//   (2) `done.enrichment` telemetry + the `enriching` SSE event,
//   (3) deterministic pilots fallback (always on, no model call),
//   (4) the env-gated completeness correction round (CHAT_COMPLETENESS_CORRECTION,
//       default ON; "off"/"0" disables) with its append-only delta protocol:
//       the continuation's text never streams live, NO reset_text is ever
//       emitted for it, and a degenerate delta (empty / ack / duplicate) can
//       never clobber the accepted base answer.
//
// Scripted fakes over the REAL baked corpus (FsDataSource), no network. Run
// with `bun test`.

import { test, expect, beforeEach, afterEach } from "bun:test";
import Anthropic from "@anthropic-ai/sdk";
import { FsDataSource } from "./data-fs.js";
import { parseChatRequest, runChat, type ChatClientLike } from "./handler.js";
import type { ChatProvider } from "./provider.js";
import { executeTool } from "./tools.js";
import type { SseDoneEnrichment } from "./types.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

// Real corpus fixtures, derived (not hardcoded) so data churn can't rot them:
// two citation ids get_parameter_data actually returns, and the pilot slugs
// find_pilots actually returns for the same country/pillar.
const gpProbe = await executeTool("get_parameter_data", { parameter: "educacion", country: "PRY" }, data, "es");
const [ID1, ID2] = gpProbe.citations.map((c) => c.id);
const fpProbe = await executeTool("find_pilots", { country: "PRY", parameter: "educacion", limit: 3 }, data, "es");
const FP_SLUGS = (fpProbe.result as { pilots: { slug: string }[] }).pilots.map((p) => p.slug);
const SLUG = FP_SLUGS[0];

// Frontier-stack fixture for the dataset-driven (DATA_CORE) repro below.
const frProbe = await executeTool("get_dataset", { dataset_id: "frontier-country", country: "PRY" }, data, "es");
const [FR1, FR2] = frProbe.citations.map((c) => c.id);

// Guard the fixtures themselves — every test below leans on them.
test("fixtures: corpus serves ≥2 education citations and ≥2 PRY education pilots", () => {
  expect(ID1).toBeTruthy();
  expect(ID2).toBeTruthy();
  expect(ID1).not.toBe(ID2);
  expect(FP_SLUGS.length).toBeGreaterThanOrEqual(2);
  expect(FR1).toBeTruthy();
  expect(FR2).toBeTruthy();
  expect(FR1).not.toBe(FR2);
});

// Env hygiene: this repo has had env-bleed test bugs before. Default the flag
// to unset (= ON) for every test; restore whatever the runner had afterwards.
const savedFlag = process.env.CHAT_COMPLETENESS_CORRECTION;
beforeEach(() => {
  delete process.env.CHAT_COMPLETENESS_CORRECTION;
});
afterEach(() => {
  if (savedFlag === undefined) delete process.env.CHAT_COMPLETENESS_CORRECTION;
  else process.env.CHAT_COMPLETENESS_CORRECTION = savedFlag;
});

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

type Turn = { text: string[]; message: Record<string, unknown>; failAfterText?: Error };

/** Scripted client that also records every round's full stream params, so a
 *  test can assert the exact corrective user turn the loop injected. */
function capturingClient(turns: Turn[]) {
  let round = 0;
  const params: Anthropic.MessageStreamParams[] = [];
  const client: ChatClientLike = {
    messages: {
      stream(p) {
        // Snapshot the messages array — the loop keeps mutating `convo` after
        // this round, and a live reference would show the FINAL history for
        // every captured round.
        params.push({ ...p, messages: [...p.messages] });
        const turn = turns[Math.min(round, turns.length - 1)];
        round++;
        return {
          on(_event: "text", cb: (d: string) => void) {
            for (const chunk of turn.text) cb(chunk);
            return this;
          },
          async finalMessage() {
            if (turn.failAfterText) throw turn.failAfterText;
            return fakeMessage(turn.message);
          },
        };
      },
    },
  };
  return { client, params };
}

/** A ChatProvider whose createClient returns the given scripted fake — the
 *  failover chain is only reachable through `deps.providers`. */
function fakeProvider(id: "sovereign" | "openrouter" | "anthropic", model: string, client: ChatClientLike): ChatProvider {
  return {
    info: { id, label: id, sovereign: id === "sovereign", model },
    createClient: () => client as never,
    answerModel: () => model,
    followupModel: () => `${model}-followup`,
  };
}

/** Scripted client that THROWS on one round instead of streaming — models an
 *  upstream failure landing on a specific turn. */
function throwingClient(turns: Turn[], throwAt: number, error: Error) {
  let round = 0;
  const client: ChatClientLike = {
    messages: {
      stream() {
        const i = round++;
        if (i === throwAt) {
          return {
            on() {
              return this;
            },
            finalMessage(): Promise<Anthropic.Message> {
              return Promise.reject(error);
            },
          };
        }
        const turn = turns[Math.min(i, turns.length - 1)];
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
  return { client, rounds: () => round };
}

/** Reconstruct the text the user ends up seeing, replaying the client's exact
 *  destructive semantics: `text` appends, `reset_text`/`revising` wipe. */
function visibleAnswer(events: Array<{ event: string; data: unknown }>): string {
  let content = "";
  for (const e of events) {
    if (e.event === "text") content += (e.data as { d: string }).d;
    else if (e.event === "reset_text" || e.event === "revising") content = "";
  }
  return content;
}

function doneEnrichment(events: Array<{ event: string; data: unknown }>): SseDoneEnrichment {
  const done = events.find((e) => e.event === "done");
  expect(done).toBeTruthy();
  const enrichment = (done!.data as { enrichment?: SseDoneEnrichment }).enrichment;
  expect(enrichment).toBeTruthy();
  return enrichment!;
}

/** The deterministic post-shaping (first-use cite labels, DFI money
 *  header) may re-sync the screen with a final reset_text immediately followed
 *  by the full final text; the degenerate-revision salvage may emit one more.
 *  The enrichment protocol itself stays append-only: every wipe is followed
 *  IMMEDIATELY by a full re-delivery (the client is never stranded blank), and
 *  after the LAST re-delivered text only verification/closing events remain,
 *  so the final visible answer is the re-synced one. */
function expectAppendOnlyPlusPostShape(order: string[]): void {
  const resets = order.reduce<number[]>((acc, e, i) => (e === "reset_text" ? [...acc, i] : acc), []);
  for (const i of resets) expect(order[i + 1]).toBe("text");
  const last = resets[resets.length - 1];
  if (last !== undefined)
    expect(order.slice(last + 2).every((e) => ["verify", "gap", "followups", "done"].includes(e))).toBe(true);
}

/** The base answer survived post-shaping verbatim EXCEPT for the first-use
 *  labels the cite assist may add beside its tokens: same opening prose, both
 *  sentences, both cite ids. */
function expectBaseSurvived(visible: string): void {
  expect(visible.startsWith("La tasa es 95%")).toBe(true);
  expect(visible).toContain(`[[cite:${ID1}]]`);
  expect(visible).toContain("La secundaria alcanza 78%");
  expect(visible).toContain(`[[cite:${ID2}]]`);
}

const REQ = () =>
  parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });

// A substantive answer: ≥2 distinct grounded cite ids, no pilots close.
const ANSWER = () => `La tasa es 95% [[cite:${ID1}]]. La secundaria alcanza 78% [[cite:${ID2}]].`;

const T_DATA: Turn = {
  text: [],
  message: {
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }],
  },
};
const T_PILOTS_TOOL = (id: string): Turn => ({
  text: [],
  message: {
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id, name: "find_pilots", input: { country: "PRY", parameter: "educacion", limit: 3 } }],
  },
});
const T_ANSWER = (text: string, stop: string = "end_turn"): Turn => ({
  text: [text],
  message: { stop_reason: stop, content: [{ type: "text", text }] },
});

// (a) Correction ON: enriching fires, corrective turn injected, continuation
//     tool round runs, delta appended with NO reset_text, pilots="model".
test("substantive answer missing pilots → enriching + injected instruction + appended delta (no reset_text)", async () => {
  const fenceDelta = `Para mejorar:\n\`\`\`futuros:pilots\n{"pilots":[{"slug":"${SLUG}"}]}\n\`\`\``;
  const { client, params } = capturingClient([
    T_DATA,
    T_ANSWER(ANSWER()),
    T_PILOTS_TOOL("tu_2"),
    T_ANSWER(fenceDelta),
  ]);

  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // The enriching event fired, naming pilots among the missing ingredients.
  const enriching = events.find((e) => e.event === "enriching")?.data as { missing: string[] } | undefined;
  expect(enriching).toBeTruthy();
  expect(enriching!.missing).toContain("pilots");

  // The continuation round (3rd stream call) carries the corrective user turn
  // with the exact tool call for the dominant country/pillar.
  expect(params.length).toBe(4);
  const contMessages = params[2].messages;
  const lastTurn = contMessages[contMessages.length - 1];
  expect(lastTurn.role).toBe("user");
  expect(typeof lastTurn.content).toBe("string");
  const instruction = lastTurn.content as string;
  expect(instruction).toContain("How to improve");
  expect(instruction).toContain("recommend_action country=PRY pillar=educacion");
  expect(instruction).toContain("do not repeat it");

  // The continuation's find_pilots executed as a real tool round.
  const toolNames = events.filter((e) => e.event === "tool").map((e) => (e.data as { name: string }).name);
  expect(toolNames).toContain("find_pilots");

  // Append-only protocol: base intact, delta appended as text, exactly one
  // pilots fence — with at most the post-shaping's terminal re-sync.
  expectAppendOnlyPlusPostShape(order);
  const visible = visibleAnswer(events);
  expectBaseSurvived(visible);
  expect(visible).toContain(`"slug":"${SLUG}"`);
  expect(visible.match(/```futuros:pilots/g)?.length).toBe(1);

  const enrichment = doneEnrichment(events);
  expect(enrichment.substantive).toBe(true);
  expect(enrichment.pilots).toBe("model");
  expect(enrichment.corrected).toBe(true);
  expect(order[order.length - 1]).toBe("done");
});

// (b) Degenerate continuation (acknowledgment) → base preserved verbatim, the
//     deterministic fallback appends instead → pilots="synthesized".
test("ack-like continuation delta never clobbers the base; fallback synthesizes the pilots close", async () => {
  const { client } = capturingClient([
    T_DATA,
    T_PILOTS_TOOL("tu_2"),
    T_ANSWER(ANSWER()),
    T_ANSWER("Tienes razón, voy a corregir la respuesta."),
  ]);

  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  expect(order).toContain("enriching");
  expectAppendOnlyPlusPostShape(order);

  const visible = visibleAnswer(events);
  // The ack never reached the client (continuation text is not streamed live).
  expect(visible).not.toContain("Tienes razón");
  // Base preserved (labels aside) + synthesized slugs-only block from the
  // slugs the pilots tool ACTUALLY returned earlier in the request (top 2).
  expectBaseSurvived(visible);
  expect(visible).toContain("```futuros:pilots");
  expect(visible).toContain(`"slug":"${FP_SLUGS[0]}"`);
  expect(visible.match(/```futuros:pilots/g)?.length).toBe(1);

  const enrichment = doneEnrichment(events);
  expect(enrichment.pilots).toBe("synthesized");
  expect(enrichment.corrected).toBe(true); // the round ran, even though its delta was discarded
});

// (b2) Duplicate continuation (re-answers instead of appending) → same salvage.
test("base-duplicating continuation delta is discarded; fallback still closes with pilots", async () => {
  const { client } = capturingClient([
    T_DATA,
    T_PILOTS_TOOL("tu_2"),
    T_ANSWER(ANSWER()),
    T_ANSWER(ANSWER()), // re-states the base verbatim → duplicatesBase
  ]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));
  const visible = visibleAnswer(events);
  // The base appears exactly once, then the synthesized block.
  expect(visible.split("La tasa es 95%").length - 1).toBe(1);
  expect(visible).toContain("```futuros:pilots");
  expect(doneEnrichment(events).pilots).toBe("synthesized");
});

// (c) Correction OFF via env → no extra round, no enriching; fallback still runs.
test("CHAT_COMPLETENESS_CORRECTION=off disables the correction round but not the fallback", async () => {
  process.env.CHAT_COMPLETENESS_CORRECTION = "off";
  const { client, params } = capturingClient([T_DATA, T_PILOTS_TOOL("tu_2"), T_ANSWER(ANSWER())]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  expect(order).not.toContain("enriching");
  expect(params.length).toBe(3); // no continuation round consumed
  const visible = visibleAnswer(events);
  expectBaseSurvived(visible);
  expect(visible).toContain("```futuros:pilots");

  const enrichment = doneEnrichment(events);
  expect(enrichment.pilots).toBe("synthesized");
  expect(enrichment.corrected).toBe(false);
});

// (d) Time budget nearly exhausted → correction skipped; fallback still appends.
test("insufficient remaining budget skips the correction round; fallback still appends", async () => {
  const { client, params } = capturingClient([T_DATA, T_PILOTS_TOOL("tu_2"), T_ANSWER(ANSWER())]);
  // 5s remaining < the 30s floor the correction requires — but plenty for the
  // scripted rounds themselves, so nothing else trips the budget.
  const events = await drain(
    await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false, budgetMs: 5_000 }),
  );
  const order = events.map((e) => e.event);
  expect(order).not.toContain("enriching");
  expect(params.length).toBe(3);
  const visible = visibleAnswer(events);
  expect(visible).toContain("```futuros:pilots");
  const done = events.find((e) => e.event === "done")!.data as { truncated?: boolean };
  expect(done.truncated).toBeUndefined(); // the answer itself finished cleanly
  expect(doneEnrichment(events).pilots).toBe("synthesized");
});

// (e) Truncated answer with a dangling pilots fence → stripDanglingFence, then
//     the fallback appends a COMPLETE block; truncated stays true.
test("max_tokens mid-pilots-fence: dangling fence stripped, complete block appended, still truncated", async () => {
  const dangling = `${ANSWER()}\n\nPara mejorar:\n\`\`\`futuros:pilots\n{"pilots":[{"slug":"`;
  const { client } = capturingClient([T_DATA, T_PILOTS_TOOL("tu_2"), T_ANSWER(dangling, "max_tokens")]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // No correction round on a truncated answer (it would just re-truncate)…
  expect(order).not.toContain("enriching");

  const visible = visibleAnswer(events);
  // …the broken fence is gone, a complete synthesized block closes the answer…
  expect(visible.match(/```/g)?.length ?? 0).toBe(2); // exactly one complete fence
  expect(visible).toContain("```futuros:pilots");
  expect(visible).toContain(`"slug":"${FP_SLUGS[0]}"`);
  expect(visible.trimEnd().endsWith("```")).toBe(true);

  // …and the truncation flag survives on done.
  const done = events.find((e) => e.event === "done")!.data as { truncated?: boolean };
  expect(done.truncated).toBe(true);
  expect(doneEnrichment(events).pilots).toBe("synthesized");
});

// (e2) max_tokens can also sever the stream mid `[[cite:…]]` token (seen live,
//      2026-07-30: EN Brazil-health probe ended "…spending [[cite:who-catastr").
//      The fragment and the now-uncited sentence stub it started are trimmed
//      back to the last terminator before the fallback appends its block.
test("max_tokens mid-cite-token: dangling [[cite: fragment trimmed to sentence boundary", async () => {
  const cut = `${ANSWER()} Otra frase con dato al corte 11.8% [[cite:who-catastr`;
  const { client } = capturingClient([T_DATA, T_PILOTS_TOOL("tu_2"), T_ANSWER(cut, "max_tokens")]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));

  const visible = visibleAnswer(events);
  expect(visible).not.toContain("[[cite:who-catastr");
  expect(visible).not.toContain("Otra frase con dato al corte"); // stub lost its citation → trimmed
  expect(visible).toContain("La tasa es 95%");                   // the intact prose survives
  expect(visible).toContain("```futuros:pilots");                // fallback still closes
  const done = events.find((e) => e.event === "done")!.data as { truncated?: boolean };
  expect(done.truncated).toBe(true);
});

// (f) Grounding + completeness both needed → grounding first, one of each, bounded.
test("grounding correction fires before completeness; each at most once; rounds bounded", async () => {
  const bad = `Dato 95% [[cite:${ID1}]]. Otro 80% [[cite:invented-abc]].`;
  const fenceDelta = `Cierre:\n\`\`\`futuros:pilots\n{"pilots":[{"slug":"${SLUG}"}]}\n\`\`\``;
  const { client, params } = capturingClient([
    T_DATA,
    T_ANSWER(bad), // → grounding correction (revising)
    T_ANSWER(ANSWER()), // grounded revision (improved) → completeness fires next
    T_PILOTS_TOOL("tu_2"),
    T_ANSWER(fenceDelta),
  ]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // One grounding revision, one enrichment — in that order.
  expect(order.filter((e) => e === "revising").length).toBe(1);
  expect(order.filter((e) => e === "enriching").length).toBe(1);
  expect(order.indexOf("revising")).toBeLessThan(order.indexOf("enriching"));
  // Bounded: exactly the 5 scripted rounds, no runaway.
  expect(params.length).toBe(5);

  // Final answer: the grounded revision + the pilots close; the invented id is gone.
  const visible = visibleAnswer(events);
  expect(visible).not.toContain("invented-abc");
  expectBaseSurvived(visible);
  expect(visible).toContain(`"slug":"${SLUG}"`);

  const verify = events.find((e) => e.event === "verify")?.data as { unverified_ids: string[] } | undefined;
  expect(verify?.unverified_ids ?? []).toHaveLength(0);

  const enrichment = doneEnrichment(events);
  expect(enrichment.pilots).toBe("model");
  expect(enrichment.corrected).toBe(true);
  expect(order[order.length - 1]).toBe("done");
});

// (g) Definitional / no-core-tool answer → nothing fires at all.
test("non-substantive answer: no enrichment round, no fallback, substantive=false", async () => {
  const req = parseChatRequest({ messages: [{ role: "user", content: "¿Qué es Futuros?" }], lang: "es" });
  const { client, params } = capturingClient([T_ANSWER("Soy el asistente de datos de Futuros.")]);
  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  expect(order).not.toContain("enriching");
  expect(params.length).toBe(1);
  const visible = visibleAnswer(events);
  expect(visible).toBe("Soy el asistente de datos de Futuros.");
  expect(visible).not.toContain("futuros:pilots");

  const enrichment = doneEnrichment(events);
  expect(enrichment.substantive).toBe(false);
  expect(enrichment.pilots).toBe("n/a");
  expect(enrichment.corrected).toBe(false);
});

// (h) Continuation delta citing an id no tool returned → that id is stripped.
test("unreturned [[cite:id]] in the continuation delta is stripped before appending", async () => {
  const delta =
    `Regulación relevante existe [[cite:not-returned-99]]. La inversión llega a 3,2% [[cite:${ID1}]].\n` +
    `\`\`\`futuros:pilots\n{"pilots":[{"slug":"${SLUG}"}]}\n\`\`\``;
  const { client } = capturingClient([T_DATA, T_ANSWER(ANSWER()), T_PILOTS_TOOL("tu_2"), T_ANSWER(delta)]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));

  const visible = visibleAnswer(events);
  // The un-returned id is gone; the returned one and the prose survive.
  expect(visible).not.toContain("not-returned-99");
  expect(visible).toContain("Regulación relevante existe");
  expect(visible).toContain(`[[cite:${ID1}]]`);
  expect(visible).toContain(`"slug":"${SLUG}"`);

  // The grounding badge is clean — the stripped id never shipped.
  const verify = events.find((e) => e.event === "verify")?.data as { unverified_ids: string[] } | undefined;
  expect(verify?.unverified_ids ?? []).toHaveLength(0);
  expect(doneEnrichment(events).pilots).toBe("model");
});

// (i) An upstream failure DURING the continuation must not cost the user the
//     answer: the base is restored and the request finalizes normally.
//     `corrected` stays TRUE — the pinned semantic is "the correction round
//     RAN", not "the correction produced text" (test (b) pins the same value
//     for a discarded ack delta).
test("continuation round throws → base answer survives, normal done, no error event", async () => {
  const { client } = throwingClient(
    [T_DATA, T_PILOTS_TOOL("tu_2"), T_ANSWER(ANSWER())],
    3, // the enrichment continuation
    new Error("upstream exploded mid-continuation"),
  );
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // The continuation was attempted…
  expect(order).toContain("enriching");
  // …and its failure produced no error event and no wiped draft.
  expect(order).not.toContain("error");
  expectAppendOnlyPlusPostShape(order);
  expect(order[order.length - 1]).toBe("done");

  const visible = visibleAnswer(events);
  expectBaseSurvived(visible);
  // The deterministic fallback still closes the answer.
  expect(visible).toContain("```futuros:pilots");
  expect(visible).toContain(`"slug":"${FP_SLUGS[0]}"`);

  const enrichment = doneEnrichment(events);
  expect(enrichment.substantive).toBe(true);
  expect(enrichment.pilots).toBe("synthesized");
  expect(enrichment.corrected).toBe(true);
});

// (i3) …and when another provider IS configured, the continuation fails over
//      instead: its text never streamed, so retrying cannot duplicate anything
//      on screen (the `!roundText || enriching` gate).
test("upstream death mid-continuation fails over to the next provider", async () => {
  const delta = `Cierre:\n\`\`\`futuros:pilots\n{"pilots":[{"slug":"${SLUG}"}]}\n\`\`\``;
  const primary = capturingClient([
    T_DATA,
    T_PILOTS_TOOL("tu_2"),
    T_ANSWER(ANSWER()),
    // Streams (suppressed) continuation text, then the upstream dies.
    { text: ["Añadiendo la regulación…"], message: {}, failAfterText: new Anthropic.APIError(500, { type: "error" }, "overloaded", undefined) },
  ]);
  const fallback = capturingClient([T_ANSWER(delta)]);
  const providers = [
    fakeProvider("openrouter", "anthropic/claude-sonnet-4.6", primary.client),
    fakeProvider("anthropic", "claude-sonnet-4-6", fallback.client),
  ];

  const events = await drain(await runChat(REQ(), { data, apiKey: "test", providers, followups: false }));
  const order = events.map((e) => e.event);

  expect(order).toContain("enriching");
  expect(order).not.toContain("error");
  expectAppendOnlyPlusPostShape(order);
  expect(order[order.length - 1]).toBe("done");
  // Both providers badged; the fallback ran exactly the continuation round.
  expect(events.filter((e) => e.event === "provider").map((e) => (e.data as { id: string }).id)).toEqual([
    "openrouter",
    "anthropic",
  ]);
  expect(fallback.params.length).toBe(1);

  const visible = visibleAnswer(events);
  expectBaseSurvived(visible);
  // The primary's dead partial never reached the client; the fallback's delta did.
  expect(visible).not.toContain("Añadiendo la regulación");
  expect(visible).toContain(`"slug":"${SLUG}"`);
  expect(doneEnrichment(events).pilots).toBe("model");
});

// (i2) A tool call that ERRORED is not provenance: it must never grade its
//      ingredient "n/a" ("the corpus has nothing"), because nothing was learned.
test("errored regulation call grades missing (retried), never n/a", async () => {
  const T_BAD_REG: Turn = {
    text: [],
    message: {
      stop_reason: "tool_use",
      content: [
        {
          type: "tool_use",
          id: "tu_r",
          // No such pillar cell → the generic accessor returns an is_error result.
          name: "get_dataset",
          input: { dataset_id: "regulation", parameter: "no-such-pillar", country: "PRY" },
        },
      ],
    },
  };
  process.env.CHAT_COMPLETENESS_CORRECTION = "off"; // grade only, no continuation
  const { client } = capturingClient([T_DATA, T_BAD_REG, T_PILOTS_TOOL("tu_2"), T_ANSWER(ANSWER())]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));

  const enrichment = doneEnrichment(events);
  expect(enrichment.substantive).toBe(true);
  expect(enrichment.regulation).toBe("missing");
  // The failed call's inputs are not votes either — the dominant pillar is
  // still the one the real retrieval used.
  expect(enrichment.pilots).toBe("synthesized");
});

// (j) A fence naming ONLY invented slugs renders as nothing client-side
//     (ChatPilots drops unknown slugs and returns null), so it must NOT block
//     the fallback — otherwise a substantive answer ships with no working close.
test("invented-slug fence does not block the pilots fallback", async () => {
  process.env.CHAT_COMPLETENESS_CORRECTION = "off"; // isolate the fallback
  const withInvented = `${ANSWER()}\n\n\`\`\`futuros:pilots\n{"pilots":[{"slug":"no-such-pilot-xyz"}]}\n\`\`\``;
  const { client } = capturingClient([T_DATA, T_PILOTS_TOOL("tu_2"), T_ANSWER(withInvented)]);
  const events = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => client, followups: false }));

  const visible = visibleAnswer(events);
  // Two physical fences: the invented one (renders nothing) + a working one.
  expect(visible.match(/```futuros:pilots/g)?.length).toBe(2);
  expect(visible).toContain(`"slug":"${FP_SLUGS[0]}"`);
  expect(doneEnrichment(events).pilots).toBe("synthesized");
});

// (k) The 2026-07 production repro: "¿Quién lidera la región en cómputo e IA?"
//     answered ONLY from the frontier dataset via get_dataset. The F5 core-set
//     overshoot graded it substantive:false → no pilots close, no enforcement.
//     get_dataset over a DATA_CORE dataset now counts as a core retrieval, the
//     pillar comes from DATASET_PILLAR (the input names no pillar), and the
//     server-side pilots fallback closes the answer. Correction OFF isolates
//     grading + fallback from the model-driven correction round.
test("dataset-driven answer (frontier stack) is substantive and gets the pilots close", async () => {
  process.env.CHAT_COMPLETENESS_CORRECTION = "off";
  const T_FRONTIER: Turn = {
    text: [],
    message: {
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id: "tu_f", name: "get_dataset", input: { dataset_id: "frontier-country", country: "PRY" } }],
    },
  };
  const answer = `Paraguay opera 0,5 PFLOPS [[cite:${FR1}]] con 100% de energía renovable [[cite:${FR2}]].`;
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Quién lidera la región en cómputo e IA?" }],
    lang: "es",
  });
  const { client } = capturingClient([T_FRONTIER, T_ANSWER(answer)]);
  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));

  const enrichment = doneEnrichment(events);
  expect(enrichment.substantive).toBe(true); // was false in the live repro
  expect(enrichment.pilots).toBe("synthesized"); // was "n/a" in the live repro
  expect(enrichment.regulation).toBe("missing"); // observable for the correction round

  const visible = visibleAnswer(events);
  // Label-tolerant: the first-use assist may pair (source, year) with the ids.
  expect(visible.startsWith("Paraguay opera 0,5 PFLOPS")).toBe(true);
  expect(visible).toContain(`[[cite:${FR1}]]`);
  expect(visible).toContain(`[[cite:${FR2}]]`);
  expect(visible).toContain("```futuros:pilots");
  // The grounding badge stays clean — both cited ids came from the dataset.
  const verify = events.find((e) => e.event === "verify")?.data as { unverified_ids: string[] } | undefined;
  expect(verify?.unverified_ids ?? []).toHaveLength(0);
});

// Env-flag convention: "0" also disables; any other value (or unset) enables.
test("CHAT_COMPLETENESS_CORRECTION=0 disables; arbitrary values keep it enabled", async () => {
  process.env.CHAT_COMPLETENESS_CORRECTION = "0";
  const off = capturingClient([T_DATA, T_PILOTS_TOOL("tu_2"), T_ANSWER(ANSWER())]);
  const offEvents = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => off.client, followups: false }));
  expect(offEvents.map((e) => e.event)).not.toContain("enriching");

  // …as do "false" and "no", in any casing (README documents all four).
  for (const v of ["false", "NO", " Off "]) {
    process.env.CHAT_COMPLETENESS_CORRECTION = v;
    const c = capturingClient([T_DATA, T_PILOTS_TOOL("tu_2"), T_ANSWER(ANSWER())]);
    const ev = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => c.client, followups: false }));
    expect(ev.map((e) => e.event)).not.toContain("enriching");
  }

  process.env.CHAT_COMPLETENESS_CORRECTION = "on";
  const on = capturingClient([
    T_DATA,
    T_ANSWER(ANSWER()),
    T_PILOTS_TOOL("tu_2"),
    T_ANSWER(`\`\`\`futuros:pilots\n{"pilots":[{"slug":"${SLUG}"}]}\n\`\`\``),
  ]);
  const onEvents = await drain(await runChat(REQ(), { data, apiKey: "test", createClient: () => on.client, followups: false }));
  expect(onEvents.map((e) => e.event)).toContain("enriching");
});
