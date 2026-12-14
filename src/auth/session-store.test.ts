// Client session store: payload parsing, load/ensureLoaded, re-check policy.
// No React, no window — run with `bun test src/auth/session-store.test.ts`.
import { afterEach, expect, test } from "bun:test";
import {
  AUTH_WALL_DISABLED_VALUE,
  AUTH_WALL_HEADER,
  __resetAuthStore,
  fetchSession,
  loginUrlFor,
  parseSessionPayload,
  shouldRecheck,
  useAuthStore,
  type FetchLike,
} from "./session-store";

const RAW = {
  session: { id: "s1", expiresAt: "2026-11-13T00:00:00.000Z", activeOrganizationId: null, token: "x" },
  user: { id: "u1", email: "ana@gob.cl", name: "Ana", image: null, emailVerified: true, createdAt: "2026-10-14T10:00:00.000Z", locale: "pt" },
};

function fakeFetch(bodies: Array<unknown | "500" | "throw">, wallDisabled = false): { calls: number; fetchImpl: FetchLike } {
  const box = { calls: 0, fetchImpl: (async () => new Response("")) as FetchLike };
  box.fetchImpl = async () => {
    const b = bodies[Math.min(box.calls, bodies.length - 1)];
    box.calls += 1;
    if (b === "throw") throw new Error("network");
    if (b === "500") return new Response("boom", { status: 500 });
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (wallDisabled) headers[AUTH_WALL_HEADER] = AUTH_WALL_DISABLED_VALUE;
    return new Response(JSON.stringify(b), { status: 200, headers });
  };
  return box;
}

afterEach(() => __resetAuthStore());

test("parseSessionPayload: null, missing user, and a full payload with locale default", () => {
  expect(parseSessionPayload(null)).toBeNull();
  expect(parseSessionPayload({ session: {} })).toBeNull();
  expect(parseSessionPayload({ user: { id: "", email: "a@b.c" } })).toBeNull();
  const p = parseSessionPayload(RAW)!;
  expect(p.user).toEqual({ id: "u1", email: "ana@gob.cl", name: "Ana", image: null, emailVerified: true, locale: "pt", createdAt: "2026-10-14T10:00:00.000Z" });
  expect(p.session).toEqual({ id: "s1", expiresAt: "2026-11-13T00:00:00.000Z", activeOrganizationId: null });
  expect(parseSessionPayload({ user: { id: "u2", email: "x@y.z", locale: "xx" } })!.user.locale).toBe("es");
  expect(parseSessionPayload({ user: { id: "u2", email: "x@y.z" }, session: { activeOrganizationId: "org1" } })!.session.activeOrganizationId).toBe("org1");
});

test("fetchSession asks /api/auth/get-session with same-origin credentials and treats errors as no session", async () => {
  let seen: { url: string; init?: RequestInit } | null = null;
  const fetchImpl: FetchLike = async (url, init) => {
    seen = { url, init };
    return new Response("null", { status: 200 });
  };
  expect((await fetchSession(fetchImpl)).payload).toBeNull();
  expect(seen!.url).toBe("/api/auth/get-session");
  expect(seen!.init?.credentials).toBe("same-origin");
  expect((await fetchSession(fakeFetch(["500"]).fetchImpl)).payload).toBeNull();
  expect((await fetchSession(fakeFetch(["throw"]).fetchImpl)).payload).toBeNull();
  expect((await fetchSession(fakeFetch([RAW]).fetchImpl)).payload!.user.id).toBe("u1");
});

test("AUTH_WALL_DISABLED response header flips wallDisabled on the store", async () => {
  const f = fakeFetch([null], true);
  expect(await useAuthStore.getState().load(f.fetchImpl)).toBe("anon");
  expect(useAuthStore.getState().wallDisabled).toBe(true);
  expect((await fetchSession(f.fetchImpl)).wallDisabled).toBe(true);
});

test("load() sets authed with user+session, and a later load that returns null flips authed → anon", async () => {
  const f = fakeFetch([RAW, null]);
  expect(await useAuthStore.getState().load(f.fetchImpl)).toBe("authed");
  expect(useAuthStore.getState().user?.email).toBe("ana@gob.cl");
  expect(useAuthStore.getState().lastCheckedAt).toBeGreaterThan(0);
  expect(await useAuthStore.getState().load(f.fetchImpl)).toBe("anon");
  expect(useAuthStore.getState().user).toBeNull();
  expect(useAuthStore.getState().session).toBeNull();
});

test("ensureLoaded() fetches once for concurrent callers and is a no-op afterwards", async () => {
  const f = fakeFetch([RAW]);
  const orig = globalThis.fetch;
  globalThis.fetch = f.fetchImpl as typeof fetch;
  try {
    const [a, b, c] = await Promise.all([
      useAuthStore.getState().ensureLoaded(),
      useAuthStore.getState().ensureLoaded(),
      useAuthStore.getState().ensureLoaded(),
    ]);
    expect([a, b, c]).toEqual(["authed", "authed", "authed"]);
    expect(f.calls).toBe(1);
    expect(await useAuthStore.getState().ensureLoaded()).toBe("authed");
    expect(f.calls).toBe(1);
  } finally {
    globalThis.fetch = orig;
  }
});

test("clear() is anon; shouldRecheck honours the minimum interval; loginUrlFor keeps path and query", () => {
  useAuthStore.getState().clear();
  expect(useAuthStore.getState().status).toBe("anon");
  expect(shouldRecheck(1_000, 1_000 + 59_999)).toBe(false);
  expect(shouldRecheck(1_000, 1_000 + 60_000)).toBe(true);
  expect(shouldRecheck(0, 5)).toBe(true);
  expect(loginUrlFor("/atlas/CHL", "?param=salud")).toBe("/login?next=%2Fatlas%2FCHL%3Fparam%3Dsalud");
  expect(loginUrlFor("/sala", "")).toBe("/login?next=%2Fsala");
});
