// Better Auth mount: every /api/auth/* request lands here through the
// vercel.json rewrite `/api/auth/:path*` → `/api/auth-handler?__auth_path=:path*`.
// (A file catch-all, api/auth/[...all].ts, only matched ONE segment on Vercel:
// /api/auth/sign-in/email-otp answered 404.) Same shape as api/chat.ts: Node runtime, named Web-fetch exports,
// .js imports, never a default export. Fails closed: with DATABASE_URL or
// BETTER_AUTH_SECRET missing the whole accounts surface answers 503 and the
// rest of the site is untouched. An audit row is impossible on
// that path (no database), so it is a `[auth]` log line instead.
import { getAuth } from "../server/auth/auth.js";
import { authConfigured, authWallDisabled } from "../server/auth/env.js";

export const config = { maxDuration: 15 };

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

let loggedConfig = false;

function notConfigured(): Response {
  if (!loggedConfig) {
    loggedConfig = true;
    console.error("[auth] auth_not_configured: DATABASE_URL and BETTER_AUTH_SECRET (>= 32 chars) are required");
  }
  return new Response(
    JSON.stringify({ error: "auth_not_configured", message: "Accounts are not configured on this deployment." }),
    { status: 503, headers: { ...JSON_HEADERS, "Retry-After": "300" } },
  );
}

export const AUTH_PATH_PARAM = "__auth_path";

/** Rebuild the /api/auth/<path> URL Better Auth routes on. Vercel may hand us
 *  either the original URL or the rewritten one; both resolve to the same. */
export function authRequestUrl(raw: string): URL {
  const u = new URL(raw);
  const sub = u.searchParams.get(AUTH_PATH_PARAM);
  u.searchParams.delete(AUTH_PATH_PARAM);
  if (u.pathname.startsWith("/api/auth/")) return u;
  u.pathname = `/api/auth/${(sub ?? "").replace(/^\/+/, "")}`;
  return u;
}

async function toAuthRequest(req: Request): Promise<Request> {
  const url = authRequestUrl(req.url);
  if (url.toString() === req.url) return req;
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(url, {
    method: req.method,
    headers: req.headers,
    body: hasBody ? await req.arrayBuffer() : undefined,
    redirect: "manual",
  });
}

async function handle(req: Request): Promise<Response> {
  if (!authConfigured()) return notConfigured();
  if (!loggedConfig) {
    loggedConfig = true;
    if (authWallDisabled()) console.warn("[auth] AUTH_WALL_DISABLED=1: login wall kill switch is ON");
  }
  try {
    return await getAuth().handler(await toAuthRequest(req));
  } catch (e) {
    console.error("[auth] handler_error", e instanceof Error ? e.message : String(e));
    return new Response(JSON.stringify({ error: "internal" }), { status: 500, headers: JSON_HEADERS });
  }
}

export async function GET(req: Request): Promise<Response> {
  return handle(req);
}

export async function POST(req: Request): Promise<Response> {
  return handle(req);
}
