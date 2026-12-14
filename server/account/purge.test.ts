import { expect, test } from "bun:test";
import { auditRetentionCutoff, purgeCutoff, purgeUser, runPurge, PURGE_GRACE_DAYS } from "./purge.js";
import { createMemoryStore } from "./store-memory.js";
import { alice } from "./testing.js";
import { handlePurge } from "./purge-handler.js";
import { depsFor } from "./testing.js";

const NOW = new Date("2026-10-14T12:00:00.000Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const conv = (id: string, owner: string, visibility: "private" | "org") => ({
  id, owner_user_id: owner, organization_id: visibility === "org" ? "org1" : null, title: id, visibility, last_message_at: null,
  created_at: daysAgo(30), updated_at: daysAgo(30), deleted_at: null,
});
const audit = (id: string, over: Partial<{ actor_user_id: string | null; target: string | null; created_at: string }> = {}) => ({
  id, actor_user_id: alice.id as string | null, action: "login", target: null as string | null, ua_class: "browser", meta: {}, created_at: daysAgo(30), ...over,
});

test("cutoffs: 7 days for the grace period, 12 months for audit retention", () => {
  expect(PURGE_GRACE_DAYS).toBe(7);
  expect(purgeCutoff(NOW).toISOString()).toBe(daysAgo(7));
  expect(auditRetentionCutoff(NOW).toISOString()).toBe("2025-10-14T12:00:00.000Z");
});

test("purgeUser: detach org rows, delete private rows, anonymize audit (target too), then delete the user, in that order", async () => {
  const store = createMemoryStore({
    users: [{ ...alice, deletedAt: daysAgo(8) }],
    conversations: [conv("c_priv", alice.id, "private"), conv("c_org", alice.id, "org"), conv("c_bob", "u_bob", "private")],
    messages: [{ id: "m1", conversation_id: "c_priv", seq: 1, role: "user", content: "x", citations: null, viz: null, followups: null, generation_id: null, model: null, truncated: false, created_at: daysAgo(30) }],
    saved: [
      { id: "s_priv", owner_user_id: alice.id, organization_id: null, kind: "watchlist", name: "", payload: {}, visibility: "private", created_at: daysAgo(30), updated_at: daysAgo(30), deleted_at: null },
      { id: "s_org", owner_user_id: alice.id, organization_id: "org1", kind: "portfolio", name: "P", payload: {}, visibility: "org", created_at: daysAgo(30), updated_at: daysAgo(30), deleted_at: null },
    ],
    civic: [{ id: "cv", user_id: alice.id, kind: "vote", target_id: "proposal:p", payload: { value: "support" }, created_at: daysAgo(30), revoked_at: null }],
    audit: [audit("a1", { target: alice.id }), audit("a2", { actor_user_id: null, target: alice.id }), audit("a3", { actor_user_id: "u_bob" })],
    sessions: [{ id: "s1", userId: alice.id }],
    apiKeys: [{ id: "k1", userId: alice.id, enabled: true }],
  });
  const report = await purgeUser(store, alice.id, "hash_alice");
  expect(report).toEqual({ user_id: alice.id, detached: { conversations: 1, saved_items: 1 }, deleted: { conversations: 1, saved_items: 1 }, audit_anonymized: 2, user_deleted: true });
  expect(store.state.calls.filter((c) => c.endsWith(alice.id))).toEqual([`detachOrgRows:${alice.id}`, `deletePrivateRows:${alice.id}`, `anonymizeAudit:${alice.id}`, `deleteUser:${alice.id}`]);
  expect(store.state.conversations.map((c) => [c.id, c.owner_user_id])).toEqual([["c_org", null], ["c_bob", "u_bob"]]);
  expect(store.state.messages.length).toBe(0);
  expect(store.state.saved.map((s) => [s.id, s.owner_user_id])).toEqual([["s_org", null]]);
  expect(store.state.audit[0]).toMatchObject({ actor_user_id: null, target: "hash_alice", meta: { actor_hash: "hash_alice" } });
  expect(store.state.audit[1]).toMatchObject({ actor_user_id: null, target: "hash_alice" });
  expect(JSON.stringify(store.state.audit)).not.toContain(alice.id);
  expect(store.state.audit[2].actor_user_id).toBe("u_bob");
  expect(store.state.civic.length).toBe(0);
  expect(store.state.sessions.length).toBe(0);
  expect(store.state.apiKeys.length).toBe(0);
  expect(store.state.users.has(alice.id)).toBe(false);
});

test("runPurge: 7 days ago is purged, 6 d 23 h is not; one failure does not stop the batch", async () => {
  const store = createMemoryStore({
    users: [
      { ...alice, id: "u_old", deletedAt: daysAgo(7) },
      { ...alice, id: "u_fresh", deletedAt: new Date(NOW.getTime() - 7 * 86_400_000 + 3_600_000).toISOString() },
      { ...alice, id: "u_bad", deletedAt: daysAgo(9) },
      { ...alice, id: "u_alive", deletedAt: null },
    ],
  });
  const original = store.deletePrivateRows;
  store.deletePrivateRows = async (id) => {
    if (id === "u_bad") throw new Error("boom");
    return original(id);
  };
  const r = await runPurge(store, NOW, (id) => `h_${id}`);
  expect(r.cutoff).toBe(daysAgo(7));
  expect(r.purged.map((p) => p.user_id).sort()).toEqual(["u_bad", "u_old"]);
  expect(r.purged.find((p) => p.user_id === "u_old")?.user_deleted).toBe(true);
  expect(r.purged.find((p) => p.user_id === "u_bad")?.error).toBe("boom");
  expect(store.state.users.has("u_fresh")).toBe(true);
  expect(store.state.users.has("u_alive")).toBe(true);
  expect(store.state.users.has("u_bad")).toBe(true); // retried tomorrow
});

test("the purge also deletes audit_event rows older than 12 months (exactly at the cutoff is kept)", async () => {
  const cutoff = auditRetentionCutoff(NOW).toISOString();
  const store = createMemoryStore({
    audit: [
      audit("old", { created_at: "2025-10-14T11:59:59.000Z" }),
      audit("edge", { created_at: cutoff }),
      audit("new", { created_at: daysAgo(10) }),
    ],
  });
  const r = await runPurge(store, NOW, () => "h");
  expect(r.audit_deleted).toBe(1);
  expect(store.state.audit.map((a) => a.id)).toEqual(["edge", "new"]);
});

test("handlePurge: 401 without the bearer and nothing is read; with it, purges and audits by hashed target", async () => {
  const store = createMemoryStore({ users: [{ ...alice, deletedAt: daysAgo(8) }] });
  const deps = depsFor(null, store);
  deps.env = { ...deps.env, CRON_SECRET: "s3cret" };
  deps.now = () => NOW;
  const denied = await handlePurge(new Request("https://futuros.xyz/api/account-purge"), deps);
  expect(denied.status).toBe(401);
  expect(store.state.calls).toEqual([]);
  const ok = await handlePurge(new Request("https://futuros.xyz/api/account-purge", { headers: { authorization: "Bearer s3cret" } }), deps);
  expect(ok.status).toBe(200);
  expect(await ok.json()).toMatchObject({ ok: true, purged: 1, errors: 0 });
  const rec = deps.audits.find((a) => a.action === "account_purged")!;
  expect(rec.actorUserId).toBeNull();
  expect(rec.target).not.toBe(alice.id);
  expect(rec.target).toMatch(/^[0-9a-f]{32}$/);
});
