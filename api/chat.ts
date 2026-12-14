// Vercel function: POST /api/chat → SSE stream of the grounded answer.
//
// Runtime/handler shape is load-bearing here (three constraints intersect):
//  - The Anthropic SDK references node:fs/node:path → the Edge runtime rejects
//    it at deploy time, so this must run on the Node.js runtime.
//  - On the Node runtime, a `export default` is the `(req,res) => void` Node
//    signature; a returned Response is IGNORED and the request hangs to
//    FUNCTION_INVOCATION_TIMEOUT. So we use the Web fetch-style **named** export
//    `export async function POST(req: Request)`, which returns a Response and
//    streams its ReadableStream body natively.
//  - Relative imports carry `.js` extensions because `"type": "module"` makes
//    the compiled function native ESM (which requires explicit extensions).

import { parseAnalyticsIdentity } from "../server/analytics/identity.js";
import { captureServerException } from "../server/analytics/posthog.js";
import { FetchDataSource } from "../server/chat/data.js";
import { ChatBadRequest, parseChatRequest, runChat } from "../server/chat/handler.js";
import { chatApiKey, probeOpenRouterKey, providerChain, providerChainForRequest } from "../server/chat/provider.js";
import { clientIp } from "../server/http/client-ip.js";
import { selfOrigin } from "../server/http/self-origin.js";
import { probeRateLimitStore, rateLimit, rateLimitBatch } from "../server/http/rate-limit.js";
import { readJsonLimited, BodyTooLargeError } from "../server/http/body-limit.js";
import { chatEnabled } from "../server/http/env-levers.js";
import { accessEnabled, extractApiKey, isFreeTierChatRequest } from "../server/access/auth.js";
import { accessStoreConfigured, debitCredits } from "../server/access/keys.js";
import { CREDIT_COSTS } from "../server/access/pricing.js";
import { resolveActor } from "../server/chat/history-auth.js";
import { createTurnPersistence } from "../server/chat/persist.js";
import { actorForUserId, conversationStoreFromEnv } from "../server/chat/persist-db.js";
import { API_CHAT_DEFAULT_TITLE, apiTitleFromBody, checkUserDailyCap } from "../server/auth/chat-caps.js";
import { gateAccountKey, type KeyAuth } from "../server/auth/key-gate.js";

export const config = { maxDuration: 120 };

/** Collaborators swapped by api/chat.test.ts. Production values are the defaults;
 *  the auth stack behind keyAuth loads lazily so anonymous and cookie turns never
 *  pay for it. */
export const chatDeps = {
  keyAuth: async (): Promise<KeyAuth> => (await import("../server/auth/real-machine-deps.js")).realKeyAuth(),
  actorForUser: actorForUserId,
  historyStore: conversationStoreFromEnv,
  run: runChat,
};

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
};

function errorEvent(code: string, message: string, extraHeaders?: Record<string, string>): Response {
  const body = `event: error\ndata: ${JSON.stringify({ code, message })}\n\n`;
  return new Response(body, { status: 200, headers: { ...SSE_HEADERS, ...(extraHeaders ?? {}) } });
}

/** A fail-closed refusal is not the caller's fault — they were not over quota,
 *  the shared limiter store could not be consulted — so say so instead of
 *  accusing them of flooding. Keeps the `rate_limited` code either way: it is
 *  the only refusal shape the SPA renders (a new code would surface as a raw
 *  fallback), and the client behaviour is the same, retry after the header. */
function rateLimitMessage(verdict: { unavailable?: boolean }, overQuota: string): string {
  return verdict.unavailable
    ? "rate limiting is temporarily unavailable; retry shortly"
    : overQuota;
}

// Shared, bounded rate limit (Lane B `rateLimit`: cross-instance via Upstash when
// configured, else a self-sweeping in-memory limiter — never leaks, never throws).
// Keyed on the TRUSTWORTHY client IP (`clientIp` — x-real-ip / rightmost XFF, never
// the forgeable leftmost x-forwarded-for). Body is size-capped before parsing.
//
// Every bucket here is charged FAIL-CLOSED. The limiter's default is fail-open
// (degrade to a per-isolate memory limiter at the full cap) because that is right
// for cheap read endpoints, but this endpoint spends real money per admitted
// request — multiple model rounds plus paid web search — and per-isolate limiting
// on serverless multiplies each cap by the live instance count, i.e. removes the
// ceiling exactly when the store is unhealthy. (Unconfigured is not treated as
// unhealthy off a managed deployment, so local dev and self-hosters with no Redis
// keep a working chat — see rate-limit.ts.)
//
// Fail-closed alone, though, is the wrong shape for a PRODUCT surface, and it
// proved it: shipped as a bare refusal it took this endpoint down completely on
// 2026-09-08, when the Upstash store stopped answering and every turn for ~21h
// came back "rate limiting is temporarily unavailable". So each bucket also names
// a `degradedMax` — a much tighter per-isolate ceiling to serve under while the
// store is unreachable. Sized so a real person never notices (a turn takes tens
// of seconds; nobody sends six a minute) while an attacker gets a small multiple
// of a small number rather than the full cap per instance. An operator who would
// still rather refuse than serve unmetered sets RATE_LIMIT_REQUIRE_STORE=1.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const DEGRADED_MAX_PER_WINDOW = 6;
// Two global ceilings, deliberately different in kind. The per-minute one is a
// BURST allowance sized so real traffic never touches it (the onboarding tour,
// /sala's briefing turns, the publicly documented API); the hourly one is the
// actual SPEND ceiling. 300/min sustained via rotating IPs is ~18k paid turns an
// hour — a burst cap is not a budget, so the hour bucket does the budgeting and
// the minute bucket stays generous.
//
// Both are env-tunable because the hourly one is a BUDGET, and a budget is an
// operator decision that changes with the calendar, not a constant. 300/hour is
// ~100 Deep Briefings (they cost 3 units), which is far above idle traffic but
// reachable by a single large stakeholder demo or a launch day. Being globally
// throttled mid-demo is a worse outcome for this platform than the marginal
// spend, so raising the ceiling for an event is a CONFIG change (set
// CHAT_MAX_GLOBAL_PER_HOUR in the project env, redeploy) rather than a code
// change needing a PR and a review. Invalid or absent values fall back to the
// defaults below.
const HOUR_MS = 3_600_000;
function envCeiling(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
const MAX_GLOBAL_PER_MINUTE = envCeiling("CHAT_MAX_GLOBAL_PER_MINUTE", 300);
const MAX_GLOBAL_PER_HOUR = envCeiling("CHAT_MAX_GLOBAL_PER_HOUR", 300);
// Degraded counterparts: charged per isolate, so they are deliberately an order
// of magnitude under the shared ceilings above. Not env-tunable — the operator
// lever for a store outage is fixing the store (or RATE_LIMIT_REQUIRE_STORE=1),
// not widening the emergency allowance.
const DEGRADED_MAX_GLOBAL_PER_MINUTE = 30;
const DEGRADED_MAX_GLOBAL_PER_HOUR = 120;
// Max request body Deep Briefing / a long history can legitimately send. Well
// above a normal turn (a few KB) yet a hard ceiling against a memory-exhaustion body.
const MAX_BODY_BYTES = 128_000;

// Health probe — GET /api/chat. Returns 200 JSON describing whether the chat
// stack is configured and which provider is active, WITHOUT an LLM call (no
// tokens spent). Lets external monitors cheaply verify provider-key presence and
// env config. Never leaks the key itself — only booleans + the provider id.
export async function GET(): Promise<Response> {
  // Gate on the provider CHAIN, not key presence: SOVEREIGN_INFERENCE_KEY
  // without its URL yields a non-null chatApiKey() but zero usable providers —
  // a key-presence probe would report green while every request 401s upstream.
  // Fail-closed: CHAT_ENABLED must be the string "true" (unset = shut).
  const enabled = chatEnabled();
  const chain = providerChain();
  const configured = enabled && chain.length > 0;
  const provider = configured ? chain[0].info : null;
  // Limiter health, because config alone is not health: on 2026-09-08 this probe
  // answered ok:true for 21 hours while every POST was refused, the shared store
  // having gone unreachable. `ok` still means "chat can serve a turn" (it can —
  // degraded), and `limiter.degraded` is the signal an operator should page on.
  const store = await probeRateLimitStore();
  // Provider-key health: config alone is also not health for the inference key.
  // On 2026-09-15 every turn returned upstream/auth 403 while GET still said
  // ok:true — the OpenRouter key was present but rejected. A cheap auth/key
  // probe (no tokens) flips ok:false so monitors page on the real outage.
  const keyProbe = configured ? await probeOpenRouterKey() : { probed: false, ok: true, skipped: "not_configured" };
  const keyDead = keyProbe.probed && !keyProbe.ok;
  const body = {
    ok: configured && !keyDead,
    service: "chat",
    configured,
    enabled,
    provider: provider ? { id: provider.id, sovereign: provider.sovereign, model: provider.model } : null,
    provider_key: {
      probed: keyProbe.probed,
      ok: keyProbe.ok,
      ...(keyProbe.status !== undefined ? { status: keyProbe.status } : {}),
      ...(keyProbe.skipped ? { skipped: keyProbe.skipped } : {}),
      // Spend-cap posture: a valid key with `limit_remaining` 0 still fails
      // every turn (403 "Key limit exceeded"), so it is surfaced as its own
      // field — the fix is a top-up / higher cap, not a credential rotation.
      ...(keyProbe.exhausted ? { exhausted: true } : {}),
      ...(keyProbe.limit_remaining !== undefined ? { limit_remaining: keyProbe.limit_remaining } : {}),
    },
    limiter: {
      store_configured: store.configured,
      store_reachable: store.reachable,
      // Cross-instance ceilings are in force only when the store answers; without
      // it every cap is per-isolate and tightened (see the degradedMax constants).
      degraded: store.configured && !store.reachable,
      ...(store.error ? { error: store.error } : {}),
    },
    access: {
      // Programmatic / cross-origin chat requires a paid key when the gate is on.
      // Same-origin SPA chat stays complimentary under IP rate limits.
      required_for_api: accessEnabled(),
      store: accessStoreConfigured(),
      buy: "/acceso",
      costs: { turn: CREDIT_COSTS.chat_turn, briefing: CREDIT_COSTS.chat_briefing },
    },
  };
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// Named method export (NOT default) — Vercel's Node runtime treats a default
// export as the `(req, res) => void` signature and IGNORES a returned Response
// (the request then hangs to FUNCTION_INVOCATION_TIMEOUT). A named `POST`
// export is the Web fetch-style handler on Node: it returns a Response and
// streams the ReadableStream body natively, while still allowing the SDK's
// node:fs/node:path that Edge rejects.
export async function POST(req: Request): Promise<Response> {
  // Fail-closed: unset CHAT_ENABLED → 403. Existing chat UX stays; it is gated,
  // not ripped out. Also requires a usable provider chain + shared rate-limit.
  if (!chatEnabled()) {
    return new Response(JSON.stringify({ error: "chat_disabled", message: "CHAT_ENABLED is not true on this deployment" }), {
      status: 403,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  // Gate on providerChain(), never chatApiKey() alone: a sovereign key without
  // its URL passes a key-presence check yet resolves to zero usable providers,
  // turning every request into an opaque upstream 401 instead of this honest
  // diagnostic. The chain is also what runChat fails over across when a second
  // provider key is configured. `chatApiKey()!` is safe here: a non-empty chain
  // implies a non-null key (invariant locked in provider.test.ts).
  const chain = providerChain();
  if (chain.length === 0) {
    return errorEvent("not_configured", "chat is not configured on this deployment");
  }
  const apiKey = chatApiKey()!;

  // Paid gate for programmatic chat. A request that presents the free-tier routing
  // headers (see isFreeTierChatRequest) stays a complimentary product surface under
  // the IP/global rate limits below; those headers are a routing hint, not
  // authentication, so the limits are what protect the free tier. Any other caller
  // — scripts, agents, other origins — must present a Futuros API key with prepaid
  // credits (https://futuros.xyz/acceso).
  const presentedKey = extractApiKey(req);
  const complimentary = isFreeTierChatRequest(req);
  if (accessEnabled() && !complimentary) {
    if (!accessStoreConfigured()) {
      return errorEvent("access_store_unavailable", "paid access store is not configured; visit /acceso");
    }
    if (!presentedKey) {
      return errorEvent(
        "api_key_required",
        "programmatic chat requires a Futuros API key — buy credits at https://futuros.xyz/acceso",
      );
    }
  }

  // Account API key (spec §4.4), only while the prepaid gate is off (with
  // ACCESS_ENABLED the legacy prepaid path above owns the key). The wall has
  // already verified the key and charged its 600/min ceiling; this verifies
  // again for the OWNER, which the turn is attributed to. An invalid, revoked or
  // expired key is a plain HTTP 401 (headless clients read statuses, not SSE).
  let keyOwner: string | null = null;
  if (!accessEnabled() && presentedKey) {
    const gate = await gateAccountKey(req, { required: false, auth: () => chatDeps.keyAuth() });
    if (gate.kind === "deny") return gate.response;
    if (gate.kind === "key") keyOwner = gate.userId;
  }

  const ip = clientIp(req);
  const rl = await rateLimit(`chat:${ip}`, {
    max: MAX_PER_WINDOW,
    windowMs: WINDOW_MS,
    failClosed: true,
    degradedMax: DEGRADED_MAX_PER_WINDOW,
  });
  if (rl.limited) {
    return errorEvent("rate_limited", rateLimitMessage(rl, "too many requests; slow down"), {
      "Retry-After": String(rl.retryAfter),
    });
  }

  // Aggregate ceilings across ALL callers. The per-IP limit above does nothing
  // against an attacker rotating IPs to drive unbounded LLM + paid-search spend:
  // a single `mode:"briefing"` turn (accepted unauthenticated) unlocks 9 tool
  // rounds, 16k output tokens and paid web search. The global buckets cap the
  // total admitted turns at ceilings comfortably above real traffic for a niche
  // platform, so a normal single user is never affected while a distributed
  // spend attack is bounded. Both share the same SSE error shape.
  //
  // Charged as ONE batch — one Upstash pipeline round trip, not two. They are
  // safe to charge together (unlike the per-IP bucket above, which must
  // short-circuit first, or a single abusive client could drain the shared hour
  // budget and lock everyone out for the rest of the hour).
  const [gMinute, gHour] = await rateLimitBatch([
    {
      key: "chat:global",
      max: MAX_GLOBAL_PER_MINUTE,
      windowMs: WINDOW_MS,
      failClosed: true,
      degradedMax: DEGRADED_MAX_GLOBAL_PER_MINUTE,
    },
    {
      key: "chat:global:hour",
      max: MAX_GLOBAL_PER_HOUR,
      windowMs: HOUR_MS,
      failClosed: true,
      degradedMax: DEGRADED_MAX_GLOBAL_PER_HOUR,
    },
  ]);
  const g = gMinute.limited ? gMinute : gHour;
  if (g.limited) {
    return errorEvent("rate_limited", rateLimitMessage(g, "service is busy; retry shortly"), {
      "Retry-After": String(g.retryAfter),
    });
  }

  let parsed;
  let rawBody: unknown;
  try {
    rawBody = await readJsonLimited(req, MAX_BODY_BYTES);
    parsed = parseChatRequest(rawBody);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return errorEvent("bad_request", "request body too large");
    const message = e instanceof ChatBadRequest ? e.message : "invalid request";
    return errorEvent("bad_request", message);
  }

  // Who is asking: the key's owner (headless) or the signed-in session. The
  // per-account daily cap (CHAT_USER_DAILY_MAX, default 500) is charged here,
  // BEFORE any credit debit or surcharge below, so a capped account costs nothing.
  const actor = keyOwner ? await chatDeps.actorForUser(keyOwner) : await resolveActor(req);
  if (actor) {
    const day = await checkUserDailyCap(actor.userId);
    if (day.limited) {
      return errorEvent("rate_limited", rateLimitMessage(day, "daily chat limit reached; try again tomorrow"), {
        "Retry-After": String(day.retryAfter),
      });
    }
  }

  // Debit prepaid credits for keyed programmatic turns (after parse so briefing
  // costs the higher tariff). Complimentary SPA chat skips this.
  if (accessEnabled() && presentedKey && !complimentary) {
    const cost = parsed.mode === "briefing" ? CREDIT_COSTS.chat_briefing : CREDIT_COSTS.chat_turn;
    const debited = await debitCredits(presentedKey, cost);
    if (!debited.ok) {
      const code =
        debited.reason === "insufficient" ? "insufficient_credits" : debited.reason === "invalid" ? "invalid_key" : "access_store_unavailable";
      const message =
        debited.reason === "insufficient"
          ? "insufficient credits; buy more at https://futuros.xyz/acceso"
          : debited.reason === "invalid"
            ? "invalid API key"
            : "access store unavailable";
      return errorEvent(code, message);
    }
  }

  // Deep Briefing is far more expensive (up to 9 tool rounds + 16k output tokens),
  // so charge it extra units against the same windows — a briefing burst drains the
  // per-IP budget ~3x faster than normal turns, without blocking this request. Mirror
  // the SAME weighting on the aggregate buckets: they are charged one coarse unit
  // pre-parse (before the mode is known), so without this the distributed-spend
  // ceiling would admit ~300 briefing turns/min (each a 9-round, paid-search turn)
  // instead of ~100 — the per-IP surcharge is useless against IP rotation, which is
  // exactly the threat the global buckets exist for.
  //
  // All six surcharge units ride ONE pipeline round trip (they used to be four
  // serial ones). The verdicts are DISCARDED either way — this request is already
  // admitted, so a store outage must never add a refusal here on top of the ones
  // the pre-checks above already make. They nonetheless carry the same
  // failClosed/degradedMax pair as the buckets they surcharge, because that pair
  // is what selects WHICH counter the unit lands on: while the store is down the
  // pre-checks read the tight `deg:` buckets, so a plain fail-open surcharge
  // would quietly bill a Deep Briefing at one unit instead of three exactly when
  // the ceilings are at their thinnest.
  if (parsed.mode === "briefing") {
    const ipSurcharge = {
      key: `chat:${ip}`,
      max: MAX_PER_WINDOW,
      windowMs: WINDOW_MS,
      failClosed: true,
      degradedMax: DEGRADED_MAX_PER_WINDOW,
    };
    const minuteSurcharge = {
      key: "chat:global",
      max: MAX_GLOBAL_PER_MINUTE,
      windowMs: WINDOW_MS,
      failClosed: true,
      degradedMax: DEGRADED_MAX_GLOBAL_PER_MINUTE,
    };
    const hourSurcharge = {
      key: "chat:global:hour",
      max: MAX_GLOBAL_PER_HOUR,
      windowMs: HOUR_MS,
      failClosed: true,
      degradedMax: DEGRADED_MAX_GLOBAL_PER_HOUR,
    };
    await rateLimitBatch([
      ipSurcharge,
      ipSurcharge,
      minuteSurcharge,
      minuteSurcharge,
      hourSurcharge,
      hourSurcharge,
    ]);
  }

  // Corpus is fetched from this deployment's own origin (already CDN-cached).
  const data = new FetchDataSource(corpusOrigin(req));

  // Build the request chain AFTER parse: an allowlisted composer model must pin
  // OpenRouter with that slug. Passing the gate-time `providerChain()` here used
  // to discard `parsed.model`, so every turn ran the env default and the
  // selector was a no-op on the wire (provider badge always showed the default).
  const requestChain = providerChainForRequest(parsed.model);
  if (requestChain.length === 0) {
    return errorEvent("not_configured", "chat is not configured on this deployment");
  }

  const identity = parseAnalyticsIdentity((name) => req.headers.get(name) ?? undefined);

  // Account history (PR C). Only a signed-in session with a configured store
  // persists; otherwise the turn runs exactly as before and lands in the Redis
  // logs. Both lookups are lazy and never throw (history-auth.ts, persist-db.ts).
  const historyStore = actor ? await chatDeps.historyStore() : null;
  const persist =
    actor && historyStore
      ? createTurnPersistence({
          store: historyStore,
          actor,
          request: parsed,
          // Headless turns land in the key owner's history under the client's
          // `title` or "API" (spec §4.4).
          ...(keyOwner ? { initialTitle: apiTitleFromBody(rawBody) ?? API_CHAT_DEFAULT_TITLE } : {}),
        })
      : undefined;

  try {
    const stream = await chatDeps.run(parsed, {
      data,
      apiKey,
      providers: requestChain,
      identity,
      ...(persist ? { persist } : {}),
    });
    return new Response(stream, { status: 200, headers: SSE_HEADERS });
  } catch (e) {
    void captureServerException(identity.distinctId ?? "server_chat", e, { route: parsed.context?.route });
    return errorEvent("internal", "internal");
  }
}

/** Corpus origin for same-deployment /data fetches. selfOrigin prefers the
 *  platform-set deployment URL, so a spoofed x-forwarded-host / host header can
 *  never point the server-side corpus fetch (and with it every "verified"
 *  citation the model grounds on) at an attacker-chosen host; the header
 *  fallback survives only off-Vercel (local dev). Exported for the gate tests. */
export function corpusOrigin(req: Request): string {
  return selfOrigin(req);
}
