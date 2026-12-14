// The persistence contract of the organization endpoints. Rules (who may do
// what) live in handlers.ts; the store owns ATOMICITY: every method that can
// strand an organization without an owner, or leave shared rows pointing at a
// departed member, is a single SQL statement (store-drizzle.ts) so concurrent
// requests cannot interleave between the check and the write.

import type { MemberRow, OrgRole } from "../auth/org-roles.js";

export type { MemberRow, OrgRole };
export type Locale = "es" | "en" | "pt";

export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  role: OrgRole;
  /** The slug may be changed once; true after that change. */
  slugLocked: boolean;
}

export interface MemberView {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: OrgRole;
}

export interface InviteView {
  id: string;
  email: string;
  role: OrgRole;
  expiresAt: Date;
  inviterId: string;
}

export interface DetachCount {
  conversations: number;
  savedItems: number;
}

export type CreateOrgResult = { ok: true; org: OrgSummary } | { ok: false; reason: "slug_taken" };
export type UpdateOrgResult = { ok: true } | { ok: false; reason: "not_found" | "slug_taken" | "slug_locked" };
export type RemoveMemberResult = { ok: true; detached: DetachCount } | { ok: false; reason: "not_member" | "last_owner" };
export type SetRoleResult = { ok: true } | { ok: false; reason: "not_member" | "last_owner" };
export type CreateInviteResult =
  | { ok: true; invite: InviteView }
  | { ok: false; reason: "cap" | "duplicate" | "already_member" };

export interface OrgStore {
  listForUser(userId: string): Promise<OrgSummary[]>;
  getOrg(orgId: string): Promise<{ id: string; name: string; slug: string; slugLocked: boolean } | null>;
  findMember(orgId: string, userId: string): Promise<MemberRow | null>;
  listMembers(orgId: string): Promise<MemberView[]>;
  listPendingInvites(orgId: string): Promise<InviteView[]>;
  createOrg(input: { name: string; slug: string; ownerUserId: string }): Promise<CreateOrgResult>;
  updateOrg(orgId: string, patch: { name?: string; slug?: string }): Promise<UpdateOrgResult>;
  /** Org-visible conversations / saved items go back to their owners as private
   *  rows (ownerless ones are removed with the org), sessions pointing at the
   *  org are cleared, the org and its members/invitations are deleted. One statement. */
  deleteOrg(orgId: string): Promise<{ returned: DetachCount } | null>;
  /** Delete the membership unless it is the last owner; on success the member's
   *  org-visible rows lose their owner ("former member") and their sessions'
   *  active org is cleared. One statement. */
  removeMember(orgId: string, userId: string): Promise<RemoveMemberResult>;
  /** Change a role; demoting the last owner is refused. One statement. */
  setRole(orgId: string, userId: string, role: OrgRole): Promise<SetRoleResult>;
  createInvite(input: {
    organizationId: string;
    email: string;
    role: OrgRole;
    inviterId: string;
    expiresAt: Date;
    maxPending: number;
  }): Promise<CreateInviteResult>;
  cancelInvite(orgId: string, invitationId: string): Promise<boolean>;
  localeOfEmail(email: string): Promise<Locale | null>;
}
