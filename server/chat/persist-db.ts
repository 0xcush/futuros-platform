// persist-db.ts — the Postgres ConversationStore.
//
// The only file in the chat lane that talks to Postgres for history. Table
// bindings come from server/auth/scope.ts (the scope seam); every conversation
// read on behalf of a user carries `visibleTo(...)` in its WHERE.
// Message rows are read/written by conversation id only after the handler (or
// persist.ts) resolved that conversation through the same predicate.
// `message.viz` carries MessageMeta (see types.ts).
//
// Local bindings are named conversationTable / messageTable so the scope grep
// (which looks for those identifiers as the from/insert argument) still
// catches a raw scoped-table access written anywhere else. Do not import the
// schema tables directly here to dodge that guard.

import { and, desc, eq, ilike, inArray, isNull, sql } from "drizzle-orm";
import { conversation as conversationTable, message as messageTable, visibleTo } from "../auth/scope.js";
import type { Db } from "../db/client.js";
import type { ChatCitation, MessageMeta } from "./types.js";
import type { Actor, ConversationRow, ConversationStore, ListOptions, MessageRow, NewMessage, RecentTurn } from "./persist.js";

async function loadDb(): Promise<Db> {
  const mod = await import("../db/client.js");
  // getDb() throws AuthConfigError when DATABASE_URL is unset; the caller
  // (conversationStoreFromEnv) turns that into "no store".
  return mod.getDb();
}

const iso = (d: unknown): string => (d instanceof Date ? d.toISOString() : typeof d === "string" ? d : "");

function rowToConversation(r: typeof conversationTable.$inferSelect): ConversationRow {
  return {
    id: String(r.id),
    // ownerUserId is nullable in the schema (ON DELETE SET NULL: "former
    // member" rows). Null never equals an actor id, so such rows are readable
    // through the org predicate and editable by org owner/admin via canEdit.
    ownerUserId: r.ownerUserId ? String(r.ownerUserId) : null,
    organizationId: r.organizationId ? String(r.organizationId) : null,
    title: String(r.title ?? ""),
    visibility: r.visibility === "org" ? "org" : "private",
    lastMessageAt: iso(r.lastMessageAt),
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
    deletedAt: r.deletedAt ? iso(r.deletedAt) : null,
  };
}

function rowToMessage(r: typeof messageTable.$inferSelect): MessageRow {
  return {
    id: String(r.id),
    conversationId: String(r.conversationId),
    seq: Number(r.seq),
    role: r.role === "assistant" ? "assistant" : "user",
    content: String(r.content ?? ""),
    citations: Array.isArray(r.citations) ? (r.citations as ChatCitation[]) : [],
    followups: Array.isArray(r.followups) ? (r.followups as string[]) : [],
    generationId: r.generationId ? String(r.generationId) : null,
    model: r.model ? String(r.model) : null,
    truncated: r.truncated === true,
    meta: (r.viz as MessageMeta | null) ?? null,
    createdAt: iso(r.createdAt),
  };
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function isUniqueViolation(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  return code === "23505" || /duplicate key/i.test(String((e as Error)?.message ?? ""));
}

export class DbConversationStore implements ConversationStore {
  constructor(private readonly db: Db) {}

  async createConversation(input: { ownerUserId: string; organizationId: string | null; title: string }): Promise<ConversationRow> {
    const [r] = await this.db
      .insert(conversationTable)
      .values({ ownerUserId: input.ownerUserId, organizationId: input.organizationId, title: input.title, visibility: "private", lastMessageAt: new Date() })
      .returning();
    return rowToConversation(r);
  }

  async getConversation(id: string, actor: Actor): Promise<ConversationRow | null> {
    const [r] = await this.db
      .select()
      .from(conversationTable)
      .where(and(eq(conversationTable.id, id), isNull(conversationTable.deletedAt), visibleTo(conversationTable, actor.userId, actor.orgIds)))
      .limit(1);
    return r ? rowToConversation(r) : null;
  }

  async listConversations(actor: Actor, opts: ListOptions): Promise<ConversationRow[]> {
    const scope =
      opts.scope === "personal"
        ? eq(conversationTable.ownerUserId, actor.userId)
        : visibleTo(conversationTable, actor.userId, actor.orgIds);
    const q = opts.q?.trim();
    const rows = await this.db
      .select()
      .from(conversationTable)
      .where(and(isNull(conversationTable.deletedAt), scope, ...(q ? [ilike(conversationTable.title, `%${escapeLike(q)}%`)] : [])))
      .orderBy(desc(conversationTable.lastMessageAt))
      .limit(opts.limit);
    return rows.map(rowToConversation);
  }

  async updateConversation(
    id: string,
    patch: Partial<Pick<ConversationRow, "title" | "visibility" | "organizationId" | "lastMessageAt">>,
  ): Promise<ConversationRow | null> {
    const [r] = await this.db
      .update(conversationTable)
      .set({
        updatedAt: new Date(),
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.visibility !== undefined ? { visibility: patch.visibility } : {}),
        ...(patch.organizationId !== undefined ? { organizationId: patch.organizationId } : {}),
        ...(patch.lastMessageAt !== undefined ? { lastMessageAt: new Date(patch.lastMessageAt) } : {}),
      })
      .where(and(eq(conversationTable.id, id), isNull(conversationTable.deletedAt)))
      .returning();
    return r ? rowToConversation(r) : null;
  }

  async softDeleteConversation(id: string): Promise<boolean> {
    const rows = await this.db
      .update(conversationTable)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(conversationTable.id, id), isNull(conversationTable.deletedAt)))
      .returning({ id: conversationTable.id });
    return rows.length > 0;
  }

  async listMessages(conversationId: string): Promise<MessageRow[]> {
    const rows = await this.db
      .select()
      .from(messageTable)
      .where(eq(messageTable.conversationId, conversationId))
      .orderBy(messageTable.seq);
    return rows.map(rowToMessage);
  }

  async appendMessage(input: NewMessage): Promise<MessageRow> {
    // seq = max+1 under the (conversation_id, seq) unique index; one retry
    // absorbs a concurrent append (two retries of the same turn).
    for (let attempt = 0; attempt < 2; attempt++) {
      const [{ max }] = await this.db
        .select({ max: sql<number>`coalesce(max(${messageTable.seq}), 0)` })
        .from(messageTable)
        .where(eq(messageTable.conversationId, input.conversationId));
      const seq = Number(max) + 1;
      try {
        const [r] = await this.db
          .insert(messageTable)
          .values({
            conversationId: input.conversationId,
            seq,
            role: input.role,
            content: input.content,
            citations: input.citations,
            followups: input.followups,
            generationId: input.generationId,
            model: input.model,
            truncated: input.truncated,
            viz: input.meta,
          })
          .returning();
        return rowToMessage(r);
      } catch (e) {
        if (attempt === 0 && isUniqueViolation(e)) continue;
        throw e;
      }
    }
    throw new Error("append_failed");
  }

  async findConversationByGeneration(ownerUserId: string, generationId: string): Promise<ConversationRow | null> {
    const [r] = await this.db
      .select({ c: conversationTable })
      .from(messageTable)
      .innerJoin(conversationTable, eq(messageTable.conversationId, conversationTable.id))
      .where(
        and(eq(messageTable.generationId, generationId), eq(conversationTable.ownerUserId, ownerUserId), isNull(conversationTable.deletedAt)),
      )
      .limit(1);
    return r ? rowToConversation(r.c) : null;
  }

  async readRecentTurns(limit: number): Promise<RecentTurn[]> {
    const users = await this.db
      .select({ m: messageTable, owner: conversationTable.ownerUserId })
      .from(messageTable)
      .innerJoin(conversationTable, eq(messageTable.conversationId, conversationTable.id))
      .where(eq(messageTable.role, "user"))
      .orderBy(desc(messageTable.createdAt))
      .limit(Math.max(1, limit));
    if (!users.length) return [];
    const ids = [...new Set(users.map((u) => String(u.m.conversationId)))];
    const assistants = await this.db
      .select()
      .from(messageTable)
      .where(and(inArray(messageTable.conversationId, ids), eq(messageTable.role, "assistant")));
    return users.map((u) => {
      const a = assistants.find((x) => String(x.conversationId) === String(u.m.conversationId) && Number(x.seq) === Number(u.m.seq) + 1);
      return { user: rowToMessage(u.m), assistant: a ? rowToMessage(a) : null, ownerUserId: u.owner ? String(u.owner) : null };
    });
  }
}

const ROLES = new Set<string>(["owner", "admin", "member"]);

/** The Actor for a user id with no session (an API key's owner). Org ids come
 *  from `member` rows, same rule as history-auth.ts resolveActor; there is no
 *  active org (a key is not a browser session). A lookup failure yields a
 *  personal-only actor. */
export async function actorForUserId(userId: string): Promise<Actor> {
  const personal: Actor = { userId, orgIds: [], memberships: [], activeOrgId: null };
  if (!process.env.DATABASE_URL) return personal;
  try {
    const [{ getDb }, { member }, { eq }] = await Promise.all([import("../db/client.js"), import("../db/schema/auth.js"), import("drizzle-orm")]);
    const rows = await getDb().select({ organizationId: member.organizationId, role: member.role }).from(member).where(eq(member.userId, userId));
    const memberships = rows.map((r) => ({
      organizationId: String(r.organizationId),
      role: (ROLES.has(r.role) ? r.role : "member") as "owner" | "admin" | "member",
    }));
    return { userId, orgIds: memberships.map((m) => m.organizationId), memberships, activeOrgId: null };
  } catch (e) {
    console.error(`[chat] key actor membership lookup failed: ${String((e as Error)?.message ?? e).slice(0, 200)}`);
    return personal;
  }
}

let cached: Promise<ConversationStore | null> | null = null;

/** The Postgres store when DATABASE_URL is set and the client loads; null
 *  otherwise (the caller then runs the pre-history behaviour / answers 503). */
export function conversationStoreFromEnv(env: Record<string, string | undefined> = process.env): Promise<ConversationStore | null> {
  if (!env.DATABASE_URL) return Promise.resolve(null);
  if (!cached) {
    cached = loadDb()
      .then((db) => new DbConversationStore(db) as ConversationStore)
      .catch((e) => {
        console.error(`[chat] history store unavailable: ${String((e as Error)?.message ?? e).slice(0, 200)}`);
        cached = null;
        return null;
      });
  }
  return cached;
}

/** Test seam: drop the cached store promise. */
export function __resetConversationStoreForTests(): void {
  cached = null;
}
