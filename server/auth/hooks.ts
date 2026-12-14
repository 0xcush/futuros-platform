// Pure decision functions behind the Better Auth hooks in auth.ts. They take
// plain inputs (path, body, ip) and injected deps so they test without an auth
// instance or a database. Every refusal is audited and uses one generic error
// shape; the message never names the address (enumeration + log hygiene).
import { isDisposableEmail } from "./disposable.js";
import { signupDisabled, type Env } from "./env.js";
import { pickLocale, type AuthLocale } from "./locale.js";
import type { AuditRecorder } from "./audit.js";
import type { RedisFetch } from "./redis.js";
import { checkMagicSend, checkOtpSend, checkSignup, recordVerifyFailure, verifyFailuresExceeded } from "./throttle.js";

export const OTP_SEND_PATH = "/email-otp/send-verification-otp";
export const MAGIC_SEND_PATH = "/sign-in/magic-link";
export const VERIFY_PATHS: ReadonlySet<string> = new Set(["/sign-in/email-otp", "/magic-link/verify"]);

export interface HookDeps {
  env: Env;
  audit: AuditRecorder;
  fetchImpl?: RedisFetch;
  now?: () => number;
}

export interface HookRequest {
  path: string;
  body: unknown;
  ip: string;
}

export type HookRefusal = {
  ok: false;
  status: "TOO_MANY_REQUESTS" | "BAD_REQUEST" | "FORBIDDEN";
  code: "AUTH_THROTTLED" | "EMAIL_DOMAIN_BLOCKED" | "SIGNUP_DISABLED";
  message: string;
};
export type HookVerdict = { ok: true } | HookRefusal;

export const THROTTLED: HookRefusal = {
  ok: false,
  status: "TOO_MANY_REQUESTS",
  code: "AUTH_THROTTLED",
  message: "Too many attempts. Try again later.",
};
export const DOMAIN_BLOCKED: HookRefusal = {
  ok: false,
  status: "BAD_REQUEST",
  code: "EMAIL_DOMAIN_BLOCKED",
  message: "This email domain is not accepted.",
};
export const SIGNUP_OFF: HookRefusal = {
  ok: false,
  status: "FORBIDDEN",
  code: "SIGNUP_DISABLED",
  message: "Sign-up is temporarily disabled.",
};

export function emailFromBody(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const e = (body as { email?: unknown }).email;
  if (typeof e !== "string") return null;
  const s = e.trim().toLowerCase();
  return s ? s : null;
}

export async function beforeAuthRequest(req: HookRequest, deps: HookDeps): Promise<HookVerdict> {
  const now = deps.now?.() ?? Date.now();
  if (req.path === OTP_SEND_PATH || req.path === MAGIC_SEND_PATH) {
    const email = emailFromBody(req.body);
    if (email && isDisposableEmail(email)) {
      await deps.audit({ action: "signup_blocked", target: req.path, ip: req.ip, meta: { reason: "disposable_domain" } });
      return DOMAIN_BLOCKED;
    }
    const verdict =
      req.path === OTP_SEND_PATH
        ? await checkOtpSend({ email: email ?? "", ip: req.ip }, deps.env, deps.fetchImpl, now)
        : await checkMagicSend({ ip: req.ip }, deps.env, deps.fetchImpl, now);
    if (!verdict.allowed) {
      await deps.audit({ action: "throttled", target: req.path, ip: req.ip, meta: { reason: verdict.reason, retry_after: verdict.retryAfter } });
      return THROTTLED;
    }
    return { ok: true };
  }
  if (VERIFY_PATHS.has(req.path)) {
    if (await verifyFailuresExceeded(req.ip, deps.env, deps.fetchImpl, now)) {
      await deps.audit({ action: "throttled", target: req.path, ip: req.ip, meta: { reason: "verify_failures" } });
      return THROTTLED;
    }
  }
  return { ok: true };
}

export async function afterAuthRequest(req: HookRequest, failed: boolean, deps: HookDeps): Promise<void> {
  if (!failed || !VERIFY_PATHS.has(req.path)) return;
  const now = deps.now?.() ?? Date.now();
  const count = await recordVerifyFailure(req.ip, deps.env, deps.fetchImpl, now);
  await deps.audit({ action: "otp_failed", target: req.path, ip: req.ip, meta: { failures_in_window: count } });
}

export async function beforeUserCreate(
  input: { email: string; ip: string; acceptLanguage: string | null | undefined },
  deps: HookDeps,
): Promise<{ ok: true; locale: AuthLocale } | HookRefusal> {
  const now = deps.now?.() ?? Date.now();
  if (signupDisabled(deps.env)) {
    await deps.audit({ action: "signup_blocked", ip: input.ip, meta: { reason: "signup_disabled" } });
    return SIGNUP_OFF;
  }
  if (isDisposableEmail(input.email)) {
    await deps.audit({ action: "signup_blocked", ip: input.ip, meta: { reason: "disposable_domain" } });
    return DOMAIN_BLOCKED;
  }
  const v = await checkSignup({ ip: input.ip }, deps.env, deps.fetchImpl, now);
  if (!v.allowed) {
    await deps.audit({ action: "throttled", target: "user.create", ip: input.ip, meta: { reason: v.reason } });
    return THROTTLED;
  }
  return { ok: true, locale: pickLocale(input.acceptLanguage) };
}

/** What Better Auth's after-hook sees in `ctx.context.returned`: the endpoint's
 *  value, a thrown APIError (statusCode >= 400), or a redirect APIError (302)
 *  that the magic-link verifier uses for BOTH success and `?error=` failures. */
export function isFailedAuthResponse(returned: unknown): boolean {
  if (!returned || typeof returned !== "object") return false;
  if (returned instanceof Response) return returned.status >= 400;
  const r = returned as { statusCode?: unknown; headers?: unknown };
  if (typeof r.statusCode !== "number") return false;
  if (r.statusCode >= 400) return true;
  if (r.statusCode === 302 || r.statusCode === 303 || r.statusCode === 307) {
    const h = r.headers;
    let location: string | null = null;
    if (h instanceof Headers) location = h.get("location");
    else if (h && typeof h === "object") {
      const o = h as Record<string, unknown>;
      const v = o.Location ?? o.location;
      location = typeof v === "string" ? v : null;
    }
    return !!location && /[?&]error=/.test(location);
  }
  return false;
}
