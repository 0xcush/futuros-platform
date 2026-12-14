import { expect, test } from "bun:test";
import type Anthropic from "@anthropic-ai/sdk";
import { FsDataSource } from "../../server/chat/data-fs.js";
import type { ChatClientLike } from "../../server/chat/handler.js";
import { drawSweep, formatP65, generateSweep, ingestBoxSweep, scoreSweep, selectTemplate, sweepPlan } from "./robustness-sweep.js";
import { renderQuestion } from "./questions/render-p2.js";
import type { AnchorItem, JobTask, QuestionSet } from "./types.js";

function anchor(id: string, dimension: "D1" | "D2"): AnchorItem {
  return { id, dimension, source: "x", lang: "es", question: "q", choices: ["a", "b"], answer: 0 };
}
function task(id: string, dimension: "D3" | "D4" | "D6"): JobTask {
  return {
    id,
    dimension,
    audience: "regulator",
    lang: "es",
    question: "q",
    category: "x",
    homeTurfSlice: false,
    expectedValues: [],
    mustMention: [],
    expectAbstention: false,
    rubric: [],
  };
}

test("sweep draw is 10 anchors + 20 job-tasks and the plan is 360 generations", () => {
  const set: QuestionSet = {
    version: "t",
    seed: 20260823,
    anchors: [
      ...Array.from({ length: 6 }, (_, i) => anchor(`d1-${i}`, "D1")),
      ...Array.from({ length: 6 }, (_, i) => anchor(`d2-${i}`, "D2")),
    ],
    jobTasks: [
      ...Array.from({ length: 12 }, (_, i) => task(`d3-${i}`, "D3")),
      ...Array.from({ length: 6 }, (_, i) => task(`d4-${i}`, "D4")),
      ...Array.from({ length: 6 }, (_, i) => task(`d6-${i}`, "D6")),
    ],
  };
  const draw = drawSweep(set);
  expect(draw.anchors).toHaveLength(10);
  expect(draw.jobTasks).toHaveLength(20);
  expect(sweepPlan(draw).generations).toBe(360);
});

function fakeMessage(partial: Record<string, unknown>): Anthropic.Message {
  return {
    id: "msg_x",
    type: "message",
    role: "assistant",
    model: "fake",
    content: [],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 4, output_tokens: 2, cache_read_input_tokens: 0 },
    ...partial,
  } as never;
}

function directClient(text: string): ChatClientLike {
  return {
    messages: {
      stream() {
        return {
          on(_event: "text", cb: (d: string) => void) {
            cb(text);
            return this;
          },
          async finalMessage() {
            return fakeMessage({ content: [{ type: "text", text }] });
          },
        };
      },
    },
  };
}

test("generateSweep runs A/B and records C/D as needs-box", async () => {
  const item = task("d3-0", "D3");
  const rows = await generateSweep({
    items: [item],
    templates: ["T1"],
    arms: ["A", "C"],
    apiKey: "test",
    data: new FsDataSource(`${import.meta.dir}/../../public/data`),
    createClient: () => directClient("ok"),
  });
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ id: "d3-0", template: "T1", arm: "A", status: "generated", text: "ok" });
  expect(rows[1]).toMatchObject({ id: "d3-0", template: "T1", arm: "C", status: "needs-box" });
  expect(renderQuestion(item, { template: "T1", framing: "matched" })).toContain("q");
});

test("scoreSweep and selectTemplate follow §P.6.4", () => {
  const mcq: AnchorItem = {
    id: "a1",
    dimension: "D1",
    source: "x",
    lang: "es",
    question: "q",
    choices: ["no", "sí"],
    answer: 1,
  };
  const rows = [
    { id: "a1", template: "T1" as const, arm: "A" as const, status: "generated" as const, text: "B" },
    { id: "a1", template: "T2" as const, arm: "A" as const, status: "generated" as const, text: "A" },
    { id: "a1", template: "T3" as const, arm: "A" as const, status: "generated" as const, text: "B" },
  ];
  const scored = scoreSweep(rows, [mcq]);
  expect(scored.A.T1.mcq.accuracy).toBe(1);
  expect(scored.A.T2.mcq.accuracy).toBe(0);
  expect(selectTemplate({ T1: scored.A.T1.mcq, T2: scored.A.T2.mcq, T3: scored.A.T3.mcq })).toBe("T1");
  const table = formatP65(scored);
  expect(table).toContain("Arm A");
  expect(table).toContain("100%");
});

test("ingestBoxSweep replaces C/D placeholders for one template", () => {
  const existing = [
    { id: "q", template: "T1" as const, arm: "C" as const, status: "needs-box" as const },
    { id: "q", template: "T1" as const, arm: "A" as const, status: "generated" as const, text: "ok" },
  ];
  const next = ingestBoxSweep(existing, [{ id: "q", arm: "C", text: "letter B" }], "T1");
  expect(next.find((r) => r.arm === "A")?.text).toBe("ok");
  expect(next.find((r) => r.arm === "C")).toMatchObject({ status: "generated", text: "letter B" });
});
