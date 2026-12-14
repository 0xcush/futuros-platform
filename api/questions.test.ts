// Private question-log read: fail-closed when QUESTION_LOG_TOKEN is unset,
// 401 on a wrong Bearer (including same-length), 200 only with the exact token.
// The compare uses node:crypto timingSafeEqual (same posture as CRON_SECRET).

import { test, expect, beforeEach, afterEach } from "bun:test";
import { GET } from "./questions.js";
import { resetDefaultLimiter } from "../server/http/rate-limit.js";
import { resetMemoryQuestions } from "../server/backlog/questions.js";
import { __resetConversationStoreForTests } from "../server/chat/persist-db.js";

const prevToken = process.env.QUESTION_LOG_TOKEN;
const prevTrust = process.env.TRUST_PROXY_HEADERS;
const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
const prevDb = process.env.DATABASE_URL;
const prevDbUnpooled = process.env.DATABASE_URL_UNPOOLED;

beforeEach(() => {
  resetDefaultLimiter();
  resetMemoryQuestions();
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
  if (prevTrust === undefined) delete process.env.TRUST_PROXY_HEADERS;
  else process.env.TRUST_PROXY_HEADERS = prevTrust;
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

const get = (headers: Record<string, string> = {}) =>
  GET(new Request("https://futuros.xyz/api/questions", { headers }));

test("GET with no QUESTION_LOG_TOKEN configured → 503 (fail closed)", async () => {
  const res = await get();
  expect(res.status).toBe(503);
  expect(((await res.json()) as { error: string }).error).toBe("not_configured");
});

test("GET with a wrong Bearer → 401", async () => {
  process.env.QUESTION_LOG_TOKEN = "s3cret";
  expect((await get({})).status).toBe(401);
  expect((await get({ authorization: "Bearer wrong" })).status).toBe(401);
});

test("GET with a same-length wrong Bearer → 401 (timingSafeEqual equal-length branch)", async () => {
  process.env.QUESTION_LOG_TOKEN = "s3cret";
  expect((await get({ authorization: "Bearer s3crEt" })).status).toBe(401);
});

test("GET with the correct Bearer → 200 and never caches", async () => {
  process.env.QUESTION_LOG_TOKEN = "s3cret";
  const res = await get({ authorization: "Bearer s3cret" });
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  const body = (await res.json()) as { ok: boolean; questions: unknown[] };
  expect(body.ok).toBe(true);
  expect(Array.isArray(body.questions)).toBe(true);
});
