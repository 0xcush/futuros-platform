import { test, expect, beforeEach, afterEach } from "bun:test";
import { GET } from "./chat-turns.js";
import { resetDefaultLimiter } from "../server/http/rate-limit.js";
import { resetMemoryTurns, recordTurn } from "../server/backlog/turns.js";
import { __resetConversationStoreForTests } from "../server/chat/persist-db.js";

const prevToken = process.env.QUESTION_LOG_TOKEN;
const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
const prevDb = process.env.DATABASE_URL;
const prevDbUnpooled = process.env.DATABASE_URL_UNPOOLED;

beforeEach(() => {
  resetDefaultLimiter();
  resetMemoryTurns();
  // Hermetic: CI/Vercel set DATABASE_URL; Postgres-first must not reach a DB.
  delete process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_UNPOOLED;
  __resetConversationStoreForTests();
  delete process.env.QUESTION_LOG_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
});

afterEach(() => {
  if (prevToken === undefined) delete process.env.QUESTION_LOG_TOKEN;
  else process.env.QUESTION_LOG_TOKEN = prevToken;
  if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
  else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
  if (prevTok === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
  else process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
  if (prevDb === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = prevDb;
  if (prevDbUnpooled === undefined) delete process.env.DATABASE_URL_UNPOOLED;
  else process.env.DATABASE_URL_UNPOOLED = prevDbUnpooled;
  __resetConversationStoreForTests();
  resetDefaultLimiter();
});

const get = (headers: Record<string, string> = {}, qs = "") =>
  GET(new Request(`https://futuros.xyz/api/chat-turns${qs}`, { headers }));

test("GET with no QUESTION_LOG_TOKEN → 503 (fail closed)", async () => {
  expect((await get()).status).toBe(503);
});

test("GET with wrong Bearer → 401", async () => {
  process.env.QUESTION_LOG_TOKEN = "s3cret";
  expect((await get({ authorization: "Bearer wrong" })).status).toBe(401);
});

test("GET with correct Bearer returns turns (no-store)", async () => {
  process.env.QUESTION_LOG_TOKEN = "s3cret";
  await recordTurn({ question: "hola", answer: "mundo", lang: "es", status: "ok", country: "MEX" }, {});
  const res = await get({ authorization: "Bearer s3cret" });
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  const body = (await res.json()) as { ok: boolean; turns: Array<{ question: string; answer?: string }> };
  expect(body.ok).toBe(true);
  expect(body.turns[0].question).toBe("hola");
  expect(body.turns[0].answer).toBe("mundo");
});

test("country filter works", async () => {
  process.env.QUESTION_LOG_TOKEN = "s3cret";
  await recordTurn({ question: "a", answer: "1", lang: "es", status: "ok", country: "MEX" }, {});
  await recordTurn({ question: "b", answer: "2", lang: "es", status: "ok", country: "BRA" }, {});
  const res = await get({ authorization: "Bearer s3cret" }, "?country=MEX");
  const body = (await res.json()) as { turns: Array<{ country?: string }> };
  expect(body.turns.every((t) => t.country === "MEX")).toBe(true);
});
