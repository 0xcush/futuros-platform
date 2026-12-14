import { beforeEach, describe, expect, test } from "bun:test";
import { resetDefaultLimiter, resetRateLimitBreaker, resetRateLimitWarnings } from "../http/rate-limit.js";
import { fakeRedis } from "./testing/fake-redis.js";
import {
  OTP_SEND_PER_EMAIL,
  OTP_SEND_PER_IP,
  VERIFY_FAIL_PER_IP,
  checkMagicSend,
  checkOtpSend,
  checkSignup,
  emailBucketKey,
  recordVerifyFailure,
  resetAuthThrottleMemory,
  verifyFailuresExceeded,
} from "./throttle.js";

const SECRET = "0123456789abcdef0123456789abcdef";
const T0 = 1_700_000_000_000;

beforeEach(() => {
  resetDefaultLimiter();
  resetRateLimitBreaker();
  resetRateLimitWarnings();
  resetAuthThrottleMemory();
});

describe("emailBucketKey", () => {
  test("collapses case, whitespace and +tags; is peppered; never contains the address", () => {
    const env = { BETTER_AUTH_SECRET: SECRET };
    const a = emailBucketKey(" Ana+promo@Example.COM ", env);
    expect(a).toBe(emailBucketKey("ana@example.com", env));
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toContain("ana");
    expect(emailBucketKey("ana@example.com", { BETTER_AUTH_SECRET: SECRET + "x" })).not.toBe(a);
    expect(emailBucketKey("ana@example.com", env)).not.toBe(emailBucketKey("bob@example.com", env));
  });
});

describe("checkOtpSend with a healthy store", () => {
  test("5 per email per hour, then refused with reason email", async () => {
    const r = fakeRedis(T0);
    const env = { ...r.env, BETTER_AUTH_SECRET: SECRET };
    for (let i = 0; i < OTP_SEND_PER_EMAIL.max; i++) {
      const v = await checkOtpSend({ email: `Ana+${i}@example.com`, ip: `10.0.0.${i}` }, env, r.fetchImpl, T0);
      expect(v.allowed, `send ${i + 1}`).toBe(true);
    }
    const sixth = await checkOtpSend({ email: "ana@example.com", ip: "10.0.0.99" }, env, r.fetchImpl, T0);
    expect(sixth.allowed).toBe(false);
    if (!sixth.allowed) {
      expect(sixth.reason).toBe("email");
      expect(sixth.retryAfter).toBeGreaterThan(0);
      expect(sixth.retryAfter).toBeLessThanOrEqual(3600);
    }
    const keys = [...r.store.keys()];
    expect(keys.some((k) => k.startsWith("rl:auth:otp:email:"))).toBe(true);
    expect(keys.some((k) => k.includes("ana"))).toBe(false);
  });

  test("20 per IP per hour across many emails, then refused with reason ip", async () => {
    const r = fakeRedis(T0);
    const env = { ...r.env, BETTER_AUTH_SECRET: SECRET };
    for (let i = 0; i < OTP_SEND_PER_IP.max; i++) {
      const v = await checkOtpSend({ email: `u${i}@example.com`, ip: "203.0.113.5" }, env, r.fetchImpl, T0);
      expect(v.allowed).toBe(true);
    }
    const v = await checkOtpSend({ email: "u99@example.com", ip: "203.0.113.5" }, env, r.fetchImpl, T0);
    expect(v.allowed).toBe(false);
    if (!v.allowed) expect(v.reason).toBe("ip");
  });

  test("window expiry resets the bucket", async () => {
    const r = fakeRedis(T0);
    const env = { ...r.env, BETTER_AUTH_SECRET: SECRET };
    for (let i = 0; i < OTP_SEND_PER_EMAIL.max; i++) await checkOtpSend({ email: "a@b.co", ip: "1.1.1.1" }, env, r.fetchImpl, T0);
    expect((await checkOtpSend({ email: "a@b.co", ip: "1.1.1.1" }, env, r.fetchImpl, T0)).allowed).toBe(false);
    r.setNow(T0 + OTP_SEND_PER_EMAIL.windowMs + 1);
    expect((await checkOtpSend({ email: "a@b.co", ip: "1.1.1.1" }, env, r.fetchImpl, T0 + OTP_SEND_PER_EMAIL.windowMs + 1)).allowed).toBe(true);
  });
});

describe("store outage keeps OTP sends bounded (review focus 3)", () => {
  test("managed deployment, store throws: degraded ceiling (2 per email), then refused as unavailable", async () => {
    const r = fakeRedis(T0);
    r.failNext(10);
    const env = { ...r.env, BETTER_AUTH_SECRET: SECRET, VERCEL: "1", VERCEL_ENV: "production" };
    const first = await checkOtpSend({ email: "a@b.co", ip: "1.1.1.1" }, env, r.fetchImpl, T0);
    expect(first.allowed).toBe(true);
    if (first.allowed) expect(first.degraded).toBe(true);
    const second = await checkOtpSend({ email: "a@b.co", ip: "1.1.1.1" }, env, r.fetchImpl, T0);
    expect(second.allowed).toBe(true);
    const third = await checkOtpSend({ email: "a@b.co", ip: "1.1.1.1" }, env, r.fetchImpl, T0);
    expect(third.allowed).toBe(false);
    if (!third.allowed) expect(third.reason).toBe("unavailable");
  });

  test("laptop with no store at all: full in-memory ceiling, not degraded", async () => {
    const env = { BETTER_AUTH_SECRET: SECRET };
    for (let i = 0; i < OTP_SEND_PER_EMAIL.max; i++) {
      const v = await checkOtpSend({ email: "a@b.co", ip: "1.1.1.1" }, env, undefined, T0);
      expect(v.allowed).toBe(true);
      if (v.allowed) expect(v.degraded).toBe(false);
    }
    expect((await checkOtpSend({ email: "a@b.co", ip: "1.1.1.1" }, env, undefined, T0)).allowed).toBe(false);
  });
});

describe("magic send + signup", () => {
  test("magic link creation is bounded per IP", async () => {
    const r = fakeRedis(T0);
    const env = { ...r.env, BETTER_AUTH_SECRET: SECRET };
    for (let i = 0; i < 20; i++) expect((await checkMagicSend({ ip: "9.9.9.9" }, env, r.fetchImpl, T0)).allowed).toBe(true);
    expect((await checkMagicSend({ ip: "9.9.9.9" }, env, r.fetchImpl, T0)).allowed).toBe(false);
  });
  test("10 signups per IP per day", async () => {
    const r = fakeRedis(T0);
    const env = { ...r.env, BETTER_AUTH_SECRET: SECRET };
    for (let i = 0; i < 10; i++) expect((await checkSignup({ ip: "9.9.9.9" }, env, r.fetchImpl, T0)).allowed).toBe(true);
    expect((await checkSignup({ ip: "9.9.9.9" }, env, r.fetchImpl, T0)).allowed).toBe(false);
  });
});

describe("failed verification counter", () => {
  test("10 failures in 15 min trip the gate; TTL set once; expiry clears it", async () => {
    const r = fakeRedis(T0);
    const env = { ...r.env };
    for (let i = 1; i <= VERIFY_FAIL_PER_IP.max - 1; i++) {
      expect(await recordVerifyFailure("5.5.5.5", env, r.fetchImpl, T0)).toBe(i);
      expect(await verifyFailuresExceeded("5.5.5.5", env, r.fetchImpl, T0)).toBe(false);
    }
    expect(await recordVerifyFailure("5.5.5.5", env, r.fetchImpl, T0)).toBe(VERIFY_FAIL_PER_IP.max);
    expect(await verifyFailuresExceeded("5.5.5.5", env, r.fetchImpl, T0)).toBe(true);
    expect(await verifyFailuresExceeded("6.6.6.6", env, r.fetchImpl, T0)).toBe(false);
    const entry = r.store.get("auth:otpfail:ip:5.5.5.5")!;
    expect(entry.expiresAt).toBe(T0 + VERIFY_FAIL_PER_IP.windowMs);
    r.setNow(T0 + VERIFY_FAIL_PER_IP.windowMs + 1);
    expect(await verifyFailuresExceeded("5.5.5.5", env, r.fetchImpl, T0 + VERIFY_FAIL_PER_IP.windowMs + 1)).toBe(false);
  });

  test("store down: counts in memory, never throws", async () => {
    const r = fakeRedis(T0);
    r.failNext(100);
    const env = { ...r.env };
    for (let i = 0; i < VERIFY_FAIL_PER_IP.max; i++) await recordVerifyFailure("7.7.7.7", env, r.fetchImpl, T0);
    expect(await verifyFailuresExceeded("7.7.7.7", env, r.fetchImpl, T0)).toBe(true);
  });
});
