// The Vercel wrappers must never crash without a database: they answer 503
// `history_not_configured` (fail closed, like QUESTION_LOG_TOKEN) and export
// Web-standard named handlers only.
import { afterEach, beforeEach, expect, test } from "bun:test";
import * as list from "./conversations.js";
import * as one from "./conversations/[id].js";
import * as msgs from "./conversation-messages.js";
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

test("every wrapper exports named Web handlers and no default export", () => {
  expect(typeof list.GET).toBe("function");
  expect(typeof list.POST).toBe("function");
  expect(typeof one.GET).toBe("function");
  expect(typeof one.PATCH).toBe("function");
  expect(typeof one.DELETE).toBe("function");
  expect(typeof msgs.POST).toBe("function");
  expect((list as Record<string, unknown>).default).toBeUndefined();
  expect((one as Record<string, unknown>).default).toBeUndefined();
  expect((msgs as Record<string, unknown>).default).toBeUndefined();
});

test("without DATABASE_URL every wrapper answers 503 history_not_configured", async () => {
  const req = (path: string, method = "GET") =>
    new Request(`https://futuros.xyz${path}`, { method, headers: { "sec-fetch-site": "same-origin" } });
  const a = await list.GET(req("/api/conversations"));
  expect(a.status).toBe(503);
  expect(((await a.json()) as { error: string }).error).toBe("history_not_configured");
  expect((await one.GET(req("/api/conversations/conv_00000001abcdef"))).status).toBe(503);
  expect((await msgs.POST(req("/api/conversation-messages?id=conv_00000001abcdef", "POST"))).status).toBe(503);
});
