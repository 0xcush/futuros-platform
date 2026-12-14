// LLM provider resolution for the chat agent (one place, both call sites).
//
// The agent loop is written in the **Anthropic Messages API** (system +
// `cache_control` + `tool_use`). OpenRouter exposes an Anthropic-native endpoint
// at `https://openrouter.ai/api/v1/messages` that passes `system` and
// `cache_control` straight through to Anthropic — so the SAME loop runs unchanged
// when routed through it. We only: (a) re-point the SDK `baseURL`, (b) send the
// OpenRouter key, (c) add OpenRouter's optional attribution headers, and (d)
// translate the model id into OpenRouter's `anthropic/<slug>` namespace.
//
// Selection (first match wins):
//   SOVEREIGN_INFERENCE_URL+KEY set → route to a self-hosted / in-region open-weight
//                                     endpoint that speaks the Messages API (sovereign)
//   OPENROUTER_API_KEY set → route via OpenRouter (default anthropic/claude-sonnet-4.6)
//   ANTHROPIC_API_KEY set  → call api.anthropic.com directly (default claude-sonnet-4-6)
//   neither                → not configured (callers emit the `not_configured` event)
//
// The sovereign branch is the data-sovereignty path (Pillar 2): point the SAME
// Anthropic Messages loop at an in-jurisdiction gateway (LiteLLM/vLLM-behind-a-
// Messages-shim serving Llama/Qwen/DeepSeek/Mistral) so the corpus + query never
// leave the sovereign host. Only the baseURL changes — the agent loop is unchanged.
//
// CHAT_MODEL / CHAT_FOLLOWUP_MODEL override the defaults verbatim — when set, use
// an id valid for the active provider (an OpenRouter slug when routing via OR, or the
// gateway's served-model-name when sovereign).

import Anthropic from "@anthropic-ai/sdk";

// The SDK appends `/v1/messages`; this base therefore resolves to
// `https://openrouter.ai/api/v1/messages` — OpenRouter's Anthropic-compatible route.
const OPENROUTER_BASE_URL = "https://openrouter.ai/api";

// Optional, OpenRouter-only: app attribution for their model-usage rankings.
const OPENROUTER_HEADERS = {
  "HTTP-Referer": "https://futuros.xyz",
  "X-Title": "Futuros",
};

// SDK client hardening applied to EVERY Anthropic client we build. The SDK
// defaults are timeout 600_000ms (10 min) and maxRetries 2.
//
// What `timeout` ACTUALLY bounds (verified against @anthropic-ai/sdk 0.104.1 —
// do NOT assume it bounds the whole answer): it bounds CONNECT + time-to-first-
// byte only — up to the moment the response *headers* arrive — NOT token
// generation or SSE stream duration. The SDK arms the timer with
// `setTimeout(abort, ms)` and clears it in a `finally` the instant `fetch`
// resolves (client.js → `fetchWithTimeout`); for a `.stream()` call `fetch`
// resolves as soon as headers are in, before a single token streams. So this
// timeout can NEVER abort a legitimately long STREAMING answer — its only job is
// to make a dead/hung upstream (a primary that won't connect) surface as an
// `APIConnectionTimeoutError` (an `APIError` subclass) quickly, so
// `providerChain()` fails over instead of the default 10-min timeout riding into
// an opaque Vercel FUNCTION_INVOCATION_TIMEOUT (504 + a silently truncated SSE
// stream). The real stream-DURATION bound is the handler's wall-clock budget +
// the Vercel function `maxDuration`, NOT this. 20s is a comfortable TTFB ceiling.
//
// `maxRetries: 2` keeps the SDK's exponential backoff for TRANSIENT failures
// only: `shouldRetry` retries 408/409/429/5xx but NOT 400/401/402/403 — so an
// auth / credits / bad-request outage on the primary fails over INSTANTLY (no
// retry sleeps) while a transient blip on it still self-heals in place.
//
// The short, non-streaming post-answer calls (Haiku follow-ups) get their OWN
// tighter bound at the call site (server/chat/followups.ts), because for a
// non-stream call the SDK timeout still only covers up to headers and so can
// miss a stalled body read — those must never delay the terminal `done` event.
const CLIENT_OPTS = { timeout: 20_000, maxRetries: 2 } as const;

function env(name: string): string | undefined {
  const v = typeof process !== "undefined" ? process.env?.[name]?.trim() : undefined;
  return v ? v : undefined;
}

/** True when a sovereign/private-inference endpoint is configured (URL + key). Takes
 *  precedence over OpenRouter/Anthropic — the SDK is pointed at that in-region host. */
export function usingSovereign(): boolean {
  return !!env("SOVEREIGN_INFERENCE_URL") && !!env("SOVEREIGN_INFERENCE_KEY");
}

/** True when an OpenRouter key is configured — the SDK is then pointed at
 *  OpenRouter's Anthropic-native endpoint instead of api.anthropic.com. */
export function usingOpenRouter(): boolean {
  return !usingSovereign() && !!env("OPENROUTER_API_KEY");
}

/** The configured chat key (sovereign > OpenRouter > Anthropic). `null` → chat not
 *  configured. */
export function chatApiKey(): string | null {
  return env("SOVEREIGN_INFERENCE_KEY") ?? env("OPENROUTER_API_KEY") ?? env("ANTHROPIC_API_KEY") ?? null;
}

/** Default SDK client for the active provider. Tests inject their own client via
 *  `RunChatDeps.createClient` and never reach this path. Returns an `Anthropic`
 *  instance either way — sovereign gateways and OpenRouter both speak the Messages
 *  API, so the same typed client (and the same `Anthropic.APIError`/`RateLimitError`
 *  on HTTP 4xx/5xx) applies whichever host we hit. */
export function createChatClient(apiKey: string): Anthropic {
  if (usingSovereign()) {
    // In-region open-weight endpoint that speaks the Anthropic Messages API. No
    // OpenRouter attribution headers — this host is the operator's own.
    return new Anthropic({ apiKey, baseURL: env("SOVEREIGN_INFERENCE_URL"), ...CLIENT_OPTS });
  }
  return usingOpenRouter()
    ? new Anthropic({ apiKey, baseURL: OPENROUTER_BASE_URL, defaultHeaders: OPENROUTER_HEADERS, ...CLIENT_OPTS })
    : new Anthropic({ apiKey, ...CLIENT_OPTS });
}

// Answer model. Sonnet is the default: the value proposition is grounding
// discipline — binding the right citation_id to every figure and surfacing
// source contradictions — which Haiku does less reliably. For cost-sensitive,
// high-volume deployments of simple single-country lookups, set CHAT_MODEL to a
// Haiku id (e.g. anthropic/claude-haiku-4.5 on OpenRouter, claude-haiku-4-5
// direct) to trade some synthesis quality for ~5× lower cost and latency.
/** Grounded-answer model id, in the active provider's namespace. When sovereign, this
 *  is the gateway's served-model-name (set SOVEREIGN_INFERENCE_MODEL to your own). */
export function answerModel(): string {
  if (env("CHAT_MODEL")) return env("CHAT_MODEL")!;
  if (usingSovereign()) return env("SOVEREIGN_INFERENCE_MODEL") ?? "local-model";
  return usingOpenRouter() ? "anthropic/claude-sonnet-4.6" : "claude-sonnet-4-6";
}

/** Cheap follow-up-suggestion model id (the throwaway half of the two-model split).
 *  Sovereign deployments reuse the same served model unless CHAT_FOLLOWUP_MODEL is set. */
export function followupModel(): string {
  if (env("CHAT_FOLLOWUP_MODEL")) return env("CHAT_FOLLOWUP_MODEL")!;
  if (usingSovereign()) return env("SOVEREIGN_INFERENCE_MODEL") ?? "local-model";
  return usingOpenRouter() ? "anthropic/claude-haiku-4.5" : "claude-haiku-4-5";
}

/** What the UI shows about where inference runs. `sovereign:true` means the query +
 *  corpus stay on a self-hosted host under the operator's control. `inRegion` is the
 *  stronger, geographic claim ("data stays in the region") and is asserted ONLY when
 *  the operator explicitly declares the host's region via SOVEREIGN_INFERENCE_REGION —
 *  we never infer in-region residency from mere endpoint presence, since the seam could
 *  be pointed at a host outside LATAM. `region` carries that declared value for the badge. */
export interface ProviderInfo {
  id: "sovereign" | "openrouter" | "anthropic";
  label: string;
  sovereign: boolean;
  inRegion?: boolean;
  region?: string;
  model: string;
}

/** The active provider, serialized to the client as the SSE `provider` event so the
 *  chat can badge "sovereign mode". Single source of truth for provider identity. */
export function activeProviderInfo(): ProviderInfo {
  const model = answerModel();
  if (usingSovereign()) {
    const region = env("SOVEREIGN_INFERENCE_REGION");
    return { id: "sovereign", label: env("SOVEREIGN_INFERENCE_LABEL") ?? "Soberano", sovereign: true, inRegion: !!region, region, model };
  }
  if (usingOpenRouter()) return { id: "openrouter", label: "OpenRouter", sovereign: false, model };
  return { id: "anthropic", label: "Anthropic", sovereign: false, model };
}

/** Result of a cheap, non-token OpenRouter credential probe (`GET /api/v1/auth/key`).
 *  Used by the chat health endpoint so monitors stop reporting ok:true while every
 *  turn 401/403s. Never includes the key. */
export interface ProviderKeyProbe {
  probed: boolean;
  ok: boolean;
  status?: number;
  /** Why the probe was skipped (tests / no openrouter primary). */
  skipped?: string;
  /** True when the key is accepted but its per-key spend cap is used up
   *  (`limit_remaining <= 0`): every turn then 403s with "Key limit exceeded"
   *  while the credential itself is valid. `ok` is false in that case. */
  exhausted?: boolean;
  /** Credits left under the key's cap (null/absent when the key is uncapped). */
  limit_remaining?: number | null;
}

/** Read OpenRouter's auth/key body for the spend-cap fields. Tolerates any
 *  shape — a missing or non-numeric `limit_remaining` means "uncapped / unknown"
 *  and never flips health. */
function readKeyLimit(body: unknown): { exhausted: boolean; limit_remaining?: number | null } {
  const data = body && typeof body === "object" ? (body as { data?: unknown }).data : undefined;
  if (!data || typeof data !== "object") return { exhausted: false };
  const remaining = (data as { limit_remaining?: unknown }).limit_remaining;
  if (typeof remaining === "number" && Number.isFinite(remaining)) {
    return { exhausted: remaining <= 0, limit_remaining: remaining };
  }
  return { exhausted: false, limit_remaining: remaining === null ? null : undefined };
}

/** Probe whether the configured OpenRouter key is accepted. No LLM call — hits
 *  OpenRouter's auth/key endpoint only. Skipped when `CHAT_SKIP_PROVIDER_PROBE=1`
 *  (the unit suite sets this so `bun test` stays offline) or when OpenRouter is
 *  not the primary provider. Bounded to 2.5s so a hung OpenRouter cannot stall
 *  the health endpoint. */
export async function probeOpenRouterKey(
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderKeyProbe> {
  if (env("CHAT_SKIP_PROVIDER_PROBE") === "1") {
    return { probed: false, ok: true, skipped: "CHAT_SKIP_PROVIDER_PROBE" };
  }
  const key = env("OPENROUTER_API_KEY");
  if (!key) return { probed: false, ok: true, skipped: "no_openrouter_key" };
  // Only meaningful when OpenRouter is (or could be) answering turns.
  if (!usingOpenRouter() && !usingSovereign()) {
    // Anthropic-direct primary: OpenRouter key unused for answers.
    return { probed: false, ok: true, skipped: "openrouter_not_primary" };
  }
  if (usingSovereign()) {
    return { probed: false, ok: true, skipped: "sovereign_primary" };
  }
  try {
    const res = await fetchImpl("https://openrouter.ai/api/v1/auth/key", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(2_500),
    });
    if (!res.ok) return { probed: true, ok: false, status: res.status };
    // A 200 proves the credential, not the budget. On 2026-09-15 this probe
    // said ok while every turn 403'd "Key limit exceeded (total limit)" — the
    // key's spend cap was spent. Read `limit_remaining` so an exhausted cap
    // flips health the same way a rejected key does.
    let limit: ReturnType<typeof readKeyLimit> = { exhausted: false };
    try {
      limit = readKeyLimit(await res.json());
    } catch {
      /* non-JSON body: treat as uncapped/unknown, credential still accepted */
    }
    return {
      probed: true,
      ok: !limit.exhausted,
      status: res.status,
      ...(limit.exhausted ? { exhausted: true } : {}),
      ...(limit.limit_remaining !== undefined ? { limit_remaining: limit.limit_remaining } : {}),
    };
  } catch {
    // Network blip — do not flip the product to "down" on a probe failure alone;
    // the limiter probe already covers store reachability. Report probed:true
    // with ok:false and no status so operators can see the probe could not finish.
    return { probed: true, ok: false };
  }
}

/* ── Provider chain (redundancy / failover) ───────────────────────────────
 *
 * One resolved inference target: its badge identity, a factory for its SDK
 * client (own key + baseURL + headers + hardening), and its provider-native
 * model ids. Model ids are NAMESPACED per provider (`anthropic/claude-sonnet-4.6`
 * on OpenRouter vs `claude-sonnet-4-6` direct), so a failover MUST re-resolve the
 * model from the fallback provider — reusing the OpenRouter slug against
 * api.anthropic.com would 404. */
export interface ChatProvider {
  info: ProviderInfo;
  createClient: () => Anthropic;
  answerModel: () => string;
  followupModel: () => string;
}

function sovereignProvider(key: string, url: string): ChatProvider {
  const model = env("SOVEREIGN_INFERENCE_MODEL") ?? "local-model";
  const region = env("SOVEREIGN_INFERENCE_REGION");
  return {
    info: { id: "sovereign", label: env("SOVEREIGN_INFERENCE_LABEL") ?? "Soberano", sovereign: true, inRegion: !!region, region, model },
    createClient: () => new Anthropic({ apiKey: key, baseURL: url, ...CLIENT_OPTS }),
    answerModel: () => model,
    followupModel: () => model,
  };
}

function openrouterProvider(key: string, answerOverride?: string): ChatProvider {
  const model = answerOverride ?? "anthropic/claude-sonnet-4.6";
  return {
    info: { id: "openrouter", label: "OpenRouter", sovereign: false, model },
    createClient: () => new Anthropic({ apiKey: key, baseURL: OPENROUTER_BASE_URL, defaultHeaders: OPENROUTER_HEADERS, ...CLIENT_OPTS }),
    answerModel: () => model,
    followupModel: () => "anthropic/claude-haiku-4.5",
  };
}

function anthropicProvider(key: string): ChatProvider {
  const model = "claude-sonnet-4-6";
  return {
    info: { id: "anthropic", label: "Anthropic", sovereign: false, model },
    createClient: () => new Anthropic({ apiKey: key, ...CLIENT_OPTS }),
    answerModel: () => model,
    followupModel: () => "claude-haiku-4-5",
  };
}

/** Ordered inference chain: the primary (today's sovereign > OpenRouter > Anthropic
 *  precedence, preserved) first, then EVERY other configured provider appended as a
 *  fallback. With one key set the chain has length 1 → zero behavior change; adding a
 *  second provider key turns on transparent failover with no other edit. `[]` → chat
 *  not configured. `CHAT_MODEL`/`CHAT_FOLLOWUP_MODEL` bind to the PRIMARY only (a
 *  cross-provider override would carry the wrong model namespace to a fallback). */
export function providerChain(): ChatProvider[] {
  const chain: ChatProvider[] = [];
  const sk = env("SOVEREIGN_INFERENCE_KEY");
  const su = env("SOVEREIGN_INFERENCE_URL");
  const ok = env("OPENROUTER_API_KEY");
  const ak = env("ANTHROPIC_API_KEY");
  if (sk && su) chain.push(sovereignProvider(sk, su));
  if (ok) chain.push(openrouterProvider(ok));
  if (ak) chain.push(anthropicProvider(ak));

  const modelOverride = env("CHAT_MODEL");
  const followupOverride = env("CHAT_FOLLOWUP_MODEL");
  if (chain.length && (modelOverride || followupOverride)) {
    const p = chain[0];
    chain[0] = {
      info: { ...p.info, model: modelOverride ?? p.info.model },
      createClient: p.createClient,
      answerModel: () => modelOverride ?? p.answerModel(),
      followupModel: () => followupOverride ?? p.followupModel(),
    };
  }
  return chain;
}

/** Provider chain for a single request. When the client picks an allowlisted
 *  OpenRouter answer model, force OpenRouter with that slug — this **overrides
 *  sovereign** (and skips Anthropic-direct failover, whose model namespace would
 *  not match). Without an OpenRouter key the selection is ignored and the
 *  normal chain applies. Follow-ups remain on the OpenRouter Haiku default. */
export function providerChainForRequest(selectedModel?: string): ChatProvider[] {
  if (selectedModel) {
    const ok = env("OPENROUTER_API_KEY");
    if (ok) return [openrouterProvider(ok, selectedModel)];
  }
  return providerChain();
}
