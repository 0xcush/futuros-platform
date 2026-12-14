// Role checks for organization endpoints. Roles are stored as a
// plain string; Better Auth can store several comma-joined ("member,admin"), so
// the HIGHEST role wins. A non-member gets 404 (the org's existence is not
// confirmed to outsiders), a member with too low a role gets 403.
//
// `requireOrgRole` is exported from here rather than appended to session.ts:
// session.ts must stay free of anything that imports it back (the static-import
// cycle guard in server/account/import-cycles.test.ts).

import type { OrgRole } from "./scope.js";
import { requireUser, type SessionInfo, type SessionUser } from "./session.js";

export type { OrgRole };
export const ROLE_RANK: Record<OrgRole, number> = { member: 1, admin: 2, owner: 3 };

export function highestRole(raw: string | null | undefined): OrgRole | null {
  let best: OrgRole | null = null;
  for (const part of (raw ?? "").split(",")) {
    const r = part.trim() as OrgRole;
    if (ROLE_RANK[r] && (!best || ROLE_RANK[r] > ROLE_RANK[best])) best = r;
  }
  return best;
}

export function roleSatisfies(actual: string | null | undefined, required: OrgRole): boolean {
  const r = highestRole(actual);
  return r !== null && ROLE_RANK[r] >= ROLE_RANK[required];
}

export interface MemberRow {
  memberId: string;
  organizationId: string;
  userId: string;
  role: string;
}

export interface MemberLookup {
  findMember(orgId: string, userId: string): Promise<MemberRow | null>;
}

export class OrgRoleError extends Error {
  readonly status: 403 | 404;
  constructor(readonly code: "not_member" | "insufficient_role") {
    super(code);
    this.status = code === "not_member" ? 404 : 403;
  }
}

export class AuthRequiredError extends Error {
  readonly status = 401;
  constructor() {
    super("auth_required");
  }
}

export async function assertOrgRole(lookup: MemberLookup, orgId: string, userId: string, required: OrgRole): Promise<MemberRow> {
  const row = await lookup.findMember(orgId, userId);
  if (!row) throw new OrgRoleError("not_member");
  if (!roleSatisfies(row.role, required)) throw new OrgRoleError("insufficient_role");
  return row;
}

export interface RequireOrgRoleDeps {
  lookup: MemberLookup;
  requireUser?: (req: Request) => Promise<{ user: SessionUser; session: SessionInfo } | null>;
}

/** Session + membership + role in one call. Throws AuthRequiredError (401) or
 *  OrgRoleError (403/404). */
export async function requireOrgRole(
  req: Request,
  orgId: string,
  required: OrgRole,
  deps: RequireOrgRoleDeps,
): Promise<{ user: SessionUser; session: SessionInfo; member: MemberRow }> {
  const who = await (deps.requireUser ?? ((r) => requireUser(r)))(req);
  if (!who) throw new AuthRequiredError();
  return { ...who, member: await assertOrgRole(deps.lookup, orgId, who.user.id, required) };
}
