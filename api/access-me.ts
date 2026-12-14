// GET  /api/access-me — balance for the presented API key.
// POST /api/access-me — redeem a Checkout session id after redirect (returns
//                       plaintext ONLY when this browser's session just minted
//                       and the key was never emailed — best-effort UX aid).
//
// The webhook is the source of truth for minting. This endpoint lets the success
// page show remaining credits; it does NOT re-disclose plaintext keys (those
// travel by email). Optional admin mint via ACCESS_ADMIN_TOKEN is separate.

import { makeJson } from "../server/http/json.js";
import { extractApiKey, accessEnabled } from "../server/access/auth.js";
import { findAccessKey, accessStoreConfigured, creditOrMint } from "../server/access/keys.js";
import { CREDIT_COSTS, CREDIT_PACKS } from "../server/access/pricing.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { clientIp } from "../server/http/client-ip.js";
import { readJsonLimited, BodyTooLargeError } from "../server/http/body-limit.js";

export const config = { maxDuration: 20 };

const json = makeJson({
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Api-Key",
});

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Api-Key",
    },
  });
}

export async function GET(req: Request): Promise<Response> {
  const key = extractApiKey(req);
  if (!key) {
    return json({
      ok: true,
      service: "access-me",
      access_enabled: accessEnabled(),
      store: accessStoreConfigured(),
      costs: CREDIT_COSTS,
      packs: CREDIT_PACKS.map((p) => ({ id: p.id, credits: p.credits, amount_cents: p.amount_cents })),
      authenticated: false,
    });
  }
  if (!accessStoreConfigured()) return json({ ok: false, error: "store_not_configured" }, 503);
  const rec = await findAccessKey(key);
  if (!rec) return json({ ok: false, error: "invalid_key" }, 401);
  return json({
    ok: true,
    authenticated: true,
    key_id: rec.key_id,
    credits: rec.credits,
    created_at: rec.created_at,
    last_pack: rec.last_pack ?? null,
    costs: CREDIT_COSTS,
  });
}

/** Admin-only mint (operator tooling). Body: { email, pack, admin_token }. */
export async function POST(req: Request): Promise<Response> {
  const rl = await rateLimit(`access-me:${clientIp(req)}`, { max: 20, windowMs: 60_000 });
  if (rl.limited) return json({ ok: false, error: "rate_limited" }, 429);

  let body: unknown;
  try {
    body = await readJsonLimited(req, 8_000);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return json({ ok: false, error: "body_too_large" }, 413);
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  const o = (body || {}) as Record<string, unknown>;
  const admin = typeof o.admin_token === "string" ? o.admin_token : "";
  const expected = process.env.ACCESS_ADMIN_TOKEN?.trim();
  if (!expected || admin !== expected) return json({ ok: false, error: "forbidden" }, 403);
  if (!accessStoreConfigured()) return json({ ok: false, error: "store_not_configured" }, 503);

  const email = typeof o.email === "string" ? o.email.trim().toLowerCase() : "";
  const packId = typeof o.pack === "string" ? o.pack : "starter";
  const pack = CREDIT_PACKS.find((p) => p.id === packId);
  if (!email || !pack) return json({ ok: false, error: "invalid_request" }, 400);

  const sessionId = `admin_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const result = await creditOrMint({
    email,
    credits: pack.credits,
    pack: pack.id,
    sessionId,
  });
  return json({
    ok: true,
    key_id: result.key_id,
    credits: result.credits,
    minted: result.minted,
    // Admin mint returns plaintext once — operator responsibility.
    api_key: result.plaintext,
  });
}
