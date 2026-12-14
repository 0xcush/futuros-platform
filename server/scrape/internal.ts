// Own-traffic exemption. The chat and MCP functions ground every answer by
// fetching corpus JSON from the deployment's own origin (FetchDataSource in
// server/chat/data.ts) — from a datacenter egress IP with a non-browser UA,
// i.e. exactly the shape the detector hunts. Those fetches carry this header
// so the middleware skips counting them instead of flagging ourselves.
//
// Threat honesty: this is an OBSERVATION exemption in a system that only ever
// observes. A scraper that discovers the header and its token can suppress its
// own counting — the cost of that failure is a missed flag, never an access
// grant. Set SCRAPE_INTERNAL_TOKEN in production so the header must carry a
// matching secret; without the env var any value is accepted (degraded mode,
// still fail-safe in the above sense, warned about in the README).

export const INTERNAL_HEADER = "x-futuros-internal";

/** Headers our own server-side corpus fetches attach. */
export function internalFetchHeaders(
  env: Record<string, string | undefined> = process.env,
): Record<string, string> {
  return { [INTERNAL_HEADER]: env.SCRAPE_INTERNAL_TOKEN || "1" };
}

/** Is this request one of our own server-side fetches?
 *
 *  Fails CLOSED in production: the exemption is honored only when a real secret is
 *  configured and the header carries it. Without a configured secret the header value
 *  is a publicly-known constant (the "1" default of internalFetchHeaders), so honoring
 *  it on a deployment would let ANY client suppress its own counting with one static
 *  header — a total detection bypass. In that misconfigured state we instead count our
 *  own low-volume corpus fetches (they merely self-flag, which is filterable in PostHog
 *  and far safer than a universal opt-out). Dev/preview keep the permissive behavior so
 *  local corpus grounding isn't counted before the token is set. */
export function isInternalFetch(
  headers: { get(name: string): string | null },
  env: Record<string, string | undefined> = process.env,
): boolean {
  const value = headers.get(INTERNAL_HEADER);
  if (!value) return false;
  const token = env.SCRAPE_INTERNAL_TOKEN?.trim();
  // No usable secret (unset, empty, or the built-in public default): honor the
  // exemption only OUTSIDE production; in production fail closed and count.
  if (!token || token === "1") {
    return (env.VERCEL_ENV || "") !== "production";
  }
  return value === token;
}
