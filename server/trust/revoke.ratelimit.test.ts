// Per-IP rate-limit tests for POST /api/revoke. The endpoint's ownership check
// answers 200/403 depending on whether an email matches a pledge, so without a
// throttle it doubles as an email-ownership oracle. The limiter (5/min per IP,
// mirroring api/contribute.ts) closes that; under the limit, behavior is
// byte-identical to the unthrottled endpoint. Run with `bun test`.

import { test, expect, beforeEach, afterEach } from "bun:test";
import { POST } from "../../api/revoke.js";
import { resetDefaultLimiter } from "../http/rate-limit.js";

// Pin the limiter to its deterministic in-memory path: no Redis store, no
// proxy-header trust (a Web Request has no socket, so every call shares the
// single "unknown" bucket).
const ENV_KEYS = [
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "VERCEL",
  "TRUST_PROXY_HEADERS",
] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  resetDefaultLimiter();
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetDefaultLimiter();
});

const post = (body: unknown) =>
  POST(
    new Request("https://futuros.xyz/api/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

test("requests under the limit reach normal validation (no behavior change)", async () => {
  for (let i = 0; i < 5; i++) {
    const res = await post({});
    expect(res.status).toBe(400); // limiter admits it; validation rejects the empty body
  }
});

test("the 6th request within a minute → 429 rate_limited with retry_after", async () => {
  for (let i = 0; i < 5; i++) await post({});
  // A well-formed request that would otherwise be a 200 store_not_configured no-op.
  const res = await post({ contribution_id: "d_000000000000000000000000", email: "owner@ine.gov" });
  expect(res.status).toBe(429);
  const body = (await res.json()) as { ok: boolean; error: string; retry_after: number };
  expect(body.ok).toBe(false);
  expect(body.error).toBe("rate_limited");
  expect(body.retry_after).toBeGreaterThanOrEqual(1);
});

test("a fresh window admits requests again (limit is per-window, not permanent)", async () => {
  for (let i = 0; i < 6; i++) await post({});
  resetDefaultLimiter(); // stands in for the 60s window elapsing
  const res = await post({ contribution_id: "d_000000000000000000000000", email: "owner@ine.gov" });
  expect(res.status).toBe(200); // back to the honest unconfigured-store no-op
  const body = (await res.json()) as { ok: boolean; reason?: string };
  expect(body.ok).toBe(false);
  expect(body.reason).toBe("store_not_configured");
});
