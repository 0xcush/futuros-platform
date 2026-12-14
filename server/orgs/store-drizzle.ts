// Postgres OrgStore. The Db is injected: Neon HTTP in production, PGlite in the
// SQL tests (store-drizzle.pg.test.ts).
//
// Why raw single-statement SQL for the dangerous writes: the Neon HTTP driver
// has no interactive transactions, and a "check owners, then delete" pair is a
// TOCTOU (two owners leaving at once leave an org with none). Each such method
// is ONE statement built from data-modifying CTEs:
//   • `owners` selects the owner rows FOR UPDATE, so a concurrent statement on
//     the same org waits on the lock and then re-reads the committed rows
//     (READ COMMITTED re-evaluates the locked rows), seeing the true count;
//   • the guarded write only fires while more than one owner remains;
//   • the follow-up writes (detach shared rows, clear active-org pointers) are
//     CTEs conditioned on the guarded write having happened, so a refused leave
//     changes nothing and an accepted one cannot half-apply.
// Table and column names below are literal (snake_case) on purpose.

import { randomBytes } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { invitation, member, organization, user } from "../db/schema/index.js";
import { highestRole, type MemberRow } from "../auth/org-roles.js";
import type {
  CreateInviteResult,
  CreateOrgResult,
  DetachCount,
  InviteView,
  Locale,
  MemberView,
  OrgRole,
  OrgStore,
  OrgSummary,
  RemoveMemberResult,
  SetRoleResult,
  UpdateOrgResult,
} from "./store.js";

const SLUG_EDITED = '{"slugEdited":true}';
const IS_OWNER = sql.raw(`(',' || role || ',') LIKE '%,owner,%'`);

export const newId = (): string => randomBytes(18).toString("base64url");

function isUniqueViolation(e: unknown): boolean {
  for (let cur: unknown = e, i = 0; cur && i < 4; i++) {
    const err = cur as { code?: string; message?: string; cause?: unknown };
    if (err.code === "23505" || /duplicate key|unique constraint/i.test(String(err.message ?? ""))) return true;
    cur = err.cause;
  }
  return false;
}

type Rows = { rows?: Array<Record<string, unknown>> };
const rowsOf = (r: unknown): Array<Record<string, unknown>> => (r as Rows).rows ?? [];
const num = (v: unknown): number => Number(v ?? 0);
const role = (raw: string | null | undefined): OrgRole => highestRole(raw) ?? "member";

export function drizzleOrgStore(db: Db): OrgStore {
  async function findMember(orgId: string, userId: string): Promise<MemberRow | null> {
    const rows = await db
      .select({ memberId: member.id, organizationId: member.organizationId, userId: member.userId, role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, orgId), eq(member.userId, userId)))
      .limit(1);
    return rows[0] ?? null;
  }

  return {
    findMember,

    async listForUser(userId) {
      const rows = await db
        .select({ id: organization.id, name: organization.name, slug: organization.slug, metadata: organization.metadata, role: member.role })
        .from(member)
        .innerJoin(organization, eq(member.organizationId, organization.id))
        .where(eq(member.userId, userId))
        .orderBy(asc(organization.name));
      return rows.map(
        (r): OrgSummary => ({ id: r.id, name: r.name, slug: r.slug, role: role(r.role), slugLocked: (r.metadata ?? "").includes('"slugEdited":true') }),
      );
    },

    async getOrg(orgId) {
      const rows = await db
        .select({ id: organization.id, name: organization.name, slug: organization.slug, metadata: organization.metadata })
        .from(organization)
        .where(eq(organization.id, orgId))
        .limit(1);
      const r = rows[0];
      return r ? { id: r.id, name: r.name, slug: r.slug, slugLocked: (r.metadata ?? "").includes('"slugEdited":true') } : null;
    },

    async listMembers(orgId) {
      const rows = await db
        .select({ memberId: member.id, userId: member.userId, role: member.role, name: user.name, email: user.email })
        .from(member)
        .innerJoin(user, eq(member.userId, user.id))
        .where(eq(member.organizationId, orgId))
        .orderBy(asc(user.name));
      return rows.map((r): MemberView => ({ memberId: r.memberId, userId: r.userId, name: r.name, email: r.email, role: role(r.role) }));
    },

    async listPendingInvites(orgId) {
      const rows = await db
        .select()
        .from(invitation)
        .where(and(eq(invitation.organizationId, orgId), eq(invitation.status, "pending"), sql`${invitation.expiresAt} > now()`))
        .orderBy(asc(invitation.createdAt));
      return rows.map((r): InviteView => ({ id: r.id, email: r.email, role: role(r.role), expiresAt: new Date(r.expiresAt), inviterId: r.inviterId }));
    },

    async createOrg({ name, slug, ownerUserId }): Promise<CreateOrgResult> {
      const id = newId();
      try {
        await db.execute(sql`
          WITH o AS (
            INSERT INTO organization (id, name, slug, created_at) VALUES (${id}::text, ${name}::text, ${slug}::text, now()) RETURNING id
          )
          INSERT INTO member (id, organization_id, user_id, role, created_at)
          SELECT ${newId()}::text, id, ${ownerUserId}::text, 'owner', now() FROM o
        `);
      } catch (e) {
        if (isUniqueViolation(e)) return { ok: false, reason: "slug_taken" };
        throw e;
      }
      return { ok: true, org: { id, name, slug, role: "owner", slugLocked: false } };
    },

    async updateOrg(orgId, patch): Promise<UpdateOrgResult> {
      const set: { name?: string; slug?: string; metadata?: string } = {};
      if (patch.name !== undefined) set.name = patch.name;
      if (patch.slug !== undefined) {
        set.slug = patch.slug;
        set.metadata = SLUG_EDITED;
      }
      if (Object.keys(set).length === 0) return { ok: true };
      const where =
        patch.slug !== undefined
          ? and(eq(organization.id, orgId), sql`COALESCE(${organization.metadata}, '') NOT LIKE '%"slugEdited":true%'`)
          : eq(organization.id, orgId);
      try {
        const done = await db.update(organization).set(set).where(where).returning({ id: organization.id });
        if (done.length > 0) return { ok: true };
      } catch (e) {
        if (isUniqueViolation(e)) return { ok: false, reason: "slug_taken" };
        throw e;
      }
      const exists = await db.select({ id: organization.id }).from(organization).where(eq(organization.id, orgId)).limit(1);
      return { ok: false, reason: exists.length ? "slug_locked" : "not_found" };
    },

    async deleteOrg(orgId) {
      const res = await db.execute(sql`
        WITH ret_c AS (
          UPDATE conversation SET visibility = 'private', organization_id = NULL, updated_at = now()
          WHERE organization_id = ${orgId} AND visibility = 'org' AND owner_user_id IS NOT NULL RETURNING id
        ),
        ret_s AS (
          UPDATE saved_item SET visibility = 'private', organization_id = NULL, updated_at = now()
          WHERE organization_id = ${orgId} AND visibility = 'org' AND owner_user_id IS NOT NULL RETURNING id
        ),
        clr AS (
          UPDATE session SET active_organization_id = NULL WHERE active_organization_id = ${orgId} RETURNING id
        ),
        del AS (
          DELETE FROM organization WHERE id = ${orgId} RETURNING id
        )
        SELECT (SELECT count(*) FROM del)::int AS deleted,
               (SELECT count(*) FROM ret_c)::int AS conversations,
               (SELECT count(*) FROM ret_s)::int AS saved_items
      `);
      const r = rowsOf(res)[0];
      if (!r || num(r.deleted) === 0) return null;
      return { returned: { conversations: num(r.conversations), savedItems: num(r.saved_items) } };
    },

    async removeMember(orgId, userId): Promise<RemoveMemberResult> {
      const res = await db.execute(sql`
        WITH owners AS (
          SELECT id FROM member WHERE organization_id = ${orgId} AND ${IS_OWNER} FOR UPDATE
        ),
        del AS (
          DELETE FROM member
          WHERE organization_id = ${orgId} AND user_id = ${userId}
            AND (NOT (${IS_OWNER}) OR (SELECT count(*) FROM owners) > 1)
          RETURNING id
        ),
        det_c AS (
          UPDATE conversation SET owner_user_id = NULL, updated_at = now()
          WHERE organization_id = ${orgId} AND owner_user_id = ${userId} AND visibility = 'org'
            AND EXISTS (SELECT 1 FROM del) RETURNING id
        ),
        det_s AS (
          UPDATE saved_item SET owner_user_id = NULL, updated_at = now()
          WHERE organization_id = ${orgId} AND owner_user_id = ${userId} AND visibility = 'org'
            AND EXISTS (SELECT 1 FROM del) RETURNING id
        ),
        clr AS (
          UPDATE session SET active_organization_id = NULL
          WHERE user_id = ${userId} AND active_organization_id = ${orgId} AND EXISTS (SELECT 1 FROM del) RETURNING id
        )
        SELECT (SELECT count(*) FROM del)::int AS removed,
               (SELECT count(*) FROM det_c)::int AS conversations,
               (SELECT count(*) FROM det_s)::int AS saved_items
      `);
      const r = rowsOf(res)[0];
      if (r && num(r.removed) > 0) {
        const detached: DetachCount = { conversations: num(r.conversations), savedItems: num(r.saved_items) };
        return { ok: true, detached };
      }
      return { ok: false, reason: (await findMember(orgId, userId)) ? "last_owner" : "not_member" };
    },

    async setRole(orgId, userId, newRole): Promise<SetRoleResult> {
      const res = await db.execute(sql`
        WITH owners AS (
          SELECT id FROM member WHERE organization_id = ${orgId} AND ${IS_OWNER} FOR UPDATE
        ),
        upd AS (
          UPDATE member SET role = ${newRole}::text
          WHERE organization_id = ${orgId} AND user_id = ${userId}
            AND (${newRole}::text = 'owner' OR NOT (${IS_OWNER}) OR (SELECT count(*) FROM owners) > 1)
          RETURNING id
        )
        SELECT count(*)::int AS changed FROM upd
      `);
      if (num(rowsOf(res)[0]?.changed) > 0) return { ok: true };
      return { ok: false, reason: (await findMember(orgId, userId)) ? "last_owner" : "not_member" };
    },

    async createInvite({ organizationId, email, role: inviteRole, inviterId, expiresAt, maxPending }): Promise<CreateInviteResult> {
      const id = newId();
      const res = await db.execute(sql`
        INSERT INTO invitation (id, organization_id, email, role, status, expires_at, created_at, inviter_id)
        SELECT ${id}::text, ${organizationId}::text, ${email}::text, ${inviteRole}::text, 'pending', ${expiresAt.toISOString()}::timestamptz, now(), ${inviterId}::text
        WHERE (SELECT count(*) FROM invitation
               WHERE organization_id = ${organizationId} AND status = 'pending' AND expires_at > now()) < ${maxPending}::int
          AND NOT EXISTS (SELECT 1 FROM invitation
               WHERE organization_id = ${organizationId} AND status = 'pending' AND expires_at > now() AND lower(email) = ${email}::text)
          AND NOT EXISTS (SELECT 1 FROM member m JOIN "user" u ON u.id = m.user_id
               WHERE m.organization_id = ${organizationId} AND lower(u.email) = ${email}::text)
        RETURNING id
      `);
      if (rowsOf(res).length > 0) return { ok: true, invite: { id, email, role: inviteRole, expiresAt, inviterId } };

      const pending = await db
        .select({ email: invitation.email })
        .from(invitation)
        .where(and(eq(invitation.organizationId, organizationId), eq(invitation.status, "pending"), sql`${invitation.expiresAt} > now()`));
      if (pending.some((p) => p.email.toLowerCase() === email)) return { ok: false, reason: "duplicate" };
      const members = await db
        .select({ email: user.email })
        .from(member)
        .innerJoin(user, eq(member.userId, user.id))
        .where(eq(member.organizationId, organizationId));
      if (members.some((m) => m.email.toLowerCase() === email)) return { ok: false, reason: "already_member" };
      return { ok: false, reason: "cap" };
    },

    async cancelInvite(orgId, invitationId) {
      const done = await db
        .update(invitation)
        .set({ status: "canceled" })
        .where(and(eq(invitation.id, invitationId), eq(invitation.organizationId, orgId), eq(invitation.status, "pending")))
        .returning({ id: invitation.id });
      return done.length > 0;
    },

    async localeOfEmail(email): Promise<Locale | null> {
      const rows = await db.select({ locale: user.locale }).from(user).where(sql`lower(${user.email}) = ${email.toLowerCase()}`).limit(1);
      const l = rows[0]?.locale;
      return l === "es" || l === "en" || l === "pt" ? l : null;
    },
  };
}
