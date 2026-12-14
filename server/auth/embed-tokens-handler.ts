// /api/embed-tokens: list, create (token shown once), revoke.
// Tokens are personal in v1 (organization_id stays null). 503 + audit row when
// EMBED_TOKEN_PEPPER is unset: the flow is disabled, nothing is minted.

import { embedTokensEnabled } from "../http/env-levers.js";
import { json } from "../http/json.js";
import { auditCtx, authenticateRead, authenticateWrite, readBody, type AccountHttpDeps } from "./account-http.js";
import {
  EMBED_MAX_ACTIVE_PER_USER,
  hashEmbedToken,
  mintEmbedToken,
  parseCreateEmbedTokenBody,
  type EmbedTokenRow,
} from "./embed-tokens.js";

export const EMBED_WRITES_PER_HOUR = 30; // [ASSUMPTION] per user, create + revoke together

export interface EmbedTokenRepo {
  listForUser(userId: string): Promise<EmbedTokenRow[]>;
  insert(row: { ownerUserId: string; tokenHash: string; label: string; scope: string[]; expiresAt: Date }): Promise<EmbedTokenRow>;
  /** Revoke iff the token belongs to ownerUserId and is not revoked yet. */
  revoke(id: string, ownerUserId: string, now: Date): Promise<boolean>;
}

export interface EmbedTokensDeps extends AccountHttpDeps {
  repo: EmbedTokenRepo;
}

export function publicToken(t: EmbedTokenRow) {
  return {
    id: t.id,
    label: t.label,
    scope: t.scope,
    created_at: t.createdAt.toISOString(),
    expires_at: t.expiresAt.toISOString(),
    revoked_at: t.revokedAt ? t.revokedAt.toISOString() : null,
  };
}

async function notConfigured(req: Request, deps: EmbedTokensDeps, userId: string): Promise<Response> {
  await deps.audit({ action: "machine_access_unavailable", actorUserId: userId, target: "embed_token", ...auditCtx(req, deps) });
  return json({ error: "not_configured" }, 503, { "Retry-After": "300" });
}

// embed_token.id is a uuid column: anything else would be a Postgres error, not a 404.
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handleEmbedTokensGet(req: Request, deps: EmbedTokensDeps): Promise<Response> {
  const a = await authenticateRead(req, deps, "embed-read");
  if ("response" in a) return a.response;
  if (!embedTokensEnabled(deps.env)) return notConfigured(req, deps, a.user.id);
  return json({ ok: true, tokens: (await deps.repo.listForUser(a.user.id)).map(publicToken) });
}

export async function handleEmbedTokensPost(req: Request, deps: EmbedTokensDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "embed-write", EMBED_WRITES_PER_HOUR, 60 * 60_000);
  if ("response" in a) return a.response;
  if (!embedTokensEnabled(deps.env)) return notConfigured(req, deps, a.user.id);
  const b = await readBody(req, 2_048);
  if ("response" in b) return b.response;
  const now = deps.now();
  const parsed = parseCreateEmbedTokenBody(b.body, now.getTime());
  if (!parsed) return json({ error: "bad_request" }, 400);

  const active = (await deps.repo.listForUser(a.user.id)).filter((t) => !t.revokedAt && t.expiresAt.getTime() > now.getTime());
  if (active.length >= EMBED_MAX_ACTIVE_PER_USER) return json({ error: "too_many_tokens" }, 409);

  const token = mintEmbedToken();
  const row = await deps.repo.insert({
    ownerUserId: a.user.id,
    tokenHash: hashEmbedToken(token, deps.env),
    label: parsed.label,
    scope: parsed.scope,
    expiresAt: parsed.expiresAt,
  });
  await deps.audit({
    action: "embed_token_created",
    actorUserId: a.user.id,
    target: row.id,
    ...auditCtx(req, deps),
    meta: { scope: row.scope },
  });
  return json({ ok: true, token, ...publicToken(row) }, 201);
}

export async function handleEmbedTokensDelete(req: Request, deps: EmbedTokensDeps): Promise<Response> {
  const a = await authenticateWrite(req, deps, "embed-write", EMBED_WRITES_PER_HOUR, 60 * 60_000);
  if ("response" in a) return a.response;
  const b = await readBody(req, 1_024);
  if ("response" in b) return b.response;
  const id = b.body.id;
  if (typeof id !== "string" || !ID_RE.test(id)) return json({ error: "bad_request" }, 400);
  if (!(await deps.repo.revoke(id, a.user.id, deps.now()))) return json({ error: "not_found" }, 404);
  await deps.audit({ action: "embed_token_revoked", actorUserId: a.user.id, target: id, ...auditCtx(req, deps) });
  return json({ ok: true });
}
