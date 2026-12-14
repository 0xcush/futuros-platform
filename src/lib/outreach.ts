// Client half of the first-party outreach hop.
//
// The server 302 at /o/{token} already $identifies and sets `futuros_o`.
// This module re-identifies on the product SPA (cookie and/or `?o=` stripped
// after read) so a later futuros.xyz visit stitches the session to the same
// person. Distinct id is the opaque token — never a name, email, or institution.
// `identify_reason=client_session` marks a real browse (vs hop_mint).

export const OUTREACH_COOKIE = "futuros_o";
export const OUTREACH_QUERY = "o";
export const OUTREACH_TOKEN_RE = /^[A-Za-z0-9_-]{8,128}$/;

export function isOpaqueOutreachToken(token: string): boolean {
  return OUTREACH_TOKEN_RE.test(token);
}

export function readOutreachTokenFromCookie(cookie: string): string | null {
  const m = cookie.match(/(?:^|;\s*)futuros_o=([^;]+)/);
  if (!m?.[1]) return null;
  let token: string;
  try {
    token = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  return isOpaqueOutreachToken(token) ? token : null;
}

export function readOutreachTokenFromSearch(search: string): string | null {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const token = new URLSearchParams(raw).get(OUTREACH_QUERY);
  if (!token || !isOpaqueOutreachToken(token)) return null;
  return token;
}

/** Mirrors OUTREACH_COOKIE_MAX_AGE_SECONDS in server/outreach/redirects.ts. Kept
 *  duplicated rather than imported because this module ships in the browser
 *  bundle and must not pull the server hop in with it — but the two writers MUST
 *  agree: a client cookie that outlived the server's would keep re-identifying a
 *  campaign correlator long after the hop stopped honoring it. 90 days = one
 *  outreach cycle. */
export const OUTREACH_COOKIE_MAX_AGE_SECONDS = 7_776_000;

/** Host-only, like the server writer. Neither side sets Domain=.futuros.xyz: a
 *  domain-scoped identity token is readable and overwritable by every subdomain,
 *  and two same-named cookies at different scopes make the read order arbitrary. */
export function clientOutreachCookie(token: string): string {
  return `${OUTREACH_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${OUTREACH_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax; Secure`;
}

/** The posthog-js surface we actually call. Narrow so tests do not boot the SDK. */
export interface OutreachAnalytics {
  identify: (id: string) => void;
  register_once: (props: Record<string, string>) => void;
  setPersonProperties: (props: Record<string, string | boolean>) => void;
}

/**
 * Identify by opaque token only. Name / email / institution never travel as
 * the id. `identify_reason=client_session` distinguishes this from the hop
 * mint (`hop_mint`), which creates the person before any page is viewed.
 */
export function identifyOutreach(analytics: OutreachAnalytics, token: string): void {
  if (!isOpaqueOutreachToken(token)) return;
  analytics.identify(token);
  analytics.register_once({ outreach_token: token });
  analytics.setPersonProperties({
    outreach_token: token,
    identify_reason: "client_session",
    has_client_session: true,
  });
}

export function consumeOutreachIdentity(
  analytics: OutreachAnalytics,
  opts: {
    cookie: string;
    search: string;
    href?: string;
    persist: (token: string) => void;
    replaceUrl?: (pathSearchHash: string) => void;
  },
): string | null {
  const fromQuery = readOutreachTokenFromSearch(opts.search);
  const fromCookie = readOutreachTokenFromCookie(opts.cookie);
  const token = fromQuery ?? fromCookie;
  if (!token) return null;
  identifyOutreach(analytics, token);
  if (fromQuery) {
    opts.persist(token);
    if (opts.replaceUrl && opts.href) {
      const u = new URL(opts.href);
      u.searchParams.delete(OUTREACH_QUERY);
      opts.replaceUrl(`${u.pathname}${u.search}${u.hash}`);
    }
  }
  return token;
}

export function consumeOutreachFromWindow(analytics: OutreachAnalytics): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  consumeOutreachIdentity(analytics, {
    cookie: document.cookie,
    search: window.location.search,
    href: window.location.href,
    persist: (token) => {
      document.cookie = clientOutreachCookie(token);
    },
    replaceUrl: (pathSearchHash) => {
      window.history.replaceState(window.history.state, "", pathSearchHash);
    },
  });
}
