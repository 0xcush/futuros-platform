// Fakes for the account-endpoint handlers (keys, embed tokens, orgs).
import type { AuditInput } from "../audit.js";
import type { AccountHttpDeps } from "../account-http.js";
import type { SessionUser, UserSession } from "../session.js";

export const ORIGIN = "https://futuros.xyz";
export const ENV = {
  AUTH_INTERNAL_SECRET: "internal-secret-0123456789abcdef",
  DATABASE_URL: "postgres://u:p@127.0.0.1:1/x",
  BETTER_AUTH_SECRET: "s".repeat(32),
  EMBED_TOKEN_PEPPER: "pepper-pepper-pepper-pepper-0001",
  BETTER_AUTH_URL: ORIGIN,
};

export const user = (id: string, over: Partial<SessionUser> = {}): SessionUser => ({
  id,
  email: `${id}@example.org`,
  name: `User ${id}`,
  locale: "es",
  ...over,
});

export interface Harness {
  deps: AccountHttpDeps;
  audits: AuditInput[];
  limits: Array<{ key: string; max: number; windowMs: number; failClosed?: boolean }>;
  /** Make the next N limiter calls for keys starting with `prefix` return limited. */
  block(prefix: string): void;
  as(u: SessionUser | null, activeOrganizationId?: string | null): void;
}

export function harness(initial: SessionUser | null = user("u_1")): Harness {
  let who: UserSession | null = initial ? { user: initial, session: { id: "s_1", activeOrganizationId: null } } : null;
  const blocked: string[] = [];
  const h: Harness = {
    audits: [],
    limits: [],
    block: (p) => void blocked.push(p),
    as: (u, activeOrganizationId = null) => void (who = u ? { user: u, session: { id: "s_1", activeOrganizationId } } : null),
    deps: {
      requireUser: async () => who,
      audit: async (i) => void h.audits.push(i),
      limiter: async (key, o) => {
        h.limits.push({ key, max: o.max, windowMs: o.windowMs, failClosed: o.failClosed });
        return blocked.some((p) => key.startsWith(p)) ? { limited: true, retryAfter: 33 } : { limited: false, retryAfter: 0 };
      },
      env: ENV,
      now: () => new Date("2026-10-22T12:00:00Z"),
    },
  };
  return h;
}

export function post(path: string, body: unknown, headers: Record<string, string> = {}, method = "POST"): Request {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });
}

export const get = (path: string): Request => new Request(`${ORIGIN}${path}`, { headers: { accept: "application/json" } });
