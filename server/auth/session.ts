// session.ts — "who is signed in" for Node functions. Used by the
// account and conversation endpoints; guard.ts consumes it and appends a
// re-export. The middleware wall does NOT use this file (it
// validates through an internal fetch to /api/auth/get-session).
//
// One call to Better Auth's server API, no cookie parsing here. Returns null
// for no session, a soft-deleted user, an unconfigured deployment or any
// lookup error: callers answer 401 themselves. Never throws.

import { getAuth } from "./auth.js";
import { authConfigured, type Env } from "./env.js";

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  locale: "es" | "en" | "pt";
}

export interface SessionInfo {
  id: string;
  activeOrganizationId: string | null;
}

export interface UserSession {
  user: SessionUser;
  session: SessionInfo;
}

/** The slice of `auth.api.getSession` this module calls; tests inject a fake. */
export type GetSessionLike = (opts: { headers: Headers }) => Promise<unknown>;

/** Better Auth's get-session body (`null` or `{ session, user }`) → our shape.
 *  Allow-listed field by field so a schema addition never leaks by accident. */
export function parseSessionBody(raw: unknown): UserSession | null {
  if (!raw || typeof raw !== "object") return null;
  const u = (raw as { user?: unknown }).user;
  const s = (raw as { session?: unknown }).session;
  if (!u || typeof u !== "object" || !s || typeof s !== "object") return null;
  const user = u as Record<string, unknown>;
  const session = s as Record<string, unknown>;
  if (typeof user.id !== "string" || !user.id || typeof session.id !== "string" || !session.id) return null;
  // A soft-deleted account (account deletion sets user.deleted_at) is signed out everywhere.
  if (user.deletedAt || user.deleted_at) return null;
  const locale = user.locale === "en" || user.locale === "pt" ? user.locale : "es";
  const active = session.activeOrganizationId;
  return {
    user: {
      id: user.id,
      email: typeof user.email === "string" ? user.email : "",
      name: typeof user.name === "string" && user.name.trim() ? user.name : null,
      locale,
    },
    session: { id: session.id, activeOrganizationId: typeof active === "string" && active ? active : null },
  };
}

export async function requireUser(req: Request, deps: { getSession?: GetSessionLike; env?: Env } = {}): Promise<UserSession | null> {
  const env = deps.env ?? process.env;
  try {
    let getSession = deps.getSession;
    if (!getSession) {
      if (!authConfigured(env)) return null;
      const auth = getAuth(env);
      // The SDK's parameter type is wider than the one field we pass; the cast
      // keeps this module independent of Better Auth's endpoint typings.
      getSession = (opts) => (auth.api.getSession as unknown as GetSessionLike)(opts);
    }
    return parseSessionBody(await getSession({ headers: req.headers }));
  } catch {
    return null;
  }
}