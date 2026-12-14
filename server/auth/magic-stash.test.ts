import { beforeEach, expect, test } from "bun:test";
import { MAGIC_STASH_TTL_SEC, resetMagicStashMemory, stashMagicUrl, takeMagicUrl } from "./magic-stash.js";
import { fakeRedis } from "./testing/fake-redis.js";

const T0 = 1_700_000_000_000;
const URL = "https://futuros.xyz/api/auth/magic-link/verify?token=t";

beforeEach(() => resetMagicStashMemory());

test("store: stash then take returns the url once, with a 300 s TTL", async () => {
  const r = fakeRedis(T0);
  await stashMagicUrl("k1", URL, r.env, r.fetchImpl, T0);
  expect(r.store.get("auth:magic:k1")!.expiresAt).toBe(T0 + MAGIC_STASH_TTL_SEC * 1000);
  expect(await takeMagicUrl("k1", r.env, r.fetchImpl, T0)).toBe(URL);
  expect(await takeMagicUrl("k1", r.env, r.fetchImpl, T0)).toBeNull();
});

test("store: expired stash is gone", async () => {
  const r = fakeRedis(T0);
  await stashMagicUrl("k2", URL, r.env, r.fetchImpl, T0);
  r.setNow(T0 + MAGIC_STASH_TTL_SEC * 1000 + 1);
  expect(await takeMagicUrl("k2", r.env, r.fetchImpl, T0 + MAGIC_STASH_TTL_SEC * 1000 + 1)).toBeNull();
});

test("no store: memory fallback with the same semantics", async () => {
  await stashMagicUrl("k3", URL, {}, undefined, T0);
  expect(await takeMagicUrl("k3", {}, undefined, T0)).toBe(URL);
  expect(await takeMagicUrl("k3", {}, undefined, T0)).toBeNull();
  await stashMagicUrl("k4", URL, {}, undefined, T0);
  expect(await takeMagicUrl("k4", {}, undefined, T0 + MAGIC_STASH_TTL_SEC * 1000 + 1)).toBeNull();
});

test("store failure never throws; falls back to memory", async () => {
  const r = fakeRedis(T0);
  r.failNext(2);
  await stashMagicUrl("k5", URL, r.env, r.fetchImpl, T0);
  expect(await takeMagicUrl("k5", r.env, r.fetchImpl, T0)).toBe(URL);
});
