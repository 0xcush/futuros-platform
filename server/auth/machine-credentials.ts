// Machine credentials the login wall accepts in place of a session cookie on
// the machine surfaces (/api/v1/*, /api/mcp, /api/chat, /embed/*).
//
// Extraction (below) is separate from verification: `verifyMachineCredential`
// takes (cred, req, env) and an optional 4th `deps` argument for tests.
//
// How a credential is verified:
//   1. surface × kind: API keys on /api/v1 (+ /data.json), /api/mcp, /api/chat;
//      embed tokens on /embed/* and on the few corpus files the embedded views
//      fetch (embed-scope.ts). Anything else is refused without a lookup.
//   2. an internal POST to this deployment's own /api/machine-verify
//      (selfOrigin(), never the request's Host) carrying AUTH_INTERNAL_SECRET.
//      That function holds the auth instance and Postgres; the middleware stays
//      light. Positive verdicts are cached 60 s per credential (per embed
//      route), negatives never, so a revocation bites within one cache window.
//   3. API keys only: the per-key ceiling (600/min, API_KEY_MAX_PER_MINUTE) is
//      charged on EVERY request, cache hit or not. The Better Auth plugin's own
//      limiter is off (it would only count the cache misses).
// Any failure to verify is a refusal (503), never a pass.

import { sha256Hex } from "../http/sha256-hex.js";
import { extractApiKey } from "../access/auth.js";
import { rateLimit, type RateLimitResult } from "../http/rate-limit.js";
import { selfOrigin } from "../http/self-origin.js";
import { isEmbedDataPath, embedRouteOf } from "./embed-scope.js";
import { authInternalHeaders } from "./internal-secret.js";
import { machineAccessEnabled } from "../http/env-levers.js";

export type MachineCredential =
  | { kind: "api_key"; value: string }
  | { kind: "embed_token"; value: string };

export type MachineVerdict =
  | { ok: true; userId: string; keyId?: string }
  | { ok: false; reason: string; status?: 401 | 429 | 503; retryAfter?: number };

/** Embed tokens are URL-safe opaque strings (`ft_embed_` + 32 bytes base64url). */
export const EMBED_TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

export const MACHINE_CACHE_TTL_MS = 60_000;
export const MACHINE_CACHE_MAX = 5_000;
export const API_KEY_MAX_PER_MINUTE_DEFAULT = 600;
const VERIFY_TIMEOUT_MS = 3_000;
/** Per-isolate ceiling while the shared limiter store is down (see rate-limit.ts). */
const DEGRADED_KEY_MAX = 60;

export function apiKeyMaxPerMinute(env: Record<string, string | undefined> = process.env): number {
  const n = Number.parseInt(env.API_KEY_MAX_PER_MINUTE ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : API_KEY_MAX_PER_MINUTE_DEFAULT;
}

export function extractMachineCredential(req: Request): MachineCredential | null {
  const key = extractApiKey(req);
  if (key) return { kind: "api_key", value: key };
  const header = req.headers.get("x-embed-token")?.trim();
  if (header && EMBED_TOKEN_RE.test(header)) return { kind: "embed_token", value: header };
  let et: string | null = null;
  try {
    et = new URL(req.url).searchParams.get("et");
  } catch {
    et = null;
  }
  const q = et?.trim();
  if (q && EMBED_TOKEN_RE.test(q)) return { kind: "embed_token", value: q };
  return null;
}

export type MachineSurface = "api_v1" | "mcp" | "chat" | "embed" | "data";

export function machineSurface(pathname: string): MachineSurface | null {
  const p = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  // /feeds/ (static RSS) rides the api_v1 surface: a feed client can send a header, never a cookie.
  if (p === "/data.json" || p === "/api/v1" || p.startsWith("/api/v1/") || p === "/feeds" || p.startsWith("/feeds/")) return "api_v1";
  if (p === "/api/mcp") return "mcp";
  if (p === "/api/chat") return "chat";
  if (p === "/embed" || p.startsWith("/embed/")) return "embed";
  if (p.startsWith("/data/")) return "data";
  return null;
}

export function credentialAllowedOn(kind: MachineCredential["kind"], surface: MachineSurface): boolean {
  if (kind === "api_key") return surface === "api_v1" || surface === "mcp" || surface === "chat";
  return surface === "embed" || surface === "data";
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
type LimiterLike = (key: string, opts: Parameters<typeof rateLimit>[1]) => Promise<RateLimitResult>;

interface CacheEntry {
  exp: number;
  userId: string;
  keyId?: string;
}

export interface MachineDeps {
  fetchImpl?: FetchLike;
  now?: () => number;
  cache?: Map<string, CacheEntry>;
  limiter?: LimiterLike;
  /** Origin of the verify endpoint. Default selfOrigin() (platform-set, never the Host header). */
  origin?: string;
  timeoutMs?: number;
}

const defaultCache = new Map<string, CacheEntry>();
export function __resetMachineCache(): void {
  defaultCache.clear();
}

/** Cache key: the credential, plus (embed tokens) the route, because scope is
 *  per /embed/<kind>. Data-file reads share one entry per token. */
async function cacheKeyFor(cred: MachineCredential, pathname: string): Promise<string> {
  const base = await sha256Hex(`${cred.kind}:${cred.value}`);
  if (cred.kind === "api_key") return base;
  return `${base}:${embedRouteOf(pathname) ?? "data"}`;
}

function remember(cache: Map<string, CacheEntry>, key: string, entry: CacheEntry): void {
  if (cache.size >= MACHINE_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, entry);
}

type Refusal = Extract<MachineVerdict, { ok: false }>;
const REFUSE = (reason: string): Refusal => ({ ok: false, reason, status: 401 });
const UNAVAILABLE: Refusal = { ok: false, reason: "machine_credentials_unavailable", status: 503 };

export async function verifyMachineCredential(
  cred: MachineCredential,
  req: Request,
  env: Record<string, string | undefined>,
  deps: MachineDeps = {},
): Promise<MachineVerdict> {
  let pathname: string;
  try {
    pathname = new URL(req.url).pathname;
  } catch {
    return REFUSE("bad_request");
  }
  const surface = machineSurface(pathname);
  if (!surface || !credentialAllowedOn(cred.kind, surface)) return REFUSE("credential_not_accepted_here");
  if (cred.kind === "embed_token" && surface === "data" && !isEmbedDataPath(pathname)) return REFUSE("out_of_scope");
  // No secret / no database: fail closed, loudly. An unconfigured deployment
  // must not turn "cannot verify" into "verified".
  if (!machineAccessEnabled(env)) return UNAVAILABLE;

  const now = (deps.now ?? Date.now)();
  const cache = deps.cache ?? defaultCache;
  const key = await cacheKeyFor(cred, pathname);

  let entry = cache.get(key);
  if (entry && entry.exp <= now) {
    cache.delete(key);
    entry = undefined;
  }
  if (!entry) {
    const fetched = await callVerify(cred, pathname, env, deps);
    if (!fetched.ok) return fetched;
    entry = { exp: now + MACHINE_CACHE_TTL_MS, userId: fetched.userId, ...(fetched.keyId ? { keyId: fetched.keyId } : {}) };
    remember(cache, key, entry);
  }

  if (cred.kind === "api_key" && entry.keyId) {
    const limiter: LimiterLike = deps.limiter ?? rateLimit;
    const rl = await limiter(`apikey:${entry.keyId}`, {
      max: apiKeyMaxPerMinute(env),
      windowMs: 60_000,
      failClosed: true,
      degradedMax: DEGRADED_KEY_MAX,
    });
    if (rl.limited) {
      return rl.unavailable
        ? { ...UNAVAILABLE, retryAfter: rl.retryAfter }
        : { ok: false, reason: "rate_limited", status: 429, retryAfter: rl.retryAfter };
    }
  }
  return { ok: true, userId: entry.userId, ...(entry.keyId ? { keyId: entry.keyId } : {}) };
}

type VerifyReply = { ok?: unknown; user_id?: unknown; key_id?: unknown; reason?: unknown };

/** Where the middleware reaches /api/machine-verify. Production calls the
 *  production domain; a preview must call ITSELF (VERCEL_URL): selfOrigin()
 *  prefers VERCEL_PROJECT_PRODUCTION_URL, which sent preview credentials to
 *  production's verifier (other secret, other code) and failed every check 503. */
export function internalVerifyOrigin(env: Record<string, string | undefined>): string {
  if (env.VERCEL_ENV !== "production" && env.VERCEL_URL?.trim()) {
    const h = env.VERCEL_URL.trim().replace(/\/+$/, "");
    return /^https?:\/\//.test(h) ? h : `https://${h}`;
  }
  return selfOrigin();
}

async function callVerify(
  cred: MachineCredential,
  pathname: string,
  env: Record<string, string | undefined>,
  deps: MachineDeps,
): Promise<Extract<MachineVerdict, { ok: true }> | Refusal> {
  const origin = (deps.origin ?? internalVerifyOrigin(env)).replace(/\/+$/, "");
  const headers: Record<string, string> = { "content-type": "application/json", ...authInternalHeaders(env) };
  // Protected previews (Vercel deployment protection) need the bypass secret
  // on our own internal calls, same as the get-session fetch in wall.ts.
  if (env.VERCEL_AUTOMATION_BYPASS_SECRET) headers["x-vercel-protection-bypass"] = env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const fetchImpl = deps.fetchImpl ?? (fetch as FetchLike);
  let res: Response;
  try {
    res = await fetchImpl(`${origin}/api/machine-verify`, {
      method: "POST",
      headers,
      body: JSON.stringify({ kind: cred.kind, value: cred.value, path: pathname }),
      redirect: "manual",
      signal: AbortSignal.timeout(deps.timeoutMs ?? VERIFY_TIMEOUT_MS),
    });
  } catch {
    return UNAVAILABLE;
  }
  if (res.status !== 200) return UNAVAILABLE;
  let body: VerifyReply;
  try {
    body = (await res.json()) as VerifyReply;
  } catch {
    return UNAVAILABLE;
  }
  if (body.ok === true && typeof body.user_id === "string" && body.user_id) {
    return { ok: true, userId: body.user_id, ...(typeof body.key_id === "string" && body.key_id ? { keyId: body.key_id } : {}) };
  }
  if (body.reason === "unavailable") return UNAVAILABLE;
  const reason = body.reason === "out_of_scope" ? "out_of_scope" : "invalid_credential";
  return REFUSE(reason);
}
