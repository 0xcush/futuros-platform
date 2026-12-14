// Login throttles, on top of the shared rate-limit kit:
//   • OTP sends: 5 per email per hour + 20 per IP per hour, fail-closed with a
//     tight per-isolate degraded ceiling when Upstash is configured but down
//     (the 2026-09-08 lesson: a store outage must not be a product outage).
//   • Magic-link token creation: 20 per IP per hour (sends nothing itself).
//   • Signups: 10 new accounts per IP per day.
//   • Failed verifications: 10 per IP per 15 min, in a dedicated counter
//     because the kit cannot read a bucket without charging it.
// Email buckets are keyed by a peppered hash of the canonical address so no
// address ever appears in the shared Redis keyspace.
import { createHash } from "node:crypto";
import { canonicalEmail } from "../alerts/subscribe.js";
import { rateLimitBatch, type RateLimitResult } from "../http/rate-limit.js";
import type { Env } from "./env.js";
import { redisPipeline, redisStoreFromEnv, type RedisFetch } from "./redis.js";

export const OTP_SEND_PER_EMAIL = { max: 5, windowMs: 60 * 60 * 1000, degradedMax: 2 } as const;
export const OTP_SEND_PER_IP = { max: 20, windowMs: 60 * 60 * 1000, degradedMax: 5 } as const;
export const MAGIC_SEND_PER_IP = { max: 20, windowMs: 60 * 60 * 1000, degradedMax: 5 } as const;
export const SIGNUP_PER_IP = { max: 10, windowMs: 24 * 60 * 60 * 1000, degradedMax: 3 } as const;
export const VERIFY_FAIL_PER_IP = { max: 10, windowMs: 15 * 60 * 1000 } as const;

export type ThrottleVerdict =
  | { allowed: true; degraded: boolean }
  | { allowed: false; reason: "email" | "ip" | "unavailable"; retryAfter: number };

export function emailBucketKey(email: string, env: Env): string {
  const pepper = env.BETTER_AUTH_SECRET?.trim() || env.RATE_LIMIT_KEY_SALT?.trim() || "futuros-auth-dev";
  return createHash("sha256").update(`${pepper}:${canonicalEmail(email)}`).digest("hex").slice(0, 32);
}

type Dimension = "email" | "ip";

function verdictOf(results: Array<[Dimension, RateLimitResult]>): ThrottleVerdict {
  for (const [dimension, r] of results) {
    if (r.limited) return { allowed: false, reason: r.unavailable ? "unavailable" : dimension, retryAfter: r.retryAfter };
  }
  return { allowed: true, degraded: results.some(([, r]) => r.degraded === true) };
}

export async function checkOtpSend(
  input: { email: string; ip: string },
  env: Env = process.env,
  fetchImpl?: RedisFetch,
  now: number = Date.now(),
): Promise<ThrottleVerdict> {
  const [byEmail, byIp] = await rateLimitBatch(
    [
      { key: `auth:otp:email:${emailBucketKey(input.email, env)}`, ...OTP_SEND_PER_EMAIL, failClosed: true },
      { key: `auth:otp:ip:${input.ip}`, ...OTP_SEND_PER_IP, failClosed: true },
    ],
    env,
    fetchImpl as Parameters<typeof rateLimitBatch>[2],
    now,
  );
  return verdictOf([
    ["email", byEmail!],
    ["ip", byIp!],
  ]);
}

export async function checkMagicSend(
  input: { ip: string },
  env: Env = process.env,
  fetchImpl?: RedisFetch,
  now: number = Date.now(),
): Promise<ThrottleVerdict> {
  const [byIp] = await rateLimitBatch(
    [{ key: `auth:magic:ip:${input.ip}`, ...MAGIC_SEND_PER_IP, failClosed: true }],
    env,
    fetchImpl as Parameters<typeof rateLimitBatch>[2],
    now,
  );
  return verdictOf([["ip", byIp!]]);
}

export async function checkSignup(
  input: { ip: string },
  env: Env = process.env,
  fetchImpl?: RedisFetch,
  now: number = Date.now(),
): Promise<ThrottleVerdict> {
  const [byIp] = await rateLimitBatch(
    [{ key: `auth:signup:ip:${input.ip}`, ...SIGNUP_PER_IP, failClosed: true }],
    env,
    fetchImpl as Parameters<typeof rateLimitBatch>[2],
    now,
  );
  return verdictOf([["ip", byIp!]]);
}

// ---- failed-verification counter -------------------------------------------

const FAIL_KEY_PREFIX = "auth:otpfail:ip:";
const MEMORY_MAX_ENTRIES = 50_000;
const failMemory = new Map<string, { count: number; expiresAt: number }>();

function memoryBucket(key: string, now: number): { count: number; expiresAt: number } | undefined {
  const b = failMemory.get(key);
  if (b && b.expiresAt <= now) {
    failMemory.delete(key);
    return undefined;
  }
  return b;
}

function memoryIncrement(key: string, now: number): number {
  if (failMemory.size >= MEMORY_MAX_ENTRIES) {
    for (const [k, v] of failMemory) {
      if (failMemory.size < MEMORY_MAX_ENTRIES) break;
      if (v.expiresAt <= now) failMemory.delete(k);
    }
    while (failMemory.size >= MEMORY_MAX_ENTRIES) {
      const oldest = failMemory.keys().next().value;
      if (oldest === undefined) break;
      failMemory.delete(oldest);
    }
  }
  const b = memoryBucket(key, now);
  if (!b) {
    failMemory.set(key, { count: 1, expiresAt: now + VERIFY_FAIL_PER_IP.windowMs });
    return 1;
  }
  b.count += 1;
  return b.count;
}

/** INCR the failure counter for `ip` (TTL set once per window). Returns the new
 *  count. Falls back to per-isolate memory when the store is unset or failing. */
export async function recordVerifyFailure(
  ip: string,
  env: Env = process.env,
  fetchImpl?: RedisFetch,
  now: number = Date.now(),
): Promise<number> {
  const key = `${FAIL_KEY_PREFIX}${ip}`;
  const store = redisStoreFromEnv(env);
  if (store) {
    try {
      const [count] = await redisPipeline(
        store,
        [
          ["INCR", key],
          ["EXPIRE", key, Math.ceil(VERIFY_FAIL_PER_IP.windowMs / 1000), "NX"],
        ],
        fetchImpl,
      );
      const n = Number(count);
      if (Number.isFinite(n)) return n;
    } catch (e) {
      console.warn("[auth] otpfail counter store error; counting per-instance:", e instanceof Error ? e.message : String(e));
    }
  }
  return memoryIncrement(key, now);
}

export async function verifyFailuresExceeded(
  ip: string,
  env: Env = process.env,
  fetchImpl?: RedisFetch,
  now: number = Date.now(),
): Promise<boolean> {
  const key = `${FAIL_KEY_PREFIX}${ip}`;
  const store = redisStoreFromEnv(env);
  if (store) {
    try {
      const [raw] = await redisPipeline(store, [["GET", key]], fetchImpl);
      const n = raw === null || raw === undefined ? 0 : Number(raw);
      if (Number.isFinite(n)) return n >= VERIFY_FAIL_PER_IP.max;
    } catch {
      /* fall through to memory */
    }
  }
  return (memoryBucket(key, now)?.count ?? 0) >= VERIFY_FAIL_PER_IP.max;
}

/** Test hook. */
export function resetAuthThrottleMemory(): void {
  failMemory.clear();
}
