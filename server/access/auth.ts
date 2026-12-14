/**
 * Request auth for paid MCP / programmatic chat.
 *
 * Accepts `Authorization: Bearer ft_live_…` or `X-Api-Key: ft_live_…`.
 * The free chat tier is routed separately (`isFreeTierChatRequest`).
 */

import { isFuturosApiKeyShape } from "./keys.js";

/** Pull a presented Futuros API key from common headers. */
export function extractApiKey(req: Request): string | null {
  const x = req.headers.get("x-api-key")?.trim();
  if (x && isFuturosApiKeyShape(x)) return x.trim();

  const auth = req.headers.get("authorization")?.trim();
  if (!auth) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(auth);
  if (!m) return null;
  const token = m[1].trim();
  return isFuturosApiKeyShape(token) ? token : null;
}

function originMatchesRequest(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const got = new URL(origin);
    const self = new URL(req.url);
    return self.host === got.host && self.protocol === got.protocol;
  } catch {
    return false;
  }
}

/**
 * True when the request takes the free (complimentary) chat tier: it presents
 * `Sec-Fetch-Site: same-origin` AND an `Origin` matching this request's URL.
 *
 * These headers are a ROUTING HINT, not authentication. Any non-browser client
 * (curl, a script) can set both, so passing this check proves nothing about who
 * is calling. It only decides which tier a request is billed against; it never
 * grants more than the free tier. The free tier is protected by its limits: the
 * per-IP and global rate limits (and the per-account daily cap for signed-in
 * users) in `api/chat.ts` apply to EVERY request that takes this path, and a
 * forged request gets exactly those limits: never the paid tier, never unlimited.
 *
 * Both headers must agree whether or not `ACCESS_ENABLED` is set. Programmatic
 * clients that want more than the free tier must present a paid key.
 */
export function isFreeTierChatRequest(req: Request): boolean {
  const site = (req.headers.get("sec-fetch-site") || "").toLowerCase();
  return site === "same-origin" && originMatchesRequest(req);
}

/**
 * Same-origin check for the conversation-history API (CSRF guard on state-changing
 * calls; every such call is also authenticated by the session cookie). NOT used to
 * route chat tiers: chat uses `isFreeTierChatRequest`. Behaviour is unchanged from
 * before the rename: with `ACCESS_ENABLED` off either header suffices, with it on
 * both are required. Like any header check it is a hint, not authentication.
 */
export function isSameOriginBrowserChat(
  req: Request,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const site = (req.headers.get("sec-fetch-site") || "").toLowerCase();
  const sameFetch = site === "same-origin";
  const originOk = originMatchesRequest(req);
  return accessEnabled(env) ? sameFetch && originOk : sameFetch || originOk;
}

export function accessEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ACCESS_ENABLED === "true";
}
