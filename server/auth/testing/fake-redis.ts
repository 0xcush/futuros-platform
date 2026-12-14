// In-memory Upstash REST fake for bun tests. Understands the commands the auth
// modules and server/http/rate-limit.ts send (single command or /pipeline),
// with an injectable clock so TTLs are deterministic. Never imported by
// runtime code.
import type { RedisCommand, RedisFetch } from "../redis.js";

export interface FakeRedis {
  store: Map<string, { value: string; expiresAt: number | null }>;
  calls: RedisCommand[][];
  fetchImpl: RedisFetch;
  /** Make the next `n` fetches throw "fetch failed". */
  failNext(n: number): void;
  setNow(ms: number): void;
  env: { UPSTASH_REDIS_REST_URL: string; UPSTASH_REDIS_REST_TOKEN: string };
}

export function fakeRedis(startNow = 1_700_000_000_000): FakeRedis {
  const store = new Map<string, { value: string; expiresAt: number | null }>();
  const calls: RedisCommand[][] = [];
  let now = startNow;
  let failures = 0;

  const live = (k: string) => {
    const e = store.get(k);
    if (!e) return undefined;
    if (e.expiresAt !== null && e.expiresAt <= now) {
      store.delete(k);
      return undefined;
    }
    return e;
  };

  const exec = (cmd: RedisCommand): unknown => {
    const op = String(cmd[0]).toUpperCase();
    const k = String(cmd[1]);
    switch (op) {
      case "PING":
        return "PONG";
      case "GET":
        return live(k)?.value ?? null;
      case "SET": {
        const ex = cmd[3] !== undefined && String(cmd[3]).toUpperCase() === "EX" ? Number(cmd[4]) : null;
        store.set(k, { value: String(cmd[2]), expiresAt: ex ? now + ex * 1000 : null });
        return "OK";
      }
      case "DEL":
        return store.delete(k) ? 1 : 0;
      case "INCR": {
        const e = live(k);
        const n = (e ? Number(e.value) : 0) + 1;
        store.set(k, { value: String(n), expiresAt: e?.expiresAt ?? null });
        return n;
      }
      case "EXPIRE": {
        const e = live(k);
        if (!e) return 0;
        const nx = cmd[3] !== undefined && String(cmd[3]).toUpperCase() === "NX";
        if (nx && e.expiresAt !== null) return 0;
        e.expiresAt = now + Number(cmd[2]) * 1000;
        return 1;
      }
      case "PTTL": {
        const e = live(k);
        if (!e) return -2;
        if (e.expiresAt === null) return -1;
        return e.expiresAt - now;
      }
      default:
        throw new Error(`fake-redis: unsupported command ${op}`);
    }
  };

  const fetchImpl: RedisFetch = async (url, init) => {
    if (failures > 0) {
      failures--;
      throw new Error("fetch failed");
    }
    const body = JSON.parse(init.body) as RedisCommand | RedisCommand[];
    if (url.endsWith("/pipeline")) {
      const cmds = body as RedisCommand[];
      calls.push(cmds);
      const results = cmds.map((c) => ({ result: exec(c) }));
      return { ok: true, status: 200, json: async () => results };
    }
    const single = body as RedisCommand;
    calls.push([single]);
    const result = exec(single);
    return { ok: true, status: 200, json: async () => ({ result }) };
  };

  return {
    store,
    calls,
    fetchImpl,
    failNext: (n) => {
      failures = n;
    },
    setNow: (ms) => {
      now = ms;
    },
    env: { UPSTASH_REDIS_REST_URL: "https://fake.upstash.io", UPSTASH_REDIS_REST_TOKEN: "tok" },
  };
}
