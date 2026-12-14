import { test, expect } from "bun:test";
import {
  capturePayload,
  captureServerEvent,
  exceptionPayload,
  identifyPayload,
  shouldCaptureServer,
} from "./posthog";

test("production-only capture gate", () => {
  expect(shouldCaptureServer({ VERCEL_ENV: "production" })).toBe(true);
  expect(shouldCaptureServer({ VERCEL_ENV: "preview" })).toBe(false);
  expect(shouldCaptureServer({})).toBe(false);
});

test("capture payload stamps source:server and never uses email as the event name", () => {
  const p = capturePayload({
    event: "chat_generation",
    distinctId: "tok_abc12",
    properties: { question: "¿cómo va Chile?" },
  });
  expect(p.event).toBe("chat_generation");
  expect(p.distinct_id).toBe("tok_abc12");
  expect(p.properties.source).toBe("server");
  expect(p.properties.question).toBe("¿cómo va Chile?");
});

test("identify payload keeps $set / $set_once and the caller-supplied distinct_id", () => {
  const p = identifyPayload("550e8400-e29b-41d4-a716-446655440000", { outreach_token: "x", name: "Ada" }, {
    first_identify_reason: "hop_mint",
  });
  expect(p.event).toBe("$identify");
  expect(p.distinct_id).toBe("550e8400-e29b-41d4-a716-446655440000");
  expect(p.properties.$set.name).toBe("Ada");
  expect(p.properties.$set_once).toEqual({ first_identify_reason: "hop_mint" });
});

test("exception payload is a handled $exception list", () => {
  const p = exceptionPayload("server_chat", new Error("upstream"));
  expect(p.event).toBe("$exception");
  const list = p.properties.$exception_list as Array<{ value: string; mechanism: { handled: boolean } }>;
  expect(list[0]!.value).toBe("upstream");
  expect(list[0]!.mechanism.handled).toBe(true);
});

test("preview env never hits the network", async () => {
  const calls: unknown[] = [];
  await captureServerEvent(
    { event: "hop_redirect", distinctId: "t" },
    { VERCEL_ENV: "preview" },
    async (url) => {
      calls.push(url);
      return { ok: true, status: 200 };
    },
  );
  expect(calls).toEqual([]);
});
