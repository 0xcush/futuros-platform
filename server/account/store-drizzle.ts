// Drizzle implementation of WorkspaceStore. neon-http has no transactions:
// every method is a single statement. conversation, message and saved_item are
// imported from server/auth/scope.ts and every read of them carries the
// visibleTo(...) predicate; org ids are passed there when org sharing applies.

import { and, asc, desc, eq, inArray, isNull, like, lt, lte, ne, sql } from "drizzle-orm";
import { conversation, message, savedItem, visibleTo } from "../auth/scope.js";
import type { Db } from "../db/client.js";
import { apikey, member, session, user } from "../db/schema/auth.js";
import { auditEvent, civicAction, embedToken, userPreference } from "../db/schema/app.js";
import type { WorkspaceStore } from "./store.js";
import type {
  AccountUser,
  AuditExportRow,
  CivicKind,
  CivicRow,
  CivicTallyRow,
  ConversationRow,
  Locale,
  MessageRow,
  SavedItemRow,
  SavedKind,
} from "./types.js";


const iso = (d: Date | string | null | undefined): string | null => (d == null ? null : d instanceof Date ? d.toISOString() : String(d));

export function isUniqueViolation(e: unknown): boolean {
  const code = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
  return code === "23505" || /duplicate key|unique constraint/i.test(String((e as Error)?.message ?? ""));
}

function savedRow(r: typeof savedItem.$inferSelect): SavedItemRow {
  return {
    id: r.id,
    owner_user_id: r.ownerUserId,
    organization_id: r.organizationId,
    kind: r.kind as SavedKind,
    name: r.name,
    payload: r.payload,
    visibility: r.visibility as "private" | "org",
    created_at: iso(r.createdAt)!,
    updated_at: iso(r.updatedAt)!,
    deleted_at: iso(r.deletedAt),
  };
}

function civicRow(r: typeof civicAction.$inferSelect): CivicRow {
  return {
    id: r.id,
    user_id: r.userId,
    kind: r.kind as CivicKind,
    target_id: r.targetId,
    payload: (r.payload ?? {}) as Record<string, unknown>,
    created_at: iso(r.createdAt)!,
    revoked_at: iso(r.revokedAt),
  };
}

function conversationRow(r: typeof conversation.$inferSelect): ConversationRow {
  return {
    id: r.id,
    owner_user_id: r.ownerUserId,
    organization_id: r.organizationId,
    title: r.title,
    visibility: r.visibility as "private" | "org",
    last_message_at: iso(r.lastMessageAt),
    created_at: iso(r.createdAt)!,
    updated_at: iso(r.updatedAt)!,
    deleted_at: iso(r.deletedAt),
  };
}

function messageRow(r: typeof message.$inferSelect): MessageRow {
  return {
    id: r.id,
    conversation_id: r.conversationId,
    seq: r.seq,
    role: r.role as "user" | "assistant",
    content: r.content,
    citations: r.citations,
    viz: r.viz,
    followups: r.followups,
    generation_id: r.generationId,
    model: r.model,
    truncated: !!r.truncated,
    created_at: iso(r.createdAt)!,
  };
}

function accountUser(r: typeof user.$inferSelect): AccountUser {
  const locale: Locale = r.locale === "en" || r.locale === "pt" ? r.locale : "es";
  return {
    id: r.id,
    email: r.email,
    name: r.name?.trim() ? r.name : null,
    locale,
    image: r.image ?? null,
    deletedAt: iso(r.deletedAt),
    createdAt: iso(r.createdAt),
  };
}

/** Owner-only view of saved_item (org sharing widens `orgIds`). */
const mine = (userId: string) => visibleTo(savedItem, userId, []);

export function createDrizzleStore(getDb: () => Db): WorkspaceStore {
  return {
    async getUser(userId) {
      const rows = await getDb().select().from(user).where(eq(user.id, userId)).limit(1);
      return rows[0] ? accountUser(rows[0]) : null;
    },
    async softDeleteUser(userId, at) {
      const rows = await getDb()
        .update(user)
        .set({ deletedAt: at })
        .where(and(eq(user.id, userId), isNull(user.deletedAt)))
        .returning({ id: user.id });
      return rows.length > 0;
    },
    async deleteAllSessions(userId) {
      const rows = await getDb().delete(session).where(eq(session.userId, userId)).returning({ id: session.id });
      return rows.length;
    },
    async disableApiKeys(userId) {
      const rows = await getDb()
        .update(apikey)
        .set({ enabled: false, updatedAt: new Date() })
        .where(and(eq(apikey.referenceId, userId), sql`${apikey.enabled} IS NOT FALSE`))
        .returning({ id: apikey.id });
      return rows.length;
    },
    async revokeEmbedTokens(userId, at) {
      const rows = await getDb()
        .update(embedToken)
        .set({ revokedAt: at })
        .where(and(eq(embedToken.ownerUserId, userId), isNull(embedToken.revokedAt)))
        .returning({ id: embedToken.id });
      return rows.length;
    },
    async soleOwnerOrgsWithOthers(userId) {
      const db = getDb();
      const owned = await db.select({ orgId: member.organizationId }).from(member).where(and(eq(member.userId, userId), eq(member.role, "owner")));
      const out: string[] = [];
      for (const { orgId } of owned) {
        const otherOwners = await db
          .select({ id: member.id })
          .from(member)
          .where(and(eq(member.organizationId, orgId), eq(member.role, "owner"), ne(member.userId, userId)))
          .limit(1);
        if (otherOwners.length > 0) continue;
        const others = await db.select({ id: member.id }).from(member).where(and(eq(member.organizationId, orgId), ne(member.userId, userId))).limit(1);
        if (others.length > 0) out.push(orgId);
      }
      return out;
    },

    async getPreferences(userId) {
      const rows = await getDb().select().from(userPreference).where(eq(userPreference.userId, userId));
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    },
    async setPreferences(userId, entries, at, opts) {
      if (!entries.length) return;
      const q = getDb()
        .insert(userPreference)
        .values(entries.map((e) => ({ userId, key: e.key, value: e.value, updatedAt: at })));
      if (opts?.ifAbsent) await q.onConflictDoNothing({ target: [userPreference.userId, userPreference.key] });
      else await q.onConflictDoUpdate({ target: [userPreference.userId, userPreference.key], set: { value: sql`excluded.value`, updatedAt: at } });
    },

    async listSaved(userId, kind) {
      const rows = await getDb()
        .select()
        .from(savedItem)
        .where(and(mine(userId), eq(savedItem.visibility, "private"), isNull(savedItem.deletedAt), kind ? eq(savedItem.kind, kind) : undefined))
        .orderBy(desc(savedItem.updatedAt));
      return rows.map(savedRow);
    },
    async countSaved(userId, kind) {
      const rows = await getDb()
        .select({ n: sql<number>`count(*)::int` })
        .from(savedItem)
        .where(and(mine(userId), eq(savedItem.visibility, "private"), isNull(savedItem.deletedAt), eq(savedItem.kind, kind)));
      return Number(rows[0]?.n ?? 0);
    },
    async getSaved(userId, id) {
      const rows = await getDb()
        .select()
        .from(savedItem)
        .where(and(eq(savedItem.id, id), mine(userId), eq(savedItem.visibility, "private"), isNull(savedItem.deletedAt)))
        .limit(1);
      return rows[0] ? savedRow(rows[0]) : null;
    },
    async insertSaved(row, at) {
      try {
        const rows = await getDb()
          .insert(savedItem)
          .values({ ownerUserId: row.owner_user_id, organizationId: null, kind: row.kind, name: row.name, payload: row.payload, visibility: "private", createdAt: at, updatedAt: at })
          .returning();
        return rows[0] ? savedRow(rows[0]) : null;
      } catch (e) {
        if (isUniqueViolation(e)) return null;
        throw e;
      }
    },
    async updateSaved(userId, id, patch, at) {
      try {
        const rows = await getDb()
          .update(savedItem)
          .set({ ...(patch.name !== undefined ? { name: patch.name } : {}), ...(patch.payload !== undefined ? { payload: patch.payload } : {}), updatedAt: at })
          .where(and(eq(savedItem.id, id), mine(userId), eq(savedItem.visibility, "private"), isNull(savedItem.deletedAt)))
          .returning();
        return rows[0] ? savedRow(rows[0]) : null;
      } catch (e) {
        if (isUniqueViolation(e)) return null;
        throw e;
      }
    },
    async softDeleteSaved(userId, id, at) {
      const rows = await getDb()
        .update(savedItem)
        .set({ deletedAt: at })
        .where(and(eq(savedItem.id, id), mine(userId), eq(savedItem.visibility, "private"), isNull(savedItem.deletedAt)))
        .returning({ id: savedItem.id });
      return rows.length > 0;
    },

    async getCivic(id) {
      const rows = await getDb().select().from(civicAction).where(eq(civicAction.id, id)).limit(1);
      return rows[0] ? civicRow(rows[0]) : null;
    },
    async findCivic(userId, kind, target) {
      const rows = await getDb()
        .select()
        .from(civicAction)
        .where(and(eq(civicAction.userId, userId), eq(civicAction.kind, kind), eq(civicAction.targetId, target), isNull(civicAction.revokedAt)))
        .limit(1);
      return rows[0] ? civicRow(rows[0]) : null;
    },
    async listCivic(kind, target, limit) {
      const rows = await getDb()
        .select()
        .from(civicAction)
        .where(and(eq(civicAction.kind, kind), eq(civicAction.targetId, target), isNull(civicAction.revokedAt)))
        .orderBy(desc(civicAction.createdAt))
        .limit(limit);
      return rows.map(civicRow);
    },
    async listCivicForTargets(kind, targets) {
      if (!targets.length) return [];
      const rows = await getDb()
        .select()
        .from(civicAction)
        .where(and(eq(civicAction.kind, kind), inArray(civicAction.targetId, targets), isNull(civicAction.revokedAt)));
      return rows.map(civicRow);
    },
    async tallyCivic(kind, scope) {
      const where =
        "target" in scope ? eq(civicAction.targetId, scope.target) : like(civicAction.targetId, `${scope.prefix.replace(/[\\%_]/g, "\\$&")}%`);
      const value = sql<string | null>`${civicAction.payload}->>'value'`;
      const rows = await getDb()
        .select({ target_id: civicAction.targetId, value, n: sql<number>`count(*)::int` })
        .from(civicAction)
        .where(and(eq(civicAction.kind, kind), isNull(civicAction.revokedAt), where))
        .groupBy(civicAction.targetId, value);
      return rows.map((r): CivicTallyRow => ({ target_id: r.target_id, value: r.value, n: Number(r.n) }));
    },
    async listCivicByUser(userId) {
      const rows = await getDb().select().from(civicAction).where(eq(civicAction.userId, userId)).orderBy(desc(civicAction.createdAt));
      return rows.map(civicRow);
    },
    async insertCivic(row, at) {
      try {
        const rows = await getDb()
          .insert(civicAction)
          .values({ userId: row.user_id, kind: row.kind, targetId: row.target_id, payload: row.payload, createdAt: at })
          .returning();
        return rows[0] ? civicRow(rows[0]) : null;
      } catch (e) {
        if (isUniqueViolation(e)) return null;
        throw e;
      }
    },
    async updateCivicPayload(id, userId, payload) {
      const rows = await getDb()
        .update(civicAction)
        .set({ payload })
        .where(and(eq(civicAction.id, id), eq(civicAction.userId, userId), isNull(civicAction.revokedAt)))
        .returning();
      return rows[0] ? civicRow(rows[0]) : null;
    },
    async revokeCivic(id, userId, at) {
      const rows = await getDb()
        .update(civicAction)
        .set({ revokedAt: at })
        .where(and(eq(civicAction.id, id), eq(civicAction.userId, userId), isNull(civicAction.revokedAt)))
        .returning({ id: civicAction.id });
      return rows.length > 0;
    },

    async listAuditByActor(userId, limit) {
      const rows = await getDb().select().from(auditEvent).where(eq(auditEvent.actorUserId, userId)).orderBy(desc(auditEvent.createdAt)).limit(limit);
      return rows.map(
        (r): AuditExportRow => ({
          id: String(r.id),
          action: r.action,
          target: r.target,
          ua_class: r.uaClass,
          meta: (r.meta ?? {}) as Record<string, unknown>,
          created_at: iso(r.createdAt)!,
        }),
      );
    },
    async listOwnedConversations(userId) {
      const rows = await getDb()
        .select()
        .from(conversation)
        .where(and(visibleTo(conversation, userId, []), isNull(conversation.deletedAt)))
        .orderBy(desc(conversation.createdAt));
      return rows.map(conversationRow);
    },
    async listMessagesFor(conversationIds) {
      if (!conversationIds.length) return [];
      // Ids come from listOwnedConversations (already through visibleTo).
      const rows = await getDb().select().from(message).where(inArray(message.conversationId, conversationIds)).orderBy(asc(message.conversationId), asc(message.seq));
      return rows.map(messageRow);
    },

    async listUsersDeletedBefore(cutoff, limit) {
      return getDb().select({ id: user.id }).from(user).where(lte(user.deletedAt, cutoff)).limit(limit);
    },
    async detachOrgRows(userId) {
      const db = getDb();
      const c = await db
        .update(conversation)
        .set({ ownerUserId: null })
        .where(and(eq(conversation.ownerUserId, userId), eq(conversation.visibility, "org")))
        .returning({ id: conversation.id });
      const s = await db
        .update(savedItem)
        .set({ ownerUserId: null })
        .where(and(eq(savedItem.ownerUserId, userId), eq(savedItem.visibility, "org")))
        .returning({ id: savedItem.id });
      return { conversations: c.length, saved_items: s.length };
    },
    async deletePrivateRows(userId) {
      const db = getDb();
      // message rows cascade from conversation.
      const c = await db
        .delete(conversation)
        .where(and(eq(conversation.ownerUserId, userId), eq(conversation.visibility, "private")))
        .returning({ id: conversation.id });
      const s = await db
        .delete(savedItem)
        .where(and(eq(savedItem.ownerUserId, userId), eq(savedItem.visibility, "private")))
        .returning({ id: savedItem.id });
      return { conversations: c.length, saved_items: s.length };
    },
    async anonymizeAudit(userId, actorHash) {
      const rows = await getDb()
        .update(auditEvent)
        .set({
          actorUserId: null,
          target: sql`CASE WHEN ${auditEvent.target} = ${userId} THEN ${actorHash} ELSE ${auditEvent.target} END`,
          meta: sql`coalesce(${auditEvent.meta}, '{}'::jsonb) || ${JSON.stringify({ actor_hash: actorHash })}::jsonb`,
        })
        .where(sql`${auditEvent.actorUserId} = ${userId} OR ${auditEvent.target} = ${userId}`)
        .returning({ id: auditEvent.id });
      return rows.length;
    },
    async deleteAuditOlderThan(cutoff) {
      const rows = await getDb().delete(auditEvent).where(lt(auditEvent.createdAt, cutoff)).returning({ id: auditEvent.id });
      return rows.length;
    },
    async deleteUser(userId) {
      const rows = await getDb().delete(user).where(eq(user.id, userId)).returning({ id: user.id });
      return rows.length > 0;
    },
  };
}
