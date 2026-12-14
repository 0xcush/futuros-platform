import { expect, test } from "bun:test";
import { cronAuthorized } from "./cron-auth.js";
import { safeEqual } from "./safe-equal.js";

test("safeEqual compares constant-time and handles length mismatch", () => {
  expect(safeEqual("abc", "abc")).toBe(true);
  expect(safeEqual("abc", "abd")).toBe(false);
  expect(safeEqual("abc", "ab")).toBe(false);
});

test("cronAuthorized requires CRON_SECRET set and an exact Bearer match", () => {
  const req = (auth?: string) => new Request("https://x/api/account-purge", { headers: auth ? { authorization: auth } : {} });
  expect(cronAuthorized(req("Bearer s3cret"), { CRON_SECRET: "s3cret" })).toBe(true);
  expect(cronAuthorized(req("Bearer nope"), { CRON_SECRET: "s3cret" })).toBe(false);
  expect(cronAuthorized(req(), { CRON_SECRET: "s3cret" })).toBe(false);
  expect(cronAuthorized(req("Bearer s3cret"), {})).toBe(false);
  expect(cronAuthorized(req("Bearer "), { CRON_SECRET: "" })).toBe(false);
});
