/**
 * Shared Redis REST env resolver.
 *
 * One precedence for every Upstash/Vercel-KV consumer (rate limiter, Data Trust
 * ledger, consensus store): `KV_REST_API_*` first, then `UPSTASH_REDIS_REST_*`.
 * Each field falls back independently (a KV URL may pair with an UPSTASH token).
 * Trailing slashes are stripped from the URL. Returns null unless both are set.
 */

export interface RedisRestEnv {
  url: string;
  token: string;
}

/** Resolve Redis REST credentials from env. Null when either half is missing. */
export function readRedisRestEnv(
  env: Record<string, string | undefined> = process.env,
): RedisRestEnv | null {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || "";
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || "";
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ""), token };
}
