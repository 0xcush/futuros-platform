import { describe, expect, test } from "bun:test";
import { harness, post, user, get } from "../auth/testing/http.js";
import type { Membership } from "../auth/scope.js";
import { canEdit } from "../auth/scope.js";
import { handleSavedShareGet, handleSavedSharePatch, type SavedShareDeps, type SavedShareStore, type SharedSavedRow } from "./saved-share.js";

const ID = "00000000-0000-4000-8000-000000000001";
const row = (over: Partial<SharedSavedRow> = {}): SharedSavedRow => ({
  id: ID,
  kind: "explore_view",
  name: "vista",
  ownerUserId: "u_1",
  organizationId: null,
  visibility: "private",
  updatedAt: new Date(0),
  ...over,
});

function fake(rows: SharedSavedRow[], memberships: Record<string, Membership[]>) {
  const updates: unknown[] = [];
  let conflict = false;
  const store: SavedShareStore = {
    memberships: async (u) => memberships[u] ?? [],
    getVisible: async (id, userId, orgIds) => {
      const r = rows.find((x) => x.id === id);
      if (!r) return null;
      const mine = r.ownerUserId === userId;
      const shared = r.visibility === "org" && r.organizationId !== null && orgIds.includes(r.organizationId);
      return mine || shared ? { ...r } : null;
    },
    setVisibility: async (id, patch) => {
      if (conflict) return "conflict";
      updates.push({ id, ...patch });
      const r = rows.find((x) => x.id === id)!;
      Object.assign(r, patch);
      return { ...r };
    },
    listOrgShared: async (orgId) => rows.filter((r) => r.organizationId === orgId && r.visibility === "org"),
  };
  return { store, updates, rows, setConflict: () => void (conflict = true) };
}
const deps = (h: ReturnType<typeof harness>, f: ReturnType<typeof fake>): SavedShareDeps => ({ ...h.deps, store: f.store });
const patch = (b: unknown) => post("/api/orgs/saved", b, {}, "PATCH");
const member = (org: string, role: Membership["role"] = "member"): Membership => ({ organizationId: org, role });

describe("PATCH /api/orgs/saved", () => {
  test("the owner shares to the ACTIVE org they belong to; audited", async () => {
    const h = harness(user("u_1"));
    h.as(user("u_1"), "org_9");
    const f = fake([row()], { u_1: [member("org_9")] });
    const res = await handleSavedSharePatch(patch({ id: ID, visibility: "org" }), deps(h, f));
    expect(res.status).toBe(200);
    expect(f.updates).toEqual([{ id: ID, visibility: "org", organizationId: "org_9" }]);
    expect(h.audits.at(-1)).toMatchObject({ action: "share_changed", organizationId: "org_9", target: `saved_item:${ID}` });
  });

  test("sharing while 'Personal' is active → 409 no_active_org and the row stays private", async () => {
    const h = harness(user("u_1"));
    const f = fake([row()], { u_1: [member("org_9")] });
    const res = await handleSavedSharePatch(patch({ id: ID, visibility: "org" }), deps(h, f));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("no_active_org");
    expect(f.rows[0]!.visibility).toBe("private");
  });

  test("a stale active-org pointer (user left that org) cannot be a share target → 403", async () => {
    const h = harness(user("u_1"));
    h.as(user("u_1"), "org_left");
    const f = fake([row()], { u_1: [member("org_9")] });
    expect((await handleSavedSharePatch(patch({ id: ID, visibility: "org" }), deps(h, f))).status).toBe(403);
    expect(f.updates).toHaveLength(0);
  });

  test("a row the caller cannot see is a 404, not a 403; a plain member cannot edit another's shared row", async () => {
    const f = fake([row({ ownerUserId: "u_other", organizationId: "org_9", visibility: "org" })], { u_1: [member("org_9")], u_stranger: [] });
    const h = harness(user("u_stranger"));
    expect((await handleSavedSharePatch(patch({ id: ID, visibility: "private" }), deps(h, f))).status).toBe(404);
    h.as(user("u_1"), "org_9");
    expect((await handleSavedSharePatch(patch({ id: ID, visibility: "private" }), deps(h, f))).status).toBe(403);
    expect(f.updates).toHaveLength(0);
  });

  test("org owner/admin may unshare a former member's ownerless row (canEdit), a member may not", async () => {
    const orphan = () => row({ ownerUserId: null, organizationId: "org_9", visibility: "org" });
    const rowScoped = orphan();
    expect(canEdit(rowScoped, "u_1", [member("org_9", "admin")])).toBe(true);
    expect(canEdit(rowScoped, "u_1", [member("org_9", "member")])).toBe(false);
    const f = fake([orphan()], { u_admin: [member("org_9", "admin")] });
    const h = harness(user("u_admin"));
    const res = await handleSavedSharePatch(patch({ id: ID, visibility: "private" }), deps(h, f));
    expect(res.status).toBe(200);
    expect(f.updates).toEqual([{ id: ID, visibility: "private", organizationId: null }]);
  });

  test("un-sharing into a private-uniqueness clash is a 409 conflict", async () => {
    const f = fake([row({ organizationId: "org_9", visibility: "org" })], { u_1: [member("org_9")] });
    f.setConflict();
    expect((await handleSavedSharePatch(patch({ id: ID, visibility: "private" }), deps(harness(user("u_1")), f))).status).toBe(409);
  });

  test("validation, auth, origin, rate limit", async () => {
    const f = fake([row()], { u_1: [] });
    const h = harness(user("u_1"));
    expect((await handleSavedSharePatch(patch({ id: "nope", visibility: "org" }), deps(h, f))).status).toBe(400);
    expect((await handleSavedSharePatch(patch({ id: ID, visibility: "public" }), deps(h, f))).status).toBe(400);
    expect((await handleSavedSharePatch(post("/api/orgs/saved", { id: ID, visibility: "private" }, { origin: "https://evil.example" }, "PATCH"), deps(h, f))).status).toBe(403);
    expect((await handleSavedSharePatch(patch({ id: ID, visibility: "private" }), deps(harness(null), f))).status).toBe(401);
    h.block("orgs-saved-write:");
    expect((await handleSavedSharePatch(patch({ id: ID, visibility: "private" }), deps(h, f))).status).toBe(429);
  });
});

describe("GET /api/orgs/saved", () => {
  test("members list the org's shared items with a 'mine' flag; strangers get 404", async () => {
    const f = fake(
      [row({ id: "00000000-0000-4000-8000-0000000000a1", ownerUserId: "u_1", organizationId: "org_9", visibility: "org" }), row({ id: "00000000-0000-4000-8000-0000000000a2", ownerUserId: null, organizationId: "org_9", visibility: "org" })],
      { u_1: [member("org_9")] },
    );
    const res = await handleSavedShareGet(get("/api/orgs/saved?organizationId=org_9"), deps(harness(user("u_1")), f));
    const items = (await res.json()).items as Array<{ mine: boolean; owner_user_id: string | null }>;
    expect(items.map((i) => [i.owner_user_id, i.mine])).toEqual([["u_1", true], [null, false]]);
    expect((await handleSavedShareGet(get("/api/orgs/saved?organizationId=org_9"), deps(harness(user("u_x")), f))).status).toBe(404);
  });
});
