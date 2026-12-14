// POST /api/machine-verify — the verifier behind the middleware's machine-
// credential check (machine-credentials.ts). Not a public endpoint: the wall
// allowlists the path (the middleware cannot call it through itself) and THIS
// function refuses everything that does not carry AUTH_INTERNAL_SECRET
// (constant-time compare). It deliberately does not use isInternalFetch: that
// header is the scrape observer's exemption and is a publicly derivable
// constant when SCRAPE_INTERNAL_TOKEN is unset.
//
// Answers: 401 without the secret; 503 when machine access is not configured;
// otherwise 200 with { ok:true, user_id, key_id? } or { ok:false, reason } where
// reason is one of "invalid" | "out_of_scope" | "unavailable". A store error is
// "unavailable" (the middleware turns it into a 503), never "ok".

import { embedTokensEnabled, machineAccessEnabled } from "../http/env-levers.js";
import { json } from "../http/json.js";
import { readBody } from "./account-http.js";
import { verifyKeyString, type ApiKeyStore, type ApiKeyVerifier } from "./api-keys.js";
import { EmbedTokenConfigError, verifyEmbedToken, type EmbedTokenStore } from "./embed-tokens.js";
import { isAuthInternalRequest } from "./internal-secret.js";

export interface MachineVerifyDeps {
  env: Record<string, string | undefined>;
  verifier: ApiKeyVerifier;
  keys: Pick<ApiKeyStore, "userDeleted" | "touch">;
  embeds: EmbedTokenStore;
  now: () => Date;
}

export interface VerifyBody {
  kind: "api_key" | "embed_token";
  value: string;
  path: string;
}

export function parseVerifyBody(raw: unknown): VerifyBody | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  if (b.kind !== "api_key" && b.kind !== "embed_token") return null;
  if (typeof b.value !== "string" || b.value.length < 16 || b.value.length > 128) return null;
  if (typeof b.path !== "string" || !b.path.startsWith("/") || b.path.length > 512) return null;
  return { kind: b.kind, value: b.value, path: b.path };
}

const unavailable = () => json({ ok: false, reason: "unavailable" });

export async function handleMachineVerify(req: Request, deps: MachineVerifyDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!isAuthInternalRequest(req.headers, deps.env)) return json({ error: "auth_required" }, 401);
  if (!machineAccessEnabled(deps.env)) return json({ error: "not_configured" }, 503);

  const b = await readBody(req, 2_048);
  if ("response" in b) return json({ ok: false, reason: "invalid" });
  const body = parseVerifyBody(b.body);
  if (!body) return json({ ok: false, reason: "invalid" });

  try {
    if (body.kind === "api_key") {
      const v = await verifyKeyString(body.value, { verifier: deps.verifier, store: deps.keys });
      if (v.ok) {
        // Last-use stamp for /cuenta/claves. Runs on cache misses only (once a
        // minute per key per instance), awaited, failures logged not fatal.
        try {
          await deps.keys.touch(v.keyId, deps.now());
        } catch (e) {
          console.error("[auth] api key touch failed", e instanceof Error ? e.message : String(e));
        }
        return json({ ok: true, user_id: v.userId, key_id: v.keyId });
      }
      return v.status === 503 ? unavailable() : json({ ok: false, reason: "invalid" });
    }

    if (!embedTokensEnabled(deps.env)) return unavailable();
    const v = await verifyEmbedToken(body.value, body.path, deps.embeds, deps.env, deps.now().getTime());
    if (v.ok) return json({ ok: true, user_id: v.ownerUserId });
    return json({ ok: false, reason: v.reason === "out_of_scope" ? "out_of_scope" : "invalid" });
  } catch (e) {
    if (e instanceof EmbedTokenConfigError) return unavailable();
    console.error("[auth] machine verify failed", e instanceof Error ? e.message : String(e));
    return unavailable();
  }
}
