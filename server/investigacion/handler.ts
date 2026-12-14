// HTTP handlers for the password-gated /investigacion landing (Futuros
// Institute). api/investigacion/{access,content,join}.ts are thin Vercel
// exports; the vite dev plugin calls the same functions.
//
//   /api/investigacion/access   GET status · POST {password} unlock · DELETE lock
//   /api/investigacion/content  GET ?lang=es|en|pt (cookie)
//   /api/investigacion/join     POST research intake (cookie) · GET/PATCH admin (Bearer)
//
// Cookie: futuros_inv=v1.<exp>.<sig>, HMAC over a scope that includes a
// fingerprint of the current password, so rotating INVESTIGACION_PASSWORD
// locks every cookie already issued. Neither the password nor a request body
// is ever logged.

import { makeJson } from "../http/json.js";
import { createHash, timingSafeEqual } from "node:crypto";
import type { AccessStatus } from "../../src/lib/instituto-content.js";
import { originAllowed } from "../account/deps.js";
import type { AuthEmailSender } from "../auth/email.js";
import { readBody as readJsonBody } from "../http/read-body.js";
import { clientIp } from "../http/client-ip.js";
import { hashIp } from "../scrape/emit.js";
import { classifyUa } from "../scrape/known-agents.js";
import { rateLimit as defaultRateLimit, type RateLimitOptions, type RateLimitResult } from "../http/rate-limit.js";
import { cookieHeader, readCookie, signToken, verifyToken } from "../http/signed-token.js";
import {
  INTAKE_BODY_MAX_BYTES,
  VERTICALS,
  validateSubmission,
  type IaResearchIntakeRecord,
} from "../research-intake/ia-research-intake.js";
import type { SaveMeta, SaveResult } from "../research-intake/sink.js";
import { loadContent } from "./content.js";
import { intakeCsv } from "./csv.js";
import { invAdminSecret, readInvEnv, type InvConfig } from "./env.js";
import { notifyIntake, type NotifyFetch } from "./notify.js";
import { pgStore, type InvStore } from "./store.js";
import { isApplicantStatus, splitEnvelope, validatePatch } from "./validate.js";

type Env = Record<string, string | undefined>;

export const INV_COOKIE = "futuros_inv";
export const INV_COOKIE_PATH = "/api/investigacion";
export const INV_SESSION_SECONDS = 30 * 24 * 60 * 60; // 2 592 000
export const ACCESS_BODY_MAX = 2 * 1024;
/** 16 KB: the intake's text LIMITS add up to ~12.7k characters (8 KB no longer fits a full form). Shared with the client. */
export const JOIN_BODY_MAX = INTAKE_BODY_MAX_BYTES;

export const UNLOCK_PER_IP: RateLimitOptions = { max: 10, windowMs: 15 * 60_000, failClosed: true, degradedMax: 3 };
export const UNLOCK_GLOBAL: RateLimitOptions = { max: 300, windowMs: 60 * 60_000 };
export const CONTENT_PER_IP: RateLimitOptions = { max: 60, windowMs: 60_000 };
export const JOIN_PER_IP: RateLimitOptions = { max: 5, windowMs: 60 * 60_000 };
export const NOTIFY_GLOBAL: RateLimitOptions = { max: 60, windowMs: 60 * 60_000 };
export const ADMIN_PER_IP: RateLimitOptions = { max: 30, windowMs: 60_000 };
/** Store budget: a hung DB answers 503 not_stored well inside maxDuration 15 (the client retries with the same id). */
export const STORE_BUDGET_MS = 5_000;

export interface InvDeps {
  store: InvStore;
  sender: AuthEmailSender;
  /** Mailgun fallback transport for the team notification. */
  fetchImpl: NotifyFetch;
  rateLimit: (key: string, opts: RateLimitOptions) => Promise<RateLimitResult>;
  /** Clock in ms. */
  now: () => number;
  hashIp: (ip: string) => Promise<string | null>;
  classifyUa: (ua: string | null) => string | null;
  /** Store budget in ms (default STORE_BUDGET_MS); tests shorten it. */
  storeBudgetMs?: number;
}

/** Production wiring. The email SDK loads lazily, on the first send. */
export function defaultInvDeps(env: Env = process.env): InvDeps {
  return {
    store: pgStore(env),
    sender: async (msg) => {
      const { createAuthEmailSender } = await import("../auth/email.js");
      return createAuthEmailSender(env)(msg);
    },
    fetchImpl: (url, init) => fetch(url, init),
    rateLimit: defaultRateLimit,
    now: () => Date.now(),
    hashIp: async (ip) => (ip && ip !== "unknown" ? (await hashIp(ip, env)) || null : null),
    classifyUa: (ua) => (ua ? classifyUa(ua).cls : null),
  };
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

const badOrigin = (extra: Record<string, string> = {}) => json({ ok: false, error: "bad_origin" }, 403, extra);
const notAllowed = (allow: string) => json({ ok: false, error: "method_not_allowed" }, 405, { Allow: allow });
const misconfigured = (extra: Record<string, string> = {}) => json({ ok: false, error: "server_misconfigured" }, 503, extra);

function secureRequest(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto) return proto === "https";
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

// ── session ─────────────────────────────────────────────────────────────────

const sha256 = (v: string): Buffer => createHash("sha256").update(v, "utf8").digest();

/** Binds the cookie to the current password: rotating it invalidates every cookie. */
export function sessionScope(password: string): string {
  return `investigacion|${sha256(password).toString("hex").slice(0, 16)}`;
}

export function passwordMatches(given: string, expected: string): boolean {
  return timingSafeEqual(sha256(given), sha256(expected));
}

/** Expiry (unix s) of a valid unlock cookie on this request, or null. */
function sessionExp(req: Request, cfg: InvConfig, nowMs: number): number | null {
  return verifyToken({
    token: readCookie(req.headers.get("cookie"), INV_COOKIE),
    secret: cfg.sessionSecret,
    scope: sessionScope(cfg.password),
    now: nowMs,
  });
}

function sessionCookie(req: Request, token: string): string {
  return cookieHeader(INV_COOKIE, token, {
    path: INV_COOKIE_PATH,
    maxAgeSec: INV_SESSION_SECONDS,
    secure: secureRequest(req),
    sameSite: "Strict",
  });
}

function clearedCookie(req: Request): string {
  return cookieHeader(INV_COOKIE, "", { path: INV_COOKIE_PATH, maxAgeSec: 0, secure: secureRequest(req), sameSite: "Strict" });
}

function bearerMatches(authorization: string | null, secret: string | null): boolean {
  if (!authorization || !secret) return false;
  const m = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  if (!m) return false;
  return timingSafeEqual(sha256(m[1]!), sha256(secret));
}

// ── /api/investigacion/access ───────────────────────────────────────────────

export async function handleAccess(req: Request, env: Env = process.env, deps: InvDeps = defaultInvDeps(env)): Promise<Response> {
  const read = readInvEnv(env);
  const cfg = read.ok ? read.config : null;

  if (req.method === "GET" || req.method === "HEAD") {
    const exp = cfg ? sessionExp(req, cfg, deps.now()) : null;
    const status: AccessStatus = {
      unlocked: exp !== null,
      available: !!cfg,
      expiresAt: exp !== null ? new Date(exp * 1000).toISOString() : null,
    };
    return json(status);
  }

  if (req.method === "DELETE") {
    if (!originAllowed(req, env)) return badOrigin();
    return json({ ok: true }, 200, { "Set-Cookie": clearedCookie(req) });
  }

  if (req.method !== "POST") return notAllowed("GET, POST, DELETE");
  if (!originAllowed(req, env)) return badOrigin();
  if (!cfg) return misconfigured();

  const ip = clientIp(req, env);
  const perIp = await deps.rateLimit(`inv-unlock:${ip}`, UNLOCK_PER_IP);
  if (perIp.limited) return rateLimited(perIp);
  const global = await deps.rateLimit("inv-unlock:global", UNLOCK_GLOBAL);
  if (global.limited) return rateLimited(global);

  const read2 = await readBody(req, ACCESS_BODY_MAX);
  if ("response" in read2) return read2.response;
  const body = read2.body;
  const password =
    body && typeof body === "object" && !Array.isArray(body) ? (body as { password?: unknown }).password : undefined;
  if (typeof password !== "string" || password.length === 0 || password.length > 512) {
    return json({ ok: false, error: "bad_request" }, 400);
  }
  if (!passwordMatches(password, cfg.password)) return json({ ok: false, error: "wrong_password" }, 401);

  const { token, exp } = signToken({
    secret: cfg.sessionSecret,
    scope: sessionScope(cfg.password),
    ttlSec: INV_SESSION_SECONDS,
    now: deps.now(),
  });
  return json({ ok: true, expiresAt: new Date(exp * 1000).toISOString() }, 200, { "Set-Cookie": sessionCookie(req, token) });
}

// ── /api/investigacion/content ──────────────────────────────────────────────

export async function handleContent(req: Request, env: Env = process.env, deps: InvDeps = defaultInvDeps(env)): Promise<Response> {
  const vary = { Vary: "Cookie" };
  if (req.method !== "GET" && req.method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405, { ...vary, Allow: "GET" });
  const read = readInvEnv(env);
  if (!read.ok) return misconfigured(vary);
  const rl = await deps.rateLimit(`inv-content:${clientIp(req, env)}`, CONTENT_PER_IP);
  if (rl.limited) return rateLimited(rl, vary);
  if (sessionExp(req, read.config, deps.now()) === null) return json({ error: "locked" }, 401, vary);
  const lang = new URL(req.url).searchParams.get("lang");
  return json(loadContent(lang), 200, vary);
}

// ── /api/investigacion/join ─────────────────────────────────────────────────

/** Races saveOnce against the store budget; a timeout or a throw is null (not stored). */
async function saveWithin(deps: InvDeps, record: IaResearchIntakeRecord, meta: SaveMeta): Promise<SaveResult | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const budget = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), deps.storeBudgetMs ?? STORE_BUDGET_MS);
  });
  try {
    return await Promise.race([deps.store.saveOnce(record, meta).catch(() => null), budget]);
  } finally {
    clearTimeout(timer);
  }
}

/** Titles of the ranked themes, from the landing's Spanish content; the intake's short label is the fallback. */
export function rankedThemeTitles(choices: readonly number[]): string[] {
  const items = loadContent("es").themes.items;
  return choices.slice(0, 3).map((n) => items.find((it) => it.n === n)?.title ?? VERTICALS.find((v) => v.id === n)?.label ?? String(n));
}

export async function handleJoin(req: Request, env: Env = process.env, deps: InvDeps = defaultInvDeps(env)): Promise<Response> {
  if (req.method === "GET" || req.method === "HEAD") return handleAdminList(req, env, deps);
  if (req.method === "PATCH") return handleAdminPatch(req, env, deps);
  if (req.method !== "POST") return notAllowed("GET, POST, PATCH");

  if (!originAllowed(req, env)) return badOrigin();
  const read = readInvEnv(env);
  if (!read.ok) return misconfigured();
  const cfg = read.config;
  if (sessionExp(req, cfg, deps.now()) === null) return json({ ok: false, error: "locked" }, 401);

  const ip = clientIp(req, env);
  const rl = await deps.rateLimit(`inv-join:${ip}`, JOIN_PER_IP);
  if (rl.limited) return rateLimited(rl);

  const got = await readBody(req, JOIN_BODY_MAX);
  if ("response" in got) return got.response;

  const env0 = splitEnvelope(got.body);
  if (!env0.ok) return json({ ok: false, error: "invalid", fields: env0.fields }, 400);
  // Honeypot: a plain 200 for the bot, but nothing is stored or sent, so it
  // never claims persisted:true (that is reserved for a stored row).
  if (env0.honeypot) return json({ ok: true, persisted: false });
  const v = validateSubmission(env0.payload);
  if (!v.ok) return json({ ok: false, error: "invalid", fields: v.errors }, 400);

  const [ipHash, uaClass] = await Promise.all([
    deps.hashIp(ip).catch(() => null),
    Promise.resolve(deps.classifyUa(req.headers.get("user-agent"))),
  ]);
  const record: IaResearchIntakeRecord = { ...v.value, submitted_at: new Date(deps.now()).toISOString() };
  const saved = await saveWithin(deps, record, { lang: env0.lang, ipHash, uaClass });
  // Not stored: the client keeps the answers and retries with the same submission_id.
  if (!saved) return json({ ok: false, error: "not_stored" }, 503);
  const duplicate = saved.status === "duplicate";

  // Heads-up only, after the row exists, once per row: whoever claims the null
  // notified_at sends it, on the new path or on a duplicate (a retry after an
  // attempt that committed but timed out). Best effort: nothing here can change
  // the 200. A heads-up that could not go out releases its claim for a retry.
  if (cfg.notifyEmail) {
    const id = record.submission_id;
    try {
      if (await deps.store.claimNotify(id)) {
        const ceiling = await deps.rateLimit("inv-notify:global", NOTIFY_GLOBAL);
        const sent =
          !ceiling.limited &&
          (await notifyIntake(
            {
              to: cfg.notifyEmail,
              submissionId: id,
              submittedAt: saved.submitted_at,
              name: record.full_name,
              country: record.country,
              countryOther: record.country_other,
              topThemes: rankedThemeTitles(record.vertical_choices),
            },
            { sender: deps.sender, fetchImpl: deps.fetchImpl, env },
          ).catch(() => false));
        if (!sent) await deps.store.releaseNotify(id).catch(() => undefined);
      }
    } catch {
      /* best effort */
    }
  }

  return json({ ok: true, persisted: true, duplicate, submittedAt: saved.submitted_at });
}

async function handleAdminList(req: Request, env: Env, deps: InvDeps): Promise<Response> {
  if (!bearerMatches(req.headers.get("authorization"), invAdminSecret(env))) {
    return json({ error: "unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
  }
  const rl = await deps.rateLimit(`inv-admin:${clientIp(req, env)}`, ADMIN_PER_IP);
  if (rl.limited) return rateLimited(rl);
  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status");
  if (statusParam !== null && statusParam !== "" && !isApplicantStatus(statusParam)) {
    return json({ ok: false, error: "bad_request" }, 400);
  }
  const listed = await deps.store.list({ status: isApplicantStatus(statusParam) ? statusParam : undefined });
  if (!listed.ok) return json({ ok: false, error: "store_unavailable" }, 503);
  if (url.searchParams.get("format") === "csv") {
    const day = new Date(deps.now()).toISOString().slice(0, 10);
    return new Response(intakeCsv(listed.items), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="investigacion-intake-${day}.csv"`,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  return json({ items: listed.items });
}

async function handleAdminPatch(req: Request, env: Env, deps: InvDeps): Promise<Response> {
  if (!bearerMatches(req.headers.get("authorization"), invAdminSecret(env))) {
    // Bearer calls are exempt from the origin check; a cookie-less browser
    // write from another origin is refused as such before it reads as 401.
    if (!originAllowed(req, env)) return badOrigin();
    return json({ error: "unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
  }
  const rl = await deps.rateLimit(`inv-admin:${clientIp(req, env)}`, ADMIN_PER_IP);
  if (rl.limited) return rateLimited(rl);
  const got = await readBody(req, JOIN_BODY_MAX);
  if ("response" in got) return got.response;
  const v = validatePatch(got.body);
  if (!v.ok) return json({ ok: false, error: "bad_request" }, 400);
  const res = await deps.store.patch(v.patch);
  if (!res.ok) return json({ ok: false, error: "store_unavailable" }, 503);
  if (!res.found) return json({ ok: false, error: "not_found" }, 404);
  return json({ ok: true });
}
