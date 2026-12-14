// Investor-deck gate: email check, signed unlock cookie, lead shape.
//
// The cookie is an HMAC over an expiry, not a copy of the email. The address
// lives in the Upstash list (and, when Mailgun is configured, in the notify
// mail). Analytics uses the same sha-256 prefix as src/lib/analytics.ts
// (`c_` + first 24 hex chars) so a client identify and a server capture
// land on one PostHog person.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const DECK_COOKIE = "futuros_deck";
export const DECK_SLIDE_COUNT = 11;
export const SESSION_SECONDS = 14 * 24 * 60 * 60;
export const VIEWERS_KEY = "deck:viewers:v1";
export const VIEWERS_CAP = 5_000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]+/g;
/** Local `vite dev` / `bun test` only. A hosted deploy must not sign with this. */
const DEV_SECRET = "futuros-deck-dev-only-not-for-production";

export interface DeckLead {
  email: string;
  name?: string;
  company?: string;
  at: string;
  user_agent?: string;
  referrer?: string;
  /** Deck language the visitor had selected. "en" or "es". */
  lang?: "en" | "es";
}

export interface DeckIdentity {
  email: string;
  name?: string;
  company?: string;
}

export function emailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  return at >= 0 ? email.slice(at + 1) : "";
}

/** Same distinct_id shape as `hashedAnalyticsId` in src/lib/analytics.ts. */
export function hashedAnalyticsId(email: string): string {
  const hex = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  return `c_${hex.slice(0, 24)}`;
}

function clean(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(CONTROL_RE, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function parseDeckIdentity(body: unknown): { ok: true; identity: DeckIdentity } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "invalid body" };
  const raw = body as Record<string, unknown>;
  const email = clean(raw.email, 200).toLowerCase();
  if (!EMAIL_RE.test(email) || email.length < 5) return { ok: false, error: "invalid email" };
  const name = clean(raw.name, 80);
  const company = clean(raw.company, 120);
  return {
    ok: true,
    identity: {
      email,
      ...(name ? { name } : {}),
      ...(company ? { company } : {}),
    },
  };
}

/**
 * HMAC key for the unlock cookie.
 * `DECK_GATE_SECRET` wins. Otherwise the Upstash token (already a secret on
 * production) so the gate works before a dedicated secret is set. Off Vercel,
 * a fixed dev secret keeps `bun run dev` usable with no env.
 */
export function signingSecret(env: Record<string, string | undefined>): string | null {
  const explicit = env.DECK_GATE_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  const redis = env.UPSTASH_REDIS_REST_TOKEN?.trim() || env.KV_REST_API_TOKEN?.trim();
  if (redis && redis.length >= 16) return redis;
  if (env.VERCEL && env.VERCEL_ENV !== "development") return null;
  return DEV_SECRET;
}

/** Bearer that may list captured leads. Dedicated secret only, never the dev fallback. */
export function adminSecret(env: Record<string, string | undefined>): string | null {
  const explicit = env.DECK_GATE_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  return null;
}

export function signSession(secret: string, nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + SESSION_SECONDS;
  const body = `v1.${exp}`;
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySession(token: string | null | undefined, secret: string, nowMs = Date.now()): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [ver, expStr, sig] = parts;
  if (ver !== "v1" || !expStr || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isInteger(exp) || exp < Math.floor(nowMs / 1000)) return false;
  const expected = createHmac("sha256", secret).update(`${ver}.${expStr}`).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function sessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${DECK_COOKIE}=${token}`,
    "HttpOnly",
    "Path=/",
    `Max-Age=${SESSION_SECONDS}`,
    "SameSite=Lax",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export function bearerMatches(authorization: string | null, secret: string | null): boolean {
  if (!authorization || !secret) return false;
  const m = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  if (!m) return false;
  const got = Buffer.from(m[1]);
  const exp = Buffer.from(secret);
  if (got.length !== exp.length) return false;
  return timingSafeEqual(got, exp);
}

export function clipMeta(value: string | null | undefined, max = 300): string | undefined {
  const t = clean(value ?? "", max);
  return t || undefined;
}
