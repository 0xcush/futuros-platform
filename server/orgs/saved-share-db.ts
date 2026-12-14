// Postgres SavedShareStore. saved_item is reached ONLY through the scope seam:
// the table and the visibleTo predicate are imported from server/auth/scope.ts
// (the grep guard in scope.test.ts enforces it).
import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { member } from "../db/schema/auth.js";
import { highestRole } from "../auth/org-roles.js";
import { savedItem as savedItemTable, visibleTo, type Membership } from "../auth/scope.js";
import type { SavedShareStore, SharedSavedRow } from "./saved-share.js";

function toRow(r: typeof savedItemTable.$inferSelect): SharedSavedRow {
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    ownerUserId: r.ownerUserId ?? null,
    organizationId: r.organizationId ?? null,
    visibility: r.visibility === "org" ? "org" : "private",
    updatedAt: new Date(r.updatedAt),
  };
}

function isUniqueViolation(e: unknown): boolean {
  for (let cur: unknown = e, i = 0; cur && i < 4; i++) {
    const err = cur as { code?: string; message?: string; cause?: unknown };
    if (err.code === "23505" || /duplicate key|unique constraint/i.test(String(err.message ?? ""))) return true;
    cur = err.cause;
  }
  return false;
}

export function drizzleSavedShareStore(db: Db): SavedShareStore {
  return {
    async memberships(userId): Promise<Membership[]> {
      const rows = await db.select({ organizationId: member.organizationId, role: member.role }).from(member).where(eq(member.userId, userId));
      return rows.map((r) => ({ organizationId: r.organizationId, role: highestRole(r.role) ?? "member" }));
    },
    async getVisible(id, userId, orgIds) {
      const [r] = await db
        .select()
        .from(savedItemTable)
        .where(and(eq(savedItemTable.id, id), isNull(savedItemTable.deletedAt), visibleTo(savedItemTable, userId, orgIds)))
        .limit(1);
      return r ? toRow(r) : null;
    },
    async setVisibility(id, patch) {
      try {
        const [r] = await db
          .update(savedItemTable)
          .set({ visibility: patch.visibility, organizationId: patch.organizationId, updatedAt: new Date() })
          .where(and(eq(savedItemTable.id, id), isNull(savedItemTable.deletedAt)))
          .returning();
        return r ? toRow(r) : null;
      } catch (e) {
        // Un-sharing a watchlist / compare tray while a newer private one exists.
        if (isUniqueViolation(e)) return "conflict";
        throw e;
      }
    },
    async listOrgShared(orgId) {
      const rows = await db
        .select()
        .from(savedItemTable)
        .where(and(eq(savedItemTable.organizationId, orgId), eq(savedItemTable.visibility, "org"), isNull(savedItemTable.deletedAt)))
        .orderBy(desc(savedItemTable.updatedAt));
      return rows.map(toRow);
    },
  };
}
