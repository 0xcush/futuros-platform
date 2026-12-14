// Window-counter store: memory semantics, the Upstash pipeline contract, and
// the never-throw fallback wrapper.

import { test, expect } from "bun:test";
import {
  createMemoryScrapeStore,
  createUpstashScrapeStore,
  scrapeStore,
  type RecordInput,
} from "./store.js";

const WINDOW = 600_000;
const T0 = 1_700_000_000_000; // aligned enough; windowStart = T0 - T0 % WINDOW

function input(partial: Partial<RecordInput>): RecordInput {
  return { ip: "203.0.113.7", windowMs: WINDOW, now: T0, ...partial };
}

test("memory: distinct set members count once, counters accumulate", async () => {
  const store = createMemoryScrapeStore();
  const a = await store.record(input({ set: { kind: "pages", member: "/atlas" } }));
  expect(a.prev.pages).toBe(0); // first insert straddles the 0→1 crossing
  expect(a.counts.pages).toBe(1);

  const dup = await store.record(input({ set: { kind: "pages", member: "/atlas" } }));
  expect(dup.counts.pages).toBe(1);
  expect(dup.prev.pages).toBe(1); // duplicate: prev === counts, no crossing
  expect(dup.prev).toEqual(dup.counts);

  const b = await store.record(input({ set: { kind: "pages", member: "/mercados" }, counters: ["notable"] }));
  expect(b.counts.pages).toBe(2);
  expect(b.counts.notable).toBe(1);

  const c = await store.record(input({ counters: ["mcp", "notable"] }));
  expect(c.counts.mcp).toBe(1);
  expect(c.counts.notable).toBe(2);
  expect(c.counts.pages).toBe(2); // full window state on every record
});

test("memory: a new window starts clean, expired entries vanish", async () => {
  const store = createMemoryScrapeStore();
  await store.record(input({ set: { kind: "api", member: "/api/v1/index.json" } }));
  const nextWindow = await store.record(
    input({ now: T0 + WINDOW * 2 + 1, set: { kind: "api", member: "/api/v1/index.json" } }),
  );
  expect(nextWindow.counts.apiFiles).toBe(1);
  expect(nextWindow.prev.apiFiles).toBe(0); // fresh window: the member is new again
});

test("memory: ips do not share windows", async () => {
  const store = createMemoryScrapeStore();
  await store.record(input({ set: { kind: "data", member: "/data/x.json" } }));
  const other = await store.record(input({ ip: "198.51.100.9", set: { kind: "data", member: "/data/x.json" } }));
  expect(other.counts.dataFiles).toBe(1);
  expect(other.prev.dataFiles).toBe(0); // the other ip never saw this member
});

test("memory: markOnce is true exactly once per ttl", async () => {
  const store = createMemoryScrapeStore();
  expect(await store.markOnce("ai_copy:203.0.113.7", 3600, T0)).toBe(true);
  expect(await store.markOnce("ai_copy:203.0.113.7", 3600, T0 + 1000)).toBe(false);
  expect(await store.markOnce("ai_copy:203.0.113.7", 3600, T0 + 3_600_001)).toBe(true);
  expect(await store.markOnce("tripwire:203.0.113.7", 3600, T0)).toBe(true); // different key
});

// ————— Upstash pipeline contract —————

interface Captured {
  url: string;
  body: unknown[][];
}

function fakePipelineFetch(responder: (commands: unknown[][]) => unknown[]) {
  const calls: Captured[] = [];
  const fetchImpl = async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as unknown[][];
    calls.push({ url, body });
    const results = responder(body);
    return { ok: true, status: 200, json: async () => results };
  };
  return { calls, fetchImpl };
}

const REST = { url: "https://fake.upstash.io", token: "tok" };

test("upstash: one pipeline per record — pre-SCARD, writes with EXPIRE NX, then the seven reads", async () => {
  // Stateful responder: the FIRST SCARD (the pre-SADD read) returns 4, the
  // trailing SCARDs return 7 — proving `prev` comes from the pre-read.
  let scards = 0;
  const { calls, fetchImpl } = fakePipelineFetch((commands) =>
    commands.map((cmd) => {
      const op = String(cmd[0]);
      if (op === "SCARD") return { result: scards++ === 0 ? 4 : 7 };
      if (op === "SADD") return { result: 1 };
      if (op === "INCR") return { result: 3 };
      if (op === "EXPIRE") return { result: 1 };
      return { result: "2" }; // GET counters come back as strings
    }),
  );
  const store = createUpstashScrapeStore(REST, fetchImpl);
  const res = await store.record(input({ set: { kind: "pages", member: "/atlas" }, counters: ["notable"] }));

  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toBe("https://fake.upstash.io/pipeline");
  const ops = calls[0]!.body.map((c) => String(c[0]));
  expect(ops).toEqual([
    "SCARD", "SADD", "EXPIRE", "INCR", "EXPIRE",
    "SCARD", "SCARD", "SCARD", "GET", "GET", "GET", "GET",
  ]);
  // Every write is paired with a self-healing EXPIRE…NX.
  for (const cmd of calls[0]!.body.filter((c) => c[0] === "EXPIRE")) expect(cmd[3]).toBe("NX");
  // Keys carry the window-aligned prefix; the pre-SCARD targets the touched set.
  const windowStart = T0 - (T0 % WINDOW);
  expect(String(calls[0]!.body[0]![1])).toBe(`sc:${windowStart}:203.0.113.7:pages`);
  // The 7th read is the tripwire counter.
  expect(calls[0]!.body[11]).toEqual(["GET", `sc:${windowStart}:203.0.113.7:tripwire`]);

  // Touched set: prev from the pre-SADD SCARD (4), counts from the trailing SCARD (7).
  expect(res.prev.pages).toBe(4);
  expect(res.counts.pages).toBe(7);
  // Touched counter: prev = own INCR return − 1; the INCR return (3) wins over
  // the lower trailing GET ("2").
  expect(res.prev.notable).toBe(2);
  expect(res.counts.notable).toBe(3);
  // Untouched fields: prev === counts (this request can't cross them).
  expect(res.counts).toEqual({ pages: 7, apiFiles: 7, dataFiles: 7, mcp: 2, bulk: 2, notable: 3, tripwire: 2 });
  expect(res.prev).toEqual({ pages: 4, apiFiles: 7, dataFiles: 7, mcp: 2, bulk: 2, notable: 2, tripwire: 2 });
  expect(res.windowStart).toBe(windowStart);
});

test("upstash: duplicate member (SADD→0) shows prev === counts — no crossing possible", async () => {
  const { fetchImpl } = fakePipelineFetch((commands) =>
    commands.map((cmd) => ({ result: cmd[0] === "SADD" ? 0 : cmd[0] === "SCARD" ? 4 : 1 })),
  );
  const store = createUpstashScrapeStore(REST, fetchImpl);
  const res = await store.record(input({ set: { kind: "api", member: "/api/v1/index.json" } }));
  expect(res.prev.apiFiles).toBe(4);
  expect(res.counts.apiFiles).toBe(4);
  expect(res.prev).toEqual(res.counts);
});

test("upstash: markOnce maps SET…NX to a boolean", async () => {
  const { calls, fetchImpl } = fakePipelineFetch(() => [{ result: "OK" }]);
  const store = createUpstashScrapeStore(REST, fetchImpl);
  expect(await store.markOnce("ai_copy:1.2.3.4", 21600, T0)).toBe(true);
  expect(calls[0]!.body[0]).toEqual(["SET", "sc:once:ai_copy:1.2.3.4", "1", "EX", 21600, "NX"]);

  const { fetchImpl: nullFetch } = fakePipelineFetch(() => [{ result: null }]);
  const dup = createUpstashScrapeStore(REST, nullFetch);
  expect(await dup.markOnce("ai_copy:1.2.3.4", 21600, T0)).toBe(false);
});

test("upstash: EXPIRE errors are lenient — record still resolves; other errors reject", async () => {
  // An {error} on every EXPIRE must not throw: the SADD/INCR writes already
  // landed server-side, so record() resolves with the real counts.
  const { fetchImpl } = fakePipelineFetch((commands) =>
    commands.map((cmd) => {
      const op = String(cmd[0]);
      if (op === "EXPIRE") return { error: "ERR some" };
      if (op === "SADD") return { result: 1 };
      if (op === "INCR") return { result: 1 };
      if (op === "SCARD") return { result: 2 };
      return { result: null }; // GET on a fresh counter
    }),
  );
  const store = createUpstashScrapeStore(REST, fetchImpl);
  const res = await store.record(input({ set: { kind: "pages", member: "/atlas" }, counters: ["notable"] }));
  expect(res.counts.pages).toBe(2);
  expect(res.counts.notable).toBe(1); // the INCR return survives the null GET

  // Leniency is EXPIRE-only: an error on the SADD still rejects…
  const { fetchImpl: sadFetch } = fakePipelineFetch((commands) =>
    commands.map((cmd) => (cmd[0] === "SADD" ? { error: "WRONGTYPE" } : { result: 1 })),
  );
  const sadStore = createUpstashScrapeStore(REST, sadFetch);
  await expect(sadStore.record(input({ set: { kind: "pages", member: "/atlas" } }))).rejects.toThrow("WRONGTYPE");

  // …and so does an error on a read.
  const { fetchImpl: readFetch } = fakePipelineFetch((commands) =>
    commands.map((cmd) => (cmd[0] === "GET" ? { error: "ERR read" } : { result: 1 })),
  );
  const readStore = createUpstashScrapeStore(REST, readFetch);
  await expect(readStore.record(input({ set: { kind: "pages", member: "/atlas" } }))).rejects.toThrow("ERR read");
});

test("upstash: store errors throw (the wrapper handles fallback)", async () => {
  const boom = async () => ({ ok: false, status: 500, json: async () => [] });
  const store = createUpstashScrapeStore(REST, boom);
  await expect(store.record(input({ counters: ["mcp"] }))).rejects.toThrow("HTTP 500");

  const { fetchImpl } = fakePipelineFetch((commands) => commands.map(() => ({ error: "WRONGTYPE" })));
  const bad = createUpstashScrapeStore(REST, fetchImpl);
  await expect(bad.record(input({ counters: ["mcp"] }))).rejects.toThrow("WRONGTYPE");
});

test("scrapeStore: dedicated SCRAPE_REDIS_* env wins over the shared KV, trailing slash trimmed", async () => {
  const { calls, fetchImpl } = fakePipelineFetch((commands) => commands.map(() => ({ result: 1 })));
  const store = scrapeStore(
    {
      KV_REST_API_URL: "https://shared.upstash.io",
      KV_REST_API_TOKEN: "ktok",
      SCRAPE_REDIS_REST_URL: "https://dedicated.example/",
      SCRAPE_REDIS_REST_TOKEN: "dtok",
    },
    fetchImpl as never,
  );
  await store.record(input({ counters: ["mcp"] }));
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toBe("https://dedicated.example/pipeline");
});

test("scrapeStore: configured-but-broken Redis degrades to memory without throwing", async () => {
  const env = { KV_REST_API_URL: "https://fake.upstash.io", KV_REST_API_TOKEN: "tok" };
  const failing = async () => {
    throw new Error("network down");
  };
  const store = scrapeStore(env, failing as never);
  const res = await store.record(input({ set: { kind: "pages", member: "/atlas" } }));
  expect(res.counts.pages).toBe(1); // served by the memory fallback
  expect(await store.markOnce("k", 60, T0)).toBe(true);
});

test("scrapeStore: unconfigured env uses the shared memory store", async () => {
  const store = scrapeStore({});
  const res = await store.record(input({ ip: "192.0.2.55", counters: ["bulk"] }));
  expect(res.counts.bulk).toBeGreaterThanOrEqual(1);
});

test("scrapeStore: circuit breaker stops hitting a failing shared store, re-probes after cooldown", async () => {
  // Use a timestamp far in the PAST so the breaker's module-global open-until can't
  // shadow other tests (which use a ~2023 T0). windowStart math is unaffected.
  const TB = 1_000_000;
  const env = { KV_REST_API_URL: "https://fake.upstash.io", KV_REST_API_TOKEN: "tok" };
  let upstashCalls = 0;
  const failing = async () => {
    upstashCalls++;
    throw new Error("network down");
  };
  const store = scrapeStore(env, failing as never);

  // Enough consecutive errors to trip the breaker regardless of residual module state.
  for (let i = 0; i < 8; i++) await store.record(input({ now: TB, counters: ["mcp"] }));
  const callsAtOpen = upstashCalls; // attempts stopped once the breaker opened

  // Breaker OPEN: a request inside the cooldown must not touch Upstash at all.
  const during = await store.record(input({ now: TB + 1_000, counters: ["mcp"] }));
  expect(upstashCalls).toBe(callsAtOpen);
  expect(during.counts.mcp).toBeGreaterThanOrEqual(1); // still observed, from memory

  // After the cooldown it probes Upstash again (one fresh attempt, then re-degrades).
  await store.record(input({ now: TB + 31_000, counters: ["mcp"] }));
  expect(upstashCalls).toBe(callsAtOpen + 1);
});
