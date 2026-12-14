// Fail-closed accessors for every secret and lever the accounts system reads.
// Same posture as server/http/env-levers.ts: unset means shut. Nothing here
// throws on a missing value; callers decide between "503 + audit row" (the
// HTTP handler) and "skip the dependent flow" (optional providers like Google).
// Only AuthConfigError is thrown, by the lazy singletons that cannot proceed.

export type Env = Record<string, string | undefined>;

export const MIN_AUTH_SECRET_LENGTH = 32;
export const DEFAULT_AUTH_EMAIL_FROM = "Futuros <acceso@futuros.xyz>";
export const DEV_BASE_URL = "http://localhost:5173";

export class AuthConfigError extends Error {
  readonly status = 503;
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigError";
  }
}

function clean(v: string | undefined): string | null {
  const s = v?.trim();
  return s ? s : null;
}

export function databaseUrl(env: Env = process.env): string | null {
  return clean(env.DATABASE_URL);
}

/** Neon: DDL over the pooled (PgBouncer) host fails intermittently; migrations
 *  use the direct host when the integration provides one. */
export function databaseUrlUnpooled(env: Env = process.env): string | null {
  return clean(env.DATABASE_URL_UNPOOLED) ?? clean(env.DATABASE_URL);
}

export function authSecret(env: Env = process.env): string | null {
  const s = clean(env.BETTER_AUTH_SECRET) ?? clean(env.AUTH_SECRET);
  if (!s || s.length < MIN_AUTH_SECRET_LENGTH) return null;
  return s;
}

export function authConfigured(env: Env = process.env): boolean {
  return databaseUrl(env) !== null && authSecret(env) !== null;
}

export interface ResendEnv {
  apiKey: string;
  from: string;
}

export function resendEnv(env: Env = process.env): ResendEnv | null {
  const apiKey = clean(env.RESEND_API_KEY);
  if (!apiKey) return null;
  return { apiKey, from: clean(env.AUTH_EMAIL_FROM) ?? DEFAULT_AUTH_EMAIL_FROM };
}

export const DEFAULT_AUTH_EMAIL_INBOX = "acceso@futuros.xyz";

export interface AgentMailEnv {
  apiKey: string;
  /** The AgentMail inbox id, which is the sender address. */
  inbox: string;
}

export function agentMailEnv(env: Env = process.env): AgentMailEnv | null {
  const apiKey = clean(env.AGENTMAIL_API_KEY);
  if (!apiKey) return null;
  return { apiKey, inbox: clean(env.AUTH_EMAIL_INBOX) ?? DEFAULT_AUTH_EMAIL_INBOX };
}

/** True when any login-mail provider (AgentMail or Resend) has a key. */
export function authEmailConfigured(env: Env = process.env): boolean {
  return agentMailEnv(env) !== null || resendEnv(env) !== null;
}

export interface GoogleOAuthEnv {
  clientId: string;
  clientSecret: string;
}

export function googleDisabled(env: Env = process.env): boolean {
  return env.AUTH_GOOGLE_DISABLED === "1";
}

export function googleOAuthEnv(env: Env = process.env): GoogleOAuthEnv | null {
  if (googleDisabled(env)) return null;
  const clientId = clean(env.GOOGLE_CLIENT_ID);
  const clientSecret = clean(env.GOOGLE_CLIENT_SECRET);
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/** Emergency rollback of the login wall (consumed by middleware.ts;
 *  logged by the auth handler here so a cold start says when it is on). */
export function authWallDisabled(env: Env = process.env): boolean {
  return env.AUTH_WALL_DISABLED === "1";
}

export function signupDisabled(env: Env = process.env): boolean {
  return env.AUTH_SIGNUP_DISABLED === "1";
}

/** Better Auth's baseURL must match the public origin exactly (Google rejects a
 *  redirect_uri that differs by host or scheme). Explicit BETTER_AUTH_URL wins;
 *  production derives from the Vercel production domain; previews from the
 *  per-deployment VERCEL_URL; a laptop is the Vite dev server. */
export function resolveAuthBaseUrl(env: Env = process.env): string {
  const explicit = clean(env.BETTER_AUTH_URL);
  if (explicit) return explicit.replace(/\/+$/, "");
  const prodHost = clean(env.VERCEL_PROJECT_PRODUCTION_URL);
  if (env.VERCEL_ENV === "production" && prodHost) return `https://${prodHost}`;
  const vercelHost = clean(env.VERCEL_URL);
  if (vercelHost) return `https://${vercelHost}`;
  return DEV_BASE_URL;
}

/** Origins allowed to call the auth API and to be redirect targets. Previews
 *  (`*.vercel.app`) are trusted only off-production: on production the wildcard
 *  would turn callbackURL into an open redirect to any vercel.app host. */
export function trustedOriginsFor(env: Env = process.env): string[] {
  const base = resolveAuthBaseUrl(env);
  const origins = new Set<string>([base]);
  if (env.VERCEL_ENV === "production") {
    origins.add("https://futuros.xyz");
    origins.add("https://www.futuros.xyz");
  } else {
    origins.add("https://*.vercel.app");
    origins.add(DEV_BASE_URL);
    origins.add("http://localhost:3000");
  }
  return [...origins];
}
