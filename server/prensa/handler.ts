// HTTP handlers for the password-gated confidential press briefs at
// /prensa/$slug. api/prensa/{access,content}.ts are thin Vercel exports; the
// vite dev plugin calls the same functions.
//
//   /api/prensa/access?slug=…   GET status · POST {password} unlock · DELETE lock
//   /api/prensa/content?slug=…  GET the brief (cookie)
//
// Cookie: futuros_prensa_<slug>=v1.<exp>.<sig>, HMAC over a scope that names
// the slug and carries a fingerprint of that slug's current password, so a
// cookie for one slug never opens another, and rotating a slug's password
// locks every cookie already issued for it. An unknown slug is 404 everywhere.
// Neither a password nor a request body is ever logged.

import { makeJson } from "../http/json.js";
import { createHash, timingSafeEqual } from "node:crypto";
import type { PrensaAccessStatus, PrensaBrief } from "../../src/lib/prensa-content.js";
import { originAllowed } from "../account/deps.js";
import { readBody as readJsonBody } from "../http/read-body.js";
import { clientIp } from "../http/client-ip.js";
import { rateLimit as defaultRateLimit, type RateLimitOptions, type RateLimitResult } from "../http/rate-limit.js";
import { cookieHeader, readCookie, signToken, verifyToken } from "../http/signed-token.js";
import { loadBrief } from "./content.js";
import { readPrensaEnv, type PrensaConfig } from "./env.js";

type Env = Record<string, string | undefined>;

export const PRENSA_COOKIE_PREFIX = "futuros_prensa_";
export const PRENSA_COOKIE_PATH = "/api/prensa";
export const PRENSA_SESSION_SECONDS = 14 * 24 * 60 * 60; // 1 209 600
export const ACCESS_BODY_MAX = 2 * 1024;

/** Per IP across every slug; fails closed (tight per-isolate fallback) when the store is down. */
export const UNLOCK_PER_IP: RateLimitOptions = { max: 10, windowMs: 15 * 60_000, failClosed: true, degradedMax: 3 };
/** Every unlock attempt on every slug; fails closed too. */
export const UNLOCK_GLOBAL: RateLimitOptions = { max: 300, windowMs: 60 * 60_000, failClosed: true, degradedMax: 30 };
export const CONTENT_PER_IP: RateLimitOptions = { max: 60, windowMs: 60_000 };

export interface PrensaDeps {
  rateLimit: (key: string, opts: RateLimitOptions) => Promise<RateLimitResult>;
  /** Clock in ms. */
  now: () => number;
  /** Brief lookup (default: the registered content files); tests add a second slug. */
  loadBrief: (slug: string | null) => PrensaBrief | null;
}

export function defaultPrensaDeps(): PrensaDeps {
  return { rateLimit: defaultRateLimit, now: () => Date.now(), loadBrief };
}

// ── response helpers ────────────────────────────────────────────────────────

const BASE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

const json = makeJson(BASE_HEADERS);
const readBody = (req: Request, max: number) => readJsonBody(req, max, { respond: json, okFlag: true });

function rateLimited(rl: RateLimitResult, extra: Record<string, string> = {}): Response {
  const retryAfterSec = Math.max(1, Math.ceil(rl.retryAfter || 60));
  return json({ ok: false, error: "rate_limited", retryAfterSec }, 429, { "Retry-After": String(retryAfterSec), ...extra });
}

const badOrigin = () => json({ ok: false, error: "bad_origin" }, 403);
const notAllowed = (allow: string, extra: Record<string, string> = {}) =>
  json({ ok: false, error: "method_not_allowed" }, 405, { Allow: allow, ...extra });
const misconfigured = (extra: Record<string, string> = {}) => json({ ok: false, error: "server_misconfigured" }, 503, extra);
const notFound = (extra: Record<string, string> = {}) => json({ ok: false, error: "not_found" }, 404, extra);

function secureRequest(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto) return proto === "https";
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

/** Charges one bucket. A limiter that throws counts as a refusal: unlocks fail closed. */
async function charge(deps: PrensaDeps, key: string, opts: RateLimitOptions): Promise<RateLimitResult> {
  try {
    return await deps.rateLimit(key, opts);
  } catch {
    return { limited: true, retryAfter: 60, unavailable: true };
  }
}

// ── slug + session ──────────────────────────────────────────────────────────

function slugOf(req: Request): string | null {
  try {
    return new URL(req.url).searchParams.get("slug");
  } catch {
    return null;
  }
}

/** The cookie name for a slug (dashes become underscores). */
export function cookieName(slug: string): string {
  return `${PRENSA_COOKIE_PREFIX}${slug.replace(/-/g, "_")}`;
}

const sha256 = (v: string): Buffer => createHash("sha256").update(v, "utf8").digest();

/** Binds a cookie to its slug and to the slug's current password. */
export function sessionScope(slug: string, password: string): string {
  return `prensa|${slug}|${sha256(password).toString("hex").slice(0, 16)}`;
}

export function passwordMatches(given: string, expected: string): boolean {
  return timingSafeEqual(sha256(given), sha256(expected));
}

/** Expiry (unix s) of a valid unlock cookie for `slug` on this request, or null. */
function sessionExp(req: Request, slug: string, cfg: PrensaConfig, nowMs: number): number | null {
  return verifyToken({
    token: readCookie(req.headers.get("cookie"), cookieName(slug)),
    secret: cfg.sessionSecret,
    scope: sessionScope(slug, cfg.password),
    now: nowMs,
  });
}

function sessionCookie(req: Request, slug: string, token: string): string {
  return cookieHeader(cookieName(slug), token, {
    path: PRENSA_COOKIE_PATH,
    maxAgeSec: PRENSA_SESSION_SECONDS,
    secure: secureRequest(req),
    sameSite: "Strict",
  });
}

function clearedCookie(req: Request, slug: string): string {
  return cookieHeader(cookieName(slug), "", { path: PRENSA_COOKIE_PATH, maxAgeSec: 0, secure: secureRequest(req), sameSite: "Strict" });
}

// ── /api/prensa/access ──────────────────────────────────────────────────────

export async function handleAccess(req: Request, env: Env = process.env, deps: PrensaDeps = defaultPrensaDeps()): Promise<Response> {
  if (!["GET", "HEAD", "POST", "DELETE"].includes(req.method)) return notAllowed("GET, POST, DELETE");
  const slug = slugOf(req);
  const brief = deps.loadBrief(slug);
  if (!slug || !brief) return notFound();

  const read = readPrensaEnv(slug, env);
  const cfg = read.ok ? read.config : null;

  if (req.method === "GET" || req.method === "HEAD") {
    const exp = cfg ? sessionExp(req, slug, cfg, deps.now()) : null;
    const status: PrensaAccessStatus = {
      unlocked: exp !== null,
      available: !!cfg,
      expiresAt: exp !== null ? new Date(exp * 1000).toISOString() : null,
      preparedFor: brief.preparedFor,
    };
    return json(status);
  }

  if (!originAllowed(req, env)) return badOrigin();

  if (req.method === "DELETE") {
    return json({ ok: true }, 200, { "Set-Cookie": clearedCookie(req, slug) });
  }

  // POST: unlock.
  if (!cfg) return misconfigured();

  const ip = clientIp(req, env);
  const perIp = await charge(deps, `prensa-unlock:${ip}`, UNLOCK_PER_IP);
  if (perIp.limited) return rateLimited(perIp);
  const global = await charge(deps, "prensa-unlock:global", UNLOCK_GLOBAL);
  if (global.limited) return rateLimited(global);

  const got = await readBody(req, ACCESS_BODY_MAX);
  if ("response" in got) return got.response;
  const body = got.body;
  const password =
    body && typeof body === "object" && !Array.isArray(body) ? (body as { password?: unknown }).password : undefined;
  if (typeof password !== "string" || password.length === 0 || password.length > 512) {
    return json({ ok: false, error: "bad_request" }, 400);
  }
  if (!passwordMatches(password, cfg.password)) return json({ ok: false, error: "wrong_password" }, 401);

  const { token, exp } = signToken({
    secret: cfg.sessionSecret,
    scope: sessionScope(slug, cfg.password),
    ttlSec: PRENSA_SESSION_SECONDS,
    now: deps.now(),
  });
  return json({ ok: true, expiresAt: new Date(exp * 1000).toISOString() }, 200, { "Set-Cookie": sessionCookie(req, slug, token) });
}

// ── /api/prensa/content ─────────────────────────────────────────────────────

export async function handleContent(req: Request, env: Env = process.env, deps: PrensaDeps = defaultPrensaDeps()): Promise<Response> {
  const vary = { Vary: "Cookie" };
  if (req.method !== "GET" && req.method !== "HEAD") return notAllowed("GET", vary);
  const slug = slugOf(req);
  const brief = deps.loadBrief(slug);
  if (!slug || !brief) return notFound(vary);
  const read = readPrensaEnv(slug, env);
  if (!read.ok) return misconfigured(vary);
  const rl = await charge(deps, `prensa-content:${clientIp(req, env)}`, CONTENT_PER_IP);
  if (rl.limited) return rateLimited(rl, vary);
  if (sessionExp(req, slug, read.config, deps.now()) === null) return json({ ok: false, error: "locked" }, 401, vary);
  return json(brief, 200, vary);
}
