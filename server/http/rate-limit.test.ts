// Rate limiter: window reset, limited-after-max, bounded memory, and the
// best-effort Upstash path (mocked fetch, no network).

import { test, expect, spyOn } from "bun:test";
import {
  createMemoryLimiter,
  upstashRateLimit,
  upstashRateLimitBatch,
  readRateLimitStore,
  rateLimit,
  rateLimitBatch,
  onManagedDeployment,
  resetDefaultLimiter,
  resetRateLimitWarnings,
  resetRateLimitBreaker,
  probeRateLimitStore,
  resetRateLimitStoreProbe,
} from "./rate-limit.js";

test("allows up to max, limits the (max+1)-th within a window", () => {
  const lim = createMemoryLimiter();
  const opts = { max: 3, windowMs: 60_000 };
  const t0 = 1_000_000;
  expect(lim.check("k", opts, t0).limited).toBe(false); // 1
  expect(lim.check("k", opts, t0).limited).toBe(false); // 2
  expect(lim.check("k", opts, t0).limited).toBe(false); // 3
  const fourth = lim.check("k", opts, t0);
  expect(fourth.limited).toBe(true);
  expect(fourth.retryAfter).toBeGreaterThan(0);
});

test("window reset lets requests through again after expiry", () => {
  const lim = createMemoryLimiter();
  const opts = { max: 1, windowMs: 10_000 };
  const t0 = 2_000_000;
  expect(lim.check("k", opts, t0).limited).toBe(false);
  expect(lim.check("k", opts, t0).limited).toBe(true);
  // After the window elapses the bucket resets.
  expect(lim.check("k", opts, t0 + 10_001).limited).toBe(false);
});

test("distinct keys get independent buckets", () => {
  const lim = createMemoryLimiter();
  const opts = { max: 1, windowMs: 60_000 };
  const t0 = 3_000_000;
  expect(lim.check("a", opts, t0).limited).toBe(false);
  expect(lim.check("b", opts, t0).limited).toBe(false);
});

test("hard entry cap bounds the map (eviction, no unbounded growth)", () => {
  const cap = 100;
  const lim = createMemoryLimiter(cap, /* sweepIntervalMs */ 60_000);
  const opts = { max: 5, windowMs: 60_000 };
  const t0 = 4_000_000;
  for (let i = 0; i < cap * 5; i++) {
    lim.check(`key-${i}`, opts, t0);
  }
  expect(lim.size()).toBeLessThanOrEqual(cap);
});

test("sweep purges expired buckets so memory is reclaimed", () => {
  const lim = createMemoryLimiter(50_000, /* sweepIntervalMs */ 1_000);
  const opts = { max: 5, windowMs: 5_000 };
  const t0 = 5_000_000;
  for (let i = 0; i < 10; i++) lim.check(`k${i}`, opts, t0);
  expect(lim.size()).toBe(10);
  // A later check past the sweep interval AND past expiry clears the stale ones.
  lim.check("fresh", opts, t0 + 6_000);
  expect(lim.size()).toBe(1);
});

test("readRateLimitStore: null when unconfigured, resolved for both env conventions", () => {
  expect(readRateLimitStore({})).toBeNull();
  expect(readRateLimitStore({ UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" }))
    .toEqual({ url: "https://x", token: "t" });
  expect(readRateLimitStore({ KV_REST_API_URL: "https://y/", KV_REST_API_TOKEN: "k" }))
    .toEqual({ url: "https://y", token: "k" });
});

test("upstash path: one pipelined round trip, limited once count exceeds max", async () => {
  const urls: string[] = [];
  const bodies: unknown[] = [];
  let counter = 0;
  let remainingMs = 60_000;
  const fakeFetch = async (url: string, init: { body: string }) => {
    urls.push(url);
    bodies.push(JSON.parse(init.body));
    counter += 1;
    remainingMs -= 5_000;
    return {
      ok: true,
      status: 200,
      json: async () => [{ result: counter }, { result: counter === 1 ? 1 : 0 }, { result: remainingMs }],
    };
  };
  const store = { url: "https://kv", token: "tok" };
  const opts = { max: 2, windowMs: 60_000 };
  expect((await upstashRateLimit(store, "ip", opts, fakeFetch)).limited).toBe(false); // 1
  expect((await upstashRateLimit(store, "ip", opts, fakeFetch)).limited).toBe(false); // 2
  const third = await upstashRateLimit(store, "ip", opts, fakeFetch); // 3 > 2
  expect(third.limited).toBe(true);
  // retryAfter reflects the PTTL the store reported, not a full fresh window.
  expect(third.retryAfter).toBe(45);
  // Exactly ONE round trip per check, always to the pipeline endpoint, and the
  // batch always carries the self-healing EXPIRE…NX alongside the INCR.
  expect(urls).toHaveLength(3);
  expect(urls.every((u) => u.endsWith("/pipeline"))).toBe(true);
  for (const b of bodies) {
    expect(b).toEqual([
      ["INCR", "rl:ip"],
      ["EXPIRE", "rl:ip", 60, "NX"],
      ["PTTL", "rl:ip"],
    ]);
  }
});

test("upstash path: retryAfter falls back to windowSec when PTTL is unusable", async () => {
  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    // PTTL of -1 (no expiry) must not produce retryAfter <= 0.
    json: async () => [{ result: 99 }, { result: 0 }, { result: -1 }],
  });
  const out = await upstashRateLimit({ url: "https://kv", token: "t" }, "ip", { max: 2, windowMs: 30_000 }, fakeFetch);
  expect(out.limited).toBe(true);
  expect(out.retryAfter).toBe(30);
});

test("upstash path: an EXPIRE…NX error triggers a plain-EXPIRE retry without discarding the INCR verdict", async () => {
  const requests: Array<{ url: string; body: unknown }> = [];
  const fakeFetch = async (url: string, init: { body: string }) => {
    requests.push({ url, body: JSON.parse(init.body) });
    if (url.endsWith("/pipeline")) {
      return {
        ok: true,
        status: 200,
        json: async () => [{ result: 1 }, { error: "ERR syntax error" }, { result: -1 }],
      };
    }
    // The single-command retry itself fails; that must stay best-effort.
    return { ok: false, status: 500, json: async () => ({}) };
  };
  const out = await upstashRateLimit({ url: "https://kv", token: "t" }, "ip", { max: 5, windowMs: 60_000 }, fakeFetch);
  expect(out.limited).toBe(false);
  expect(requests).toHaveLength(2);
  expect(requests[1].url).toBe("https://kv");
  expect(requests[1].body).toEqual(["EXPIRE", "rl:ip", 60]);
});

test("upstash path throws on store error so rateLimit can fall back", async () => {
  const fakeFetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await expect(
    upstashRateLimit({ url: "https://kv", token: "t" }, "ip", { max: 5, windowMs: 1000 }, fakeFetch),
  ).rejects.toThrow();
});

test("upstash path throws on an INCR error row (never trusts a failed count)", async () => {
  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => [{ error: "ERR moved" }, { result: 1 }, { result: 1000 }],
  });
  await expect(
    upstashRateLimit({ url: "https://kv", token: "t" }, "ip", { max: 5, windowMs: 1000 }, fakeFetch),
  ).rejects.toThrow();
});

test("rateLimit warns ONCE when unconfigured on a platform deployment, then keeps limiting in memory", async () => {
  const savedEnv = { ...process.env };
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.VERCEL = "1";
  resetDefaultLimiter();
  resetRateLimitWarnings();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect((await rateLimit("warn-test", { max: 1, windowMs: 60_000 })).limited).toBe(false);
    expect((await rateLimit("warn-test", { max: 1, windowMs: 60_000 })).limited).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("per-instance");
  } finally {
    warn.mockRestore();
    process.env = savedEnv;
    resetDefaultLimiter();
    resetRateLimitWarnings();
  }
});

test("rateLimit warns ONCE when a configured store errors, and falls back to memory", async () => {
  const savedEnv = { ...process.env };
  // A closed local port fails the fetch immediately without touching the network.
  process.env.KV_REST_API_URL = "http://127.0.0.1:1";
  process.env.KV_REST_API_TOKEN = "t";
  resetDefaultLimiter();
  resetRateLimitWarnings();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect((await rateLimit("warn-store", { max: 1, windowMs: 60_000 })).limited).toBe(false);
    expect((await rateLimit("warn-store", { max: 1, windowMs: 60_000 })).limited).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("store error");
  } finally {
    warn.mockRestore();
    process.env = savedEnv;
    resetDefaultLimiter();
    resetRateLimitWarnings();
  }
});

// ————— circuit breaker + fail-closed mode —————
//
// Both exist because the fail-open default is dangerous on exactly two axes: a
// degraded shared store gets a doomed round trip added to EVERY request (the
// breaker fixes that), and the per-isolate fallback silently multiplies every cap
// by the live serverless instance count on the paid surfaces (fail-closed).

/** A store that always errors, counting how many times it was actually called. */
function failingStore() {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: false, status: 500, json: async () => ({}) };
  };
  return { fetchImpl, calls: () => calls };
}

const CONFIGURED = { KV_REST_API_URL: "https://kv", KV_REST_API_TOKEN: "t" };

test("upstash batch: several buckets share ONE pipeline round trip, verdicts in order", async () => {
  const bodies: unknown[] = [];
  const fakeFetch = async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return {
      ok: true,
      status: 200,
      json: async () => [
        { result: 1 }, { result: 1 }, { result: 30_000 }, // under max
        { result: 9 }, { result: 0 }, { result: 90_000 }, // over max
      ],
    };
  };
  const out = await upstashRateLimitBatch(
    { url: "https://kv", token: "t" },
    [
      { key: "a", max: 5, windowMs: 60_000 },
      { key: "b", max: 5, windowMs: 3_600_000 },
    ],
    fakeFetch,
  );
  expect(out.map((r) => r.limited)).toEqual([false, true]);
  expect(out[1].retryAfter).toBe(90);
  // ONE HTTP request carrying both buckets' INCR/EXPIRE…NX/PTTL triples — the
  // point of the batch: each extra bucket on /api/chat would otherwise be another
  // serial REST round trip on the hot path.
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toEqual([
    ["INCR", "rl:a"], ["EXPIRE", "rl:a", 60, "NX"], ["PTTL", "rl:a"],
    ["INCR", "rl:b"], ["EXPIRE", "rl:b", 3600, "NX"], ["PTTL", "rl:b"],
  ]);
});

test("onManagedDeployment: true only on a real hosted deploy, false on a laptop or `vercel dev`", () => {
  expect(onManagedDeployment({})).toBe(false);
  expect(onManagedDeployment({ VERCEL: "1", VERCEL_ENV: "development" })).toBe(false);
  expect(onManagedDeployment({ VERCEL: "1" })).toBe(true);
  expect(onManagedDeployment({ VERCEL_ENV: "production" })).toBe(true);
  expect(onManagedDeployment({ VERCEL: "1", VERCEL_ENV: "preview" })).toBe(true);
});

test("breaker: after N consecutive store errors Upstash is left alone for the cooldown, then re-probed", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const store = failingStore();
  const spec = [{ key: "breaker-k", max: 1000, windowMs: 60_000 }];
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const t0 = 10_000_000;
    // Five failures trip the breaker; each one still degrades to memory (fail-open).
    for (let i = 0; i < 5; i++) {
      const [r] = await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, t0);
      expect(r.limited).toBe(false);
    }
    expect(store.calls()).toBe(5);
    // Breaker open: the next requests never touch the store at all — the whole
    // point, since retrying a struggling DB on every request deepens the outage
    // and adds its latency to the hot path.
    for (let i = 0; i < 10; i++) await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, t0 + 1_000);
    expect(store.calls()).toBe(5);
    // After the cooldown it re-probes.
    await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, t0 + 31_000);
    expect(store.calls()).toBe(6);
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("breaker streak resets on any success, so isolated blips never open it", async () => {
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return calls % 2 === 1
      ? { ok: false, status: 500, json: async () => ({}) }
      : { ok: true, status: 200, json: async () => [{ result: 1 }, { result: 1 }, { result: 5_000 }] };
  };
  const spec = [{ key: "blip", max: 1000, windowMs: 60_000 }];
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    for (let i = 0; i < 20; i++) await rateLimitBatch(spec, CONFIGURED, fetchImpl, 11_000_000);
    // Ten failures across twenty requests, but a success between each clears the
    // streak — so the store is still being consulted (call count keeps rising).
    const before = calls;
    await rateLimitBatch(spec, CONFIGURED, fetchImpl, 11_000_000);
    expect(calls).toBe(before + 1);
  } finally {
    warn.mockRestore();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("failClosed: an unreachable store refuses instead of degrading to per-instance limiting", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const store = failingStore();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const [r] = await rateLimitBatch(
      [{ key: "paid", max: 20, windowMs: 60_000, failClosed: true }],
      CONFIGURED,
      store.fetchImpl,
      12_000_000,
    );
    expect(r.limited).toBe(true);
    expect(r.unavailable).toBe(true);
    expect(r.retryAfter).toBeGreaterThan(0);
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("failClosed is per-spec: a store outage refuses paid buckets and still admits cheap ones", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const store = failingStore();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const [paid, cheap] = await rateLimitBatch(
      [
        { key: "paid-mixed", max: 20, windowMs: 60_000, failClosed: true },
        { key: "cheap-mixed", max: 20, windowMs: 60_000 },
      ],
      CONFIGURED,
      store.fetchImpl,
      13_000_000,
    );
    expect(paid.unavailable).toBe(true);
    expect(cheap.limited).toBe(false);
    expect(cheap.unavailable).toBeUndefined();
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("failClosed also refuses while the breaker is open (never widens the cap it protects)", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const store = failingStore();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const t0 = 14_000_000;
    const spec = [{ key: "paid-breaker", max: 20, windowMs: 60_000, failClosed: true }];
    for (let i = 0; i < 5; i++) await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, t0);
    const before = store.calls();
    const [r] = await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, t0 + 1_000);
    expect(r.unavailable).toBe(true);
    expect(store.calls()).toBe(before); // breaker open: no round trip at all
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

// An UNCONFIGURED store is a steady state an operator can read off the logs, not
// an attacker-reachable transition, so it must NOT take the paid surfaces down
// the moment this ships: a deployment missing the env var would otherwise 503
// every chat and MCP request. It degrades to per-instance limiting and shouts.
// (A store that IS configured and then fails is the real finding, and that path
// fails closed unconditionally — covered by the breaker/error tests above.)
test("failClosed still ADMITS on an unconfigured store by default, even on a managed deployment", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const [r] = await rateLimitBatch(
      [{ key: "paid-unconfigured", max: 20, windowMs: 60_000, failClosed: true }],
      { VERCEL: "1" },
      undefined,
      15_000_000,
    );
    expect(r.limited).toBe(false);
    expect(r.unavailable).toBeUndefined();
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("RATE_LIMIT_REQUIRE_STORE=1 opts a managed deployment into refusing an unconfigured store", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const [paid, cheap] = await rateLimitBatch(
      [
        { key: "paid-require-store", max: 20, windowMs: 60_000, failClosed: true },
        { key: "cheap-require-store", max: 20, windowMs: 60_000 },
      ],
      { VERCEL: "1", RATE_LIMIT_REQUIRE_STORE: "1" },
      undefined,
      15_000_000,
    );
    expect(paid.limited).toBe(true);
    expect(paid.unavailable).toBe(true);
    // The opt-in must not take the cheap read surfaces down with it.
    expect(cheap.limited).toBe(false);
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

// Local dev and self-hosters set no VERCEL env at all: the opt-in must stay inert
// there, or `bun run dev` with no Redis would refuse every chat turn.
test("RATE_LIMIT_REQUIRE_STORE=1 is inert off a managed deployment", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const [r] = await rateLimitBatch(
      [{ key: "paid-local", max: 20, windowMs: 60_000, failClosed: true }],
      { RATE_LIMIT_REQUIRE_STORE: "1" },
      undefined,
      15_000_000,
    );
    expect(r.limited).toBe(false);
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("failClosed does NOT break local dev / self-hosting: no store, no deployment → fail-open", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  try {
    // A laptop (`bun test`, `vite dev`) and a self-hoster on their own box run
    // with no Redis at all. Refusing there would be a self-inflicted chat outage,
    // so the unconfigured branch stays fail-open off a managed deployment.
    const spec = [{ key: "paid-local", max: 2, windowMs: 60_000, failClosed: true }];
    for (let i = 0; i < 2; i++) {
      const [r] = await rateLimitBatch(spec, {}, undefined, 16_000_000);
      expect(r.limited).toBe(false);
      expect(r.unavailable).toBeUndefined();
    }
    // Still a real limiter, just a per-instance one.
    const [over] = await rateLimitBatch(spec, {}, undefined, 16_000_000);
    expect(over.limited).toBe(true);
    expect(over.unavailable).toBeUndefined();
  } finally {
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("`vercel dev` (VERCEL set, VERCEL_ENV=development) stays fail-open too", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const [r] = await rateLimitBatch(
      [{ key: "paid-vercel-dev", max: 20, windowMs: 60_000, failClosed: true }],
      { VERCEL: "1", VERCEL_ENV: "development" },
      undefined,
      17_000_000,
    );
    expect(r.limited).toBe(false);
    expect(r.unavailable).toBeUndefined();
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("default (no failClosed) still degrades to per-instance limiting on a store error", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const store = failingStore();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    // The contract the cheap read endpoints (consensus reads, contribute stats,
    // backlog) depend on: an Upstash outage must not take them down.
    const spec = [{ key: "cheap-read", max: 1, windowMs: 60_000 }];
    const [first] = await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, 18_000_000);
    const [second] = await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, 18_000_000);
    expect(first.limited).toBe(false);
    expect(second.limited).toBe(true);
    expect(second.unavailable).toBeUndefined();
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

// ── Degraded ceiling ────────────────────────────────────────────────────────
// A store outage used to be binary for `failClosed` callers: refuse everything.
// On 2026-09-08 that took /api/chat and /api/mcp down completely — the Upstash
// endpoint stopped answering ("fetch failed") and every turn came back
// `rate_limited` for ~21h. `degradedMax` is the middle ground: keep serving
// under a much tighter per-isolate ceiling, so spend stays bounded without a
// self-inflicted outage of the platform's flagship surface.

test("degradedMax: a store error serves under the tight per-isolate ceiling instead of refusing", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const store = failingStore();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const spec = [{ key: "paid-degraded", max: 20, windowMs: 60_000, failClosed: true, degradedMax: 2 }];
    const [first] = await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, 19_000_000);
    const [second] = await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, 19_000_000);
    expect(first.limited).toBe(false);
    expect(first.unavailable).toBeUndefined();
    expect(second.limited).toBe(false);
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("degradedMax: past the tight ceiling it refuses, and says the store is unavailable (not that you flooded)", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const store = failingStore();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const spec = [{ key: "paid-degraded-over", max: 20, windowMs: 60_000, failClosed: true, degradedMax: 1 }];
    await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, 20_000_000);
    const [over] = await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, 20_000_000);
    expect(over.limited).toBe(true);
    expect(over.unavailable).toBe(true);
    expect(over.retryAfter).toBeGreaterThan(0);
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("degradedMax does not spend the normal per-isolate bucket of the same key", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const store = failingStore();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    // The same key charged degraded (fail-closed) and normally (fail-open): the
    // two ceilings are different numbers, so they must not share one counter.
    const t = 21_000_000;
    await rateLimitBatch(
      [{ key: "shared-key", max: 20, windowMs: 60_000, failClosed: true, degradedMax: 1 }],
      CONFIGURED,
      store.fetchImpl,
      t,
    );
    const [cheap] = await rateLimitBatch(
      [{ key: "shared-key", max: 1, windowMs: 60_000 }],
      CONFIGURED,
      store.fetchImpl,
      t,
    );
    expect(cheap.limited).toBe(false);
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("RATE_LIMIT_REQUIRE_STORE=1 overrides degradedMax: the strict operator still gets a hard refusal", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const store = failingStore();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const [r] = await rateLimitBatch(
      [{ key: "paid-strict", max: 20, windowMs: 60_000, failClosed: true, degradedMax: 5 }],
      { ...CONFIGURED, VERCEL: "1", RATE_LIMIT_REQUIRE_STORE: "1" },
      store.fetchImpl,
      22_000_000,
    );
    expect(r.limited).toBe(true);
    expect(r.unavailable).toBe(true);
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

test("degradedMax applies while the breaker is open too (no round trip, still served)", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const store = failingStore();
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const t0 = 23_000_000;
    const spec = [{ key: "paid-degraded-breaker", max: 20, windowMs: 60_000, failClosed: true, degradedMax: 50 }];
    for (let i = 0; i < 5; i++) await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, t0);
    const before = store.calls();
    const [r] = await rateLimitBatch(spec, CONFIGURED, store.fetchImpl, t0 + 1_000);
    expect(r.limited).toBe(false);
    expect(store.calls()).toBe(before); // breaker open: no round trip at all
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

// "fetch failed" alone is unactionable — it is undici's wrapper for DNS failure,
// connection refused, TLS error and connect timeout alike, and the operator has
// to know WHICH to fix the store. The transport code rides in `cause.code`; the
// cause MESSAGE stays out of the log because it carries the store hostname.
test("a transport failure logs the cause code, never the cause message", async () => {
  resetDefaultLimiter();
  resetRateLimitWarnings();
  resetRateLimitBreaker();
  const fetchImpl = async () => {
    throw Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("getaddrinfo ENOTFOUND secret-host.upstash.io"), { code: "ENOTFOUND" }),
    });
  };
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    await rateLimitBatch([{ key: "cause-code", max: 20, windowMs: 60_000 }], CONFIGURED, fetchImpl, 24_000_000);
    const line = warn.mock.calls.map((c) => String(c[0])).find((m) => m.includes("store error")) ?? "";
    expect(line).toContain("fetch failed");
    expect(line).toContain("ENOTFOUND");
    expect(line).not.toContain("secret-host.upstash.io");
  } finally {
    warn.mockRestore();
    resetDefaultLimiter();
    resetRateLimitWarnings();
    resetRateLimitBreaker();
  }
});

// The health probe exists because GET /api/chat reported ok:true for 21 hours
// while every POST was refused. Store health has to be observable without
// waiting for a user to hit the broken path.
test("probeRateLimitStore reports an unconfigured store without calling anything", async () => {
  let called = false;
  const r = await probeRateLimitStore({}, async () => {
    called = true;
    return { ok: true, status: 200, json: async () => ({ result: "PONG" }) };
  });
  expect(r.configured).toBe(false);
  expect(r.reachable).toBe(false);
  expect(called).toBe(false);
});

test("probeRateLimitStore reports a reachable store", async () => {
  resetRateLimitStoreProbe();
  const r = await probeRateLimitStore(CONFIGURED, async () => ({
    ok: true,
    status: 200,
    json: async () => ({ result: "PONG" }),
  }));
  expect(r.configured).toBe(true);
  expect(r.reachable).toBe(true);
  expect(r.error).toBeUndefined();
});

test("probeRateLimitStore surfaces the transport code and no hostname when the store is down", async () => {
  resetRateLimitStoreProbe();
  const r = await probeRateLimitStore(CONFIGURED, async () => {
    throw Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("connect ECONNREFUSED secret-host.upstash.io:443"), { code: "ECONNREFUSED" }),
    });
  });
  expect(r.configured).toBe(true);
  expect(r.reachable).toBe(false);
  expect(r.error).toContain("ECONNREFUSED");
  expect(r.error).not.toContain("secret-host.upstash.io");
});

// A health endpoint is the one URL that gets polled on a schedule. Un-cached,
// every uptime check is another round trip to the store that may already be the
// failing component — and each costs up to the 2s timeout while it is down.
test("probeRateLimitStore caches within the TTL, then re-probes after it", async () => {
  resetRateLimitStoreProbe();
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: true, status: 200, json: async () => ({ result: "PONG" }) };
  };
  const t0 = 30_000_000;
  await probeRateLimitStore(CONFIGURED, fetchImpl, 2_000, t0);
  await probeRateLimitStore(CONFIGURED, fetchImpl, 2_000, t0 + 1_000);
  await probeRateLimitStore(CONFIGURED, fetchImpl, 2_000, t0 + 9_999);
  expect(calls).toBe(1);
  // The TTL stays short on purpose: a stale "still down" after the store came
  // back is a worse answer than one extra round trip.
  await probeRateLimitStore(CONFIGURED, fetchImpl, 2_000, t0 + 10_001);
  expect(calls).toBe(2);
});

test("probeRateLimitStore collapses concurrent probes into ONE round trip", async () => {
  resetRateLimitStoreProbe();
  let calls = 0;
  let release: (() => void) | undefined;
  const gate = new Promise<void>((r) => (release = r));
  const fetchImpl = async () => {
    calls += 1;
    await gate;
    return { ok: true, status: 200, json: async () => ({ result: "PONG" }) };
  };
  const t = 31_000_000;
  // A monitor produces simultaneous requests, which a TTL alone does nothing
  // about: without in-flight sharing all three would be in the store at once.
  const all = Promise.all([
    probeRateLimitStore(CONFIGURED, fetchImpl, 2_000, t),
    probeRateLimitStore(CONFIGURED, fetchImpl, 2_000, t),
    probeRateLimitStore(CONFIGURED, fetchImpl, 2_000, t),
  ]);
  release!();
  const results = await all;
  expect(calls).toBe(1);
  for (const r of results) expect(r.reachable).toBe(true);
});

test("an unconfigured store neither reads nor writes the probe cache", async () => {
  resetRateLimitStoreProbe();
  // Prime the cache with a reachable verdict, then ask about a deployment that
  // has no store at all: it must answer from its own env, not the cached one.
  await probeRateLimitStore(CONFIGURED, async () => ({
    ok: true,
    status: 200,
    json: async () => ({ result: "PONG" }),
  }));
  const r = await probeRateLimitStore({}, async () => ({
    ok: true,
    status: 200,
    json: async () => ({ result: "PONG" }),
  }));
  expect(r.configured).toBe(false);
  expect(r.reachable).toBe(false);
});
