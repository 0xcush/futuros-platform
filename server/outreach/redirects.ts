// First-party outreach hop — token → destination lookup.
//
// LOCKED STORE: Vercel/server env OUTREACH_REDIRECTS = one JSON object
// `{ "<opaque-token>": "https://allowed-dest" }`. Not an array, not a file,
// not a mint API. The roster (name, institution) lives with Data, never here.
// Unknown / malformed / disallowed destinations all collapse to "not found"
// so the response never leaks whether other tokens exist.

/** Opaque token: UUID or similar. Rejects email (`@`) and display names (spaces). */
export const OUTREACH_TOKEN_RE = /^[A-Za-z0-9_-]{8,128}$/;

export const OUTREACH_COOKIE = "futuros_o";
export const OUTREACH_QUERY = "o";

export const ALLOWED_OUTREACH_HOSTS = new Set([
  "futuros.xyz",
  "docs.futuros.xyz",
  "v2.futuros.xyz",
]);

export function isOpaqueOutreachToken(token: string): boolean {
  return OUTREACH_TOKEN_RE.test(token);
}

/** Parse OUTREACH_REDIRECTS. Locked shape: JSON object `{ "<token>": "https://..." }`. */
export function parseOutreachRedirects(raw: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!raw || !raw.trim()) return out;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isOpaqueOutreachToken(key)) continue;
      if (typeof value !== "string") continue;
      out.set(key, value);
    }
  } catch {
    return out;
  }
  return out;
}

export function isAllowedDestination(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    return ALLOWED_OUTREACH_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Resolve token → destination. Returns null for unknown token, malformed token,
 * missing env, or a destination that fails the allowlist — callers must treat
 * every null the same (404).
 */
export function lookupOutreachDestination(
  token: string,
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (!isOpaqueOutreachToken(token)) return null;
  const dest = parseOutreachRedirects(env.OUTREACH_REDIRECTS).get(token);
  if (!dest || !isAllowedDestination(dest)) return null;
  return dest;
}

export function tokenFromRequestUrl(url: URL): string {
  const q = url.searchParams.get("token");
  if (q) return q.trim();
  const parts = url.pathname.split("/").filter(Boolean);
  const i = parts.lastIndexOf("o");
  if (i >= 0 && parts[i + 1]) return parts[i + 1]!;
  return "";
}

/**
 * 90 days. The cookie is a campaign correlator, not a login: it exists so a
 * return visit inside the same outreach cycle still belongs to the same
 * conversation. The previous year-long life was retention we never read, and
 * every extra month is another month in which a leaked or shared token keeps
 * naming a real person in analytics.
 */
export const OUTREACH_COOKIE_MAX_AGE_SECONDS = 7_776_000;

/**
 * First-party cookie the product SPA can read to re-identify later. Not httpOnly
 * (the SPA reads it) and deliberately HOST-ONLY.
 *
 * It previously carried `Domain=.futuros.xyz`, which handed every subdomain —
 * present and future, including any we do not control end to end — the ability
 * to read AND overwrite the identity token, so one weak subdomain could re-label
 * a named recipient's analytics profile. It also disagreed with the client
 * mirror in src/lib/outreach.ts, which has always written host-only: two
 * same-named cookies could coexist and the reader took whichever the browser
 * happened to return first. Cross-subdomain stitching does not depend on the
 * shared domain — the hop carries the token in `?o=` on the destination URL
 * (destinationWithOutreachQuery), which both the SPA and the docs snippet read.
 */
export function outreachSetCookie(token: string): string {
  return [
    // Escaped even though it should never need escaping: only a token matching
    // OUTREACH_TOKEN_RE reaches a response, because every caller resolves through
    // lookupOutreachDestination and 404s otherwise — so no CR, LF or ';' can be
    // smuggled out of the URL and into this header. The encode stays as the
    // second layer, so a future caller that skips that gate still cannot turn a
    // path segment into an injected response header.
    `${OUTREACH_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${OUTREACH_COOKIE_MAX_AGE_SECONDS}`,
    "SameSite=Lax",
    "Secure",
  ].join("; ");
}

/**
 * Append `?o=` so the landing page can identify. The product SPA strips it after
 * reading; docs.futuros.xyz does not, but it must still receive the token this
 * way. Docs hops used to be exempt and stitched off the shared-domain cookie
 * instead; now that the cookie is host-only, the query param is a docs
 * destination's ONLY channel — the hop is a 302, so no futuros.xyz script ever
 * runs to hand the token across.
 */
export function destinationWithOutreachQuery(dest: string, token: string): string {
  const u = new URL(dest);
  if (u.searchParams.get(OUTREACH_QUERY) === token) return dest;
  u.searchParams.set(OUTREACH_QUERY, token);
  return u.toString();
}

/**
 * The three static marketing shells (`/`, `/en`, `/pt`) are served straight from
 * the filesystem (postbuild swaps landing.html → index.html), so the SPA never
 * boots there: no client identify, no chat. A hop that lands on one strands the
 * visitor on a page that cannot start a session (GTM-E: hop_redirect + $identify
 * only, zero client sessions).
 */
const STATIC_LANDING_LANG = new Map<string, string | null>([
  ["/", null],
  ["/en", "en"],
  ["/pt", "pt"],
]);

/** The SPA route product hops land on: public (ungated), chat mounted at the app root. */
export const OUTREACH_PRODUCT_LANDING_PATH = "/atlas";

/**
 * Final hop landing URL. On product hosts, a destination that resolves to a
 * static marketing shell is re-pointed at the product SPA (preserving its query
 * and the shell's language); every landing then gets `?o=` appended so the
 * lander can identify.
 *
 * The re-point is deliberately scoped to product hosts. docs.futuros.xyz is a
 * separate VitePress deploy with no /atlas route and no static-shell problem —
 * sending a docs recipient there would 404 them — so docs destinations keep
 * their own path and take only the `?o=` from destinationWithOutreachQuery,
 * which since the cookie went host-only is their sole channel for the token.
 */
export function resolveHopLanding(dest: string, token: string): string {
  const u = new URL(dest);
  if (u.hostname !== "docs.futuros.xyz") {
    const path =
      u.pathname.length > 1 && u.pathname.endsWith("/") ? u.pathname.slice(0, -1) : u.pathname;
    const lang = STATIC_LANDING_LANG.get(path);
    if (lang !== undefined) {
      u.pathname = OUTREACH_PRODUCT_LANDING_PATH;
      if (lang && !u.searchParams.has("lang")) u.searchParams.set("lang", lang);
    }
  }
  return destinationWithOutreachQuery(u.toString(), token);
}
