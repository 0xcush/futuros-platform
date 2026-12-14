// The one place row visibility is decided. Every read or write of
// conversation, message and saved_item goes through the predicate below;
// scope.test.ts greps api/ and server/ to keep it that way.
//
// The Drizzle table bindings for conversation/message are re-exported
// here so DbConversationStore (and any later store) imports them from this
// module — the grep guard still catches a raw `.from(conversation)` anywhere
// else. Do not rename the schema import in callers to dodge the guard.
//
// Two ownership-changing writes are deliberately single raw SQL statements in
// server/orgs/store-drizzle.ts (removeMember detaches an ex-member's org-visible
// rows; deleteOrg returns them to their owners): they must be atomic with the
// membership change, which the Drizzle builder over Neon HTTP cannot express.
// store-drizzle.pg.test.ts proves them on a real Postgres engine.
import { and, eq, inArray, or, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { conversation, message, savedItem } from "../db/schema/app.js";

/** Scoped table bindings — import these (not schema/app) for conversation, message
 *  and saved_item access, under their own names (the grep guard in scope.test.ts
 *  only accepts a file that imports the table from here). */
export { conversation, message, savedItem };

export type Visibility = "private" | "org";
export type OrgRole = "owner" | "admin" | "member";

export interface ScopedColumns {
  ownerUserId: AnyPgColumn;
  organizationId: AnyPgColumn;
  visibility: AnyPgColumn;
}

export interface ScopedRow {
  ownerUserId: string | null;
  organizationId: string | null;
  visibility: Visibility;
}

export interface Membership {
  organizationId: string;
  role: OrgRole;
}

/** "owner = me OR (organization_id ∈ my orgs AND visibility = 'org')". */
export function visibleTo(table: ScopedColumns, userId: string, orgIds: readonly string[]): SQL {
  const mine = eq(table.ownerUserId, userId);
  if (orgIds.length === 0) return mine;
  const shared = and(inArray(table.organizationId, [...orgIds]), eq(table.visibility, "org"));
  return or(mine, shared) as SQL;
}

function membershipFor(row: ScopedRow, memberships: readonly Membership[]): Membership | undefined {
  if (row.visibility !== "org" || !row.organizationId) return undefined;
  return memberships.find((m) => m.organizationId === row.organizationId);
}

export function canRead(row: ScopedRow, userId: string, memberships: readonly Membership[]): boolean {
  if (row.ownerUserId !== null && row.ownerUserId === userId) return true;
  return membershipFor(row, memberships) !== undefined;
}

/** Owner edits their own rows; org owner/admin edit any org-visible row (incl.
 *  rows whose owner left, ownerUserId null). Members never edit others' rows. */
export function canEdit(row: ScopedRow, userId: string, memberships: readonly Membership[]): boolean {
  if (row.ownerUserId !== null && row.ownerUserId === userId) return true;
  const m = membershipFor(row, memberships);
  return m !== undefined && (m.role === "owner" || m.role === "admin");
}
