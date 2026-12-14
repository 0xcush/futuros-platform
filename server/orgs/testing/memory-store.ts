// In-memory OrgStore with the same observable semantics as the SQL in
// store-drizzle.ts (which store-drizzle.pg.test.ts proves against real
// Postgres). Used by the handler tests so rules and HTTP shapes run hermetically.
import { highestRole } from "../../auth/org-roles.js";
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
} from "../store.js";

interface Org {
  id: string;
  name: string;
  slug: string;
  slugLocked: boolean;
}
interface Mem {
  memberId: string;
  organizationId: string;
  userId: string;
  role: OrgRole;
}

export interface MemoryOrgs extends OrgStore {
  orgs: Org[];
  members: Mem[];
  invites: Array<InviteView & { organizationId: string; status: string }>;
  users: Map<string, { name: string; email: string; locale: Locale }>;
  detachCalls: Array<{ orgId: string; userId: string }>;
  addUser(id: string, locale?: Locale): void;
  seedOrg(id: string, owners: string[], others?: Array<[string, OrgRole]>): void;
}

export function memoryOrgs(): MemoryOrgs {
  let n = 0;
  const s: MemoryOrgs = {
    orgs: [],
    members: [],
    invites: [],
    users: new Map(),
    detachCalls: [],
    addUser(id, locale = "es") {
      s.users.set(id, { name: `User ${id}`, email: `${id}@example.org`, locale });
    },
    seedOrg(id, owners, others = []) {
      s.orgs.push({ id, name: `Org ${id}`, slug: `slug-${id.replace(/_/g, "-")}`, slugLocked: false });
      for (const o of owners) s.members.push({ memberId: `m_${id}_${o}`, organizationId: id, userId: o, role: "owner" });
      for (const [u, r] of others) s.members.push({ memberId: `m_${id}_${u}`, organizationId: id, userId: u, role: r });
    },
    async listForUser(userId) {
      return s.members
        .filter((m) => m.userId === userId)
        .map((m): OrgSummary => {
          const o = s.orgs.find((x) => x.id === m.organizationId)!;
          return { id: o.id, name: o.name, slug: o.slug, role: m.role, slugLocked: o.slugLocked };
        });
    },
    async getOrg(orgId) {
      return s.orgs.find((o) => o.id === orgId) ?? null;
    },
    async findMember(orgId, userId) {
      const m = s.members.find((x) => x.organizationId === orgId && x.userId === userId);
      return m ? { ...m } : null;
    },
    async listMembers(orgId) {
      return s.members
        .filter((m) => m.organizationId === orgId)
        .map((m): MemberView => ({ memberId: m.memberId, userId: m.userId, name: s.users.get(m.userId)?.name ?? m.userId, email: s.users.get(m.userId)?.email ?? `${m.userId}@example.org`, role: m.role }));
    },
    async listPendingInvites(orgId) {
      return s.invites.filter((i) => i.organizationId === orgId && i.status === "pending");
    },
    async createOrg({ name, slug, ownerUserId }): Promise<CreateOrgResult> {
      if (s.orgs.some((o) => o.slug === slug)) return { ok: false, reason: "slug_taken" };
      const id = `new_${++n}`;
      s.orgs.push({ id, name, slug, slugLocked: false });
      s.members.push({ memberId: `m_${id}`, organizationId: id, userId: ownerUserId, role: "owner" });
      return { ok: true, org: { id, name, slug, role: "owner", slugLocked: false } };
    },
    async updateOrg(orgId, patch): Promise<UpdateOrgResult> {
      const o = s.orgs.find((x) => x.id === orgId);
      if (!o) return { ok: false, reason: "not_found" };
      if (patch.slug !== undefined) {
        if (o.slugLocked) return { ok: false, reason: "slug_locked" };
        if (s.orgs.some((x) => x.slug === patch.slug && x.id !== orgId)) return { ok: false, reason: "slug_taken" };
        o.slug = patch.slug;
        o.slugLocked = true;
      }
      if (patch.name !== undefined) o.name = patch.name;
      return { ok: true };
    },
    async deleteOrg(orgId) {
      if (!s.orgs.some((o) => o.id === orgId)) return null;
      s.orgs = s.orgs.filter((o) => o.id !== orgId);
      s.members = s.members.filter((m) => m.organizationId !== orgId);
      s.invites = s.invites.filter((i) => i.organizationId !== orgId);
      return { returned: { conversations: 0, savedItems: 0 } };
    },
    async removeMember(orgId, userId): Promise<RemoveMemberResult> {
      const m = s.members.find((x) => x.organizationId === orgId && x.userId === userId);
      if (!m) return { ok: false, reason: "not_member" };
      const owners = s.members.filter((x) => x.organizationId === orgId && highestRole(x.role) === "owner").length;
      if (m.role === "owner" && owners <= 1) return { ok: false, reason: "last_owner" };
      s.members = s.members.filter((x) => x !== m);
      s.detachCalls.push({ orgId, userId });
      const detached: DetachCount = { conversations: 2, savedItems: 1 };
      return { ok: true, detached };
    },
    async setRole(orgId, userId, role): Promise<SetRoleResult> {
      const m = s.members.find((x) => x.organizationId === orgId && x.userId === userId);
      if (!m) return { ok: false, reason: "not_member" };
      const owners = s.members.filter((x) => x.organizationId === orgId && x.role === "owner").length;
      if (m.role === "owner" && role !== "owner" && owners <= 1) return { ok: false, reason: "last_owner" };
      m.role = role;
      return { ok: true };
    },
    async createInvite({ organizationId, email, role, inviterId, expiresAt, maxPending }): Promise<CreateInviteResult> {
      const pending = s.invites.filter((i) => i.organizationId === organizationId && i.status === "pending");
      if (pending.some((i) => i.email === email)) return { ok: false, reason: "duplicate" };
      for (const m of s.members.filter((x) => x.organizationId === organizationId)) {
        if (s.users.get(m.userId)?.email === email) return { ok: false, reason: "already_member" };
      }
      if (pending.length >= maxPending) return { ok: false, reason: "cap" };
      const invite = { id: `inv_${++n}`, email, role, expiresAt, inviterId, organizationId, status: "pending" };
      s.invites.push(invite);
      return { ok: true, invite };
    },
    async cancelInvite(orgId, id) {
      const i = s.invites.find((x) => x.id === id && x.organizationId === orgId && x.status === "pending");
      if (!i) return false;
      i.status = "canceled";
      return true;
    },
    async localeOfEmail(email) {
      for (const u of s.users.values()) if (u.email === email) return u.locale;
      return null;
    },
  };
  return s;
}
