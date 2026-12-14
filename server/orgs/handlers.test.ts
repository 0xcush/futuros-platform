import { describe, expect, test } from "bun:test";
import type { AuthEmailMessage, SendResult } from "../auth/email.js";
import { ENV, get, harness, post, user } from "../auth/testing/http.js";
import {
  INVITES_PER_ORG_PER_HOUR,
  INVITES_PER_USER_PER_HOUR,
  ORG_CREATES_PER_USER_PER_DAY,
  ORGS_PER_USER_MAX,
  cleanEmail,
  cleanName,
  cleanSlug,
  handleInvitationsDelete,
  handleInvitationsPost,
  handleMembersGet,
  handleMembersPost,
  handleOrgsDelete,
  handleOrgsGet,
  handleOrgsPatch,
  handleOrgsPost,
  type OrgsDeps,
} from "./handlers.js";
import { memoryOrgs, type MemoryOrgs } from "./testing/memory-store.js";

function setup(as: string | null = "u_owner") {
  const h = harness(as ? user(as) : null);
  const store = memoryOrgs();
  for (const u of ["u_owner", "u_owner2", "u_admin", "u_admin2", "u_member", "u_member2", "u_outsider"]) store.addUser(u);
  store.seedOrg("org_1", ["u_owner"], [["u_admin", "admin"], ["u_admin2", "admin"], ["u_member", "member"], ["u_member2", "member"]]);
  const mails: AuthEmailMessage[] = [];
  let mailResult: SendResult = { ok: true, id: "m1" };
  const deps: OrgsDeps = {
    ...h.deps,
    store,
    sendEmail: async (m) => {
      await new Promise((r) => setTimeout(r, 5));
      mails.push(m);
      return mailResult;
    },
  };
  return { h, store, deps, mails, failMail: () => void (mailResult = { ok: false, error: "boom" }) };
}
const as = (s: ReturnType<typeof setup>, id: string | null) => s.h.as(id ? user(id) : null);
const body = async (r: Response) => (await r.json()) as Record<string, any>;
const del = (path: string, b: unknown) => post(path, b, {}, "DELETE");
const patch = (path: string, b: unknown) => post(path, b, {}, "PATCH");

describe("validators", () => {
  test("name, slug, email", () => {
    expect(cleanName("  Ministerio   de Planificación ")).toBe("Ministerio de Planificación");
    expect(cleanName("x")).toBeNull();
    expect(cleanName("<b>x</b>")).toBeNull();
    expect(cleanName("a".repeat(81))).toBeNull();
    expect(cleanSlug("min-plan-2")).toBe("min-plan-2");
    for (const bad of ["A", "a", "-a", "a-", "a--b", "a b", "a_b", "a".repeat(49)]) expect(cleanSlug(bad)).toBeNull();
    expect(cleanEmail(" Ana@Example.ORG ")).toBe("ana@example.org");
    for (const bad of ["ana", "a@b", "a b@c.org", "a@b.c", '"x"@y.org']) expect(cleanEmail(bad)).toBeNull();
  });
});

describe("create", () => {
  test("any user creates one and becomes owner; audited; slug taken is 409", async () => {
    const s = setup("u_outsider");
    const res = await handleOrgsPost(post("/api/orgs", { name: "Mi Org", slug: "mi-org" }), s.deps);
    expect(res.status).toBe(201);
    const o = (await body(res)).organization;
    expect(o).toMatchObject({ name: "Mi Org", slug: "mi-org", role: "owner", slug_locked: false });
    expect(s.h.audits).toEqual([expect.objectContaining({ action: "org_created", actorUserId: "u_outsider", organizationId: o.id })]);
    expect((await handleOrgsPost(post("/api/orgs", { name: "Otra", slug: "mi-org" }), s.deps)).status).toBe(409);
    const list = await body(await handleOrgsGet(get("/api/orgs"), s.deps));
    expect(list.organizations.map((x: { slug: string }) => x.slug)).toEqual(["mi-org"]);
  });

  test("throttled per user per day (fail-closed), capped per user, validated, same-origin", async () => {
    const s = setup("u_outsider");
    await handleOrgsPost(post("/api/orgs", { name: "Mi Org", slug: "mi-org" }), s.deps);
    expect(s.h.limits.find((l) => l.key === "org-create:u_outsider")).toMatchObject({ max: ORG_CREATES_PER_USER_PER_DAY, windowMs: 86_400_000, failClosed: true });
    s.h.block("org-create:");
    const limited = await handleOrgsPost(post("/api/orgs", { name: "Dos", slug: "dos" }), s.deps);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("33");
    expect(s.store.orgs.some((o) => o.slug === "dos")).toBe(false);

    const many = setup("u_outsider");
    for (let i = 0; i < ORGS_PER_USER_MAX; i++) many.store.seedOrg(`x${i}`, ["u_outsider"]);
    expect((await handleOrgsPost(post("/api/orgs", { name: "Una más", slug: "una-mas" }), many.deps)).status).toBe(409);

    const t = setup("u_outsider");
    expect((await handleOrgsPost(post("/api/orgs", { name: "x", slug: "ok-slug" }), t.deps)).status).toBe(400);
    expect((await handleOrgsPost(post("/api/orgs", { name: "Bien", slug: "Mal Slug" }), t.deps)).status).toBe(400);
    expect((await handleOrgsPost(post("/api/orgs", { name: "Bien", slug: "bien" }, { origin: "https://evil.example" }), t.deps)).status).toBe(403);
    as(t, null);
    expect((await handleOrgsPost(post("/api/orgs", { name: "Bien", slug: "bien" }), t.deps)).status).toBe(401);
  });
});

describe("edit", () => {
  test("admin renames; a member cannot; a stranger gets 404 (not 403)", async () => {
    const s = setup("u_admin");
    expect((await handleOrgsPatch(patch("/api/orgs", { organizationId: "org_1", name: "Nuevo nombre" }), s.deps)).status).toBe(200);
    expect(s.store.orgs[0]!.name).toBe("Nuevo nombre");
    expect(s.h.audits.at(-1)).toMatchObject({ action: "org_updated", organizationId: "org_1" });
    as(s, "u_member");
    expect((await handleOrgsPatch(patch("/api/orgs", { organizationId: "org_1", name: "Hack" }), s.deps)).status).toBe(403);
    as(s, "u_outsider");
    expect((await handleOrgsPatch(patch("/api/orgs", { organizationId: "org_1", name: "Hack" }), s.deps)).status).toBe(404);
    expect(s.store.orgs[0]!.name).toBe("Nuevo nombre");
  });

  test("the slug is editable once; re-sending the current slug does not spend the change", async () => {
    const s = setup("u_owner");
    expect((await handleOrgsPatch(patch("/api/orgs", { organizationId: "org_1", slug: "slug-org-1" }), s.deps)).status).toBe(200); // no-op
    expect(s.store.orgs[0]!.slugLocked).toBe(false);
    expect((await handleOrgsPatch(patch("/api/orgs", { organizationId: "org_1", slug: "nuevo-slug" }), s.deps)).status).toBe(200);
    expect(s.store.orgs[0]).toMatchObject({ slug: "nuevo-slug", slugLocked: true });
    const second = await handleOrgsPatch(patch("/api/orgs", { organizationId: "org_1", slug: "otro-slug" }), s.deps);
    expect(second.status).toBe(409);
    expect((await body(second)).error).toBe("slug_locked");
  });
});

describe("delete", () => {
  test("owner only, and only after typing the slug", async () => {
    const s = setup("u_admin");
    expect((await handleOrgsDelete(del("/api/orgs", { organizationId: "org_1", confirm: "slug-org-1" }), s.deps)).status).toBe(403);
    as(s, "u_owner");
    expect((await handleOrgsDelete(del("/api/orgs", { organizationId: "org_1", confirm: "nope" }), s.deps)).status).toBe(400);
    expect(s.store.orgs).toHaveLength(1);
    const ok = await handleOrgsDelete(del("/api/orgs", { organizationId: "org_1", confirm: "slug-org-1" }), s.deps);
    expect(ok.status).toBe(200);
    expect(s.store.orgs).toHaveLength(0);
    expect(s.h.audits.at(-1)).toMatchObject({ action: "org_deleted", target: "org_1" });
  });
});

describe("leaving and removal", () => {
  test("a member leaves: shared rows detached, audited with the counts", async () => {
    const s = setup("u_member");
    const res = await handleMembersPost(post("/api/orgs/members", { organizationId: "org_1", action: "leave" }), s.deps);
    expect(res.status).toBe(200);
    expect((await body(res)).detached).toEqual({ conversations: 2, savedItems: 1 });
    expect(s.store.members.some((m) => m.userId === "u_member")).toBe(false);
    expect(s.h.audits.at(-1)).toMatchObject({ action: "org_member_left", actorUserId: "u_member", organizationId: "org_1", meta: { detached: { conversations: 2, savedItems: 1 } } });
  });

  test("the sole owner cannot leave: refused 409, membership and rows untouched, nothing audited", async () => {
    const s = setup("u_owner");
    const res = await handleMembersPost(post("/api/orgs/members", { organizationId: "org_1", action: "leave" }), s.deps);
    expect(res.status).toBe(409);
    expect((await body(res)).error).toBe("last_owner");
    expect(s.store.members.some((m) => m.userId === "u_owner")).toBe(true);
    expect(s.store.detachCalls).toHaveLength(0);
    expect(s.h.audits).toHaveLength(0);
  });

  test("an owner can leave once another owner exists", async () => {
    const s = setup("u_owner");
    s.store.members.push({ memberId: "m2", organizationId: "org_1", userId: "u_owner2", role: "owner" });
    expect((await handleMembersPost(post("/api/orgs/members", { organizationId: "org_1", action: "leave" }), s.deps)).status).toBe(200);
  });

  test("admin removes a member but not an admin or an owner; owner removes an admin; self-removal is 'use_leave'", async () => {
    const s = setup("u_admin");
    const rm = (userId: string) => handleMembersPost(post("/api/orgs/members", { organizationId: "org_1", action: "remove", userId }), s.deps);
    expect((await rm("u_member")).status).toBe(200);
    expect((await rm("u_admin2")).status).toBe(403);
    expect((await rm("u_owner")).status).toBe(403);
    expect((await body(await rm("u_admin"))).error).toBe("use_leave");
    expect((await rm("u_outsider")).status).toBe(404);
    expect(s.h.audits.map((a) => a.action)).toEqual(["org_member_removed"]);
    as(s, "u_owner");
    expect((await rm("u_admin2")).status).toBe(200);
    as(s, "u_member2");
    expect((await rm("u_admin")).status).toBe(403);
  });
});

describe("roles and ownership transfer", () => {
  const role = (s: ReturnType<typeof setup>, userId: string, r: string) =>
    handleMembersPost(post("/api/orgs/members", { organizationId: "org_1", action: "role", userId, role: r }), s.deps);

  test("only an owner changes roles; the change is audited with from/to", async () => {
    const s = setup("u_admin");
    expect((await role(s, "u_member", "admin")).status).toBe(403);
    as(s, "u_owner");
    expect((await role(s, "u_member", "admin")).status).toBe(200);
    expect(s.store.members.find((m) => m.userId === "u_member")!.role).toBe("admin");
    expect(s.h.audits.at(-1)).toMatchObject({ action: "org_role_changed", target: "u_member", meta: { from: "member", to: "admin" } });
    expect((await role(s, "u_member", "superuser")).status).toBe(400);
  });

  test("the last owner cannot be demoted by anyone, including through another owner's request", async () => {
    const s = setup("u_owner");
    s.store.members.push({ memberId: "m2", organizationId: "org_1", userId: "u_owner2", role: "owner" });
    expect((await role(s, "u_owner2", "member")).status).toBe(200); // two owners → fine
    as(s, "u_owner2"); // no longer an owner
    expect((await role(s, "u_owner", "member")).status).toBe(403);
    as(s, "u_owner");
    s.store.members.find((m) => m.userId === "u_owner2")!.role = "owner";
    s.store.members.find((m) => m.userId === "u_owner")!.role = "owner";
    // demote the other owner first, leaving u_owner as the only one, then try to demote via the store directly
    expect((await s.store.setRole("org_1", "u_owner2", "member")).ok).toBe(true);
    expect(await s.store.setRole("org_1", "u_owner", "admin")).toEqual({ ok: false, reason: "last_owner" });
  });

  test("transfer: target becomes owner, caller steps down to admin, audited", async () => {
    const s = setup("u_owner");
    const res = await handleMembersPost(post("/api/orgs/members", { organizationId: "org_1", action: "transfer", userId: "u_admin" }), s.deps);
    expect(res.status).toBe(200);
    expect((await body(res)).stepped_down).toBe(true);
    const roles = Object.fromEntries(s.store.members.map((m) => [m.userId, m.role]));
    expect(roles.u_admin).toBe("owner");
    expect(roles.u_owner).toBe("admin");
    expect(s.h.audits.at(-1)).toMatchObject({ action: "org_ownership_transferred", actorUserId: "u_owner", target: "u_admin" });
  });

  test("transfer needs an owner and a current member as target", async () => {
    const s = setup("u_admin");
    const t = (userId: string) => handleMembersPost(post("/api/orgs/members", { organizationId: "org_1", action: "transfer", userId }), s.deps);
    expect((await t("u_member")).status).toBe(403);
    as(s, "u_owner");
    expect((await t("u_outsider")).status).toBe(404);
    expect((await t("u_owner")).status).toBe(400);
  });
});

describe("invitations", () => {
  const invite = (s: ReturnType<typeof setup>, b: Record<string, unknown>) =>
    handleInvitationsPost(post("/api/orgs/invitations", { organizationId: "org_1", ...b }), s.deps);

  test("sends the mail (awaited) in the invitee's locale with the /invite/<id> link, audits after", async () => {
    const s = setup("u_admin");
    s.store.users.set("u_en", { name: "Eve", email: "eve@example.org", locale: "en" });
    const res = await invite(s, { email: "Eve@Example.org", role: "member" });
    expect(res.status).toBe(201);
    expect(s.mails).toHaveLength(1); // the handler waited for the send
    const inv = (await body(res)).invitation;
    expect(s.mails[0]!.to).toBe("eve@example.org");
    expect(s.mails[0]!.text).toContain(`https://futuros.xyz/invite/${inv.id}`);
    expect(s.mails[0]!.subject).toContain("invited");
    expect(s.h.audits.at(-1)).toMatchObject({ action: "org_invite_created", organizationId: "org_1", target: inv.id, meta: { role: "member" } });
    expect(JSON.stringify(s.h.audits)).not.toContain("eve@example.org");
  });

  test("unknown invitee: falls back to the inviter's locale", async () => {
    const s = setup("u_admin");
    s.h.as(user("u_admin", { locale: "pt" }));
    await invite(s, { email: "novo@example.org" });
    expect(s.mails[0]!.subject).toContain("convidado");
  });

  test("a failed send cancels the invitation, answers 502 and audits the failure", async () => {
    const s = setup("u_admin");
    s.failMail();
    const res = await invite(s, { email: "novo@example.org" });
    expect(res.status).toBe(502);
    expect(s.store.invites.every((i) => i.status === "canceled")).toBe(true);
    expect(s.h.audits.map((a) => a.action)).toEqual(["org_invite_email_failed"]);
  });

  test("throttled per user and per org per hour (fail-closed)", async () => {
    const s = setup("u_admin");
    await invite(s, { email: "a@example.org" });
    expect(s.h.limits.find((l) => l.key === "org-invite-user:u_admin")).toMatchObject({ max: INVITES_PER_USER_PER_HOUR, windowMs: 3_600_000, failClosed: true });
    expect(s.h.limits.find((l) => l.key === "org-invite-org:org_1")).toMatchObject({ max: INVITES_PER_ORG_PER_HOUR, windowMs: 3_600_000, failClosed: true });
    s.h.block("org-invite-org:");
    const limited = await invite(s, { email: "b@example.org" });
    expect(limited.status).toBe(429);
    expect(s.mails).toHaveLength(1);
    const s2 = setup("u_admin");
    s2.h.block("org-invite-user:");
    expect((await invite(s2, { email: "b@example.org" })).status).toBe(429);
    expect(s2.mails).toHaveLength(0);
  });

  test("50 pending max, duplicates and existing members are 409; roles and emails are validated", async () => {
    const s = setup("u_admin");
    for (let i = 0; i < 50; i++) await s.store.createInvite({ organizationId: "org_1", email: `p${i}@example.org`, role: "member", inviterId: "u_owner", expiresAt: new Date(Date.now() + 1e6), maxPending: 50 });
    expect((await body(await invite(s, { email: "x@example.org" }))).error).toBe("invite_cap");
    const t = setup("u_admin");
    expect((await invite(t, { email: "x@example.org" })).status).toBe(201);
    expect((await body(await invite(t, { email: "x@example.org" }))).error).toBe("already_invited");
    expect((await body(await invite(t, { email: "u_member@example.org" }))).error).toBe("already_member");
    expect((await invite(t, { email: "nope" })).status).toBe(400);
    expect((await invite(t, { email: "y@example.org", role: "owner" })).status).toBe(400);
  });

  test("a member cannot invite (403); a stranger gets 404; cancelling needs admin and the right org", async () => {
    const s = setup("u_member");
    expect((await invite(s, { email: "x@example.org" })).status).toBe(403);
    as(s, "u_outsider");
    expect((await invite(s, { email: "x@example.org" })).status).toBe(404);
    as(s, "u_admin");
    const inv = (await body(await invite(s, { email: "x@example.org" }))).invitation;
    as(s, "u_member");
    expect((await handleInvitationsDelete(del("/api/orgs/invitations", { organizationId: "org_1", invitationId: inv.id }), s.deps)).status).toBe(403);
    as(s, "u_admin");
    expect((await handleInvitationsDelete(del("/api/orgs/invitations", { organizationId: "org_1", invitationId: inv.id }), s.deps)).status).toBe(200);
    expect(s.h.audits.at(-1)).toMatchObject({ action: "org_invite_cancelled", target: inv.id });
    expect((await handleInvitationsDelete(del("/api/orgs/invitations", { organizationId: "org_1", invitationId: inv.id }), s.deps)).status).toBe(404);
  });
});

describe("GET members", () => {
  test("members see names only; admins also see emails and pending invitations; strangers get 404", async () => {
    const s = setup("u_admin");
    await handleInvitationsPost(post("/api/orgs/invitations", { organizationId: "org_1", email: "pending@example.org" }), s.deps);
    const admin = await body(await handleMembersGet(get("/api/orgs/members?organizationId=org_1"), s.deps));
    expect(admin.my_role).toBe("admin");
    expect(admin.members[0].email).toContain("@");
    expect(admin.invitations).toHaveLength(1);
    as(s, "u_member");
    const plain = await body(await handleMembersGet(get("/api/orgs/members?organizationId=org_1"), s.deps));
    expect(plain.members.every((m: { email: string | null }) => m.email === null)).toBe(true);
    expect(plain.invitations).toEqual([]);
    as(s, "u_outsider");
    expect((await handleMembersGet(get("/api/orgs/members?organizationId=org_1"), s.deps)).status).toBe(404);
  });
});

test("env for invitation links comes from BETTER_AUTH_URL", () => {
  expect(ENV.BETTER_AUTH_URL).toBe("https://futuros.xyz");
});

export type { MemoryOrgs };
