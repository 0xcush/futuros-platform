// Production wiring for the workspace handlers. The only server/account file
// that imports Better Auth (through server/auth/session.ts) and the database
// client; nothing in server/auth imports it, so there is no cycle.

import { createAuditRecorder, dbAuditWriter, type AuditInput, type AuditRecorder } from "../auth/audit.js";
import { createAuthEmailSender } from "../auth/email.js";
import type { Env } from "../auth/env.js";
import { requireUser } from "../auth/session.js";
import { getDb } from "../db/client.js";
import type { WorkspaceDeps } from "./deps.js";
import { createDrizzleStore } from "./store-drizzle.js";

/** Audit recorder that opens the database only when a row is written. */
function lazyAudit(env: Env): AuditRecorder {
  return async (input: AuditInput) => {
    try {
      await createAuditRecorder(dbAuditWriter(getDb(env)), env)(input);
    } catch (e) {
      console.error("[auth] audit_write_failed", input.action, e instanceof Error ? e.message : String(e));
    }
  };
}

export function realDeps(env: Env = process.env): WorkspaceDeps {
  return {
    store: createDrizzleStore(() => getDb(env)),
    requireUser: async (req) => (await requireUser(req, { env }))?.user ?? null,
    audit: lazyAudit(env),
    sendEmail: createAuthEmailSender(env),
    env,
    fetchImpl: (url, init) => fetch(url, init),
    now: () => new Date(),
  };
}
