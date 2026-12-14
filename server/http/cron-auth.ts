// Shared cron credential check (same contract as api/alerts-digest.ts: exact
// `Authorization: Bearer $CRON_SECRET`, constant-time compare, REJECT when the
// secret is unset so a scheduled route can never be triggered unconfigured).
// Vercel sends that header on scheduled invocations when CRON_SECRET is set in
// the project's environment. The login wall lists the cron path as public
// (server/auth/wall.ts) precisely because this check is the guard.

import { safeEqual } from "./safe-equal.js";

export function cronAuthorized(req: Request, env: Record<string, string | undefined> = process.env): boolean {
  const cronSecret = env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  return !!cronSecret && safeEqual(auth, `Bearer ${cronSecret}`);
}
