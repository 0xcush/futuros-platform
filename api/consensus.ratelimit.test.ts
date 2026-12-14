// GET /api/consensus read limiter: cache-busting query strings would otherwise
// turn the 15s CDN TTL into an unbounded Upstash HVALS. POST keep its own write
// limiter (already covered in the store/handler tests).

import { test, expect, beforeEach, afterEach } from "bun:test";
import { GET } from "./consensus.js";
import { resetDefaultLimiter } from "../server/http/rate-limit.js";

const prevTrust = process.env.TRUST_PROXY_HEADERS;

beforeEach(() => {
  resetDefaultLimiter();
});
afterEach(() => {
  if (prevTrust === undefined) delete process.env.TRUST_PROXY_HEADERS;
  else process.env.TRUST_PROXY_HEADERS = prevTrust;
  resetDefaultLimiter();
});

const get = (headers: Record<string, string> = {}, url = "https://futuros.xyz/api/consensus") =>
  GET(new Request(url, { headers }));

test("GET is rate limited per IP (60/min); other IPs unaffected", async () => {
  process.env.TRUST_PROXY_HEADERS = "1";
  for (let i = 0; i < 60; i++) {
    expect((await get({ "x-real-ip": "10.8.8.8" })).status).toBe(200);
  }
  const limited = await get({ "x-real-ip": "10.8.8.8" }, "https://futuros.xyz/api/consensus?n=bust");
  expect(limited.status).toBe(429);
  expect((await get({ "x-real-ip": "10.8.8.9" })).status).toBe(200);
});

test("GET still sets the short shared CDN cache header on a 200", async () => {
  const ok = await get();
  expect(ok.status).toBe(200);
  expect(ok.headers.get("Cache-Control")).toBe("public, s-maxage=15, stale-while-revalidate=30");
});
