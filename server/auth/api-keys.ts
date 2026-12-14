// Account-issued API keys, format ft_live_<48 hex>.
//
// Storage, hashing and expiry belong to the @better-auth/api-key plugin; this
// module adds what the plugin cannot know about our rules:
//   • the per-user cap and the owner-scoped list/revoke (own store, so the
//     scoping is testable without the plugin; the plugin's HTTP endpoints
//     /api-key/create|update|delete are disabled in auth-paths.ts so nothing
//     can bypass these rules);
//   • the verdict shape the chat/MCP functions and /api/machine-verify use;
//   • the deleted-account check (a key whose owner has deletedAt set is
//     refused even if the key row somehow survived D's disable step).
// Everything touching Postgres or the auth instance is injected.

import { extractApiKey } from "../access/auth.js";
import { json } from "../http/json.js";

export const API_KEY_MAX_ACTIVE_PER_USER = 20; // [ASSUMPTION] v1 ceiling
export const KEY_EXPIRY_CHOICES_DAYS = [30, 90, 365] as const;
const DAY_SECONDS = 86_400;

export interface ApiKeyRow {
  id: string;
  name: string | null;
  start: string | null;
  createdAt: Date;
  expiresAt: Date | null;
  lastRequest: Date | null;
  enabled: boolean;
}

export interface ApiKeyStore {
  /** Keys OWNED by userId (referenceId), enabled or not, newest first. */
  list(userId: string): Promise<ApiKeyRow[]>;
  /** Delete the key iff it belongs to userId. false = not found / not yours. */
  revoke(userId: string, keyId: string): Promise<boolean>;
  /** Stamp last use. Best effort. */
  touch(keyId: string, at: Date): Promise<void>;
  userDeleted(userId: string): Promise<boolean>;
}

export interface KeyMinter {
  mint(input: { userId: string; name: string; expiresInSeconds: number | null }): Promise<{ key: string; row: ApiKeyRow }>;
}

export interface VerifyApiKeyResult {
  valid: boolean;
  error: { code?: string; message?: string } | null;
  key: { id: string; referenceId: string; name: string | null } | null;
}

export interface ApiKeyVerifier {
  verify(key: string): Promise<VerifyApiKeyResult>;
}

export type KeyVerdict =
  | { ok: true; userId: string; keyId: string; name: string | null }
  | { ok: false; status: 401 | 503; code: "missing" | "invalid" | "unavailable" };

export async function verifyKeyString(
  key: string | null,
  deps: { verifier: ApiKeyVerifier; store?: Pick<ApiKeyStore, "userDeleted"> },
): Promise<KeyVerdict> {
  if (!key) return { ok: false, status: 401, code: "missing" };
  let res: VerifyApiKeyResult;
  try {
    res = await deps.verifier.verify(key);
  } catch (e) {
    console.error("[auth] api key verify unavailable", e instanceof Error ? e.message : String(e));
    return { ok: false, status: 503, code: "unavailable" };
  }
  if (!res.valid || !res.key) return { ok: false, status: 401, code: "invalid" };
  if (deps.store) {
    try {
      if (await deps.store.userDeleted(res.key.referenceId)) return { ok: false, status: 401, code: "invalid" };
    } catch (e) {
      console.error("[auth] api key owner lookup unavailable", e instanceof Error ? e.message : String(e));
      return { ok: false, status: 503, code: "unavailable" };
    }
  }
  return { ok: true, userId: res.key.referenceId, keyId: res.key.id, name: res.key.name ?? null };
}

/** Bearer / X-Api-Key from the request (shape-checked by extractApiKey, B's extractor). */
export function verifyPresentedKey(
  req: Request,
  deps: { verifier: ApiKeyVerifier; store?: Pick<ApiKeyStore, "userDeleted"> },
): Promise<KeyVerdict> {
  return verifyKeyString(extractApiKey(req), deps);
}

const FAILURE_BODY: Record<Extract<KeyVerdict, { ok: false }>["code"], string> = {
  missing: "api_key_required",
  invalid: "invalid_api_key",
  unavailable: "auth_unavailable",
};

export function keyFailureResponse(v: Extract<KeyVerdict, { ok: false }>, extraHeaders: Record<string, string> = {}): Response {
  const headers: Record<string, string> = { ...extraHeaders };
  if (v.status === 401) headers["WWW-Authenticate"] = "Bearer";
  if (v.status === 503) headers["Retry-After"] = "30";
  return json({ error: FAILURE_BODY[v.code] }, v.status, headers);
}

export function parseCreateKeyBody(raw: unknown): { name: string; expiresInSeconds: number | null } | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (name.length < 1 || name.length > 60) return null;
  if (b.expiresInDays === undefined || b.expiresInDays === null) return { name, expiresInSeconds: null };
  const days = Number(b.expiresInDays);
  if (!(KEY_EXPIRY_CHOICES_DAYS as readonly number[]).includes(days)) return null;
  return { name, expiresInSeconds: days * DAY_SECONDS };
}

export function publicKey(k: ApiKeyRow) {
  return {
    id: k.id,
    name: k.name,
    start: k.start,
    created_at: k.createdAt.toISOString(),
    expires_at: k.expiresAt ? k.expiresAt.toISOString() : null,
    last_request: k.lastRequest ? k.lastRequest.toISOString() : null,
    enabled: k.enabled,
  };
}
