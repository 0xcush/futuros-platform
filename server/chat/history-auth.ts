// history-auth.ts — who is asking.
//
// The ONLY file in server/chat that reaches Better Auth, and it does so
// through a lazy import inside a try/catch: `server/auth/session.ts` pulls
// `better-auth` + the Drizzle adapter through auth.ts, and an anonymous turn
// (no cookie, wall disabled, API key) must not pay that cold start nor can a
 // missing BETTER_AUTH_SECRET crash this module at load. "No actor" is the
// pre-history behaviour and always a safe answer.
//
// Org ids come from `member` rows for the user — never from the session's
// activeOrganizationId pointer alone (that pointer is only the default share
// target). An ex-member whose session still points at an org cannot read
// org-shared conversations.

import type { Actor, ActorMembership, OrgRole } from "./persist.js";

type SessionModule = typeof import("../auth/session.js");

let sessionModule: Promise<SessionModule | null> | null = null;

function loadSessionModule(): Promise<SessionModule | null> {
  if (!sessionModule) {
    sessionModule = import("../auth/session.js").catch((e) => {
      console.error(`[chat] history auth unavailable: ${String((e as Error)?.message ?? e).slice(0, 200)}`);
      return null;
    });
  }
  return sessionModule;
}

const ROLES = new Set<OrgRole>(["owner", "admin", "member"]);

async function loadMemberships(userId: string): Promise<ActorMembership[]> {
  // No DATABASE_URL → personal-only actor (tests, unconfigured deploys).
  if (!process.env.DATABASE_URL) return [];
  try {
    const [{ getDb }, { member }] = await Promise.all([import("../db/client.js"), import("../db/schema/auth.js")]);
    const { eq } = await import("drizzle-orm");
    const db = getDb();
    const rows = await db.select({ organizationId: member.organizationId, role: member.role }).from(member).where(eq(member.userId, userId));
    return rows.map((r) => ({
      organizationId: String(r.organizationId),
      role: ROLES.has(r.role as OrgRole) ? (r.role as OrgRole) : "member",
    }));
  } catch (e) {
    // Unconfigured DB or probe failure → no org visibility (personal only).
    console.error(`[chat] membership lookup failed: ${String((e as Error)?.message ?? e).slice(0, 200)}`);
    return [];
  }
}

/** The signed-in user behind a request, or null. Org scope is every current
 *  membership row; activeOrganizationId is only the default share target. */
export async function resolveActor(req: Request): Promise<Actor | null> {
  const mod = await loadSessionModule();
  if (!mod) return null;
  let r: Awaited<ReturnType<SessionModule["requireUser"]>>;
  try {
    r = await mod.requireUser(req);
  } catch {
    return null;
  }
  if (!r) return null;
  const memberships = await loadMemberships(r.user.id);
  const activeOrgId = r.session.activeOrganizationId;
  return {
    userId: r.user.id,
    orgIds: memberships.map((m) => m.organizationId),
    memberships,
    activeOrgId,
  };
}

/** Test/ops seam: forget a cached load (e.g. after env changes). */
export function resetHistoryAuth(): void {
  sessionModule = null;
}
