import { captureServerEvent } from "../analytics/posthog.js";
import { auditCtx, json, readWorkspaceBody, requireWrite, type WorkspaceDeps } from "./deps.js";
import { hashUserId } from "./ids.js";
import { PURGE_GRACE_DAYS } from "./purge.js";

export { PURGE_GRACE_DAYS };

export function normalizeEmail(v: unknown): string {
  return typeof v === "string" ? v.trim().toLowerCase() : "";
}

/** Soft delete. In this order, every step idempotent:
 *   1. refuse (409) while the user is the sole owner of an organization that
 *      still has other members: ownership must be transferred first;
 *   2. `deleted_at` set (from here login is refused and every session lookup
 *      reads as signed out);
 *   3. every session row removed, API keys disabled, embed tokens revoked, so
 *      machine credentials die with the account (the credential verifier must also check
 *      `user.deletedAt`);
 *   4. audit row (hashed target) + analytics event (pseudonym, never the email).
 *  The daily purge cron hard-deletes after PURGE_GRACE_DAYS. */
export async function handleDeletePost(req: Request, deps: WorkspaceDeps): Promise<Response> {
  const a = await requireWrite(req, deps, "ws-delete", 5, 60 * 60_000);
  if ("response" in a) return a.response;
  const body = await readWorkspaceBody(req, 4_000);
  if (body instanceof Response) return body;
  if (normalizeEmail(body.email) !== normalizeEmail(a.user.email)) return json({ error: "email_mismatch" }, 400);

  const now = deps.now();
  const ctx = auditCtx(req, deps);
  const target = hashUserId(a.user.id, deps.env) || null;

  const blocking = await deps.store.soleOwnerOrgsWithOthers(a.user.id);
  if (blocking.length > 0) {
    await deps.audit({ action: "account_delete_blocked", actorUserId: a.user.id, target, ...ctx, meta: { reason: "sole_owner", organizations: blocking.length } });
    return json(
      {
        error: "transfer_ownership_required",
        message: "You are the only owner of an organization that has other members. Transfer ownership (or remove the members) before deleting your account.",
        organizations: blocking.length,
      },
      409,
    );
  }

  await deps.store.softDeleteUser(a.user.id, now);
  const sessions = await deps.store.deleteAllSessions(a.user.id);
  const apiKeys = await deps.store.disableApiKeys(a.user.id);
  const embedTokens = await deps.store.revokeEmbedTokens(a.user.id, now);
  await deps.audit({
    action: "account_delete_requested",
    actorUserId: a.user.id,
    target,
    ...ctx,
    meta: { sessions_revoked: sessions, api_keys_disabled: apiKeys, embed_tokens_revoked: embedTokens },
  });
  await captureServerEvent({ event: "account_deleted", distinctId: target ?? "anonymous", properties: { $process_person_profile: false } }, deps.env, deps.fetchImpl);

  return json({ ok: true, purge_after: new Date(now.getTime() + PURGE_GRACE_DAYS * 86_400_000).toISOString() });
}
