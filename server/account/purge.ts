// Hard delete after the soft-delete grace period, plus the audit
// retention sweep. Pure orchestration over PurgeStore so the cascade is
// unit-tested with the in-memory store.

import type { PurgeStore } from "./store.js";

export const PURGE_GRACE_DAYS = 7;
export const AUDIT_RETENTION_MONTHS = 12;

export interface PurgeReport {
  user_id: string;
  detached: { conversations: number; saved_items: number };
  deleted: { conversations: number; saved_items: number };
  audit_anonymized: number;
  user_deleted: boolean;
  error?: string;
}

/** Users soft-deleted at or before this instant are due. */
export function purgeCutoff(now: Date): Date {
  return new Date(now.getTime() - PURGE_GRACE_DAYS * 86_400_000);
}

/** audit_event rows older than this are past the 12-month retention promised by
 *  the privacy notice. */
export function auditRetentionCutoff(now: Date): Date {
  const d = new Date(now.getTime());
  d.setUTCMonth(d.getUTCMonth() - AUDIT_RETENTION_MONTHS);
  return d;
}

/** Order is load-bearing: detach shared rows BEFORE the user delete (so the FK
 *  set-null never races a cascade), anonymize audit BEFORE the actor id is gone.
 *  Each step is idempotent: a crash leaves `deleted_at` set and the next daily
 *  run repeats the remaining steps. */
export async function purgeUser(store: PurgeStore, userId: string, actorHash: string): Promise<PurgeReport> {
  const detached = await store.detachOrgRows(userId);
  const deleted = await store.deletePrivateRows(userId);
  const audit_anonymized = await store.anonymizeAudit(userId, actorHash);
  const user_deleted = await store.deleteUser(userId);
  return { user_id: userId, detached, deleted, audit_anonymized, user_deleted };
}

export async function runPurge(
  store: PurgeStore,
  now: Date,
  hash: (userId: string) => string,
  limit = 100,
): Promise<{ cutoff: string; purged: PurgeReport[]; audit_deleted: number; audit_cutoff: string }> {
  const cutoff = purgeCutoff(now);
  const due = await store.listUsersDeletedBefore(cutoff, limit);
  const purged: PurgeReport[] = [];
  for (const { id } of due) {
    try {
      purged.push(await purgeUser(store, id, hash(id)));
    } catch (e) {
      purged.push({
        user_id: id,
        detached: { conversations: 0, saved_items: 0 },
        deleted: { conversations: 0, saved_items: 0 },
        audit_anonymized: 0,
        user_deleted: false,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  const auditCutoff = auditRetentionCutoff(now);
  let audit_deleted = 0;
  try {
    audit_deleted = await store.deleteAuditOlderThan(auditCutoff);
  } catch (e) {
    console.error("[auth] audit_retention_failed", e instanceof Error ? e.message : String(e));
  }
  return { cutoff: cutoff.toISOString(), purged, audit_deleted, audit_cutoff: auditCutoff.toISOString() };
}
