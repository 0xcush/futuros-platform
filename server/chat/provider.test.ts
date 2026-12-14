// Provider-selection tests: sovereign > OpenRouter > Anthropic, the baseURL swap,
// and the activeProviderInfo() the client badges as "sovereign mode". Run with
// `bun test`. No network — createChatClient just constructs an SDK instance.

import { test, expect, beforeEach, afterEach } from "bun:test";
import {
  usingSovereign,
  usingOpenRouter,
  chatApiKey,
  createChatClient,
  answerModel,
  followupModel,
  activeProviderInfo,
  providerChain,
  providerChainForRequest,
} from "./provider.js";

const KEYS = [
  "SOVEREIGN_INFERENCE_URL",
  "SOVEREIGN_INFERENCE_KEY",
  "SOVEREIGN_INFERENCE_MODEL",
  "SOVEREIGN_INFERENCE_LABEL",
  "SOVEREIGN_INFERENCE_REGION",
  "OPENROUTER_API_KEY",
  "ANTHROPIC_API_KEY",
  "CHAT_MODEL",
  "CHAT_FOLLOWUP_MODEL",
];
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = {};
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

test("no env → not configured, defaults to anthropic identity", () => {
  expect(usingSovereign()).toBe(false);
  expect(usingOpenRouter()).toBe(false);
  expect(chatApiKey()).toBeNull();
  expect(activeProviderInfo().id).toBe("anthropic");
  expect(activeProviderInfo().sovereign).toBe(false);
});

test("OpenRouter selected when only its key is set", () => {
  process.env.OPENROUTER_API_KEY = "or-key";
  expect(usingOpenRouter()).toBe(true);
  expect(usingSovereign()).toBe(false);
  expect(chatApiKey()).toBe("or-key");
  expect(answerModel()).toBe("anthropic/claude-sonnet-4.6");
  const info = activeProviderInfo();
  expect(info.id).toBe("openrouter");
  expect(info.sovereign).toBe(false);
});

test("sovereign requires BOTH url and key", () => {
  process.env.SOVEREIGN_INFERENCE_URL = "https://llm.gov/api";
  expect(usingSovereign()).toBe(false); // key missing
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";
  expect(usingSovereign()).toBe(true);
});

test("sovereign wins over OpenRouter and swaps the baseURL", () => {
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.SOVEREIGN_INFERENCE_URL = "https://llm.region.gov/api";
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";
  process.env.SOVEREIGN_INFERENCE_MODEL = "qwen2.5-72b";
  process.env.SOVEREIGN_INFERENCE_LABEL = "Datacenter Nacional";
  process.env.SOVEREIGN_INFERENCE_REGION = "sa-east-1";

  expect(usingSovereign()).toBe(true);
  expect(usingOpenRouter()).toBe(false); // sovereign suppresses OpenRouter
  expect(chatApiKey()).toBe("sov-key");
  expect(answerModel()).toBe("qwen2.5-72b");
  expect(followupModel()).toBe("qwen2.5-72b"); // reuses the served model by default

  const client = createChatClient("sov-key");
  expect(String(client.baseURL)).toContain("llm.region.gov");

  const info = activeProviderInfo();
  expect(info.id).toBe("sovereign");
  expect(info.sovereign).toBe(true);
  expect(info.inRegion).toBe(true); // asserted because the region is DECLARED above
  expect(info.region).toBe("sa-east-1");
  expect(info.model).toBe("qwen2.5-72b");
});

test("inRegion requires an explicit SOVEREIGN_INFERENCE_REGION declaration", () => {
  // The geographic claim is stronger than "self-hosted": the seam could point at
  // a host outside LATAM, so residency is never inferred from endpoint presence.
  process.env.SOVEREIGN_INFERENCE_URL = "https://llm.somewhere.example/api";
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";

  const withoutRegion = activeProviderInfo();
  expect(withoutRegion.sovereign).toBe(true);
  expect(withoutRegion.inRegion).toBe(false);
  expect(withoutRegion.region).toBeUndefined();

  process.env.SOVEREIGN_INFERENCE_REGION = "sa-east-1";
  const withRegion = activeProviderInfo();
  expect(withRegion.inRegion).toBe(true);
  expect(withRegion.region).toBe("sa-east-1");
  // The failover-chain entry carries the same declared-region semantics.
  expect(providerChain()[0].info.inRegion).toBe(true);
  expect(providerChain()[0].info.region).toBe("sa-east-1");
});

test("sovereign model falls back to a served-model placeholder when unset", () => {
  process.env.SOVEREIGN_INFERENCE_URL = "https://llm.gov/api";
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";
  expect(answerModel()).toBe("local-model");
  expect(activeProviderInfo().label).toBe("Soberano"); // default label
});

test("CHAT_MODEL override wins for every provider", () => {
  process.env.SOVEREIGN_INFERENCE_URL = "https://llm.gov/api";
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";
  process.env.CHAT_MODEL = "custom-model";
  expect(answerModel()).toBe("custom-model");
});

/* ── Provider chain (failover) ─────────────────────────────────────────── */

test("providerChain: no keys → empty (chat not configured)", () => {
  expect(providerChain()).toEqual([]);
});

test("providerChain: only OpenRouter → single provider, no fallback (zero behavior change)", () => {
  process.env.OPENROUTER_API_KEY = "or-key";
  const chain = providerChain();
  expect(chain.map((p) => p.info.id)).toEqual(["openrouter"]);
  expect(chain[0].answerModel()).toBe("anthropic/claude-sonnet-4.6");
  expect(chain[0].followupModel()).toBe("anthropic/claude-haiku-4.5");
});

test("providerChain: OpenRouter + Anthropic → primary + fallback, each in its OWN model namespace", () => {
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.ANTHROPIC_API_KEY = "an-key";
  const chain = providerChain();
  expect(chain.map((p) => p.info.id)).toEqual(["openrouter", "anthropic"]);
  // A failover MUST re-resolve the model: the OR slug would 404 on api.anthropic.com.
  expect(chain[0].answerModel()).toBe("anthropic/claude-sonnet-4.6");
  expect(chain[1].answerModel()).toBe("claude-sonnet-4-6");
});

test("providerChain: sovereign primary, then OpenRouter, then Anthropic (precedence preserved)", () => {
  process.env.SOVEREIGN_INFERENCE_URL = "https://llm.gov/api";
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";
  process.env.SOVEREIGN_INFERENCE_MODEL = "qwen";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.ANTHROPIC_API_KEY = "an-key";
  expect(providerChain().map((p) => p.info.id)).toEqual(["sovereign", "openrouter", "anthropic"]);
});

test("providerChain: CHAT_MODEL binds to the PRIMARY only, fallback keeps its native default", () => {
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.ANTHROPIC_API_KEY = "an-key";
  process.env.CHAT_MODEL = "anthropic/claude-opus-4.8";
  const chain = providerChain();
  expect(chain[0].answerModel()).toBe("anthropic/claude-opus-4.8"); // override on primary
  expect(chain[0].info.model).toBe("anthropic/claude-opus-4.8");
  expect(chain[1].answerModel()).toBe("claude-sonnet-4-6"); // fallback unaffected
});

/* ── Gate correctness: api/chat.ts must gate on providerChain(), not chatApiKey() ─
 * (rank 16 — "looks configured but answers nothing".) */

test("providerChain: SOVEREIGN_INFERENCE_KEY without URL → [] (the api-gate trap)", () => {
  // A key IS present, so chatApiKey() is non-null and a key-presence gate would
  // PASS — yet the sovereign provider needs URL+key together, so the chain is
  // empty and every request would answer not_configured. This is exactly why the
  // api gate must test providerChain().length === 0, not chatApiKey().
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";
  expect(chatApiKey()).toBe("sov-key"); // key-presence gate would PASS …
  expect(providerChain()).toEqual([]); // … but there is no usable provider
});

test("providerChain: a single valid key → length 1 (direct Anthropic)", () => {
  process.env.ANTHROPIC_API_KEY = "an-key";
  const chain = providerChain();
  expect(chain.length).toBe(1);
  expect(chain[0].info.id).toBe("anthropic");
});

test("providerChain: sovereign URL+key together → length 1 (sovereign)", () => {
  process.env.SOVEREIGN_INFERENCE_URL = "https://llm.gov/api";
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";
  const chain = providerChain();
  expect(chain.length).toBe(1);
  expect(chain[0].info.id).toBe("sovereign");
});

test("gate invariant: a non-empty chain always implies a non-null chatApiKey", () => {
  // The api gate keeps `apiKey = chatApiKey()` (for runChat deps) while gating on
  // the chain; that only type-checks because this invariant holds. Prove it across
  // every single-provider config.
  const configs: Array<Record<string, string>> = [
    { SOVEREIGN_INFERENCE_URL: "https://llm.gov/api", SOVEREIGN_INFERENCE_KEY: "sov-key" },
    { OPENROUTER_API_KEY: "or-key" },
    { ANTHROPIC_API_KEY: "an-key" },
  ];
  for (const cfg of configs) {
    for (const k of KEYS) delete process.env[k];
    Object.assign(process.env, cfg);
    expect(providerChain().length).toBeGreaterThan(0);
    expect(chatApiKey()).not.toBeNull();
  }
});

/* ── Timeout policy (fix #1): every client carries the 20s TTFB bound + retries ── */

test("createChatClient carries the 20s TTFB timeout and maxRetries 2", () => {
  process.env.ANTHROPIC_API_KEY = "an-key";
  const client = createChatClient("an-key");
  // 20s bounds connect/TTFB only (SDK clears the timer at response headers), so it
  // never aborts a long streaming answer; maxRetries 2 backs off transient 5xx/429
  // but NOT auth/credits/bad-request → instant failover.
  expect(client.timeout).toBe(20_000);
  expect(client.maxRetries).toBe(2);
});

test("providerChain clients all carry the hardened timeout/retries", () => {
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.ANTHROPIC_API_KEY = "an-key";
  for (const p of providerChain()) {
    const c = p.createClient();
    expect(c.timeout).toBe(20_000);
    expect(c.maxRetries).toBe(2);
  }
});

test("providerChainForRequest: selected model forces OpenRouter and overrides sovereign", () => {
  process.env.SOVEREIGN_INFERENCE_URL = "https://sovereign.example/v1";
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.ANTHROPIC_API_KEY = "an-key";
  const chain = providerChainForRequest("moonshotai/kimi-k3");
  expect(chain).toHaveLength(1);
  expect(chain[0].info.id).toBe("openrouter");
  expect(chain[0].info.sovereign).toBe(false);
  expect(chain[0].answerModel()).toBe("moonshotai/kimi-k3");
  expect(chain[0].info.model).toBe("moonshotai/kimi-k3");
  // Follow-ups stay on Haiku — selector is answer-only.
  expect(chain[0].followupModel()).toBe("anthropic/claude-haiku-4.5");
});

test("providerChainForRequest: without OpenRouter key, selection is ignored", () => {
  process.env.ANTHROPIC_API_KEY = "an-key";
  const chain = providerChainForRequest("anthropic/claude-sonnet-5");
  expect(chain).toHaveLength(1);
  expect(chain[0].info.id).toBe("anthropic");
  expect(chain[0].answerModel()).toBe("claude-sonnet-4-6");
});

test("providerChainForRequest: no selection → same as providerChain", () => {
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.ANTHROPIC_API_KEY = "an-key";
  expect(providerChainForRequest().map((p) => p.info.id)).toEqual(
    providerChain().map((p) => p.info.id),
  );
});
