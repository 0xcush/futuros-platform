// Persistence wiring for the chat loop. Part 1: the request contract.
// Scripted fakes, no network.
import { expect, test } from "bun:test";
import { parseChatRequest, runChat, type ChatClientLike } from "./handler.js";

test("parseChatRequest keeps a well-formed conversationId and drops a malformed one", () => {
  const ok = parseChatRequest({ messages: [{ role: "user", content: "hola" }], conversationId: "conv_0000000a1b2c3d" });
  expect(ok.conversationId).toBe("conv_0000000a1b2c3d");
  const uuid = parseChatRequest({ messages: [{ role: "user", content: "hola" }], conversationId: "4d8b1f2e-3c3a-4f1e-9b7a-1c2d3e4f5a6b" });
  expect(uuid.conversationId).toBe("4d8b1f2e-3c3a-4f1e-9b7a-1c2d3e4f5a6b");
  const bad = parseChatRequest({ messages: [{ role: "user", content: "hola" }], conversationId: "x; drop table" });
  expect(bad.conversationId).toBeUndefined();
  const nul = parseChatRequest({ messages: [{ role: "user", content: "hola" }], conversationId: null });
  expect(nul.conversationId).toBeUndefined();
});

// ── Part 2: stream-level wiring ────────────────────────────────────────────
import { FsDataSource } from "./data-fs.js";
import { memoryQuestions, resetMemoryQuestions } from "../backlog/questions.js";
import { memoryTurns, resetMemoryTurns } from "../backlog/turns.js";
import { MemoryConversationStore, createTurnPersistence, type Actor, type TurnPersistence } from "./persist.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);
const actor: Actor = { userId: "u_test", orgIds: [], memberships: [], activeOrgId: null };

async function drain(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];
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

function scriptedClient(answer: string): ChatClientLike {
  return {
    messages: {
      stream() {
        return {
          on(_event: "text", cb: (d: string) => void) {
            cb(answer);
            return this;
          },
          async finalMessage() {
            return {
              id: "msg_x",
              type: "message",
              role: "assistant",
              model: "fake",
              content: [{ type: "text", text: answer }],
              stop_reason: "end_turn",
              stop_sequence: null,
              usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0 },
            } as never;
          },
        };
      },
    },
  };
}

const ANSWER = "Costa Rica lidera la región en finalización primaria.";
const baseReq = () => parseChatRequest({ messages: [{ role: "user", content: "¿Quién lidera en primaria?" }], lang: "es", generation_id: "gen_h1" });

test("done carries conversationId, title precedes done, persisted follows done, and the Redis logs are skipped", async () => {
  resetMemoryQuestions();
  resetMemoryTurns();
  const store = new MemoryConversationStore();
  const req = baseReq();
  const persist = createTurnPersistence({ store, actor, request: req });
  const events = await drain(
    await runChat(req, {
      data,
      apiKey: "test",
      createClient: () => scriptedClient(ANSWER),
      followups: false,
      persist,
      makeTitle: async () => "Liderazgo en primaria",
    }),
  );
  const names = events.map((e) => e.event);
  const done = events.find((e) => e.event === "done")!;
  const id = done.data.conversationId as string;
  expect(typeof id).toBe("string");
  expect(names.indexOf("title")).toBeGreaterThan(-1);
  expect(names.indexOf("title")).toBeLessThan(names.indexOf("done"));
  expect(events.find((e) => e.event === "title")!.data).toEqual({ conversationId: id, title: "Liderazgo en primaria" });
  expect(names[names.length - 1]).toBe("persisted");
  expect(events[events.length - 1].data).toEqual({ conversationId: id, seq: 2 });
  const msgs = await store.listMessages(id);
  expect(msgs.map((m) => m.role)).toEqual(["user", "assistant"]);
  expect(msgs[1].content).toBe(ANSWER);
  expect(msgs[1].generationId).toBe("gen_h1");
  expect((await store.getConversation(id, actor))?.title).toBe("Liderazgo en primaria");
  expect(memoryQuestions().length).toBe(0);
  expect(memoryTurns().length).toBe(0);
});

test("without persistence the stream is byte-compatible: no conversationId, no title/persisted, Redis logs written", async () => {
  resetMemoryQuestions();
  resetMemoryTurns();
  const events = await drain(await runChat(baseReq(), { data, apiKey: "test", createClient: () => scriptedClient(ANSWER), followups: false }));
  const names = events.map((e) => e.event);
  expect(names).not.toContain("title");
  expect(names).not.toContain("persisted");
  expect(events.find((e) => e.event === "done")!.data.conversationId).toBeUndefined();
  expect(memoryQuestions().length).toBe(1);
  expect(memoryTurns().length).toBe(1);
});

test("a persistence layer that throws never fails the answer; the Redis logs catch the turn", async () => {
  resetMemoryQuestions();
  resetMemoryTurns();
  const broken: TurnPersistence = {
    begin: async () => {
      throw new Error("db down");
    },
    complete: async () => {
      throw new Error("db down");
    },
  };
  const events = await drain(await runChat(baseReq(), { data, apiKey: "test", createClient: () => scriptedClient(ANSWER), followups: false, persist: broken }));
  const names = events.map((e) => e.event);
  expect(names).toContain("text");
  expect(names).toContain("done");
  expect(names).not.toContain("persisted");
  expect(events.find((e) => e.event === "error")).toBeUndefined();
  expect(memoryQuestions().length).toBe(1);
  expect(memoryTurns().length).toBe(1);
});

test("begin() returning null (deadline) → answer streams, no conversationId, no persisted", async () => {
  const nullPersist: TurnPersistence = { begin: async () => null, complete: async () => ({ persisted: false }) };
  const events = await drain(await runChat(baseReq(), { data, apiKey: "test", createClient: () => scriptedClient(ANSWER), followups: false, persist: nullPersist }));
  expect(events.find((e) => e.event === "done")!.data.conversationId).toBeUndefined();
  expect(events.map((e) => e.event)).not.toContain("persisted");
});

test("a second turn on the same conversation gets no title event", async () => {
  const store = new MemoryConversationStore();
  const first = baseReq();
  const e1 = await drain(await runChat(first, { data, apiKey: "test", createClient: () => scriptedClient(ANSWER), followups: false, persist: createTurnPersistence({ store, actor, request: first }), makeTitle: async () => "T1" }));
  const id = e1.find((e) => e.event === "done")!.data.conversationId as string;
  const second = parseChatRequest({ messages: [{ role: "user", content: "¿Quién lidera en primaria?" }, { role: "assistant", content: ANSWER }, { role: "user", content: "¿Y en secundaria?" }], lang: "es", generation_id: "gen_h2", conversationId: id });
  const e2 = await drain(await runChat(second, { data, apiKey: "test", createClient: () => scriptedClient("Chile."), followups: false, persist: createTurnPersistence({ store, actor, request: second }), makeTitle: async () => "T2" }));
  expect(e2.map((e) => e.event)).not.toContain("title");
  expect(e2.find((e) => e.event === "done")!.data.conversationId).toBe(id);
  expect((await store.listMessages(id)).length).toBe(4);
  expect((await store.getConversation(id, actor))?.title).toBe("T1");
});
