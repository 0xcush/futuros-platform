// Pins the shared Redis REST env precedence (KV first, then UPSTASH; independent
// field fallback; trailing-slash strip; null unless both halves are set).

import { test, expect } from "bun:test";
import { readRedisRestEnv } from "./redis-env.js";

test("KV-only → configured", () => {
  expect(
    readRedisRestEnv({
      KV_REST_API_URL: "https://kv.upstash.io",
      KV_REST_API_TOKEN: "kt",
    }),
  ).toEqual({ url: "https://kv.upstash.io", token: "kt" });
});

test("UPSTASH-only → configured", () => {
  expect(
    readRedisRestEnv({
      UPSTASH_REDIS_REST_URL: "https://x.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "ut",
    }),
  ).toEqual({ url: "https://x.upstash.io", token: "ut" });
});

test("both set → KV wins for each field", () => {
  expect(
    readRedisRestEnv({
      KV_REST_API_URL: "https://kv.upstash.io",
      KV_REST_API_TOKEN: "kt",
      UPSTASH_REDIS_REST_URL: "https://x.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "ut",
    }),
  ).toEqual({ url: "https://kv.upstash.io", token: "kt" });
});

test("independent field fallback: KV URL + UPSTASH token (limiter behavior)", () => {
  expect(
    readRedisRestEnv({
      KV_REST_API_URL: "https://kv.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "ut",
    }),
  ).toEqual({ url: "https://kv.upstash.io", token: "ut" });
});

test("independent field fallback: UPSTASH URL + KV token", () => {
  expect(
    readRedisRestEnv({
      UPSTASH_REDIS_REST_URL: "https://x.upstash.io",
      KV_REST_API_TOKEN: "kt",
    }),
  ).toEqual({ url: "https://x.upstash.io", token: "kt" });
});

test("trailing slashes stripped from URL", () => {
  expect(
    readRedisRestEnv({
      KV_REST_API_URL: "https://kv.upstash.io///",
      KV_REST_API_TOKEN: "kt",
    }),
  ).toEqual({ url: "https://kv.upstash.io", token: "kt" });
});

test("one half missing → unconfigured", () => {
  expect(readRedisRestEnv({ KV_REST_API_URL: "https://kv.upstash.io" })).toBeNull();
  expect(readRedisRestEnv({ KV_REST_API_TOKEN: "kt" })).toBeNull();
  expect(readRedisRestEnv({ UPSTASH_REDIS_REST_URL: "https://x.upstash.io" })).toBeNull();
  expect(readRedisRestEnv({ UPSTASH_REDIS_REST_TOKEN: "ut" })).toBeNull();
});

test("empty strings → unconfigured", () => {
  expect(
    readRedisRestEnv({
      KV_REST_API_URL: "",
      KV_REST_API_TOKEN: "kt",
    }),
  ).toBeNull();
  expect(
    readRedisRestEnv({
      KV_REST_API_URL: "https://kv.upstash.io",
      KV_REST_API_TOKEN: "",
    }),
  ).toBeNull();
  expect(
    readRedisRestEnv({
      UPSTASH_REDIS_REST_URL: "",
      UPSTASH_REDIS_REST_TOKEN: "ut",
    }),
  ).toBeNull();
  expect(readRedisRestEnv({})).toBeNull();
});

test("env-levers upstash lever uses the same resolver (either pair)", async () => {
  const { leverStatus } = await import("./env-levers.js");
  const upstash = (env: NodeJS.ProcessEnv) => leverStatus(env).find((l) => l.id === "upstash")!;
  expect(upstash({}).set).toBe(false);
  expect(
    upstash({ KV_REST_API_URL: "https://kv.upstash.io", KV_REST_API_TOKEN: "kt" }).set,
  ).toBe(true);
  expect(
    upstash({
      UPSTASH_REDIS_REST_URL: "https://x.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "ut",
    }).set,
  ).toBe(true);
});
