// Pure login-flow helpers. Run with `bun test src/auth/login-flow.test.ts`.
import { expect, test } from "bun:test";
import {
  PENDING_LOGIN_KEY,
  consumePendingLogin,
  isNewUser,
  isValidEmail,
  isValidOtp,
  loginErrorKey,
  normalizeEmail,
  normalizeOtp,
  parseLoginSearch,
  rememberPendingLogin,
  sendLoginEmail,
} from "./login-flow";

test("normalizeEmail trims and lowercases so the code the server stored matches the verify call", () => {
  expect(normalizeEmail("  Ana@Gob.CL ")).toBe("ana@gob.cl");
  expect(normalizeEmail("\tx@Y.org\n")).toBe("x@y.org");
});

test("isValidEmail rejects empty, spaces, missing TLD and over-long values", () => {
  expect(isValidEmail("")).toBe(false);
  expect(isValidEmail("ana")).toBe(false);
  expect(isValidEmail("ana@x")).toBe(false);
  expect(isValidEmail("a na@x.cl")).toBe(false);
  expect(isValidEmail("ana@gob.cl")).toBe(true);
  expect(isValidEmail("a".repeat(250) + "@x.cl")).toBe(false);
});

test("normalizeOtp keeps six ASCII digits out of pasted separators and full-width digits", () => {
  expect(normalizeOtp("123 456")).toBe("123456");
  expect(normalizeOtp("123-456")).toBe("123456");
  expect(normalizeOtp(" 1 2 3 4 5 6 ")).toBe("123456");
  expect(normalizeOtp("１２３４５６")).toBe("123456");
  expect(normalizeOtp("12a456")).toBe("12456");
  expect(isValidOtp("123456")).toBe(true);
  expect(isValidOtp("12345")).toBe(false);
  expect(isValidOtp("1234567")).toBe(false);
});

test("loginErrorKey maps Better Auth codes to copy keys and falls back generically", () => {
  expect(loginErrorKey("INVALID_OTP")).toBe("routes-login.err_code");
  expect(loginErrorKey("OTP_EXPIRED")).toBe("routes-login.err_code");
  expect(loginErrorKey("TOO_MANY_ATTEMPTS")).toBe("routes-login.err_attempts");
  expect(loginErrorKey("INVALID_TOKEN")).toBe("routes-login.err_link");
  expect(loginErrorKey("EXPIRED_TOKEN")).toBe("routes-login.err_link");
  expect(loginErrorKey("USER_NOT_FOUND")).toBe("routes-login.err_signup_disabled");
  expect(loginErrorKey("SIGNUP_DISABLED")).toBe("routes-login.err_signup_disabled");
  expect(loginErrorKey("RATE_LIMITED")).toBe("routes-login.err_send");
  expect(loginErrorKey("SEND_FAILED")).toBe("routes-login.err_send");
  expect(loginErrorKey("SOMETHING_ELSE")).toBe("routes-login.err_generic");
  expect(loginErrorKey(undefined)).toBe("routes-login.err_generic");
});

test("isNewUser is true inside the creation window only", () => {
  const now = Date.parse("2026-10-14T12:00:00.000Z");
  expect(isNewUser("2026-10-14T11:59:30.000Z", now)).toBe(true);
  expect(isNewUser("2026-10-14T11:50:00.000Z", now)).toBe(false);
  expect(isNewUser("", now)).toBe(false);
  expect(isNewUser("not-a-date", now)).toBe(false);
});

test("parseLoginSearch keeps only string fields", () => {
  expect(parseLoginSearch({ next: "/sala", token: "t", error: "google", lang: "en", x: 1 })).toEqual({ next: "/sala", token: "t", error: "google", lang: "en" });
  expect(parseLoginSearch({ next: 5 })).toEqual({});
  expect(parseLoginSearch({})).toEqual({});
});

test("pending login note round-trips through a fake storage and reports new_user from createdAt", () => {
  const bag: Record<string, string> = {};
  const storage = {
    getItem: (k: string) => bag[k] ?? null,
    setItem: (k: string, v: string) => {
      bag[k] = v;
    },
    removeItem: (k: string) => {
      delete bag[k];
    },
  };
  const now = Date.parse("2026-10-14T12:00:00.000Z");
  expect(consumePendingLogin(storage, null, now)).toBeNull();
  rememberPendingLogin(storage, "google");
  expect(bag[PENDING_LOGIN_KEY]).toBe("google");
  const user = { id: "u1", email: "a@b.c", name: "", image: null, emailVerified: true, locale: "es" as const, createdAt: "2026-10-14T11:59:50.000Z" };
  expect(consumePendingLogin(storage, user, now)).toEqual({ method: "google", newUser: true });
  expect(bag[PENDING_LOGIN_KEY]).toBeUndefined(); // consumed
  expect(consumePendingLogin(storage, user, now)).toBeNull();
  rememberPendingLogin(storage, "otp");
  expect(consumePendingLogin(storage, { ...user, createdAt: "2026-01-01T00:00:00.000Z" }, now)).toEqual({ method: "otp", newUser: false });
  expect(consumePendingLogin(null, user, now)).toBeNull(); // storage unavailable
});

test("sendLoginEmail calls magic-link stash then OTP send, in that order", async () => {
  const calls: string[] = [];
  const result = await sendLoginEmail({
    email: "ana@gob.cl",
    callbackURL: "/login?next=%2Fatlas",
    lang: "es",
    sendMagicLink: async ({ email, callbackURL }) => {
      calls.push(`magic:${email}:${callbackURL}`);
      return {};
    },
    sendOtp: async ({ email, type }) => {
      calls.push(`otp:${email}:${type}`);
      return {};
    },
  });
  expect(result).toEqual({ ok: true });
  expect(calls).toEqual(["magic:ana@gob.cl:/login?next=%2Fatlas", "otp:ana@gob.cl:sign-in"]);
});

test("sendLoginEmail surfaces the OTP error code when the second call fails", async () => {
  const result = await sendLoginEmail({
    email: "ana@gob.cl",
    callbackURL: "/login",
    lang: "en",
    sendMagicLink: async () => ({ error: { code: "RATE_LIMITED" } }),
    sendOtp: async () => ({ error: { code: "SEND_FAILED" } }),
  });
  expect(result).toEqual({ ok: false, code: "SEND_FAILED" });
});
