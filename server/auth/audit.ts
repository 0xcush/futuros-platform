// audit_event rows: logins, OTP failures, throttle hits, email
// failures, kill-switch use. ip_hash reuses server/scrape/emit.ts hashIp (same
// salt, same "refuse the public default in production" posture), ua_class
// reuses the scrape classifier. No raw email ever lands in `meta`: scrubMeta
// replaces any string containing "@". The recorder NEVER throws: an audit
// write failing must not fail a login.
import type { Db } from "../db/client.js";
import { auditEvent, type NewAuditEvent } from "../db/schema/index.js";
import { hashIp } from "../scrape/emit.js";
import { classifyUa } from "../scrape/known-agents.js";
import type { Env } from "./env.js";

export type AuditAction =
  | "login"
  | "logout"
  | "otp_failed"
  | "throttled"
  | "signup_blocked"
  | "email_failed"
  | "auth_not_configured"
  | "wall_kill_switch"
  // Account lifecycle. `target` is always hashUserId(), never the raw id.
  | "account_export_requested"
  | "account_export_unavailable"
  | "account_export_mail_failed"
  | "account_export_downloaded"
  | "account_delete_requested"
  | "account_delete_blocked"
  | "account_purged"
  | "account_purge_failed"
  | "audit_retention_purged"
  // Organizations + machine access. `target` is an id, never an email.
  | "org_created"
  | "org_updated"
  | "org_deleted"
  | "org_member_left"
  | "org_member_removed"
  | "org_role_changed"
  | "org_ownership_transferred"
  | "org_invite_created"
  | "org_invite_cancelled"
  | "org_invite_accepted"
  | "org_invite_email_failed"
  | "share_changed"
  | "api_key_created"
  | "api_key_revoked"
  | "embed_token_created"
  | "embed_token_revoked"
  | "machine_access_unavailable";

export interface AuditInput {
  action: AuditAction;
  actorUserId?: string | null;
  organizationId?: string | null;
  target?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  meta?: Record<string, unknown>;
}

export type AuditWriter = (row: NewAuditEvent) => Promise<unknown>;
export type AuditRecorder = (input: AuditInput) => Promise<void>;

function scrubValue(v: unknown): unknown {
  if (typeof v === "string") return v.includes("@") ? "[redacted]" : v;
  if (Array.isArray(v)) return v.map(scrubValue);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = scrubValue(val);
    return out;
  }
  return v;
}

export function scrubMeta(meta: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!meta) return null;
  return scrubValue(meta) as Record<string, unknown>;
}

export async function buildAuditRow(input: AuditInput, env: Env = process.env): Promise<NewAuditEvent> {
  const ipHash = input.ip && input.ip !== "unknown" ? await hashIp(input.ip, env) : "";
  return {
    actorUserId: input.actorUserId ?? null,
    organizationId: input.organizationId ?? null,
    action: input.action,
    target: input.target ?? null,
    ipHash: ipHash || null,
    uaClass: input.userAgent === undefined ? null : classifyUa(input.userAgent).cls,
    meta: scrubMeta(input.meta),
  };
}

export function createAuditRecorder(write: AuditWriter, env: Env = process.env): AuditRecorder {
  return async (input) => {
    try {
      await write(await buildAuditRow(input, env));
    } catch (e) {
      console.error("[auth] audit_write_failed", input.action, e instanceof Error ? e.message : String(e));
    }
  };
}

/** Recorder for endpoints that run outside the Better Auth instance: opens the
 *  database only when a row is written, and never throws (same contract as
 *  createAuditRecorder). Callers AWAIT it; a lost audit row is logged, not fatal. */
export function lazyAuditRecorder(env: Env = process.env): AuditRecorder {
  return async (input) => {
    try {
      const { getDb } = await import("../db/client.js");
      await createAuditRecorder(dbAuditWriter(getDb(env)), env)(input);
    } catch (e) {
      console.error("[auth] audit_write_failed", input.action, e instanceof Error ? e.message : String(e));
    }
  };
}

export function dbAuditWriter(db: Db): AuditWriter {
  return async (row) => {
    await db.insert(auditEvent).values(row);
  };
}
