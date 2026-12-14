// Parameterized HMAC session token: `v1.<exp>.<sig>`.
//
//   sig = base64url(HMAC-SHA256(secret, `${scope}|v1.${exp}`))
//
// The token carries only an expiry; `scope` binds it to a purpose (and, for
// the /investigacion gate, to a fingerprint of the current password so that a
// rotation invalidates every cookie already issued). Verification is
// constant-time. server/deck keeps its own older copy on purpose.

import { createHmac, timingSafeEqual } from "node:crypto";

export interface SignTokenInput {
  secret: string;
  scope: string;
  ttlSec: number;
  /** Clock in ms (default Date.now()). */
  now?: number;
}

export interface VerifyTokenInput {
  token: string | null | undefined;
  secret: string;
  scope: string;
  now?: number;
}

function mac(secret: string, scope: string, exp: number): string {
  return createHmac("sha256", secret).update(`${scope}|v1.${exp}`).digest("base64url");
}

export function signToken(input: SignTokenInput): { token: string; exp: number } {
  const nowSec = Math.floor((input.now ?? Date.now()) / 1000);
  const exp = nowSec + Math.max(1, Math.floor(input.ttlSec));
  return { token: `v1.${exp}.${mac(input.secret, input.scope, exp)}`, exp };
}

/** The expiry (unix seconds) of a valid token, or null. Never throws. */
export function verifyToken(input: VerifyTokenInput): number | null {
  const { token, secret, scope } = input;
  if (!token || typeof token !== "string" || token.length > 256) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [ver, expStr, sig] = parts;
  if (ver !== "v1" || !expStr || !sig || !/^\d{1,12}$/.test(expStr)) return null;
  const exp = Number(expStr);
  const nowSec = Math.floor((input.now ?? Date.now()) / 1000);
  if (!Number.isSafeInteger(exp) || exp <= nowSec) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(mac(secret, scope, exp));
  if (a.length !== b.length) return null;
  return timingSafeEqual(a, b) ? exp : null;
}

export interface CookieOptions {
  path: string;
  maxAgeSec: number;
  secure: boolean;
  sameSite?: "Strict" | "Lax";
}

/** `name=value; HttpOnly; [Secure; ]SameSite=…; Path=…; Max-Age=…` */
export function cookieHeader(name: string, value: string, opts: CookieOptions): string {
  const parts = [`${name}=${value}`, "HttpOnly"];
  if (opts.secure) parts.push("Secure");
  parts.push(`SameSite=${opts.sameSite ?? "Strict"}`, `Path=${opts.path}`, `Max-Age=${Math.max(0, Math.floor(opts.maxAgeSec))}`);
  return parts.join("; ");
}

/** First cookie named `name` in a Cookie header, or null. */
export function readCookie(header: string | null | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      const v = part.slice(eq + 1).trim();
      return v || null;
    }
  }
  return null;
}
