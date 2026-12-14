import { beforeEach, describe, expect, test } from "bun:test";
import { resetDefaultLimiter } from "../http/rate-limit.js";
import { apiTitleFromBody, chatUserDailyMax, checkUserDailyCap, userDailyChatSpec } from "./chat-caps.js";

beforeEach(() => resetDefaultLimiter());

describe("chatUserDailyMax", () => {
  test("500 by default, env lever overrides, garbage ignored", () => {
    expect(chatUserDailyMax({})).toBe(500);
    expect(chatUserDailyMax({ CHAT_USER_DAILY_MAX: "20" })).toBe(20);
    expect(chatUserDailyMax({ CHAT_USER_DAILY_MAX: "0" })).toBe(500);
    expect(chatUserDailyMax({ CHAT_USER_DAILY_MAX: "lots" })).toBe(500);
  });
});

test("userDailyChatSpec: one bucket per user per day, fail-closed with a tight degraded ceiling", () => {
  expect(userDailyChatSpec("u_1", {})).toEqual({ key: "chat:user:u_1:day", max: 500, windowMs: 86_400_000, failClosed: true, degradedMax: 50 });
});

describe("checkUserDailyCap", () => {
  test("admits up to the cap, then limits with Retry-After > 0; another user is independent", async () => {
    const env = { CHAT_USER_DAILY_MAX: "3" };
    const t0 = 5_000_000;
    for (let i = 0; i < 3; i++) expect((await checkUserDailyCap("u_1", env, undefined, t0)).limited).toBe(false);
    const over = await checkUserDailyCap("u_1", env, undefined, t0);
    expect(over.limited).toBe(true);
    expect(over.retryAfter).toBeGreaterThan(0);
    expect((await checkUserDailyCap("u_2", env, undefined, t0)).limited).toBe(false);
    // the day window resets
    expect((await checkUserDailyCap("u_1", env, undefined, t0 + 86_400_001)).limited).toBe(false);
  });
});

describe("apiTitleFromBody", () => {
  test("trims, collapses whitespace, caps at 60, ignores non-strings", () => {
    expect(apiTitleFromBody({ title: "  Informe   Q4  " })).toBe("Informe Q4");
    expect(apiTitleFromBody({ title: "x".repeat(80) })).toHaveLength(60);
    expect(apiTitleFromBody({ title: "   " })).toBeUndefined();
    expect(apiTitleFromBody({ title: 7 })).toBeUndefined();
    expect(apiTitleFromBody(null)).toBeUndefined();
  });
});
