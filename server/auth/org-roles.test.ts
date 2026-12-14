import { describe, expect, test } from "bun:test";
import {
  AuthRequiredError,
  OrgRoleError,
  assertOrgRole,
  highestRole,
  requireOrgRole,
  roleSatisfies,
  type MemberLookup,
  type MemberRow,
} from "./org-roles.js";

const row = (userId: string, role: string, orgId = "org_1"): MemberRow => ({ memberId: `m_${userId}`, organizationId: orgId, userId, role });
const lookup = (rows: MemberRow[]): MemberLookup => ({
  findMember: async (o, u) => rows.find((r) => r.organizationId === o && r.userId === u) ?? null,
});
const ROWS = [row("u_owner", "owner"), row("u_admin", "admin"), row("u_member", "member")];

describe("roleSatisfies", () => {
  test("owner > admin > member", () => {
    expect(roleSatisfies("owner", "member")).toBe(true);
    expect(roleSatisfies("admin", "owner")).toBe(false);
    expect(roleSatisfies("admin", "admin")).toBe(true);
    expect(roleSatisfies("member", "admin")).toBe(false);
  });
  test("unknown, empty and null never satisfy", () => {
    expect(roleSatisfies("superuser", "member")).toBe(false);
    expect(roleSatisfies("", "member")).toBe(false);
    expect(roleSatisfies(null, "member")).toBe(false);
  });
  test("comma-joined roles count their highest", () => {
    expect(highestRole(" member , admin ")).toBe("admin");
    expect(roleSatisfies("member,admin", "admin")).toBe(true);
    expect(roleSatisfies("member,admin", "owner")).toBe(false);
  });
});

describe("assertOrgRole", () => {
  test("sufficient role returns the member row", async () => {
    expect((await assertOrgRole(lookup(ROWS), "org_1", "u_admin", "admin")).userId).toBe("u_admin");
  });
  test("non-member and unknown org are both 404 not_member (no existence leak)", async () => {
    await expect(assertOrgRole(lookup(ROWS), "org_1", "u_x", "member")).rejects.toMatchObject({ status: 404, code: "not_member" });
    await expect(assertOrgRole(lookup(ROWS), "org_zzz", "u_owner", "member")).rejects.toMatchObject({ status: 404 });
  });
  test("too low a role is 403", async () => {
    await expect(assertOrgRole(lookup(ROWS), "org_1", "u_member", "admin")).rejects.toBeInstanceOf(OrgRoleError);
    await expect(assertOrgRole(lookup(ROWS), "org_1", "u_member", "admin")).rejects.toMatchObject({ status: 403, code: "insufficient_role" });
  });
});

describe("requireOrgRole", () => {
  const who = (id: string) => async () => ({
    user: { id, email: "", name: null, locale: "es" as const },
    session: { id: "s", activeOrganizationId: null },
  });
  test("no session → AuthRequiredError", async () => {
    await expect(
      requireOrgRole(new Request("https://x"), "org_1", "member", { lookup: lookup(ROWS), requireUser: async () => null }),
    ).rejects.toBeInstanceOf(AuthRequiredError);
  });
  test("session + role ok → context with the member row", async () => {
    const ctx = await requireOrgRole(new Request("https://x"), "org_1", "admin", { lookup: lookup(ROWS), requireUser: who("u_owner") });
    expect(ctx.member.role).toBe("owner");
    expect(ctx.user.id).toBe("u_owner");
  });
});
