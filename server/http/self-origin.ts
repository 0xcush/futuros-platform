// Trusted deployment origin for server-side, same-deployment fetches (e.g. pulling
// the CDN-cached corpus from this deployment's own domain).
//
// The endpoints currently derive the origin from request-controlled headers
// (`x-forwarded-host` / `host`), which an attacker can spoof to point our own
// server-side fetch at a host they control. Prefer Vercel's PLATFORM-set deployment
// URLs; only fall back to the request Host header when neither is present (local
// dev / non-Vercel runtime).

function withHttps(host: string): string {
  const h = host.trim().replace(/\/+$/, "");
  return /^https?:\/\//.test(h) ? h : `https://${h}`;
}

/** Deployment origin (scheme + host), trusted for same-deployment fetches. */
export function selfOrigin(req?: unknown): string {
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (prod && prod.trim()) return withHttps(prod);

  const preview = process.env.VERCEL_URL;
  if (preview && preview.trim()) return withHttps(preview);

  // Last resort: the request's own Host header (not trusted, but all we have off
  // Vercel). Kept behind the platform vars above so production never relies on it.
  if (req) {
    const anyReq = req as { headers?: unknown } | null;
    const headers = anyReq?.headers as
      | { get?: (k: string) => string | null }
      | Record<string, string | string[] | undefined>
      | undefined;
    if (headers) {
      const read = (name: string): string | undefined => {
        if (typeof (headers as { get?: unknown }).get === "function") {
          const v = (headers as { get: (k: string) => string | null }).get(name);
          return v == null ? undefined : v;
        }
        const rec = headers as Record<string, string | string[] | undefined>;
        const raw = rec[name] ?? rec[name.toLowerCase()];
        if (raw == null) return undefined;
        return Array.isArray(raw) ? raw[0] : String(raw);
      };
      const proto = read("x-forwarded-proto") || "https";
      const host = read("x-forwarded-host") || read("host");
      if (host && host.trim()) return `${proto}://${host.trim()}`;
    }
  }

  return "http://localhost:3000";
}
