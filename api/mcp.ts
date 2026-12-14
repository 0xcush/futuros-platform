// Vercel function: the Futuros MCP server (Streamable HTTP transport).
//   POST    /api/mcp → JSON-RPC 2.0 (single message or batch) over the corpus
//   OPTIONS /api/mcp → CORS preflight (external agents call cross-origin)
//   GET     /api/mcp → 405 (stateless server, no server-initiated SSE stream)
//
// Mirrors api/chat.ts runtime constraints: Node.js runtime (the corpus tools pull
// in node builtins transitively), Web fetch-style NAMED exports that return a
// Response, and `.js` ESM import extensions ("type":"module" → native ESM).

import { makeJson } from "../server/http/json.js";
import { FetchDataSource } from "../server/chat/data.js";
import { handleMcpBatch, MAX_BATCH } from "../server/mcp/handler.js";
import { clientIp } from "../server/http/client-ip.js";
import { rateLimit } from "../server/http/rate-limit.js";
import { selfOrigin } from "../server/http/self-origin.js";
import { readJsonLimited, BodyTooLargeError } from "../server/http/body-limit.js";
import { mcpEnabled } from "../server/http/env-levers.js";
import { accessEnabled, extractApiKey } from "../server/access/auth.js";
import { accessStoreConfigured, debitCredits } from "../server/access/keys.js";
import { CREDIT_COSTS } from "../server/access/pricing.js";
import { authConfigured, authWallDisabled } from "../server/auth/env.js";
import { gateAccountKey, type KeyAuth } from "../server/auth/key-gate.js";

export const config = { maxDuration: 30 };

/** Must this POST carry a valid account key? Only when the accounts stack exists,
 *  the wall is on, AND the request came through Vercel's edge (`x-vercel-id` is
 *  set on every production/preview request and cannot be removed by a client; a
 *  client adding it only makes the gate stricter). A direct invocation with no
 *  edge in front (unit tests, local dev, self-hosting) is not the public surface
 *  the wall protects, so it stays anonymous and test results do not depend on
 *  whatever DATABASE_URL / BETTER_AUTH_SECRET the build environment carries. */
function keyRequired(req: Request): boolean {
  return authConfigured() && !authWallDisabled() && req.headers.has("x-vercel-id");
}

/** Account-key verification backend. Lazy (no auth stack at import time) and a
 *  mutable seam so api/mcp.test.ts can inject a fake. */
export const mcpDeps: { keyAuth: () => Promise<KeyAuth> } = {
  keyAuth: async () => (await import("../server/auth/real-machine-deps.js")).realKeyAuth(),
};

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Api-Key, Mcp-Session-Id, Mcp-Protocol-Version",
};

const json = makeJson({ "Content-Type": "application/json", ...CORS });
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

// Shared, bounded rate limit (`rateLimit`: cross-instance via Upstash when
// configured, else a self-sweeping in-memory limiter). Keyed on the TRUSTWORTHY
// client IP (`clientIp` — x-real-ip / rightmost XFF, never the forgeable leftmost).
// A tool call reads only static/CDN-cached corpus JSON, so this caps invocation
// abuse; the limiter is charged ONCE PER MESSAGE (see POST) so a giant batch can't
// buy unlimited tool executions on a single request. Charged FAIL-CLOSED: on a
// managed deployment an unreachable store must not fall back to the limiter's
// default per-isolate cap, which on serverless multiplies it by the live instance
// count (local dev / self-hosters with no Redis are unaffected).
//
// It falls back to a much tighter per-isolate ceiling instead of a flat refusal,
// because the flat refusal took this endpoint down with /api/chat on 2026-09-08
// when the store stopped answering. An agent on a retry loop is exactly the
// caller that should be squeezed rather than cut off; RATE_LIMIT_REQUIRE_STORE=1
// restores the hard 503 for an operator who prefers it.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;
const DEGRADED_MAX_PER_WINDOW = 10;
// Cap the request body BEFORE parsing (mirrors /api/chat's readJsonLimited guard).
// A JSON-RPC batch of up to MAX_BATCH small tool-call messages is a few KB; 256 KB
// is a hard ceiling well above any legitimate batch yet far below a body that could
// exhaust memory. Enforced before the rate limiter is charged.
const MAX_BODY_BYTES = 256_000;

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(req: Request): Promise<Response> {
  // Health probe — GET /api/mcp?health=1 → 200 JSON, no LLM/tool call, no tokens.
  // Lets external monitors cheaply verify the MCP endpoint is live and configured.
  // Gated behind ?health=1 so a bare protocol GET keeps its MCP-conformant 405
  // (Streamable HTTP clients probe GET expecting an SSE stream or 405, not JSON).
  if (new URL(req.url).searchParams.has("health")) {
    const enabled = mcpEnabled();
    return json({
      ok: enabled,
      service: "mcp",
      enabled,
      transport: "streamable-http",
      max_batch: MAX_BATCH,
      // Paid gate posture (never leaks key material).
      access: {
        required: accessEnabled(),
        store: accessStoreConfigured(),
        buy: "/acceso",
        // Account API keys are the credential when the prepaid gate is off.
        account_keys: !accessEnabled(),
        manage: "/cuenta/claves",
      },
    });
  }
  // Stateless server: no server→client SSE stream. (Streamable HTTP permits 405.)
  return json(rpcError(null, -32601, "GET not supported; POST JSON-RPC 2.0 to this endpoint"), 405);
}

export async function POST(req: Request): Promise<Response> {
  // Fail-closed: unset MCP_ENABLED → 403.
  if (!mcpEnabled()) {
    return json({ error: "mcp_disabled", message: "MCP_ENABLED is not true on this deployment" }, 403);
  }

  // Paid gate: MCP is a machine-to-machine surface. When ACCESS_ENABLED, every
  // POST needs a Futuros API key with prepaid credits (buy at /acceso). Protocol
  // methods (initialize / ping / tools/list) cost 0; each tools/call costs 1.
  const presentedKey = extractApiKey(req);
  if (accessEnabled()) {
    if (!accessStoreConfigured()) {
      return json(
        { error: "access_store_unavailable", message: "paid access store is not configured; retry later or visit /acceso" },
        503,
      );
    }
    if (!presentedKey) {
      return json(
        {
          error: "api_key_required",
          message: "MCP requires a Futuros API key. Buy credits at https://futuros.xyz/acceso — send Authorization: Bearer ft_live_… or X-Api-Key.",
        },
        401,
      );
    }
  }

  // Account-issued API keys when the prepaid gate is off. The wall
  // verified the key and charged its 600/min ceiling; this verifies again, for
  // the key id (per-key bucket below), without charging. AUTH_WALL_DISABLED=1
  // restores the pre-accounts behaviour (anonymous MCP), and so does a deployment
  // with no accounts stack at all (no DATABASE_URL / BETTER_AUTH_SECRET: local dev,
  // self-hosting; production's wall refuses everything there anyway). A key that
  // IS presented must still be valid in every mode.
  let accountKeyId: string | null = null;
  if (!accessEnabled()) {
    const gate = await gateAccountKey(req, { required: keyRequired(req), auth: () => mcpDeps.keyAuth(), headers: CORS });
    if (gate.kind === "deny") return gate.response;
    if (gate.kind === "key") accountKeyId = gate.keyId;
  }

  const ip = clientIp(req);

  // Size-cap the body BEFORE charging the rate limiter, so an oversized payload is
  // a cheap early rejection and can never exhaust memory. Oversize → 413; a genuine
  // JSON syntax error keeps the existing -32700 parse error / 400.
  let body: unknown;
  try {
    body = await readJsonLimited(req, MAX_BODY_BYTES);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return json(rpcError(null, -32700, "request body too large"), 413);
    return json(rpcError(null, -32700, "parse error"), 400);
  }

  const batch = Array.isArray(body);
  const messages = (batch ? body : [body]) as Array<Record<string, unknown>>;
  if (!messages.length) return json(rpcError(null, -32600, "empty request"), 400);
  // Cap the batch BEFORE charging the limiter so an oversized array is a cheap
  // single -32600 rejection (and can't force MAX_BATCH limiter charges either).
  if (messages.length > MAX_BATCH) {
    return json(rpcError(null, -32600, `batch too large: max ${MAX_BATCH} messages per request`), 400);
  }

  // Prepaid credit debit (fail before rate-limit so a broke key does not burn IP budget).
  let accessKeyId: string | null = null;
  if (accessEnabled() && presentedKey) {
    const toolCalls = messages.filter((m) => m && typeof m === "object" && m.method === "tools/call").length;
    const cost = toolCalls * CREDIT_COSTS.mcp_tool_call;
    const debited = await debitCredits(presentedKey, cost);
    if (!debited.ok) {
      const status = debited.reason === "insufficient" ? 402 : debited.reason === "invalid" ? 401 : 503;
      const message =
        debited.reason === "insufficient"
          ? "insufficient credits; buy more at https://futuros.xyz/acceso"
          : debited.reason === "invalid"
            ? "invalid API key"
            : "access store unavailable";
      return json({ error: debited.reason, message }, status);
    }
    accessKeyId = debited.key_id;
  }

  // Charge the limiter once per contained message — a batch of N tool calls costs
  // N units, so bundling can't multiply a token's execution budget. Bounded by
  // MAX_BATCH, so this loops at most MAX_BATCH times.
  // Prefer per-key buckets when authenticated so one heavy key does not share an
  // IP NAT with unrelated callers.
  const keyBucket = accessKeyId ?? accountKeyId;
  const key = keyBucket ? `mcp:key:${keyBucket}` : `mcp:${ip}`;
  let retryAfter = 0;
  let unavailable = false;
  for (let i = 0; i < messages.length; i++) {
    const r = await rateLimit(key, {
      max: MAX_PER_WINDOW,
      windowMs: WINDOW_MS,
      failClosed: true,
      degradedMax: DEGRADED_MAX_PER_WINDOW,
    });
    if (r.limited) {
      // Already over the limit — the whole request will be rejected regardless,
      // so stop charging: further per-message round trips to the store are wasted
      // (they can only push the counter higher). Preserves the once-per-message
      // charge for every message up to the point the limit is hit.
      retryAfter = r.retryAfter;
      unavailable = r.unavailable === true;
      break;
    }
  }
  if (retryAfter > 0) {
    // Fail-closed: when the cross-instance store cannot be consulted this endpoint
    // refuses rather than degrading to a per-isolate limiter. MCP is an unauthenticated
    // machine-to-machine surface — the callers are agents on a retry loop — so a
    // per-instance cap on serverless means "cap × live instances", i.e. no cap, and
    // every admitted tool call is a server-side corpus fetch. Distinguish the two
    // refusals honestly: 429 means the caller really is over quota, 503 means WE are
    // degraded and the caller did nothing wrong (agents back off differently on each).
    const message = unavailable
      ? "rate limiting is temporarily unavailable; retry shortly"
      : "rate limit exceeded; retry shortly";
    return new Response(JSON.stringify(rpcError(null, -32000, message)), {
      status: unavailable ? 503 : 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter), ...CORS },
    });
  }

  // Corpus is fetched from this deployment's own origin (already CDN-cached).
  const data = new FetchDataSource(corpusOrigin(req));

  // Per-message isolation lives in handleMcpBatch: a throw from one message's tool
  // becomes a -32603 bound to that message's id and never discards its siblings'
  // responses or collapses the whole request into a non-JSON-RPC 500.
  const responses = await handleMcpBatch(messages, data);
  // Notifications-only batch → 202 Accepted with no body (per Streamable HTTP).
  if (!responses.length) return new Response(null, { status: 202, headers: CORS });
  return json(batch ? responses : responses[0]);
}

/** Corpus origin for same-deployment /data fetches. selfOrigin prefers the
 *  platform-set deployment URL, so a spoofed x-forwarded-host / host header can
 *  never point the server-side corpus fetch (the ground truth behind every tool
 *  response) at an attacker-chosen host; the header fallback survives only
 *  off-Vercel (local dev). Exported for the gate tests. */
export function corpusOrigin(req: Request): string {
  return selfOrigin(req);
}
