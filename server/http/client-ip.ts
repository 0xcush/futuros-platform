// Trustworthy client-IP derivation for rate-limiting / abuse controls.
//
// The endpoints in this repo run behind Vercel's edge, which sets a small set of
// PLATFORM-controlled headers we can trust and rewrites the client-controllable
// `x-forwarded-for` by APPENDING the real peer address on the RIGHT. So the only
// safe reads, in order, are:
//   1. `x-real-ip`             — Vercel sets this to the connecting client IP.
//   2. `x-vercel-forwarded-for`— Vercel's own client-IP header (leftmost = client).
//   3. RIGHTMOST of `x-forwarded-for` — the hop the trusted proxy appended; the
//      LEFTMOST is attacker-supplied and MUST NOT be used as an identity/limit key.
//
// That trust is CONDITIONAL on the platform actually fronting the request. The
// same code also runs in the Vite dev middleware and would run unchanged on a
// self-hosted sovereign deployment — there, nothing rewrites these headers, so
// honoring them lets one client mint a fresh limiter identity per request (and
// evict honest keys through the limiter's entry cap). Header trust is therefore
// gated: on when `VERCEL` is in the env (the platform always sets it), or when
// an operator who fronts the app with their own rewriting proxy opts in via
// `TRUST_PROXY_HEADERS=1`. Ungated, the only address a client cannot forge is
// the transport peer (`req.socket.remoteAddress`).
//
// Header-derived values must additionally parse as IP literals — a limiter key
// should never be an attacker-chosen arbitrary string.
//
// Works on BOTH request shapes the endpoints use: a Web `Request` (headers.get)
// and a Node `IncomingMessage`-style `{ headers: {...} }`. Returns a stable string
// (never throws); falls back to 'unknown' so a missing IP still yields one bucket.

/** Read a header from either a Web `Request` or a Node req, case-insensitively. */
export function readHeader(req: unknown, name: string): string | undefined {
  const anyReq = req as { headers?: unknown } | null | undefined;
  const headers = anyReq?.headers as
    | { get?: (k: string) => string | null }
    | Record<string, string | string[] | undefined>
    | undefined;
  if (!headers) return undefined;

  // Web Request / Headers: has a .get() method.
  if (typeof (headers as { get?: unknown }).get === "function") {
    const v = (headers as { get: (k: string) => string | null }).get(name);
    return v == null ? undefined : v;
  }

  // Node req: plain object with lowercased keys (may be string or string[]).
  const rec = headers as Record<string, string | string[] | undefined>;
  const raw = rec[name] ?? rec[name.toLowerCase()];
  if (raw == null) return undefined;
  return Array.isArray(raw) ? raw[0] : String(raw);
}

/** Loose IPv4/IPv6 literal check — strict enough to reject arbitrary strings as
 *  limiter keys, loose enough to accept real addresses (zone ids, mapped v4).
 *  Precision beyond that is not needed: the value is only ever a bucket key. */
export function isIpLiteral(s: string): boolean {
  const v4 = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) return v4.slice(1).every((o) => Number(o) <= 255);
  if (/^::ffff:(\d{1,3}\.){3}\d{1,3}$/i.test(s)) return true; // IPv4-mapped v6
  return /^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){1,7}(%[0-9a-z]+)?$/i.test(s);
}

/** Best trustworthy client IP for use as a rate-limit / abuse key. `env` is
 *  injectable for tests; callers pass just the request. */
export function clientIp(
  req: unknown,
  env: Record<string, string | undefined> = process.env,
): string {
  const trustHeaders = !!env.VERCEL || env.TRUST_PROXY_HEADERS === "1";
  if (trustHeaders) {
    const realIp = readHeader(req, "x-real-ip")?.trim();
    if (realIp && isIpLiteral(realIp)) return realIp;

    // Vercel's own client-IP header — platform-set, leftmost is the real client.
    const vercelFwd = readHeader(req, "x-vercel-forwarded-for");
    if (vercelFwd) {
      const first = vercelFwd.split(",")[0]?.trim();
      if (first && isIpLiteral(first)) return first;
    }

    // Fall back to the RIGHTMOST x-forwarded-for hop (proxy-appended, not client
    // controllable). Never the leftmost — a client can forge that.
    const xff = readHeader(req, "x-forwarded-for");
    if (xff) {
      const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
      const last = parts[parts.length - 1];
      if (last && isIpLiteral(last)) return last;
    }
  }

  // Off-platform, or no usable header: the socket peer is the one address the
  // client cannot forge. Web Requests carry no socket — that path collapses to
  // a single shared bucket, which fails SAFE (over-limits, never under-limits).
  const sock = (req as { socket?: { remoteAddress?: string } } | null)?.socket?.remoteAddress;
  if (sock && sock.trim()) return sock.trim();
  return "unknown";
}
