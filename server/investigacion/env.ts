// Configuration for the /investigacion gate. Four env names:
//
//   INVESTIGACION_PASSWORD        shared program password (>= 8 chars)
//   INVESTIGACION_SESSION_SECRET  HMAC key for the unlock cookie (>= 32 chars)
//   INVESTIGACION_ADMIN_SECRET    Bearer for the intake list / CSV (>= 32 chars)
//   INVESTIGACION_NOTIFY_EMAIL    where the heads-up for a new intake is mailed
//
// On a Vercel deployment (preview or production) every one of them is
// required: a missing or short value means the gate is misconfigured (503),
// never a default. Off Vercel (`vite dev`, `bun test`) only the session secret
// may fall back to a fixed dev constant; the password never does.

type Env = Record<string, string | undefined>;

export const MIN_PASSWORD_LENGTH = 8;
export const MIN_SECRET_LENGTH = 32;
/** Local dev only. Never used when env.VERCEL is set. */
const DEV_SESSION_SECRET = "futuros-investigacion-dev-only-not-for-production";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

export interface InvConfig {
  password: string;
  sessionSecret: string;
  /** Null off Vercel when unset: the admin endpoints then answer 401. */
  adminSecret: string | null;
  /** Null off Vercel when unset: no heads-up is sent (the row is still stored). */
  notifyEmail: string | null;
}

export type InvEnvResult = { ok: true; config: InvConfig } | { ok: false; missing: string[] };

const val = (env: Env, k: string): string => (typeof env[k] === "string" ? env[k]!.trim() : "");

export function readInvEnv(env: Env = process.env): InvEnvResult {
  const onVercel = !!env.VERCEL;
  const missing: string[] = [];

  const password = val(env, "INVESTIGACION_PASSWORD");
  if (password.length < MIN_PASSWORD_LENGTH) missing.push("INVESTIGACION_PASSWORD");

  let sessionSecret = val(env, "INVESTIGACION_SESSION_SECRET");
  if (sessionSecret.length < MIN_SECRET_LENGTH) {
    if (onVercel) missing.push("INVESTIGACION_SESSION_SECRET");
    else sessionSecret = DEV_SESSION_SECRET;
  }

  const admin = val(env, "INVESTIGACION_ADMIN_SECRET");
  const adminSecret = admin.length >= MIN_SECRET_LENGTH ? admin : null;
  if (!adminSecret && onVercel) missing.push("INVESTIGACION_ADMIN_SECRET");

  const notify = val(env, "INVESTIGACION_NOTIFY_EMAIL");
  const notifyEmail = EMAIL_RE.test(notify) ? notify : null;
  if (!notifyEmail && onVercel) missing.push("INVESTIGACION_NOTIFY_EMAIL");

  if (missing.length) return { ok: false, missing };
  return { ok: true, config: { password, sessionSecret, adminSecret, notifyEmail } };
}

/** The admin Bearer alone. Valid even when the rest of the gate is not. */
export function invAdminSecret(env: Env = process.env): string | null {
  const admin = val(env, "INVESTIGACION_ADMIN_SECRET");
  return admin.length >= MIN_SECRET_LENGTH ? admin : null;
}
