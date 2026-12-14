// The login wall. Pure decision logic for the repo-root middleware.
//
// POSTURE: fail-CLOSED. This is the opposite of server/scrape/* (observe-only,
// fail-open). Any error validating a session answers 302 (document navigation)
// or 401 (everything else) — never a pass-through, never a 500. The one
// pass-through is the explicit kill switch AUTH_WALL_DISABLED=1, logged once
// per cold start so a forgotten switch shows up in the function logs.
//
// VALIDATION: an internal fetch to this deployment's own /api/auth/get-session
// carrying the request's Cookie header. Positive results are cached in memory
// for 60 s keyed by sha-256(session token); negatives are never cached (a
// logout or revocation must bite within one cache window). The cache lives in
// the middleware instance only — never Redis.
//
// Everything here is unit-tested with an injected fetchImpl (wall.test.ts).

import { sha256Hex } from "../http/sha256-hex.js";
import {
  extractMachineCredential,
  machineSurface,
  verifyMachineCredential,
  type MachineCredential,
  type MachineSurface,
  type MachineVerdict,
} from "./machine-credentials.js";
import { internalFetchHeaders } from "../scrape/internal.js";
import { isAuthInternalRequest } from "./internal-secret.js";

export type WallEnv = Record<string, string | undefined>;
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface WallDeps {
  fetchImpl?: FetchLike;
  now?: () => number;
  /** Budget for the internal get-session fetch. Default 3 000 ms. */
  timeoutMs?: number;
  verifyMachine?: (cred: MachineCredential, req: Request, env: WallEnv) => Promise<MachineVerdict>;
  /** Every line the wall logs goes through here (default console.warn). */
  log?: (line: string) => void;
}

export const SESSION_CACHE_TTL_MS = 60_000;
export const SESSION_CACHE_MAX = 5_000;
const DEFAULT_TIMEOUT_MS = 3_000;

// Public allowlist: the login/signup surfaces, the investor deck, shell assets
// and landing shells. Documented in docs/plataforma/cuentas.md.
const PUBLIC_EXACT = new Set<string>([
  "/",
  "/en",
  "/pt",
  "/login",
  "/privacidad",
  "/terminos",
  "/roles",
  "/manifest.webmanifest",
  "/sw.js",
  "/robots.txt",
  "/landing.html",
  "/deck",
  "/deck.html",
  "/api/health",
  "/api/o",
  "/api/alerts-digest",
  "/api/account-purge",
  "/api/access-webhook",
  "/api/questions",
  "/api/chat-turns",
  "/api/deck-access",
  "/api/deck-slide",
  // Futuros Institute landing + its three gated endpoints. EXACT entries, never
  // a prefix: the research library and the files below the landing path stay
  // behind the wall. The endpoints carry their own gate (shared password →
  // signed cookie; Bearer for the admin list).
  "/investigacion",
  "/api/investigacion/access",
  "/api/investigacion/content",
  "/api/investigacion/join",
  // Confidential press briefs (/prensa/<slug>, matched below): the invitees
  // have no Futuros account. Both endpoints carry their own gate (per-slug
  // password → signed per-slug cookie); the content endpoint answers 401
  // without that cookie.
  "/api/prensa/access",
  "/api/prensa/content",
  // The middleware's own verifier call. It cannot sit behind the wall it serves
  // (the wall would 401 the call). It is NOT open: the function answers 401
  // unless the request carries AUTH_INTERNAL_SECRET (constant-time compare,
  // server/auth/internal-secret.ts), and never trusts the scrape-observer header.
  "/api/machine-verify",
]);
const PUBLIC_PREFIXES = [
  "/invite/",
  "/roles/",
  "/api/auth/",
  "/assets/",
  "/fonts/",
  "/icons/",
  "/og/",
  "/o/",
  "/.well-known/",
];
const MACHINE_SURFACES = ["/api/v1/", "/feeds/", "/api/mcp", "/api/chat", "/embed/"];
// Session cookie name (COOKIE_NAME = "futuros.session_token") + Secure prefix +
// library default so a prefix mismatch degrades to "still works".
const SESSION_COOKIE_NAMES = [
  "__Secure-futuros.session_token",
  "futuros.session_token",
  "__Secure-better-auth.session_token",
  "better-auth.session_token",
];

/** /prensa/<slug>: exactly one lowercase segment. Bare /prensa and deeper paths stay walled. */
const PRENSA_PAGE_RE = /^\/prensa\/[a-z0-9-]{1,40}$/;

export function normalizeWallPath(pathname: string): string {
  const p = pathname || "/";
  if (p.length > 1 && p.endsWith("/")) return p.slice(0, -1);
  return p;
}

export function isWallPublicPath(pathname: string): boolean {
  const p = normalizeWallPath(pathname);
  if (PUBLIC_EXACT.has(p)) return true;
  for (const pre of PUBLIC_PREFIXES) if (p.startsWith(pre)) return true;
  if (p.startsWith("/favicon")) return true;
  if (/^\/sitemap[^/]*\.xml$/.test(p)) return true;
  if (PRENSA_PAGE_RE.test(p)) return true;
  return false;
}

export function isMachineSurface(pathname: string): boolean {
  const p = normalizeWallPath(pathname);
  if (p === "/data.json") return true;
  for (const pre of MACHINE_SURFACES) if (p === pre.replace(/\/$/, "") || p.startsWith(pre)) return true;
  return false;
}

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "Authorization, X-Api-Key, Content-Type",
  "access-control-max-age": "86400",
};

/** Browser preflights never carry the key; answer them here so a cross-origin
 *  app can call /api/v1 with an Authorization header. */
export function corsPreflightResponse(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

const EMBED_401_HTML = `<!doctype html><html lang="es"><meta charset="utf-8"><title>Futuros</title>
<body style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:13px;color:#444;padding:12px;margin:0">
Este widget de Futuros necesita un token de embed v&aacute;lido (<code>?et=&hellip;</code>). Cr&eacute;alo en <a href="https://futuros.xyz/cuenta/embeds">futuros.xyz/cuenta/embeds</a>.
</body></html>`;

function embedUnauthorized(): Response {
  return new Response(EMBED_401_HTML, {
    status: 401,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "www-authenticate": 'Bearer realm="futuros"',
    },
  });
}

/** 401 / 429 / 503 for a presented-but-refused machine credential. */
export function machineFailureResponse(v: Extract<MachineVerdict, { ok: false }>, surface: MachineSurface | null): Response {
  const status = v.status ?? 401;
  if (status === 401 && surface === "embed") return embedUnauthorized();
  const res =
    status === 401
      ? unauthorizedResponse(v.reason)
      : new Response(JSON.stringify({ error: status === 429 ? "rate_limited" : "auth_unavailable", reason: v.reason }), {
          status,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
        });
  if (status === 429) res.headers.set("retry-after", String(Math.max(1, v.retryAfter ?? 60)));
  if (status === 503) res.headers.set("retry-after", String(Math.max(1, v.retryAfter ?? 30)));
  if (surface === "api_v1" || surface === "mcp") for (const [k, val] of Object.entries(CORS_HEADERS)) res.headers.set(k, val);
  return res;
}

/** A top-level document navigation (the thing a 302 to /login helps). */
export function isDocumentNavigation(req: Request): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  // Vercel's Node middleware runtime rebuilds the Request and overwrites
  // Sec-Fetch-Mode with "cors" (a browser's "navigate" never arrives), so the
  // mode is only a positive signal; Accept decides otherwise. A sub-resource
  // destination (iframe, image, script) is never a top-level navigation.
  const dest = req.headers.get("sec-fetch-dest");
  if (dest !== null && dest !== "document" && dest !== "empty") return false;
  if (req.headers.get("sec-fetch-mode") === "navigate") return true;
  return (req.headers.get("accept") ?? "").includes("text/html");
}

export function extractSessionToken(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (!SESSION_COOKIE_NAMES.includes(name)) continue;
    const value = part.slice(eq + 1).trim();
    if (value) return value;
  }
  return null;
}

export function loginRedirectLocation(url: URL): string {
  return `/login?next=${encodeURIComponent(url.pathname + url.search)}`;
}

export function redirectResponse(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: { location, "cache-control": "no-store", vary: "Cookie" },
  });
}

export function unauthorizedResponse(reason: string = "auth_required"): Response {
  const body = reason === "auth_required" ? { error: "auth_required" } : { error: "auth_required", reason };
  return new Response(JSON.stringify(body), {
    status: 401,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "www-authenticate": 'Bearer realm="futuros"',
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      vary: "Cookie",
    },
  });
}

// ---- state (per middleware instance) ---------------------------------------
const cache = new Map<string, number>(); // sha256(token) → expiresAt (ms)
let killSwitchLogged = false;

export function __resetWallState(): void {
  cache.clear();
  killSwitchLogged = false;
}

export type SessionVerdict = "valid" | "invalid" | "error";

export async function checkSession(req: Request, env: WallEnv, deps: WallDeps): Promise<SessionVerdict> {
  const cookie = req.headers.get("cookie");
  const token = extractSessionToken(cookie);
  if (!token) return "invalid";
  const now = (deps.now ?? Date.now)();
  const key = await sha256Hex(token);
  const until = cache.get(key);
  if (until !== undefined) {
    if (until > now) return "valid";
    cache.delete(key);
  }
  const origin = env.AUTH_INTERNAL_ORIGIN?.trim().replace(/\/+$/, "") || new URL(req.url).origin;
  const headers: Record<string, string> = {
    cookie: cookie ?? "",
    accept: "application/json",
    ...internalFetchHeaders(env),
  };
  if (env.VERCEL_AUTOMATION_BYPASS_SECRET) headers["x-vercel-protection-bypass"] = env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const fetchImpl = deps.fetchImpl ?? (fetch as FetchLike);
  let res: Response;
  try {
    res = await fetchImpl(`${origin}/api/auth/get-session`, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch {
    return "error";
  }
  if (res.status !== 200) return "error";
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return "error";
  }
  const user = (body as { user?: { id?: unknown } } | null)?.user;
  if (!user || typeof user.id !== "string" || user.id.length === 0) return "invalid";
  if (cache.size >= SESSION_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, now + SESSION_CACHE_TTL_MS);
  return "valid";
}

function refuse(req: Request): Response {
  try {
    return isDocumentNavigation(req) ? redirectResponse(loginRedirectLocation(new URL(req.url))) : unauthorizedResponse();
  } catch {
    return unauthorizedResponse();
  }
}

/** `undefined` = continue to the route. Never throws. */
export async function authWall(req: Request, env: WallEnv, deps: WallDeps = {}): Promise<Response | undefined> {
  const log = deps.log ?? ((line: string) => console.warn(line));
  try {
    if (env.AUTH_WALL_DISABLED === "1") {
      if (!killSwitchLogged) {
        killSwitchLogged = true;
        log("[auth] wall DISABLED by AUTH_WALL_DISABLED=1 — every route is public until it is unset");
      }
      return undefined;
    }
    const url = new URL(req.url);
    const p = normalizeWallPath(url.pathname);
    if (isWallPublicPath(p)) return undefined;
    if (req.method === "OPTIONS") return machineSurface(p) === "api_v1" ? corsPreflightResponse() : undefined;
    // Our own functions (chat/MCP grounding, alerts digest) read the corpus under
    // /data/ server-side with no session. Only the constant-time AUTH_INTERNAL_SECRET
    // header counts, never the scrape-observation header.
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      (p.startsWith("/data/") || p === "/data.json") &&
      isAuthInternalRequest(req.headers, env)
    ) {
      return undefined;
    }
    const cred = extractMachineCredential(req);
    // Embed tokens also read a few corpus files under /data/ (embed-scope.ts),
    // which is not a machine surface for anything else.
    if (cred && (isMachineSurface(p) || (cred.kind === "embed_token" && p.startsWith("/data/")))) {
      const verify =
        deps.verifyMachine ??
        ((c: MachineCredential, r: Request, e: WallEnv) => verifyMachineCredential(c, r, e, { fetchImpl: deps.fetchImpl, now: deps.now }));
      const verdict = await verify(cred, req, env);
      if (verdict.ok) return undefined;
      if (verdict.status === 503) log(`[auth] wall: machine credential could not be verified path=${p} → fail closed`);
      return machineFailureResponse(verdict, machineSurface(p));
    }
    const verdict = await checkSession(req, env, deps);
    if (verdict === "valid") return undefined;
    if (verdict === "error") log(`[auth] wall: session check failed path=${p} → fail closed`);
    // An iframe without a token must read as a sentence, not bounce to /login
    // inside someone else's page.
    if (machineSurface(p) === "embed") return embedUnauthorized();
    return refuse(req);
  } catch (e) {
    log(`[auth] wall: unexpected error → fail closed: ${e instanceof Error ? e.message : String(e)}`);
    return refuse(req);
  }
}
