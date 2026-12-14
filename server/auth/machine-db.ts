// Postgres adapters for API keys and embed tokens. The Db is injected so the
// hermetic tests (PGlite) and production (Neon HTTP) share one implementation.
// Imports only the schema and the DB type: no Better Auth, so api/machine-verify
// can build a verifier without a second copy of the auth instance's plugin set.

import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { apikey, embedToken, user } from "../db/schema/index.js";
import type { ApiKeyRow, ApiKeyStore, ApiKeyVerifier, KeyMinter, VerifyApiKeyResult } from "./api-keys.js";
import type { EmbedTokenRepo } from "./embed-tokens-handler.js";
import type { EmbedTokenRow, EmbedTokenStore } from "./embed-tokens.js";

async function userDeleted(db: Db, userId: string): Promise<boolean> {
  const rows = await db.select({ deletedAt: user.deletedAt }).from(user).where(eq(user.id, userId)).limit(1);
  // A missing user row is as dead as a soft-deleted one.
  return rows.length === 0 || rows[0]!.deletedAt != null;
}

function toKeyRow(r: typeof apikey.$inferSelect): ApiKeyRow {
  return {
    id: r.id,
    name: r.name ?? null,
    start: r.start ?? null,
    createdAt: new Date(r.createdAt),
    expiresAt: r.expiresAt ? new Date(r.expiresAt) : null,
    lastRequest: r.lastRequest ? new Date(r.lastRequest) : null,
    enabled: r.enabled !== false,
  };
}

export function drizzleApiKeyStore(db: Db): ApiKeyStore {
  return {
    async list(userId) {
      const rows = await db.select().from(apikey).where(eq(apikey.referenceId, userId)).orderBy(desc(apikey.createdAt));
      return rows.map(toKeyRow);
    },
    async revoke(userId, keyId) {
      // referenceId = the SESSION user: another account's key id is a 404.
      const gone = await db
        .delete(apikey)
        .where(and(eq(apikey.id, keyId), eq(apikey.referenceId, userId)))
        .returning({ id: apikey.id });
      return gone.length > 0;
    },
    async touch(keyId, at) {
      await db.update(apikey).set({ lastRequest: at }).where(eq(apikey.id, keyId));
    },
    userDeleted: (userId) => userDeleted(db, userId),
  };
}

/** Minter over Better Auth's server-side createApiKey (no request → the plugin
 *  accepts `userId` in the body; format and hashing stay the plugin's). */
export function betterAuthKeyMinter(db: Db, getAuthApi: () => Promise<{ createApiKey: (a: unknown) => Promise<unknown> }>): KeyMinter {
  return {
    async mint({ userId, name, expiresInSeconds }) {
      const api = await getAuthApi();
      const created = (await api.createApiKey({
        body: { name, userId, ...(expiresInSeconds ? { expiresIn: expiresInSeconds } : {}) },
      })) as { id: string; key: string };
      const row = (await db.select().from(apikey).where(eq(apikey.id, created.id)).limit(1))[0];
      if (!row) throw new Error("api_key_created_but_missing");
      return { key: created.key, row: toKeyRow(row) };
    },
  };
}

/** Verifier over Better Auth's server-only verifyApiKey. The plugin's own
 *  rate limiter is OFF (api-key-plugin.ts): the per-key ceiling is charged at
 *  the wall on every request, cache hits included. */
export function betterAuthVerifier(getAuthApi: () => Promise<{ verifyApiKey: (a: unknown) => Promise<unknown> }>): ApiKeyVerifier {
  return {
    async verify(key) {
      const api = await getAuthApi();
      return (await api.verifyApiKey({ body: { key } })) as VerifyApiKeyResult;
    },
  };
}

function toTokenRow(r: typeof embedToken.$inferSelect): EmbedTokenRow {
  return {
    id: r.id,
    ownerUserId: r.ownerUserId,
    organizationId: r.organizationId ?? null,
    tokenHash: r.tokenHash,
    label: r.label,
    scope: Array.isArray(r.scope) ? (r.scope as string[]) : [],
    expiresAt: new Date(r.expiresAt),
    revokedAt: r.revokedAt ? new Date(r.revokedAt) : null,
    createdAt: new Date(r.createdAt),
  };
}

export function drizzleEmbedTokenRepo(db: Db): EmbedTokenRepo & EmbedTokenStore {
  return {
    async findByHash(hash) {
      const rows = await db.select().from(embedToken).where(eq(embedToken.tokenHash, hash)).limit(1);
      return rows[0] ? toTokenRow(rows[0]) : null;
    },
    userDeleted: (userId) => userDeleted(db, userId),
    async listForUser(userId) {
      const rows = await db.select().from(embedToken).where(eq(embedToken.ownerUserId, userId)).orderBy(desc(embedToken.createdAt));
      return rows.map(toTokenRow);
    },
    async insert(row) {
      const [r] = await db.insert(embedToken).values({ ...row, organizationId: null }).returning();
      return toTokenRow(r!);
    },
    async revoke(id, ownerUserId, now) {
      const gone = await db
        .update(embedToken)
        .set({ revokedAt: now })
        .where(and(eq(embedToken.id, id), eq(embedToken.ownerUserId, ownerUserId), isNull(embedToken.revokedAt)))
        .returning({ id: embedToken.id });
      return gone.length > 0;
    },
  };
}
