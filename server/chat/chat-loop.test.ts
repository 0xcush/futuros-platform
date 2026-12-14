// Agent-loop logic test with a scripted fake model — no network, no API key.
// Verifies the parts typecheck can't: tool rounds drive correctly, citations
// flush BEFORE the answer text, the loop terminates on end_turn, and the SSE
// wire format is well-formed. Run with `bun test`.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { parseChatRequest, runChat, type ChatClientLike } from "./handler.js";
import { executeTool } from "./tools.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);

test("get_parameter_data injects a data_health freshness stamp", async () => {
  const health = await data.readJson<{ cells: Record<string, { freshness: string }> }>("data-health.json");
  const firstKey = Object.keys(health!.cells)[0]; // e.g. "educacion__CRI"
  const [slug, iso] = firstKey.split("__");
  const outcome = await executeTool("get_parameter_data", { parameter: slug, country: iso }, data, "es");
  const r = outcome.result as { data_health?: { freshness: string; vintage_age_years: number } };
  expect(r.data_health).toBeTruthy();
  expect(["fresh", "aging", "stale"]).toContain(r.data_health!.freshness);
  expect(typeof r.data_health!.vintage_age_years).toBe("number");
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

/** Build a fake client that replays a scripted list of (textChunks, message)
 *  turns, one per loop round. */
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

/** Reconstruct the text the user ends up seeing, replaying the client's exact
 *  destructive semantics: `text` appends, `reset_text`/`revising` wipe the draft. */
function visibleAnswer(events: Array<{ event: string; data: unknown }>): string {
  let content = "";
  for (const e of events) {
    if (e.event === "text") content += (e.data as { d: string }).d;
    else if (e.event === "reset_text" || e.event === "revising") content = "";
  }
  return content;
}

test("tool round → citations flushed before answer text → done", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });

  const client = scriptedClient([
    // Round 1: model calls a tool (real executor runs against real corpus).
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } },
        ],
      },
    },
    // Round 2: model answers with a cited figure.
    {
      text: ["La tasa ", "es 95% ", "[[cite:wb-se-prm-cmpt-zs-pry-2024]]."],
      message: { stop_reason: "end_turn", content: [{ type: "text", text: "La tasa es 95% [[cite:wb-se-prm-cmpt-zs-pry-2024]]." }] },
    },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // A tool call was reported.
  expect(order).toContain("tool");
  const toolEv = events.find((e) => e.event === "tool")!.data as { name: string };
  expect(toolEv.name).toBe("get_parameter_data");

  // Citations must arrive (real executor resolved them from the corpus)…
  const citeIdx = order.indexOf("citations");
  const firstTextIdx = order.indexOf("text");
  expect(citeIdx).toBeGreaterThanOrEqual(0);
  // …and BEFORE the first answer-text delta, so chips resolve as it renders.
  expect(citeIdx).toBeLessThan(firstTextIdx);

  // The cited figure's id is among the flushed citations.
  const cites = events.filter((e) => e.event === "citations").flatMap((e) => (e.data as { items: { id: string }[] }).items.map((c) => c.id));
  expect(cites).toContain("wb-se-prm-cmpt-zs-pry-2024");

  // Stream terminates with a done event carrying usage.
  expect(order[order.length - 1]).toBe("done");
  const done = events[events.length - 1].data as { usage: { output_tokens: number } };
  expect(done.usage.output_tokens).toBeGreaterThan(0);
});

test("onTool hook fires with the exact result + citations the model sees", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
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
    { text: ["ok [[cite:x]]."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "ok [[cite:x]]." }] } },
  ]);

  const seen: Array<{ name: string; hasResult: boolean; cites: number }> = [];
  await drain(
    await runChat(req, {
      data,
      apiKey: "test",
      createClient: () => client,
      followups: false,
      onTool: ({ name, result, citations }) => {
        seen.push({ name, hasResult: result != null, cites: citations.length });
      },
    }),
  );

  // The eval-only observer fired once, with the real executor's result + cites.
  expect(seen.length).toBe(1);
  expect(seen[0].name).toBe("get_parameter_data");
  expect(seen[0].hasResult).toBe(true);
  expect(seen[0].cites).toBeGreaterThan(0);
});

test("verify event partitions cited ids into traceable vs unverified", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
  // Round 1 fetches real data (flushing a real citation id); round 2 answers with
  // ONE real cited id + ONE invented id the tool never returned — but ends in
  // `max_tokens`, which SKIPS the grounding correction (a truncated draft's
  // ungrounded ids are a cutoff artifact), so the raw partition reaches the badge.
  const real = "wb-se-prm-cmpt-zs-pry-2024";
  const answer = `La tasa es 95% [[cite:${real}]]. Otro dato 80% [[cite:invented-xyz]].`;
  const client = scriptedClient([
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }],
      },
    },
    { text: [answer], message: { stop_reason: "max_tokens", content: [{ type: "text", text: answer }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  // Truncated draft → no correction attempt fired.
  expect(events.filter((e) => e.event === "revising")).toHaveLength(0);
  const verify = events.find((e) => e.event === "verify")?.data as
    | { claims: number; traceable: number; sources: number; unverified_ids: string[] }
    | undefined;

  expect(verify).toBeTruthy();
  expect(verify!.claims).toBe(2);
  expect(verify!.traceable).toBe(1); // only the real-id claim
  expect(verify!.unverified_ids).toContain("invented-xyz");
  expect(verify!.sources).toBe(1);
  // The cutoff is flagged on `done` so the client never badges it complete.
  const done = events[events.length - 1];
  expect(done.event).toBe("done");
  expect((done.data as { truncated?: boolean }).truncated).toBe(true);
});

test("hallucinated citation → one self-correction → clean final answer", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
  const real = "wb-se-prm-cmpt-zs-pry-2024";
  // Round 1: fetch real data. Round 2: answer with one real id + one invented id
  // (triggers correction). Round 3: the model's revised answer drops the bad id.
  const bad = `La tasa es 95% [[cite:${real}]]. Otro dato 80% [[cite:invented-zzz]].`;
  const fixed = `La tasa es 95% [[cite:${real}]].`;
  const client = scriptedClient([
    {
      text: [],
      message: {
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }],
      },
    },
    { text: [bad], message: { stop_reason: "end_turn", content: [{ type: "text", text: bad }] } },
    { text: [fixed], message: { stop_reason: "end_turn", content: [{ type: "text", text: fixed }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // The loop emitted a `revising` event naming the ungrounded id.
  const rev = events.find((e) => e.event === "revising")?.data as { unverified_ids: string[] } | undefined;
  expect(rev).toBeTruthy();
  expect(rev!.unverified_ids).toContain("invented-zzz");
  // revising arrives before the final verify badge (which reflects the fix).
  expect(order.indexOf("revising")).toBeLessThan(order.lastIndexOf("verify"));

  // The final grounding badge is clean — no unverified ids remain.
  const verify = events.find((e) => e.event === "verify")?.data as { unverified_ids: string[]; claims: number } | undefined;
  expect(verify).toBeTruthy();
  expect(verify!.unverified_ids).toHaveLength(0);
  expect(order[order.length - 1]).toBe("done");
});

test("bare uncited figures stream straight to done — the sufficiency wipe-gate is removed", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "resumen económico de Paraguay" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
  // Round 2 states several figures with NO citation. The removed evidence-
  // sufficiency gate used to fire a destructive `revising` wipe here (the dominant
  // reset trigger). Now the answer is accepted as-is; the thin sourcing is surfaced
  // passively on the `verify` badge (uncited_figures), never by wiping the answer.
  // The repeated 5,2% pins the dedupe: identical figure strings within one claim
  // unit (this single sentence) count once → 2 distinct uncited figures, not 3.
  const bare = "El PIB creció 5,2%, la meta era 5,2% y la inflación fue 3,1%.";
  const client = scriptedClient([
    { text: [], message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }] } },
    { text: [bare], message: { stop_reason: "end_turn", content: [{ type: "text", text: bare }] } },
  ]);
  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  // No revising wipe — the answer is delivered once and stays.
  expect(events.filter((e) => e.event === "revising")).toHaveLength(0);
  expect(events.filter((e) => e.event === "reset_text")).toHaveLength(0);
  expect(events[events.length - 1].event).toBe("done");
  // The uncited figures are reported honestly on the passive verify badge instead:
  // exactly the DISTINCT figures of the claim unit (5,2% deduped, 3,1%).
  const verify = events.find((e) => e.event === "verify")?.data as { uncited_figures: number } | undefined;
  expect(verify).toBeTruthy();
  expect(verify!.uncited_figures).toBe(2);
});

test("interstitial narration before a tool call is discarded, not concatenated into the answer", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿Cómo está Paraguay en educación?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
  const real = "wb-se-prm-cmpt-zs-pry-2024";
  const preamble = "You're right. Let me re-examine the tool results and fetch detail records before quoting any number.";
  const finalAnswer = `La tasa es 95% [[cite:${real}]].`;
  // Round 1: fetch data. Round 2: the model NARRATES, then calls another tool
  // (stop_reason=tool_use) — this text must not survive. Round 3: the real answer.
  const client = scriptedClient([
    { text: [], message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }] } },
    { text: [preamble], message: { stop_reason: "tool_use", content: [{ type: "text", text: preamble }, { type: "tool_use", id: "tu_2", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }] } },
    { text: [finalAnswer], message: { stop_reason: "end_turn", content: [{ type: "text", text: finalAnswer }] } },
  ]);

  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);

  // Tool-round narration is buffered server-side and never hits the wire; when it
  // does leak in tests, reset_text clears it before the real answer streams.
  expect(order).toContain("reset_text");
  const preambleDeltaIdx = events.findIndex((e) => e.event === "text" && (e.data as { d: string }).d.includes("re-examine"));
  expect(preambleDeltaIdx).toBe(-1);

  // The verify badge reflects ONLY the final answer's single real claim — the
  // preamble carried no citations and was not counted as answer text.
  const verify = events.find((e) => e.event === "verify")?.data as { claims: number; unverified_ids: string[] } | undefined;
  expect(verify).toBeTruthy();
  expect(verify!.claims).toBe(1);
  expect(verify!.unverified_ids).toHaveLength(0);
  expect(order[order.length - 1]).toBe("done");
});

test("a stubborn bad citation is corrected at most once, then salvaged (no endless loop)", async () => {
  const req = parseChatRequest({ messages: [{ role: "user", content: "educación PRY" }], lang: "es", context: { country: "PRY", parameter: "educacion" } });
  // The model keeps citing a bad id even after correction. The loop must correct
  // AT MOST once (never spin forever); then, since the revision's grounding is NOT
  // improved vs the prior draft, the salvage restores that draft with the invalid
  // [[cite:...]] replaced by the visible `[?]` marker — so we never ship the
  // hallucinated id NOR a blank.
  const stubborn = "Dato [[cite:still-invented]].";
  const client = scriptedClient([
    { text: [], message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }] } },
    { text: [stubborn], message: { stop_reason: "end_turn", content: [{ type: "text", text: stubborn }] } },
    { text: [stubborn], message: { stop_reason: "end_turn", content: [{ type: "text", text: stubborn }] } },
    { text: [stubborn], message: { stop_reason: "end_turn", content: [{ type: "text", text: stubborn }] } },
  ]);
  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  // Exactly one revision attempt.
  expect(events.filter((e) => e.event === "revising").length).toBe(1);
  expect(events[events.length - 1].event).toBe("done");
  // The salvage restored the prior draft with the bad id marked — never blank,
  // never shipping the unresolved id.
  const visible = visibleAnswer(events);
  expect(visible).toBe("Dato [?].");
  expect(visible).not.toContain("still-invented");
});

test("tool event carries a 'found' result summary for the trace", async () => {
  const req = parseChatRequest({
    messages: [{ role: "user", content: "¿educación en Paraguay?" }],
    lang: "es",
    context: { country: "PRY", parameter: "educacion" },
  });
  const client = scriptedClient([
    { text: [], message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_1", name: "get_parameter_data", input: { parameter: "educacion", country: "PRY" } }] } },
    { text: ["ok."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "ok." }] } },
  ]);
  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const tool = events.find((e) => e.event === "tool")?.data as { name: string; found?: string } | undefined;
  expect(tool?.name).toBe("get_parameter_data");
  expect(tool?.found).toMatch(/indicadores/);
});

test("no-tool answer streams straight to done", async () => {
  const req = parseChatRequest({ messages: [{ role: "user", content: "¿Qué es Futuros?" }], lang: "es" });
  const client = scriptedClient([
    { text: ["Soy ", "el asistente."], message: { stop_reason: "end_turn", content: [{ type: "text", text: "Soy el asistente." }] } },
  ]);
  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  const order = events.map((e) => e.event);
  expect(order).not.toContain("tool");
  expect(order.filter((e) => e === "text").length).toBeGreaterThan(0);
  expect(order[order.length - 1]).toBe("done");
});

test("refusal stop_reason → declined error event, no crash", async () => {
  const req = parseChatRequest({ messages: [{ role: "user", content: "..." }], lang: "es" });
  const client = scriptedClient([{ text: [], message: { stop_reason: "refusal", content: [] } }]);
  const events = await drain(await runChat(req, { data, apiKey: "test", createClient: () => client, followups: false }));
  // A model content-refusal is its own class — code "declined", not "upstream" (a
  // retry can't help, so the client shows a refusal, not a pointless "reintentar").
  const err = events.find((e) => e.event === "error")?.data as { code: string } | undefined;
  expect(err?.code).toBe("declined");
  expect(events[events.length - 1].event).toBe("done");
});

test("parseChatRequest clamps and rejects malformed input", () => {
  expect(() => parseChatRequest({ messages: [] })).toThrow();
  expect(() => parseChatRequest({ messages: [{ role: "assistant", content: "hi" }] })).toThrow();
  const ok = parseChatRequest({ messages: [{ role: "user", content: "hi" }], lang: "xx", context: { country: "pry" } });
  expect(ok.lang).toBe("es"); // unknown lang → default
  expect(ok.context?.country).toBe("PRY"); // normalized
  // The thorough answer is the DEFAULT first-shot tier.
  expect(ok.mode).toBe("full");
  expect(parseChatRequest({ messages: [{ role: "user", content: "hi" }], mode: "briefing" }).mode).toBe("briefing");
  expect(parseChatRequest({ messages: [{ role: "user", content: "hi" }], mode: "full" }).mode).toBe("full");
  expect(parseChatRequest({ messages: [{ role: "user", content: "hi" }], mode: "brief" }).mode).toBe("brief");
  // "expand" remains an alias of the thorough tier…
  expect(parseChatRequest({ messages: [{ role: "user", content: "hi" }], mode: "expand" }).mode).toBe("full");
  // …and the retired "normal" spelling (plus anything unrecognized) lands on
  // full, so a client from either side of this change stays on the thorough path.
  expect(parseChatRequest({ messages: [{ role: "user", content: "hi" }], mode: "normal" }).mode).toBe("full");
  expect(parseChatRequest({ messages: [{ role: "user", content: "hi" }], mode: "bogus" }).mode).toBe("full");
  expect(ok.corpusOnly).toBe(false); // default
  expect(parseChatRequest({ messages: [{ role: "user", content: "hi" }], corpusOnly: true }).corpusOnly).toBe(true);
  expect(parseChatRequest({ messages: [{ role: "user", content: "hi" }], model: "moonshotai/kimi-k3" }).model).toBe(
    "moonshotai/kimi-k3",
  );
  expect(parseChatRequest({ messages: [{ role: "user", content: "hi" }], model: "not-a-model" }).model).toBeUndefined();
  expect(parseChatRequest({ messages: [{ role: "user", content: "hi" }] }).model).toBeUndefined();
});

test("corpusOnly withholds the external web tools", async () => {
  const capture = () => {
    const out = { names: [] as string[], client: null as unknown as ChatClientLike };
    out.client = {
      messages: {
        stream(params) {
          out.names = ((params.tools ?? []) as Array<{ name: string }>).map((t) => t.name);
          return {
            on() { return this; },
            async finalMessage() { return fakeMessage({ stop_reason: "end_turn", content: [{ type: "text", text: "ok." }] }); },
          };
        },
      },
    };
    return out;
  };

  const scoped = capture();
  await drain(await runChat(parseChatRequest({ messages: [{ role: "user", content: "hi" }], corpusOnly: true }), { data, apiKey: "test", createClient: () => scoped.client, followups: false }));
  expect(scoped.names).not.toContain("web_search");
  expect(scoped.names).not.toContain("fetch_url");
  expect(scoped.names.length).toBeGreaterThan(0); // corpus tools still offered

  const dflt = capture();
  await drain(await runChat(parseChatRequest({ messages: [{ role: "user", content: "hi" }] }), { data, apiKey: "test", createClient: () => dflt.client, followups: false }));
  expect(dflt.names).toContain("web_search"); // available by default
});

test("each mode appends its own depth block to the same cached prefix", async () => {
  const { buildSystemPrompt } = await import("./prompt.js");
  const dflt = await buildSystemPrompt(data); // default = full
  const brief = await buildSystemPrompt(data, { mode: "brief" });
  const full = await buildSystemPrompt(data, { mode: "full" });
  const briefing = await buildSystemPrompt(data, { mode: "briefing" });

  expect(dflt).toBe(full);
  expect(dflt).toContain("thorough answer (DEFAULT)");
  expect(dflt).toContain("There is no expand step");
  expect(dflt).not.toContain("Deep Briefing mode");
  expect(dflt).not.toContain("the user pressed Expand");

  expect(brief).toContain("policy brief (explicit short tier)");
  expect(brief).not.toContain("the user pressed Expand");
  expect(brief).not.toContain("Deep Briefing mode");

  expect(full).toContain("thorough answer (DEFAULT)");
  expect(full).not.toContain("Deep Briefing mode");

  expect(briefing).toContain("Deep Briefing mode");
  expect(briefing.length).toBeGreaterThan(brief.length);

  // One shared cache prefix: the modes differ only in the appended suffix.
  const prefixOf = (s: string) => s.split("## Answer depth")[0].split("## Deep Briefing mode")[0];
  expect(prefixOf(full)).toBe(prefixOf(brief));
  expect(prefixOf(briefing)).toBe(prefixOf(brief));
});

test("follow-ups fire even on a truncated (max_tokens) answer", async () => {
  // The `!truncated` gate was removed: a cut-off answer still gets somewhere to go
  // next. The makeFollowups seam lets us observe the event without a network call.
  const req = parseChatRequest({ messages: [{ role: "user", content: "Compará salud en el Caribe" }], lang: "es" });
  const client = scriptedClient([
    {
      text: ["Cuba lidera el Caribe en salud [[cite:wb-le-cub-2024]]. "],
      message: { stop_reason: "max_tokens", content: [{ type: "text", text: "Cuba lidera el Caribe en salud [[cite:wb-le-cub-2024]]. " }] },
    },
  ]);
  const events = await drain(
    await runChat(req, {
      data,
      apiKey: "test",
      createClient: () => client,
      makeFollowups: async () => ["¿Y la tendencia desde 2015?", "¿Comparar con Sudamérica?", "¿Qué piloto lo mueve?"],
    }),
  );
  // The answer is flagged truncated…
  const done = events.find((e) => e.event === "done")!.data as { truncated?: boolean };
  expect(done.truncated).toBe(true);
  // …and follow-ups STILL stream (this is the fix).
  const fu = events.find((e) => e.event === "followups")?.data as { items: string[] } | undefined;
  expect(fu?.items.length).toBe(3);
});

