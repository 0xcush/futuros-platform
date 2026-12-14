// Vercel cron function: /api/account-purge — daily hard delete of accounts
// soft-deleted more than PURGE_GRACE_DAYS ago, plus the 12-month audit
// retention sweep. Cron-only on BOTH verbs (vercel.json invokes
// GET): `Authorization: Bearer $CRON_SECRET`, else 401. The login wall lists
// this path as public because this check is its guard (server/auth/wall.ts).
// CRON_SECRET must be set in the Vercel production environment.

import { cronAuthorized } from "../server/http/cron-auth.js";
import { guarded, json } from "../server/account/deps.js";
import { handlePurge } from "../server/account/purge-handler.js";
import { realDeps } from "../server/account/real-deps.js";

export const config = { maxDuration: 60 };

async function run(req: Request): Promise<Response> {
  // Reject before building any dependency (and before any database access).
  if (!cronAuthorized(req)) return json({ error: "unauthorized" }, 401);
  return guarded(() => handlePurge(req, realDeps()));
}

export async function GET(req: Request): Promise<Response> {
  return run(req);
}

export async function POST(req: Request): Promise<Response> {
  return run(req);
}
