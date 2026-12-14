import { beforeEach, describe, expect, test } from "bun:test";
import { APIError } from "better-auth/api";
import { resetDefaultLimiter, resetRateLimitBreaker, resetRateLimitWarnings } from "../http/rate-limit.js";
import type { AuditInput } from "./audit.js";
import {
  MAGIC_SEND_PATH,
  OTP_SEND_PATH,
  afterAuthRequest,
  beforeAuthRequest,
  beforeUserCreate,
  emailFromBody,
  isFailedAuthResponse,
} from "./hooks.js";
import { fakeRedis } from "./testing/fake-redis.js";
import { resetAuthThrottleMemory } from "./throttle.js";

const SECRET = "0123456789abcdef0123456789abcdef";
const T0 = 1_700_000_000_000;

function deps(extraEnv: Record<string, string> = {}) {
  const r = fakeRedis(T0);
  const audits: AuditInput[] = [];
  return {
    r,
    audits,
    deps: {
      env: { ...r.env, BETTER_AUTH_SECRET: SECRET, ...extraEnv },
      audit: async (i: AuditInput) => {
        audits.push(i);
      },
      fetchImpl: r.fetchImpl,
      now: () => T0,
    },
  };
}

beforeEach(() => {
  resetDefaultLimiter();
  resetRateLimitBreaker();
  resetRateLimitWarnings();
  resetAuthThrottleMemory();
});

test("emailFromBody", () => {
  expect(emailFromBody({ email: " Ana@X.io " })).toBe("ana@x.io");
  expect(emailFromBody({ email: 3 })).toBeNull();
  expect(emailFromBody(null)).toBeNull();
});

describe("beforeAuthRequest", () => {
  test("send-otp: disposable domain is refused with EMAIL_DOMAIN_BLOCKED and audited", async () => {
    const d = deps();
    const v = await beforeAuthRequest({ path: OTP_SEND_PATH, body: { email: "x@mailinator.com" }, ip: "1.1.1.1" }, d.deps);
    expect(v).toEqual({
      ok: false,
      status: "BAD_REQUEST",
      code: "EMAIL_DOMAIN_BLOCKED",
      message: "This email domain is not accepted.",
    });
    expect(d.audits.map((a) => a.action)).toEqual(["signup_blocked"]);
    expect(JSON.stringify(d.audits)).not.toContain("mailinator");
  });

  test("send-otp: sixth send for one mailbox is AUTH_THROTTLED and audited, message generic", async () => {
    const d = deps();
    for (let i = 0; i < 5; i++) {
      const v = await beforeAuthRequest({ path: OTP_SEND_PATH, body: { email: "ana@example.org" }, ip: `10.0.0.${i}` }, d.deps);
      expect(v.ok).toBe(true);
    }
    const v = await beforeAuthRequest({ path: OTP_SEND_PATH, body: { email: "ANA@example.org" }, ip: "10.0.0.9" }, d.deps);
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.status).toBe("TOO_MANY_REQUESTS");
      expect(v.code).toBe("AUTH_THROTTLED");
      expect(v.message).toBe("Too many attempts. Try again later.");
    }
    expect(d.audits.at(-1)?.action).toBe("throttled");
    expect(d.audits.at(-1)?.target).toBe(OTP_SEND_PATH);
  });

  test("magic-link creation is throttled per IP only", async () => {
    const d = deps();
    for (let i = 0; i < 20; i++) expect((await beforeAuthRequest({ path: MAGIC_SEND_PATH, body: { email: `u${i}@e.org` }, ip: "2.2.2.2" }, d.deps)).ok).toBe(true);
    expect((await beforeAuthRequest({ path: MAGIC_SEND_PATH, body: { email: "z@e.org" }, ip: "2.2.2.2" }, d.deps)).ok).toBe(false);
  });

  test("verify paths: blocked once the failure counter trips", async () => {
    const d = deps();
    for (let i = 0; i < 10; i++) await afterAuthRequest({ path: "/sign-in/email-otp", body: { email: "a@e.org", otp: "000000" }, ip: "3.3.3.3" }, true, d.deps);
    expect(d.audits.filter((a) => a.action === "otp_failed")).toHaveLength(10);
    const v = await beforeAuthRequest({ path: "/sign-in/email-otp", body: { email: "a@e.org", otp: "123456" }, ip: "3.3.3.3" }, d.deps);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.code).toBe("AUTH_THROTTLED");
    expect((await beforeAuthRequest({ path: "/magic-link/verify", body: undefined, ip: "3.3.3.3" }, d.deps)).ok).toBe(false);
    expect((await beforeAuthRequest({ path: "/sign-in/email-otp", body: { email: "a@e.org", otp: "1" }, ip: "4.4.4.4" }, d.deps)).ok).toBe(true);
  });

  test("unrelated paths pass through untouched", async () => {
    const d = deps();
    expect(await beforeAuthRequest({ path: "/get-session", body: undefined, ip: "1.1.1.1" }, d.deps)).toEqual({ ok: true });
    expect(d.audits).toEqual([]);
    expect(d.r.calls).toEqual([]);
  });
});

describe("afterAuthRequest", () => {
  test("success on a verify path records nothing", async () => {
    const d = deps();
    await afterAuthRequest({ path: "/sign-in/email-otp", body: {}, ip: "1.1.1.1" }, false, d.deps);
    expect(d.audits).toEqual([]);
  });
  test("failure on a non-verify path records nothing", async () => {
    const d = deps();
    await afterAuthRequest({ path: OTP_SEND_PATH, body: {}, ip: "1.1.1.1" }, true, d.deps);
    expect(d.audits).toEqual([]);
  });
});

describe("isFailedAuthResponse", () => {
  test("APIError >= 400 fails; redirects fail only when they carry ?error=", () => {
    expect(isFailedAuthResponse(new APIError("BAD_REQUEST", { message: "Invalid OTP", code: "INVALID_OTP" }))).toBe(true);
    expect(isFailedAuthResponse(new APIError("FOUND", undefined, { Location: "https://futuros.xyz/login?error=INVALID_TOKEN" }))).toBe(true);
    expect(isFailedAuthResponse(new APIError("FOUND", undefined, { Location: "https://futuros.xyz/atlas" }))).toBe(false);
    expect(isFailedAuthResponse({ token: "t", user: {} })).toBe(false);
    expect(isFailedAuthResponse(new Response("x", { status: 401 }))).toBe(true);
    expect(isFailedAuthResponse(undefined)).toBe(false);
  });
});

describe("beforeUserCreate", () => {
  test("ok: picks the locale from Accept-Language", async () => {
    const d = deps();
    const v = await beforeUserCreate({ email: "ana@example.org", ip: "1.1.1.1", acceptLanguage: "pt-BR,pt;q=0.9" }, d.deps);
    expect(v).toEqual({ ok: true, locale: "pt" });
  });
  test("AUTH_SIGNUP_DISABLED=1 refuses with SIGNUP_DISABLED and audits", async () => {
    const d = deps({ AUTH_SIGNUP_DISABLED: "1" });
    const v = await beforeUserCreate({ email: "ana@example.org", ip: "1.1.1.1", acceptLanguage: null }, d.deps);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.code).toBe("SIGNUP_DISABLED");
    expect(d.audits.map((a) => a.action)).toEqual(["signup_blocked"]);
  });
  test("disposable domain refused even on the Google path", async () => {
    const d = deps();
    const v = await beforeUserCreate({ email: "x@yopmail.com", ip: "1.1.1.1", acceptLanguage: null }, d.deps);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.code).toBe("EMAIL_DOMAIN_BLOCKED");
  });
  test("eleventh signup from one IP in a day is AUTH_THROTTLED", async () => {
    const d = deps();
    for (let i = 0; i < 10; i++) expect((await beforeUserCreate({ email: `u${i}@e.org`, ip: "5.5.5.5", acceptLanguage: null }, d.deps)).ok).toBe(true);
    const v = await beforeUserCreate({ email: "u10@e.org", ip: "5.5.5.5", acceptLanguage: null }, d.deps);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.code).toBe("AUTH_THROTTLED");
  });
});
