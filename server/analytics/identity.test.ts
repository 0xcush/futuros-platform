import { test, expect } from "bun:test";
import { isSafeAnalyticsId, parseAnalyticsIdentity } from "./identity";

test("safe ids are opaque tokens / hashed gate ids / session UUIDs", () => {
  expect(isSafeAnalyticsId("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
  expect(isSafeAnalyticsId("c_0123456789abcdef01234567")).toBe(true);
  expect(isSafeAnalyticsId("le4r98oypn")).toBe(true);
  expect(isSafeAnalyticsId("ada@example.com")).toBe(false);
  expect(isSafeAnalyticsId("short")).toBe(false);
  expect(isSafeAnalyticsId("Ada Lovelace")).toBe(false);
});

test("header parser drops email-shaped distinct ids", () => {
  const id = parseAnalyticsIdentity((n) =>
    n === "x-futuros-distinct-id" ? "ada@example.com" : n === "x-futuros-session-id" ? "019c5814-ccd4-0000-cc11-ad43a5f43a0e" : undefined,
  );
  expect(id.distinctId).toBeUndefined();
  expect(id.sessionId).toBe("019c5814-ccd4-0000-cc11-ad43a5f43a0e");
});

test("header parser accepts a hop token + session", () => {
  const token = "550e8400-e29b-41d4-a716-446655440000";
  const id = parseAnalyticsIdentity((n) =>
    n === "x-futuros-distinct-id" ? token : n === "x-futuros-session-id" ? "sess_abcd1234" : undefined,
  );
  expect(id).toEqual({ distinctId: token, sessionId: "sess_abcd1234" });
});
