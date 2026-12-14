// "One email, two paths": the magicLink plugin and the emailOTP
// plugin each want to send their own mail. In this design the magic-link
// callback sends NOTHING and parks its URL here; the OTP callback, which runs
// in the next request (the client calls /sign-in/magic-link first, then
// /email-otp/send-verification-otp), takes the URL and sends one email with
// both. Redis makes that work across isolates; the memory map is the laptop /
// store-down fallback (same isolate most of the time; a miss just means a
// code-only email, which still logs the user in).
import type { Env } from "./env.js";
import { redisPipeline, redisStoreFromEnv, type RedisFetch } from "./redis.js";

export const MAGIC_STASH_TTL_SEC = 300;
const PREFIX = "auth:magic:";
const MEMORY_MAX_ENTRIES = 10_000;
const memory = new Map<string, { url: string; expiresAt: number }>();

function memorySet(key: string, url: string, now: number): void {
  if (memory.size >= MEMORY_MAX_ENTRIES) {
    for (const [k, v] of memory) if (v.expiresAt <= now) memory.delete(k);
    while (memory.size >= MEMORY_MAX_ENTRIES) {
      const oldest = memory.keys().next().value;
      if (oldest === undefined) break;
      memory.delete(oldest);
    }
  }
  memory.set(key, { url, expiresAt: now + MAGIC_STASH_TTL_SEC * 1000 });
}

function memoryTake(key: string, now: number): string | null {
  const e = memory.get(key);
  if (!e) return null;
  memory.delete(key);
  return e.expiresAt > now ? e.url : null;
}

export async function stashMagicUrl(
  key: string,
  url: string,
  env: Env = process.env,
  fetchImpl?: RedisFetch,
  now: number = Date.now(),
): Promise<void> {
  const store = redisStoreFromEnv(env);
  if (store) {
    try {
      await redisPipeline(store, [["SET", `${PREFIX}${key}`, url, "EX", MAGIC_STASH_TTL_SEC]], fetchImpl);
      return;
    } catch (e) {
      console.warn("[auth] magic stash store error; using memory:", e instanceof Error ? e.message : String(e));
    }
  }
  memorySet(key, url, now);
}

export async function takeMagicUrl(
  key: string,
  env: Env = process.env,
  fetchImpl?: RedisFetch,
  now: number = Date.now(),
): Promise<string | null> {
  const store = redisStoreFromEnv(env);
  if (store) {
    try {
      const [value] = await redisPipeline(store, [["GET", `${PREFIX}${key}`], ["DEL", `${PREFIX}${key}`]], fetchImpl);
      if (typeof value === "string" && value) return value;
    } catch (e) {
      console.warn("[auth] magic stash store error; using memory:", e instanceof Error ? e.message : String(e));
    }
  }
  return memoryTake(key, now);
}

/** Test hook. */
export function resetMagicStashMemory(): void {
  memory.clear();
}
