// URL parsing for the vercel.json rewrite of /api/conversations/:id/messages
// → /api/conversation-messages?id=:id. No network.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { messagesRequestUrl, POST } from "./conversation-messages.js";
import { resetDefaultLimiter } from "../server/http/rate-limit.js";
import { __resetConversationStoreForTests } from "../server/chat/persist-db.js";

const prevDb = process.env.DATABASE_URL;
const prevDbUnpooled = process.env.DATABASE_URL_UNPOOLED;
beforeEach(() => {
  resetDefaultLimiter();
  delete process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_UNPOOLED;
  __resetConversationStoreForTests();
});
afterEach(() => {
  if (prevDb === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = prevDb;
  if (prevDbUnpooled === undefined) delete process.env.DATABASE_URL_UNPOOLED;
  else process.env.DATABASE_URL_UNPOOLED = prevDbUnpooled;
  __resetConversationStoreForTests();
  resetDefaultLimiter();
});

test("messagesRequestUrl lifts ?id= into the canonical /messages path", () => {
  const u = messagesRequestUrl(new Request("https://futuros.xyz/api/conversation-messages?id=4d8b1f2e-3c3a-4f1e-9b7a-1c2d3e4f5a6b"));
  expect(u?.pathname).toBe("/api/conversations/4d8b1f2e-3c3a-4f1e-9b7a-1c2d3e4f5a6b/messages");
  expect(messagesRequestUrl(new Request("https://futuros.xyz/api/conversation-messages?id=x;drop"))).toBeNull();
  expect(messagesRequestUrl(new Request("https://futuros.xyz/api/conversation-messages"))).toBeNull();
});

test("POST without DATABASE_URL answers 503; bad id answers 400", async () => {
  const bad = await POST(new Request("https://futuros.xyz/api/conversation-messages?id=bad", { method: "POST" }));
  expect(bad.status).toBe(400);
  const none = await POST(
    new Request("https://futuros.xyz/api/conversation-messages?id=4d8b1f2e-3c3a-4f1e-9b7a-1c2d3e4f5a6b", {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin", "content-type": "application/json" },
      body: "{}",
    }),
  );
  expect(none.status).toBe(503);
  expect(((await none.json()) as { error: string }).error).toBe("history_not_configured");
});
