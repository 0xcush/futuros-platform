// Shared plumbing for the account endpoints (api/keys, api/embed-tokens,
// api/orgs/*): session, CSRF, per-user rate limit, audit context, body parsing.
// Every dependency is injected (AccountHttpDeps) so the handlers run in tests
// with fakes; api/*.ts wires the real ones through realAccountHttpDeps().
//
// CSRF: only `Origin` is trusted (originAllowed). The Node middleware
// rewrites Sec-Fetch-* so those headers say nothing here.

import { originAllowed } from "../account/deps.js";
import { readBody as readJsonBody } from "../http/read-body.js";
import { clientIp } from "../http/client-ip.js";
import { json } from "../http/json.js";
import { rateLimit, type RateLimitOptions, type RateLimitResult } from "../http/rate-limit.js";
import { lazyAuditRecorder, type AuditRecorder } from "./audit.js";
import { AuthConfigError, type Env } from "./env.js";
import type { UserSession } from "./session.js";

export type Limiter = (key: string, opts: RateLimitOptions) => Promise<RateLimitResult>;

export interface AccountHttpDeps {
  requireUser: (req: Request) => Promise<UserSession | null>;
  audit: AuditRecorder;
  limiter: Limiter;
  env: Env;
  now: () => Date;
}

export type Authed = UserSession | { response: Response };

export function tooMany(rl: RateLimitResult): Response {
  return json({ error: rl.unavailable ? "rate_limit_unavailable" : "rate_limited" }, rl.unavailable ? 503 : 429, {
    "Retry-After": String(Math.max(1, rl.retryAfter)),
  });
}

/** Charge a bucket; a Response means "stop and return this". Account writes
 *  are fail-closed with a small degraded ceiling: they send mail and mint
 *  credentials, so they must not become unmetered when the store is down. */
export async function charge(
  deps: AccountHttpDeps,
  key: string,
  max: number,
  windowMs: number,
  mode: "open" | "closed" = "closed",
): Promise<Response | null> {
  const rl = await deps.limiter(key, {
    max,
    windowMs,
    ...(mode === "closed" ? { failClosed: true, degradedMax: Math.max(1, Math.ceil(max / 10)) } : {}),
  });
  return rl.limited ? tooMany(rl) : null;
}

export async function authenticateRead(req: Request, deps: AccountHttpDeps, bucket: string, max = 120): Promise<Authed> {
  const who = await deps.requireUser(req);
  if (!who) return { response: json({ error: "auth_required" }, 401, { "WWW-Authenticate": "Bearer" }) };
  const stop = await charge(deps, `${bucket}:${who.user.id}`, max, 60_000, "open");
  return stop ? { response: stop } : who;
}

/** Session + same-origin + a per-user write budget (default 30 per minute). */
export async function authenticateWrite(
  req: Request,
  deps: AccountHttpDeps,
  bucket: string,
  max = 30,
  windowMs = 60_000,
): Promise<Authed> {
  const who = await deps.requireUser(req);
  if (!who) return { response: json({ error: "auth_required" }, 401, { "WWW-Authenticate": "Bearer" }) };
  if (!originAllowed(req, deps.env)) return { response: json({ error: "cross_origin" }, 403) };
  const stop = await charge(deps, `${bucket}:${who.user.id}`, max, windowMs);
  return stop ? { response: stop } : who;
}

export function auditCtx(req: Request, deps: Pick<AccountHttpDeps, "env">): { ip: string; userAgent: string | null } {
  return { ip: clientIp(req, deps.env), userAgent: req.headers.get("user-agent") };
}

export async function readBody(req: Request, maxBytes = 4_096): Promise<{ body: Record<string, unknown> } | { response: Response }> {
  const r = await readJsonBody(req, maxBytes, { respond: json, objectOnly: true });
  return "response" in r ? r : { body: r.body as Record<string, unknown> };
}

/** Wrapper for api/*.ts: an unconfigured deployment answers 503, any other
 *  crash a logged 500; never an unhandled rejection. */
export async function guarded(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof AuthConfigError) return json({ error: "auth_not_configured" }, 503, { "Retry-After": "300" });
    console.error("[auth] account handler error", e instanceof Error ? e.message : String(e));
    return json({ error: "internal" }, 500);
  }
}

/** Production wiring. The session lookup is a lazy import so that merely
 *  importing a handler module never loads Better Auth. */
export function realAccountHttpDeps(env: Env = process.env): AccountHttpDeps {
  return {
    requireUser: async (req) => {
      const { requireUser } = await import("./session.js");
      return requireUser(req, { env });
    },
    audit: lazyAuditRecorder(env),
    limiter: rateLimit,
    env,
    now: () => new Date(),
  };
}
