// /api/keys: list, create (plaintext shown once), revoke. All
// logic here, wiring in api/keys.ts. Session + same-origin + rate limited;
// every mutation is audited AFTER it succeeded and the audit write is awaited.
//
// Scoping: list() and revoke() take the SESSION user id only; a foreign key id
// answers 404 (never 403), the same as a missing one.

import { json } from "../http/json.js";
import { machineAccessEnabled } from "../http/env-levers.js";
import { auditCtx, authenticateRead, authenticateWrite, readBody, type AccountHttpDeps } from "./account-http.js";
import {
  API_KEY_MAX_ACTIVE_PER_USER,
  parseCreateKeyBody,
  publicKey,
  type ApiKeyStore,
  type KeyMinter,
} from "./api-keys.js";

export const KEY_WRITES_PER_HOUR = 30; // [ASSUMPTION] per user, create + revoke together
export interface KeysDeps extends AccountHttpDeps {
  store: ApiKeyStore;
  minter: KeyMinter;
}

const notConfigured = (): Response => json({ error: "not_configured" }, 503, { "Retry-After": "300" });
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export async function handleKeysGet(req: Request, deps: KeysDeps): Promise<Response> {
  const a = await authenticateRead(req, deps, "keys-read");
  if ("response" in a) return a.response;
  if (!machineAccessEnabled(deps.env)) return notConfigured();
  const keys = (await deps.store.list(a.user.id)).filter((k) => k.enabled);
  return json({ ok: true, keys: keys.map(publicKey) });
}

export async function handleKeysPost(req: Request, deps: KeysDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "keys-write", KEY_WRITES_PER_HOUR, 60 * 60_000);
  if ("response" in a) return a.response;
  if (!machineAccessEnabled(deps.env)) return notConfigured();
  const b = await readBody(req, 2_048);
  if ("response" in b) return b.response;
  const parsed = parseCreateKeyBody(b.body);
  if (!parsed) return json({ error: "bad_request" }, 400);

  const active = (await deps.store.list(a.user.id)).filter((k) => k.enabled);
  if (active.length >= API_KEY_MAX_ACTIVE_PER_USER) return json({ error: "too_many_keys" }, 409);

  const { key, row } = await deps.minter.mint({ userId: a.user.id, name: parsed.name, expiresInSeconds: parsed.expiresInSeconds });
  await deps.audit({
    action: "api_key_created",
    actorUserId: a.user.id,
    target: row.id,
    ...auditCtx(req, deps),
    meta: { expires: parsed.expiresInSeconds !== null },
  });
  return json({ ok: true, key, ...publicKey(row) }, 201);
}

export async function handleKeysDelete(req: Request, deps: KeysDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "keys-write", KEY_WRITES_PER_HOUR, 60 * 60_000);
  if ("response" in a) return a.response;
  const b = await readBody(req, 1_024);
  if ("response" in b) return b.response;
  const keyId = b.body.keyId;
  if (typeof keyId !== "string" || !ID_RE.test(keyId)) return json({ error: "bad_request" }, 400);
  // Scoped to the session user inside the store (WHERE reference_id = userId).
  if (!(await deps.store.revoke(a.user.id, keyId))) return json({ error: "not_found" }, 404);
  await deps.audit({ action: "api_key_revoked", actorUserId: a.user.id, target: keyId, ...auditCtx(req, deps) });
  return json({ ok: true });
}
