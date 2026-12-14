// The shared secret between the middleware and /api/machine-verify. Separate
// from SCRAPE_INTERNAL_TOKEN / isInternalFetch on purpose: that header is an
// OBSERVATION exemption that is publicly derivable when the token is unset;
// this one is an ACCESS decision, so it fails closed (unset or short secret →
// nothing is ever accepted) and is compared in constant time.

import { createHash, timingSafeEqual } from "node:crypto";

export const AUTH_INTERNAL_HEADER = "x-futuros-auth-internal";
export const MIN_INTERNAL_SECRET_LENGTH = 16;

type Env = Record<string, string | undefined>;

export function authInternalSecret(env: Env = process.env): string | null {
  const s = env.AUTH_INTERNAL_SECRET?.trim();
  return s && s.length >= MIN_INTERNAL_SECRET_LENGTH ? s : null;
}

export function authInternalHeaders(env: Env = process.env): Record<string, string> {
  const s = authInternalSecret(env);
  return s ? { [AUTH_INTERNAL_HEADER]: s } : {};
}

const digest = (v: string): Buffer => createHash("sha256").update(v).digest();

/** Constant-time (equal-length digests) check of the presented header. */
export function isAuthInternalRequest(headers: { get(name: string): string | null }, env: Env = process.env): boolean {
  const secret = authInternalSecret(env);
  if (!secret) return false;
  const presented = headers.get(AUTH_INTERNAL_HEADER);
  if (!presented) return false;
  return timingSafeEqual(digest(presented), digest(secret));
}
