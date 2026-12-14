// The in-function gate for account API keys on /api/mcp and /api/chat. The wall already verified the key and charged the per-key ceiling; the
// function verifies AGAIN, without charging, because it needs the key's OWNER
// (history attribution, daily cap) and must not trust a header the caller could
// forge. Pure over an injected KeyAuth so it tests without Postgres.

import { extractApiKey } from "../access/auth.js";
import { keyFailureResponse, verifyPresentedKey, type ApiKeyStore, type ApiKeyVerifier } from "./api-keys.js";

export interface KeyAuth {
  verifier: ApiKeyVerifier;
  store: Pick<ApiKeyStore, "userDeleted">;
}

export type KeyGate =
  | { kind: "none" }
  | { kind: "key"; userId: string; keyId: string }
  | { kind: "deny"; response: Response };

export async function gateAccountKey(
  req: Request,
  opts: { required: boolean; auth: () => Promise<KeyAuth>; headers?: Record<string, string> },
): Promise<KeyGate> {
  const presented = extractApiKey(req);
  if (!presented && !opts.required) return { kind: "none" };
  let verdict;
  try {
    verdict = await verifyPresentedKey(req, await opts.auth());
  } catch (e) {
    console.error("[auth] key gate unavailable", e instanceof Error ? e.message : String(e));
    verdict = { ok: false as const, status: 503 as const, code: "unavailable" as const };
  }
  if (!verdict.ok) return { kind: "deny", response: keyFailureResponse(verdict, opts.headers) };
  return { kind: "key", userId: verdict.userId, keyId: verdict.keyId };
}
