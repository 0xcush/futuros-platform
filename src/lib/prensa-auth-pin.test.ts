// The /prensa/<slug> pin keeps AuthProvider's focus re-check (and its /login
// redirect) from firing. Run with `bun test src/lib/prensa-auth-pin.test.ts`.
import { afterEach, expect, test } from "bun:test";
import { __resetAuthStore, shouldRecheck, useAuthStore, type FetchLike } from "@/auth/session-store";
import { PINNED_CHECKED_AT, pinSessionRecheck } from "./prensa-auth-pin";

const anon: FetchLike = async () => new Response("null", { status: 200, headers: { "content-type": "application/json" } });
const HOUR = 60 * 60 * 1000;

afterEach(() => __resetAuthStore());

test("while pinned, a focus long after the last check does not re-check", async () => {
  await useAuthStore.getState().load(anon);
  expect(useAuthStore.getState().status).toBe("anon");
  const release = pinSessionRecheck(useAuthStore);
  expect(useAuthStore.getState().lastCheckedAt).toBe(PINNED_CHECKED_AT);
  expect(shouldRecheck(useAuthStore.getState().lastCheckedAt, Date.now() + 24 * HOUR)).toBe(false);
  release();
});

test("a load that finishes after the pin (the boot fetch) is pinned again", async () => {
  const release = pinSessionRecheck(useAuthStore);
  await useAuthStore.getState().load(anon);
  expect(useAuthStore.getState().lastCheckedAt).toBe(PINNED_CHECKED_AT);
  expect(shouldRecheck(useAuthStore.getState().lastCheckedAt, Date.now() + HOUR)).toBe(false);
  useAuthStore.getState().clear();
  expect(useAuthStore.getState().lastCheckedAt).toBe(PINNED_CHECKED_AT);
  release();
});

test("release restores the normal re-check policy", async () => {
  await useAuthStore.getState().load(anon);
  const release = pinSessionRecheck(useAuthStore);
  release();
  expect(useAuthStore.getState().lastCheckedAt).toBe(0);
  expect(shouldRecheck(useAuthStore.getState().lastCheckedAt, Date.now())).toBe(true);
  await useAuthStore.getState().load(anon);
  expect(useAuthStore.getState().lastCheckedAt).toBeLessThanOrEqual(Date.now());
  expect(shouldRecheck(useAuthStore.getState().lastCheckedAt, Date.now() + HOUR)).toBe(true);
});
