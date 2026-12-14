import { cronAuthorized } from "../http/cron-auth.js";
import { json, type WorkspaceDeps } from "./deps.js";
import { hashUserId } from "./ids.js";
import { runPurge } from "./purge.js";

/** Cron entry. 401 without `Authorization: Bearer $CRON_SECRET` on BOTH verbs
 *  (vercel.json invokes GET). Checked before anything touches the database. */
export async function handlePurge(req: Request, deps: WorkspaceDeps): Promise<Response> {
  if (!cronAuthorized(req, deps.env)) return json({ error: "unauthorized" }, 401);
  const now = deps.now();
  const hash = (id: string) => hashUserId(id, deps.env) || "redacted";
  const r = await runPurge(deps.store, now, hash);
  const failed = r.purged.filter((p) => p.error);
  for (const p of r.purged) {
    await deps.audit({
      action: p.error ? "account_purge_failed" : "account_purged",
      actorUserId: null,
      target: hash(p.user_id),
      meta: p.error
        ? { error: p.error }
        : { detached: p.detached, deleted: p.deleted, audit_anonymized: p.audit_anonymized, user_deleted: p.user_deleted },
    });
  }
  if (r.audit_deleted > 0) {
    await deps.audit({ action: "audit_retention_purged", target: null, meta: { deleted: r.audit_deleted, older_than: r.audit_cutoff } });
  }
  console.log(`[auth] purge cutoff=${r.cutoff} purged=${r.purged.length - failed.length} errors=${failed.length} audit_deleted=${r.audit_deleted}`);
  return json({ ok: true, cutoff: r.cutoff, purged: r.purged.length - failed.length, errors: failed.length, audit_deleted: r.audit_deleted });
}
