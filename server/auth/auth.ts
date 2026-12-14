// The Better Auth instance (server side). Everything
// that talks to the network is injected through AuthDeps so tests build an
// instance with a fake Redis, a fake email sender and a Drizzle client that
// never connects (/ok touches no table).
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { eq } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { emailOTP, magicLink } from "better-auth/plugins";
import { getDb, type Db } from "../db/client.js";
import * as schema from "../db/schema/index.js";
import { clientIp } from "../http/client-ip.js";
import { futurosApiKeyPlugin } from "./api-key-plugin.js";
import { DISABLED_AUTH_PATHS } from "./auth-paths.js";
import { createAuditRecorder, dbAuditWriter, type AuditRecorder } from "./audit.js";
import { createAuthEmailSender, renderOtpEmail, type AuthEmailSender } from "./email.js";
import {
  AuthConfigError,
  authConfigured,
  authSecret,
  authWallDisabled,
  databaseUrl,
  googleOAuthEnv,
  resolveAuthBaseUrl,
  trustedOriginsFor,
  type Env,
} from "./env.js";
import { afterAuthRequest, beforeAuthRequest, beforeUserCreate, isFailedAuthResponse, type HookDeps } from "./hooks.js";
import { isAuthLocale, pickLocale, type AuthLocale } from "./locale.js";
import { stashMagicUrl, takeMagicUrl } from "./magic-stash.js";
import { futurosOrganizationPlugin, ORG_INVITATION_TTL_SEC, ORG_PENDING_INVITES_MAX } from "./org-plugin.js";
import type { RedisFetch } from "./redis.js";
import { emailBucketKey } from "./throttle.js";

// Better Auth builds the session cookie as `${cookiePrefix}.session_token`
// (see better-auth/dist/cookies/index.mjs createCookie). With cookiePrefix
// "futuros" that is `futuros.session_token`; with useSecureCookies it becomes
// `__Secure-futuros.session_token`. Do NOT override advanced.cookies.session_token.name
// — plan B's wall reads these exact names.
export const COOKIE_NAME = "futuros.session_token";
export const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days, sliding
export const SESSION_UPDATE_AGE_SEC = 24 * 60 * 60; // refresh when older than 1 day
export const OTP_EXPIRES_SEC = 300;
export const OTP_ATTEMPTS = 3;
// Kept for existing importers; the values live in org-plugin.ts (single source).
export const INVITATION_EXPIRES_SEC = ORG_INVITATION_TTL_SEC;
export const INVITATION_LIMIT = ORG_PENDING_INVITES_MAX;

/** Reject any locale other than es|en|pt (used by user create/update hooks). */
export function assertAuthLocale(value: unknown): AuthLocale {
  if (!isAuthLocale(value)) {
    throw new APIError("BAD_REQUEST", {
      code: "INVALID_LOCALE",
      message: "locale must be es, en, or pt",
    });
  }
  return value;
}

export interface AuthDeps {
  env: Env;
  db: Db;
  sendEmail: AuthEmailSender;
  fetchImpl?: RedisFetch;
  now?: () => number;
  /** Soft-delete check for session creation. Defaults to a `user.deleted_at`
   *  lookup over `db`; injected so tests need no database and so this module
   *  never imports the account store (which imports the auth stack). */
  isUserDeleted?: (userId: string) => Promise<boolean>;
}

async function userIsDeleted(db: Db, userId: string): Promise<boolean> {
  const rows = await db.select({ deletedAt: schema.user.deletedAt }).from(schema.user).where(eq(schema.user.id, userId)).limit(1);
  return rows[0]?.deletedAt != null;
}

export function createAuth(deps: AuthDeps) {
  const { env, db } = deps;
  const baseURL = resolveAuthBaseUrl(env);
  const audit: AuditRecorder = createAuditRecorder(dbAuditWriter(db), env);
  const hookDeps: HookDeps = { env, audit, fetchImpl: deps.fetchImpl, now: deps.now };
  const google = googleOAuthEnv(env);

  return betterAuth({
    appName: "Futuros",
    baseURL,
    basePath: "/api/auth",
    secret: authSecret(env) ?? "dev-only-insecure-secret-0123456789abcdef",
    trustedOrigins: trustedOriginsFor(env),
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        organization: schema.organization,
        member: schema.member,
        invitation: schema.invitation,
        apikey: schema.apikey,
      },
    }),
    // Library routes that the account endpoints replace with their own handlers (rules + audit).
    // HTTP-only: server-side auth.api calls still work. See auth-paths.ts.
    disabledPaths: [...DISABLED_AUTH_PATHS],
    // Login throttles live in hooks.before; the built-in limiter is per-isolate
    // memory on Vercel and would only add a second, inconsistent ceiling.
    rateLimit: { enabled: false },
    session: {
      expiresIn: SESSION_MAX_AGE_SEC,
      updateAge: SESSION_UPDATE_AGE_SEC,
      cookieCache: { enabled: false },
    },
    advanced: {
      cookiePrefix: "futuros",
      useSecureCookies: baseURL.startsWith("https://"),
      defaultCookieAttributes: { sameSite: "lax", httpOnly: true },
    },
    user: {
      additionalFields: {
        // input:true so plans B/D can write locale via updateUser; restricted
        // to es|en|pt in databaseHooks.user.{create,update}.before below.
        locale: { type: "string", required: false, defaultValue: "es", input: true },
        deletedAt: { type: "date", required: false, input: false },
      },
    },
    account: {
      // allowUnlinkingAll: email code / magic link always works, so Google may
      // be the only `account` row (the common case for a user created by email
      // code who later links Google) and /cuenta must still be able to unlink it.
      accountLinking: { enabled: true, trustedProviders: ["google"], allowDifferentEmails: false, allowUnlinkingAll: true },
    },
    socialProviders: google
      ? { google: { clientId: google.clientId, clientSecret: google.clientSecret, prompt: "select_account" } }
      : {},
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: OTP_EXPIRES_SEC,
        allowedAttempts: OTP_ATTEMPTS,
        storeOTP: "hashed",
        async sendVerificationOTP({ email, otp }, ctx) {
          try {
            const locale = pickLocale(ctx?.headers?.get("accept-language"));
            const magicUrl = await takeMagicUrl(emailBucketKey(email, env), env, deps.fetchImpl, deps.now?.());
            const rendered = renderOtpEmail({ otp, magicUrl, locale, minutes: OTP_EXPIRES_SEC / 60 });
            const result = await deps.sendEmail({ to: email, ...rendered });
            if (!result.ok) {
              await audit({ action: "email_failed", ip: clientIp(ctx?.request, env), meta: { error: result.error, kind: "otp" } });
            }
          } catch (e) {
            console.error("[auth] email_failed", e instanceof Error ? e.message : String(e));
          }
        },
      }),
      magicLink({
        expiresIn: OTP_EXPIRES_SEC,
        storeToken: "hashed",
        async sendMagicLink({ email, url }) {
          // Sends nothing: the URL rides in the OTP email (see magic-stash.ts).
          await stashMagicUrl(emailBucketKey(email, env), url, env, deps.fetchImpl, deps.now?.());
        },
      }),
      futurosOrganizationPlugin({ audit }),
      futurosApiKeyPlugin(),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const verdict = await beforeAuthRequest(
          { path: ctx.path, body: ctx.body, ip: clientIp(ctx.request, env) },
          hookDeps,
        );
        if (!verdict.ok) throw new APIError(verdict.status, { code: verdict.code, message: verdict.message });
      }),
      after: createAuthMiddleware(async (ctx) => {
        // Client kill switch: stamp get-session (and every
        // other auth response) so the SPA beforeLoad / AuthProvider skip the
        // cosmetic redirect while AUTH_WALL_DISABLED=1. Header name matches
        // src/auth/session-store.ts AUTH_WALL_HEADER.
        if (authWallDisabled(env)) {
          ctx.setHeader("X-Futuros-Auth-Wall", "disabled");
        }
        await afterAuthRequest(
          { path: ctx.path, body: ctx.body, ip: clientIp(ctx.request, env) },
          isFailedAuthResponse(ctx.context.returned),
          hookDeps,
        );
      }),
    },
    databaseHooks: {
      user: {
        create: {
          async before(user, ctx) {
            const verdict = await beforeUserCreate(
              { email: user.email, ip: clientIp(ctx?.request, env), acceptLanguage: ctx?.headers?.get("accept-language") },
              hookDeps,
            );
            if (!verdict.ok) throw new APIError(verdict.status, { code: verdict.code, message: verdict.message });
            // Client-supplied locale (input:true) must be es|en|pt; otherwise
            // Accept-Language from beforeUserCreate wins.
            const locale =
              user.locale !== undefined && user.locale !== null
                ? assertAuthLocale(user.locale)
                : verdict.locale;
            return { data: { ...user, locale } };
          },
        },
        update: {
          async before(user) {
            if (user.locale !== undefined && user.locale !== null) {
              assertAuthLocale(user.locale);
            }
            return { data: user };
          },
        },
      },
      session: {
        create: {
          // A soft-deleted account cannot start a session: OTP,
          // magic link and Google all create sessions through here. The row is
          // hard-deleted 7 days later by api/account-purge.ts.
          async before(session) {
            const deleted = await (deps.isUserDeleted ?? ((id) => userIsDeleted(db, id)))(session.userId);
            if (deleted) throw new APIError("FORBIDDEN", { code: "ACCOUNT_DELETED", message: "account_deleted" });
          },
          async after(session, ctx) {
            await audit({
              action: "login",
              actorUserId: session.userId,
              ip: clientIp(ctx?.request, env),
              userAgent: ctx?.headers?.get("user-agent") ?? null,
              meta: { path: ctx?.path ?? null },
            });
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

let cached: { key: string; auth: Auth } | null = null;
let loggedKillSwitch = false;

/** Process-wide instance bound to process.env (or the env given). Throws
 *  AuthConfigError (503) when DATABASE_URL / BETTER_AUTH_SECRET are missing;
 *  api/auth/[...all].ts checks authConfigured() first and answers 503 itself. */
export function getAuth(env: Env = process.env): Auth {
  if (!authConfigured(env)) throw new AuthConfigError("accounts are not configured: DATABASE_URL and BETTER_AUTH_SECRET are required");
  if (!loggedKillSwitch) {
    loggedKillSwitch = true;
    if (authWallDisabled(env)) console.warn("[auth] AUTH_WALL_DISABLED=1: login wall kill switch is ON (cold start)");
  }
  const key = `${databaseUrl(env)}|${authSecret(env)}|${resolveAuthBaseUrl(env)}`;
  if (!cached || cached.key !== key) {
    cached = { key, auth: createAuth({ env, db: getDb(env), sendEmail: createAuthEmailSender(env) }) };
  }
  return cached.auth;
}

/** Test hook. */
export function __resetAuthForTests(): void {
  cached = null;
  loggedKillSwitch = false;
}
