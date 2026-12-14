// Configuration for the /prensa/$slug confidential briefs. Per slug:
//
//   PRENSA_PASSWORD_<SLUG_UPPER>  the slug's password (>= 8 chars); e.g.
//                                 PRENSA_PASSWORD_EJEMPLO. Dashes in the
//                                 slug become underscores.
//   PRENSA_SESSION_SECRET         HMAC key for every slug's cookie (>= 32 chars)
//
// Same rules as server/investigacion/env.ts: on a Vercel deployment a missing
// or short value means the gate is misconfigured (503), never a default. Off
// Vercel (`vite dev`, `bun test`) only the session secret may fall back to a
// fixed dev constant; a password never does.

type Env = Record<string, string | undefined>;

export const MIN_PASSWORD_LENGTH = 8;
export const MIN_SECRET_LENGTH = 32;
/** Local dev only. Never used when env.VERCEL is set. */
const DEV_SESSION_SECRET = "futuros-prensa-dev-only-not-for-production";

export interface PrensaConfig {
  password: string;
  sessionSecret: string;
}

export type PrensaEnvResult = { ok: true; config: PrensaConfig } | { ok: false; missing: string[] };

const val = (env: Env, k: string): string => (typeof env[k] === "string" ? env[k]!.trim() : "");

/** PRENSA_PASSWORD_EJEMPLO for "ejemplo"; dashes become underscores. */
export function passwordEnvName(slug: string): string {
  return `PRENSA_PASSWORD_${slug.toUpperCase().replace(/-/g, "_")}`;
}

export function readPrensaEnv(slug: string, env: Env = process.env): PrensaEnvResult {
  const onVercel = !!env.VERCEL;
  const missing: string[] = [];

  const name = passwordEnvName(slug);
  const password = val(env, name);
  if (password.length < MIN_PASSWORD_LENGTH) missing.push(name);

  let sessionSecret = val(env, "PRENSA_SESSION_SECRET");
  if (sessionSecret.length < MIN_SECRET_LENGTH) {
    if (onVercel) missing.push("PRENSA_SESSION_SECRET");
    else sessionSecret = DEV_SESSION_SECRET;
  }

  if (missing.length) return { ok: false, missing };
  return { ok: true, config: { password, sessionSecret } };
}
