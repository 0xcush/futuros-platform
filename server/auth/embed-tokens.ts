// Embed tokens: a third-party iframe cannot carry the login cookie,
// so /embed/* authenticates with a token the account holder minted. Only the
// peppered SHA-256 is stored (mirrors server/access/keys.ts hashKey). Scope is
// a list of /embed/<kind> routes plus the few corpus files those views fetch
// (embed-scope.ts), never the whole /data tree.
//
// The token SHAPE is the one the credential extractor accepts (EMBED_TOKEN_RE:
// URL-safe, 16-128 chars): "ft_embed_" + 32 random bytes as base64url.

import { createHash, randomBytes } from "node:crypto";
import { normalizeScope, scopeAllows } from "./embed-scope.js";

export { normalizeScope, scopeAllows };
export const EMBED_TOKEN_PREFIX = "ft_embed_";
export const EMBED_DEFAULT_TTL_DAYS = 365;
export const EMBED_MAX_TTL_DAYS = 730; // [ASSUMPTION] hard ceiling for v1
export const EMBED_MAX_ACTIVE_PER_USER = 25; // [ASSUMPTION] v1 ceiling
const DAY_MS = 86_400_000;

export class EmbedTokenConfigError extends Error {
  constructor() {
    super("EMBED_TOKEN_PEPPER is not configured");
  }
}

type Env = Record<string, string | undefined>;

export function embedTokenPepper(env: Env): string {
  const p = env.EMBED_TOKEN_PEPPER?.trim();
  if (!p) throw new EmbedTokenConfigError();
  return p;
}

export function mintEmbedToken(): string {
  return `${EMBED_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export function isEmbedTokenShape(v: string): boolean {
  return /^ft_embed_[A-Za-z0-9_-]{43}$/.test(v);
}

export function hashEmbedToken(plaintext: string, env: Env): string {
  return createHash("sha256").update(`${embedTokenPepper(env)}:${plaintext}`).digest("hex");
}

export interface EmbedTokenRow {
  id: string;
  ownerUserId: string;
  organizationId: string | null;
  tokenHash: string;
  label: string;
  scope: string[];
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface EmbedTokenStore {
  findByHash(hash: string): Promise<EmbedTokenRow | null>;
  userDeleted(userId: string): Promise<boolean>;
}

export type EmbedVerdict =
  | { ok: true; tokenId: string; ownerUserId: string }
  | { ok: false; reason: "shape" | "unknown" | "revoked" | "expired" | "out_of_scope" | "deleted_user" };

export async function verifyEmbedToken(
  plaintext: string,
  pathname: string,
  store: EmbedTokenStore,
  env: Env,
  now: number = Date.now(),
): Promise<EmbedVerdict> {
  if (!isEmbedTokenShape(plaintext)) return { ok: false, reason: "shape" };
  const row = await store.findByHash(hashEmbedToken(plaintext, env));
  if (!row) return { ok: false, reason: "unknown" };
  if (row.revokedAt) return { ok: false, reason: "revoked" };
  if (row.expiresAt.getTime() <= now) return { ok: false, reason: "expired" };
  if (!scopeAllows(row.scope, pathname)) return { ok: false, reason: "out_of_scope" };
  if (await store.userDeleted(row.ownerUserId)) return { ok: false, reason: "deleted_user" };
  return { ok: true, tokenId: row.id, ownerUserId: row.ownerUserId };
}

export function parseCreateEmbedTokenBody(raw: unknown, now: number): { label: string; scope: string[]; expiresAt: Date } | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const label = typeof b.label === "string" ? b.label.trim() : "";
  if (label.length < 1 || label.length > 60) return null;
  const scope = normalizeScope(b.scope);
  if (!scope) return null;
  let days = EMBED_DEFAULT_TTL_DAYS;
  if (b.expiresInDays !== undefined && b.expiresInDays !== null) {
    const n = Number(b.expiresInDays);
    if (!Number.isInteger(n) || n < 1 || n > EMBED_MAX_TTL_DAYS) return null;
    days = n;
  }
  return { label, scope, expiresAt: new Date(now + days * DAY_MS) };
}
