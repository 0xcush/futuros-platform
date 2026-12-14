import { beforeEach, expect, test } from "bun:test";
import { resetDefaultLimiter } from "../http/rate-limit.js";
import { handleDeletePost, normalizeEmail, PURGE_GRACE_DAYS } from "./delete-handler.js";
import { createMemoryStore } from "./store-memory.js";
import { alice, browserReq, depsFor, NOW, type TestDeps } from "./testing.js";

beforeEach(() => resetDefaultLimiter());

const post = (deps: TestDeps, email: unknown) => handleDeletePost(browserReq("/api/account/delete", { method: "POST", body: JSON.stringify({ email }) }), deps);

test("normalizeEmail is case- and whitespace-insensitive", () => {
  expect(normalizeEmail("  Ana@Ejemplo.COM ")).toBe("ana@ejemplo.com");
  expect(normalizeEmail(42)).toBe("");
});

test("wrong email -> 400, nothing changes", async () => {
  const deps = depsFor(alice);
  const res = await post(deps, "someone@else.org");
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: "email_mismatch" });
  expect(deps.store.state.users.get(alice.id)?.deletedAt).toBeNull();
  expect(deps.store.state.calls).toEqual([]);
});

test("matching email (any case) soft-deletes, revokes sessions + API keys + embed tokens, audits hashed, returns purge_after = +7d", async () => {
  const store = createMemoryStore({
    users: [alice],
    sessions: [{ id: "s1", userId: alice.id }, { id: "s2", userId: alice.id }, { id: "s3", userId: "u_bob" }],
    apiKeys: [{ id: "k1", userId: alice.id, enabled: true }, { id: "k2", userId: "u_bob", enabled: true }],
    embedTokens: [{ id: "e1", userId: alice.id, revokedAt: null }],
  });
  const deps = depsFor(alice, store);
  deps.env = { ...deps.env, VERCEL_ENV: "production" };
  const res = await post(deps, " ALICE@example.org ");
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: boolean; purge_after: string };
  expect(body.purge_after).toBe(new Date(NOW.getTime() + PURGE_GRACE_DAYS * 86_400_000).toISOString());
  expect(store.state.users.get(alice.id)?.deletedAt).toBe(NOW.toISOString());
  expect(store.state.sessions).toEqual([{ id: "s3", userId: "u_bob" }]);
  expect(store.state.apiKeys).toEqual([{ id: "k1", userId: alice.id, enabled: false }, { id: "k2", userId: "u_bob", enabled: true }]);
  expect(store.state.embedTokens[0].revokedAt).toBe(NOW.toISOString());
  expect(deps.audits.map((a) => a.action)).toEqual(["account_delete_requested"]);
  expect(deps.audits[0].target).toMatch(/^[0-9a-f]{32}$/);
  expect(deps.audits[0].meta).toEqual({ sessions_revoked: 2, api_keys_disabled: 1, embed_tokens_revoked: 1 });
  expect(deps.posthog.length).toBe(1);
  expect(deps.posthog[0]).toContain('"event":"account_deleted"');
  expect(deps.posthog[0]).not.toContain("alice@example.org");
  expect(deps.posthog[0]).not.toContain(alice.id);
});

test("sole owner of an organization with other members -> 409, nothing is deleted", async () => {
  const store = createMemoryStore({
    users: [alice],
    sessions: [{ id: "s1", userId: alice.id }],
    members: [
      { org_id: "o1", user_id: alice.id, role: "owner" },
      { org_id: "o1", user_id: "u_bob", role: "member" },
    ],
  });
  const deps = depsFor(alice, store);
  const res = await post(deps, alice.email);
  expect(res.status).toBe(409);
  const body = (await res.json()) as { error: string; message: string };
  expect(body.error).toBe("transfer_ownership_required");
  expect(body.message).toContain("Transfer ownership");
  expect(store.state.users.get(alice.id)?.deletedAt).toBeNull();
  expect(store.state.sessions.length).toBe(1);
  expect(deps.audits.map((a) => a.action)).toEqual(["account_delete_blocked"]);
});

test("a co-owner, or an org where the user is alone, does not block deletion", async () => {
  const withCoOwner = createMemoryStore({
    users: [alice],
    members: [
      { org_id: "o1", user_id: alice.id, role: "owner" },
      { org_id: "o1", user_id: "u_bob", role: "owner" },
      { org_id: "o2", user_id: alice.id, role: "owner" },
    ],
  });
  expect((await post(depsFor(alice, withCoOwner), alice.email)).status).toBe(200);
});

test("a second delete on an already-deleted account -> 401 (session treated as gone)", async () => {
  const deps = depsFor({ ...alice, deletedAt: "2026-10-13T00:00:00.000Z" });
  expect((await post(deps, alice.email)).status).toBe(401);
});

test("cross-origin delete is refused", async () => {
  const deps = depsFor(alice);
  const evil = new Request("https://futuros.xyz/api/account/delete", { method: "POST", headers: { origin: "https://evil.example" }, body: JSON.stringify({ email: alice.email }) });
  expect((await handleDeletePost(evil, deps)).status).toBe(403);
});
