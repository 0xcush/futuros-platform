// Injected dependencies for every workspace handler. api/*.ts wrappers call
// realDeps() (real-deps.ts); tests pass createMemoryStore() + stubs. This file
// imports nothing that reaches Better Auth or Postgres, so handlers and their
// tests never pull the auth stack (and cannot form an import cycle with it).

import type { AuditRecorder } from "../auth/audit.js";
import { AuthConfigError, resolveAuthBaseUrl, type Env } from "../auth/env.js";
import type { AuthEmailSender } from "../auth/email.js";
import type { SessionUser } from "../auth/session.js";
import { BodyTooLargeError, readJsonLimited } from "../http/body-limit.js";
import { clientIp } from "../http/client-ip.js";
import { rateLimit } from "../http/rate-limit.js";
import type { WorkspaceStore } from "./store.js";

export type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

export interface WorkspaceDeps {
  store: WorkspaceStore;
  /** The session lookup (requireUser), flattened: the signed-in, not-deleted user or null. */
  requireUser: (req: Request) => Promise<SessionUser | null>;
  audit: AuditRecorder;
  sendEmail: AuthEmailSender;
  env: Env;
  fetchImpl: FetchLike;
  now: () => Date;
}

export { json } from "../http/json.js";
import { json } from "../http/json.js";

export type AuthResult = { user: SessionUser } | { response: Response };

function limited(rl: { limited: boolean; retryAfter: number }): Response | null {
  return rl.limited ? json({ error: "rate_limited" }, 429, { "Retry-After": String(rl.retryAfter) }) : null;
}

/** Session required, plus a per-user read budget. */
export async function authenticate(req: Request, deps: WorkspaceDeps, bucket = "ws-read", max = 300, windowMs = 60_000): Promise<AuthResult> {
  const user = await deps.requireUser(req);
  if (!user) return { response: json({ error: "auth_required" }, 401, { "WWW-Authenticate": "Bearer" }) };
  const rl = limited(await rateLimit(`${bucket}:${user.id}`, { max, windowMs }));
  if (rl) return { response: rl };
  return { user };
}

/** CSRF for cookie-authenticated writes. Only `Origin` is trusted: the Node
 *  middleware rewrites Sec-Fetch-* so those headers say nothing here. Browsers
 *  always send Origin on non-GET fetches. */
export function originAllowed(req: Request, env: Env): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  let reqOrigin = "";
  try {
    reqOrigin = new URL(req.url).origin;
  } catch {
    /* fall through */
  }
  if (origin === reqOrigin) return true;
  try {
    return origin === new URL(resolveAuthBaseUrl(env)).origin;
  } catch {
    return false;
  }
}

/** Session + same-origin check + per-user write budget. */
export async function requireWrite(req: Request, deps: WorkspaceDeps, bucket: string, max = 120, windowMs = 60_000): Promise<AuthResult> {
  const user = await deps.requireUser(req);
  if (!user) return { response: json({ error: "auth_required" }, 401, { "WWW-Authenticate": "Bearer" }) };
  if (!originAllowed(req, deps.env)) return { response: json({ error: "cross_origin" }, 403) };
  const rl = limited(await rateLimit(`${bucket}:${user.id}`, { max, windowMs }));
  if (rl) return { response: rl };
  return { user };
}

export function auditCtx(req: Request, deps: WorkspaceDeps): { ip: string; userAgent: string | null } {
  return { ip: clientIp(req, deps.env), userAgent: req.headers.get("user-agent") };
}

export function parseJsonBody(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

export async function readWorkspaceBody(req: Request, maxBytes = 64_000): Promise<Record<string, unknown> | Response> {
  try {
    const body = parseJsonBody(await readJsonLimited(req, maxBytes));
    return body ?? json({ error: "bad_request", reason: "body must be an object" }, 400);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return json({ error: "body_too_large" }, 413);
    return json({ error: "bad_json" }, 400);
  }
}

/** Wrapper for api/*.ts: an unconfigured deployment answers 503, any other
 *  crash a logged 500; never an unhandled rejection. */
export async function guarded(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof AuthConfigError) return json({ error: "auth_not_configured" }, 503, { "Retry-After": "300" });
    console.error("[account] handler_error", e instanceof Error ? e.message : String(e));
    return json({ error: "internal" }, 500);
  }
}
