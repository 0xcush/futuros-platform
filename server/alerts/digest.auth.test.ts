// Cron-auth tests for the alerts-digest webhook fan-out. The old presence-only
// `x-vercel-cron-signature != null` check let ANY curl trigger the fan-out; the fix
// requires an exact `Authorization: Bearer $CRON_SECRET` (compared constant-time —
// a plain `!==` leaks secret bytes via timing) and rejects when CRON_SECRET is unset.
// Also covers the GET preview's per-IP rate limit + CDN cache header. We stub global
// fetch so buildDigest reads nothing over the network.

import { test, expect, beforeEach, afterEach } from "bun:test";
import { GET, POST } from "../../api/alerts-digest.js";
import { resetDefaultLimiter } from "../http/rate-limit.js";

const realFetch = globalThis.fetch;
const prevSecret = process.env.CRON_SECRET;
const prevTrust = process.env.TRUST_PROXY_HEADERS;

beforeEach(() => {
  // FetchDataSource pulls the corpus over fetch — stub it to a miss so buildDigest → [].
  globalThis.fetch = (async () => ({ ok: false, status: 404, json: async () => ({}) })) as unknown as typeof fetch;
  resetDefaultLimiter();
});
afterEach(() => {
  globalThis.fetch = realFetch;
  if (prevSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = prevSecret;
  if (prevTrust === undefined) delete process.env.TRUST_PROXY_HEADERS;
  else process.env.TRUST_PROXY_HEADERS = prevTrust;
  resetDefaultLimiter();
});

const post = (headers: Record<string, string>) =>
  POST(new Request("https://futuros.xyz/api/alerts-digest", { method: "POST", headers }));

test("POST with no Authorization → 401 (when CRON_SECRET is set)", async () => {
  process.env.CRON_SECRET = "s3cret";
  expect((await post({})).status).toBe(401);
});

test("POST with an incorrect Bearer → 401", async () => {
  process.env.CRON_SECRET = "s3cret";
  expect((await post({ authorization: "Bearer wrong" })).status).toBe(401);
});

test("POST with a spoofed x-vercel-cron-signature (no Bearer) → 401 (bypass closed)", async () => {
  process.env.CRON_SECRET = "s3cret";
  expect((await post({ "x-vercel-cron-signature": "anything" })).status).toBe(401);
});

test("POST is rejected 401 when CRON_SECRET is UNSET, even with a Bearer", async () => {
  delete process.env.CRON_SECRET;
  expect((await post({ authorization: "Bearer whatever" })).status).toBe(401);
});

test("POST with a same-length wrong Bearer → 401 (constant-time compare, no throw)", async () => {
  process.env.CRON_SECRET = "s3cret";
  // Same length as "Bearer s3cret", one byte off — exercises the timingSafeEqual
  // equal-length branch (the mismatched-length branch is the other 401 tests).
  expect((await post({ authorization: "Bearer s3crEt" })).status).toBe(401);
});

test("POST with the correct Bearer CRON_SECRET → 200", async () => {
  process.env.CRON_SECRET = "s3cret";
  const res = await post({ authorization: "Bearer s3cret" });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { dispatched: number };
  expect(body.dispatched).toBe(0); // no ALERTS_WEBHOOKS configured → safe no-op
});

// ---- GET preview: per-IP rate limit + CDN cacheability -----------------------------

const get = (headers: Record<string, string> = {}) =>
  GET(new Request("https://futuros.xyz/api/alerts-digest", { headers }));

test("GET preview is rate limited per IP (30/min); other IPs unaffected", async () => {
  process.env.TRUST_PROXY_HEADERS = "1"; // honor x-real-ip so the test can pin an IP
  for (let i = 0; i < 30; i++) {
    expect((await get({ "x-real-ip": "10.9.9.9" })).status).toBe(200);
  }
  const limited = await get({ "x-real-ip": "10.9.9.9" });
  expect(limited.status).toBe(429);
  expect(((await limited.json()) as { error: string }).error).toBe("rate_limited");
  // A different client is unaffected.
  expect((await get({ "x-real-ip": "10.9.9.10" })).status).toBe(200);
});

test("GET preview sets a public CDN cache header; the dispatching cron path is no-store", async () => {
  const ok = await get();
  expect(ok.status).toBe(200);
  expect(ok.headers.get("Cache-Control")).toBe("public, s-maxage=300, stale-while-revalidate=600");
  process.env.CRON_SECRET = "s3cret";
  // The side-effecting path must never be servable from a cache: a cached 200 would
  // report a fan-out this invocation never performed.
  const p = await post({ authorization: "Bearer s3cret" });
  expect(p.headers.get("Cache-Control")).toBe("no-store");
});

// ---- Scheduled GET dispatches ------------------------------------------------------
// vercel.json schedules this route as a GET, but the fan-out lived only on POST — so
// the weekly cron rendered the public preview and no webhook was ever called. An
// AUTHENTICATED GET now dispatches; an unauthenticated one is the unchanged preview.

test("GET with the correct Bearer CRON_SECRET dispatches (not the preview)", async () => {
  process.env.CRON_SECRET = "s3cret";
  const res = await get({ authorization: "Bearer s3cret" });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { dispatched?: number; source?: string };
  expect(body.dispatched).toBe(0); // no ALERTS_WEBHOOKS configured → safe no-op
  expect(body.source).toBeUndefined(); // i.e. NOT the `source: "futuros-alerts"` preview
  expect(res.headers.get("Cache-Control")).toBe("no-store");
});

test("GET without (or with a wrong) Bearer is the unchanged public preview", async () => {
  process.env.CRON_SECRET = "s3cret";
  for (const headers of [{}, { authorization: "Bearer wrong" }]) {
    const res = await get(headers);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { source?: string; dispatched?: number };
    expect(body.source).toBe("futuros-alerts");
    expect(body.dispatched).toBeUndefined();
    expect(res.headers.get("Cache-Control")).toBe("public, s-maxage=300, stale-while-revalidate=600");
  }
});

test("GET with a Bearer but CRON_SECRET UNSET is the preview, never a dispatch", async () => {
  delete process.env.CRON_SECRET;
  const res = await get({ authorization: "Bearer whatever" });
  expect(res.status).toBe(200);
  expect(((await res.json()) as { source: string }).source).toBe("futuros-alerts");
});

test("an authenticated GET is not subject to the preview's per-IP limit", async () => {
  // Checked before the limiter on purpose: the platform's cron presents some IP, and a
  // busy preview minute on that IP must never silently eat the weekly run.
  process.env.CRON_SECRET = "s3cret";
  process.env.TRUST_PROXY_HEADERS = "1";
  for (let i = 0; i < 30; i++) {
    expect((await get({ "x-real-ip": "10.9.9.11" })).status).toBe(200);
  }
  expect((await get({ "x-real-ip": "10.9.9.11" })).status).toBe(429); // preview exhausted
  const cron = await get({ "x-real-ip": "10.9.9.11", authorization: "Bearer s3cret" });
  expect(cron.status).toBe(200);
  expect(((await cron.json()) as { dispatched: number }).dispatched).toBe(0);
});
