// The SQL of the organization store against a real Postgres engine (PGlite, in
// process, real migrations). This is what proves the single-statement last-owner
// guard, the atomic leave (detach + clear + delete) and the org delete.
//
// OPT-IN: booting PGlite costs several seconds of WASM compile, and `bun test`
// also gates every build and every scheduled data refresh. Run with
//   bun run test:pg        (PG_TESTS=1)
// The hermetic handler tests (handlers.test.ts) cover the same rules against an
// in-memory store; this file covers the SQL itself. Concurrency (two owners
// leaving at the same instant) cannot be exercised on one in-process
// connection; that case rests on the FOR UPDATE CTE described in store-drizzle.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { auditEvent, conversation, embedToken, invitation, member, organization, savedItem, session } from "../db/schema/index.js";
import type { Db } from "../db/client.js";
import { drizzleSavedShareStore } from "./saved-share-db.js";
import { drizzleOrgStore } from "./store-drizzle.js";
import { createTestPg, seedUsers, type TestPg } from "./testing/pglite.js";

const RUN = process.env.PG_TESTS === "1";
const suite = RUN ? describe : describe.skip;

suite("drizzleOrgStore on Postgres (PGlite)", () => {
  let pg: TestPg;
  let db: Db;
  let store: ReturnType<typeof drizzleOrgStore>;
  let n = 0;

  beforeAll(async () => {
    pg = await createTestPg();
    db = pg.db;
    store = drizzleOrgStore(db);
    await seedUsers(db, ["owner", "owner2", "admin", "alice", "bob", "carol"]);
  }, 120_000);
  afterAll(async () => {
    await pg?.close();
  });

  const orgWith = async (members: Array<[string, string]>): Promise<string> => {
    const id = `org${++n}`;
    await db.insert(organization).values({ id, name: id, slug: id });
    for (const [u, r] of members) await db.insert(member).values({ id: `${id}_${u}`, organizationId: id, userId: u, role: r });
    return id;
  };
  const roles = async (orgId: string) =>
    Object.fromEntries((await db.select().from(member).where(eq(member.organizationId, orgId))).map((m) => [m.userId, m.role]));
  let sess = 0;
  const addSession = async (userId: string, active: string | null) => {
    const id = `s${++sess}`;
    await db.insert(session).values({ id, token: id, userId, expiresAt: new Date(Date.now() + 1e6), activeOrganizationId: active });
    return id;
  };
  const addConv = async (owner: string | null, org: string | null, visibility: "private" | "org") => {
    const [c] = await db.insert(conversation).values({ ownerUserId: owner, organizationId: org, visibility, title: "t" }).returning();
    return c!.id;
  };
  const addSaved = async (owner: string | null, org: string | null, visibility: "private" | "org", name: string) => {
    const [c] = await db.insert(savedItem).values({ ownerUserId: owner, organizationId: org, visibility, kind: "explore_view", name, payload: {} }).returning();
    return c!.id;
  };

  test("createOrg inserts the organization and its owner in one statement; a duplicate slug inserts nothing", async () => {
    const out = await store.createOrg({ name: "Mi Org", slug: "mi-org", ownerUserId: "alice" });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(await roles(out.org.id)).toEqual({ alice: "owner" });
    const dup = await store.createOrg({ name: "Otra", slug: "mi-org", ownerUserId: "bob" });
    expect(dup).toEqual({ ok: false, reason: "slug_taken" });
    expect((await db.select().from(organization).where(eq(organization.slug, "mi-org"))).length).toBe(1);
    expect((await db.select().from(member).where(eq(member.userId, "bob"))).length).toBe(0);
    expect((await store.listForUser("alice"))[0]).toMatchObject({ slug: "mi-org", role: "owner", slugLocked: false });
  });

  test("updateOrg: name any time; slug exactly once; taken slugs refused", async () => {
    const a = await orgWith([["owner", "owner"]]);
    const b = await orgWith([["owner", "owner"]]);
    expect(await store.updateOrg(a, { name: "Renombrada" })).toEqual({ ok: true });
    expect(await store.updateOrg(a, { slug: "nuevo-slug" })).toEqual({ ok: true });
    expect((await store.getOrg(a))?.slugLocked).toBe(true);
    expect(await store.updateOrg(a, { slug: "otro-slug" })).toEqual({ ok: false, reason: "slug_locked" });
    expect(await store.updateOrg(b, { slug: "nuevo-slug" })).toEqual({ ok: false, reason: "slug_taken" });
    expect((await store.getOrg(b))?.slugLocked).toBe(false); // a refused change does not spend the one edit
    expect(await store.updateOrg("missing", { name: "x" })).toEqual({ ok: false, reason: "not_found" });
  });

  test("removeMember: detaches ONLY the member's org-visible rows, clears their active org, keeps private rows", async () => {
    const org = await orgWith([["owner", "owner"], ["alice", "member"], ["bob", "member"]]);
    const shared = await addConv("alice", org, "org");
    const privateConv = await addConv("alice", null, "private");
    const bobs = await addConv("bob", org, "org");
    const sharedSaved = await addSaved("alice", org, "org", "v1");
    const aliceActive = await addSession("alice", org);
    const aliceOther = await addSession("alice", null);
    const bobActive = await addSession("bob", org);

    const out = await store.removeMember(org, "alice");
    expect(out).toEqual({ ok: true, detached: { conversations: 1, savedItems: 1 } });
    expect(await roles(org)).toEqual({ owner: "owner", bob: "member" });
    const conv = async (id: string) => (await db.select().from(conversation).where(eq(conversation.id, id)))[0]!;
    expect(await conv(shared)).toMatchObject({ ownerUserId: null, organizationId: org, visibility: "org" });
    expect(await conv(privateConv)).toMatchObject({ ownerUserId: "alice", visibility: "private" });
    expect((await conv(bobs)).ownerUserId).toBe("bob");
    expect((await db.select().from(savedItem).where(eq(savedItem.id, sharedSaved)))[0]!.ownerUserId).toBeNull();
    const active = async (id: string) => (await db.select().from(session).where(eq(session.id, id)))[0]!.activeOrganizationId;
    expect(await active(aliceActive)).toBeNull();
    expect(await active(aliceOther)).toBeNull();
    expect(await active(bobActive)).toBe(org);
  });

  test("the sole owner cannot leave: the statement changes NOTHING (member, rows, sessions)", async () => {
    const org = await orgWith([["owner", "owner"], ["alice", "member"]]);
    const shared = await addConv("owner", org, "org");
    const active = await addSession("owner", org);
    expect(await store.removeMember(org, "owner")).toEqual({ ok: false, reason: "last_owner" });
    expect(await roles(org)).toEqual({ owner: "owner", alice: "member" });
    expect((await db.select().from(conversation).where(eq(conversation.id, shared)))[0]!.ownerUserId).toBe("owner");
    expect((await db.select().from(session).where(eq(session.id, active)))[0]!.activeOrganizationId).toBe(org);
  });

  test("with two owners one may leave; then the remaining one is the sole owner again", async () => {
    const org = await orgWith([["owner", "owner"], ["owner2", "owner"]]);
    expect((await store.removeMember(org, "owner")).ok).toBe(true);
    expect(await store.removeMember(org, "owner2")).toEqual({ ok: false, reason: "last_owner" });
    expect(await roles(org)).toEqual({ owner2: "owner" });
  });

  test("a comma-joined role containing owner still counts as an owner for the guard", async () => {
    const org = await orgWith([["owner", "member,owner"]]);
    expect(await store.removeMember(org, "owner")).toEqual({ ok: false, reason: "last_owner" });
  });

  test("not a member / unknown org", async () => {
    const org = await orgWith([["owner", "owner"]]);
    expect(await store.removeMember(org, "carol")).toEqual({ ok: false, reason: "not_member" });
    expect(await store.removeMember("nope", "carol")).toEqual({ ok: false, reason: "not_member" });
  });

  test("setRole: demoting the last owner is refused; promoting first makes it legal (transfer)", async () => {
    const org = await orgWith([["owner", "owner"], ["admin", "admin"]]);
    expect(await store.setRole(org, "owner", "admin")).toEqual({ ok: false, reason: "last_owner" });
    expect(await store.setRole(org, "admin", "owner")).toEqual({ ok: true });
    expect(await store.setRole(org, "owner", "admin")).toEqual({ ok: true });
    expect(await roles(org)).toEqual({ owner: "admin", admin: "owner" });
    expect(await store.setRole(org, "carol", "admin")).toEqual({ ok: false, reason: "not_member" });
  });

  test("deleteOrg: shared rows go back to their owners as private, ownerless ones go with the org, sessions are cleared", async () => {
    const org = await orgWith([["owner", "owner"], ["alice", "member"]]);
    await db.insert(invitation).values({ id: `inv${n}`, organizationId: org, email: "x@example.org", status: "pending", expiresAt: new Date(Date.now() + 1e6), inviterId: "owner" });
    const aliceShared = await addConv("alice", org, "org");
    const formerShared = await addConv(null, org, "org");
    const aliceSaved = await addSaved("alice", org, "org", "v-del");
    const active = await addSession("alice", org);
    await db.insert(auditEvent).values({ action: "org_created", organizationId: org });
    await db.insert(embedToken).values({ ownerUserId: "alice", organizationId: org, tokenHash: `h${n}`, scope: [], expiresAt: new Date(Date.now() + 1e6) });

    expect(await store.deleteOrg(org)).toEqual({ returned: { conversations: 1, savedItems: 1 } });
    expect(await db.select().from(organization).where(eq(organization.id, org))).toHaveLength(0);
    expect(await roles(org)).toEqual({});
    expect(await db.select().from(invitation).where(eq(invitation.organizationId, org))).toHaveLength(0);
    expect((await db.select().from(conversation).where(eq(conversation.id, aliceShared)))[0]).toMatchObject({ ownerUserId: "alice", organizationId: null, visibility: "private" });
    expect(await db.select().from(conversation).where(eq(conversation.id, formerShared))).toHaveLength(0);
    expect((await db.select().from(savedItem).where(eq(savedItem.id, aliceSaved)))[0]).toMatchObject({ organizationId: null, visibility: "private" });
    expect((await db.select().from(session).where(eq(session.id, active)))[0]!.activeOrganizationId).toBeNull();
    expect((await db.select().from(auditEvent).where(sql`${auditEvent.action} = 'org_created' and ${auditEvent.organizationId} is null`)).length).toBeGreaterThan(0);
    expect(await store.deleteOrg(org)).toBeNull();
  });

  test("createInvite: 50-pending cap, no duplicate pending, no invite for an existing member, cancel frees the slot", async () => {
    const org = await orgWith([["owner", "owner"], ["alice", "member"]]);
    const exp = new Date(Date.now() + 7 * 86_400_000);
    const mk = (email: string, maxPending = 3) => store.createInvite({ organizationId: org, email, role: "member", inviterId: "owner", expiresAt: exp, maxPending });
    const first = await mk("a@example.org");
    expect(first.ok).toBe(true);
    expect(await mk("a@example.org")).toEqual({ ok: false, reason: "duplicate" });
    expect(await mk("alice@example.org")).toEqual({ ok: false, reason: "already_member" });
    expect((await mk("b@example.org")).ok).toBe(true);
    expect((await mk("c@example.org")).ok).toBe(true);
    expect(await mk("d@example.org")).toEqual({ ok: false, reason: "cap" });
    if (first.ok) expect(await store.cancelInvite(org, first.invite.id)).toBe(true);
    expect((await mk("d@example.org")).ok).toBe(true);
    expect((await store.listPendingInvites(org)).map((i) => i.email).sort()).toEqual(["b@example.org", "c@example.org", "d@example.org"]);
  });

  test("expired invitations do not count towards the cap and are not listed", async () => {
    const org = await orgWith([["owner", "owner"]]);
    await db.insert(invitation).values({ id: `old${n}`, organizationId: org, email: "old@example.org", status: "pending", expiresAt: new Date(Date.now() - 1000), inviterId: "owner" });
    const out = await store.createInvite({ organizationId: org, email: "new@example.org", role: "admin", inviterId: "owner", expiresAt: new Date(Date.now() + 1e6), maxPending: 1 });
    expect(out.ok).toBe(true);
    expect((await store.listPendingInvites(org)).map((i) => i.email)).toEqual(["new@example.org"]);
  });

  test("localeOfEmail, listMembers", async () => {
    await db.update((await import("../db/schema/index.js")).user).set({ locale: "pt" }).where(eq((await import("../db/schema/index.js")).user.id, "carol"));
    expect(await store.localeOfEmail("CAROL@example.org")).toBe("pt");
    expect(await store.localeOfEmail("nobody@example.org")).toBeNull();
    const org = await orgWith([["owner", "owner"], ["alice", "member"]]);
    expect((await store.listMembers(org)).map((m) => [m.userId, m.role])).toEqual([["alice", "member"], ["owner", "owner"]]);
  });

  test("saved-item sharing store: visibleTo scoping, org-shared listing, and the private-uniqueness conflict", async () => {
    const shares = drizzleSavedShareStore(db);
    const org = await orgWith([["alice", "member"], ["bob", "member"]]);
    const otherOrg = await orgWith([["carol", "member"]]);
    const [a] = await db.insert(savedItem).values({ ownerUserId: "alice", organizationId: org, visibility: "org", kind: "watchlist", name: "", payload: {} }).returning();
    // alice (owner) and bob (same org) can see it; carol (other org) cannot
    expect((await shares.getVisible(a!.id, "alice", [org]))?.id).toBe(a!.id);
    expect((await shares.getVisible(a!.id, "bob", [org]))?.id).toBe(a!.id);
    expect(await shares.getVisible(a!.id, "carol", [otherOrg])).toBeNull();
    expect((await shares.listOrgShared(org)).map((r) => r.id)).toEqual([a!.id]);
    expect((await shares.memberships("alice")).map((m) => m.organizationId)).toContain(org);
    // a newer PRIVATE watchlist exists → un-sharing the shared one would be a second private watchlist
    await db.insert(savedItem).values({ ownerUserId: "alice", organizationId: null, visibility: "private", kind: "watchlist", name: "", payload: {} });
    expect(await shares.setVisibility(a!.id, { visibility: "private", organizationId: null })).toBe("conflict");
    expect((await shares.getVisible(a!.id, "alice", [org]))?.visibility).toBe("org"); // unchanged
    // a non-singleton kind un-shares fine
    const [v] = await db.insert(savedItem).values({ ownerUserId: "alice", organizationId: org, visibility: "org", kind: "explore_view", name: "v", payload: {} }).returning();
    const back = await shares.setVisibility(v!.id, { visibility: "private", organizationId: null });
    expect(back).toMatchObject({ visibility: "private", organizationId: null });
  });
});
