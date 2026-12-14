// api/chat.ts gate tests: the endpoint must gate on providerChain(), never on
// chatApiKey() presence — SOVEREIGN_INFERENCE_KEY without its URL yields a
// non-null key but ZERO usable providers ("looks configured but answers
// nothing"): the POST gate must answer the diagnostic `not_configured` and the
// GET health probe must report ok:false so external monitors see the outage.
// Also locks the corpus-origin derivation: the platform-set deployment URL must
// win over a spoofed x-forwarded-host, so the server-side corpus fetch (the
// grounding source for every citation) can never be redirected by a request
// header. Run with `bun test`.

import { test, expect, beforeEach, afterEach } from "bun:test";
import { GET, POST, corpusOrigin } from "../../api/chat.js";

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
  "CHAT_ENABLED",
  "CHAT_SKIP_PROVIDER_PROBE",
  "VERCEL_PROJECT_PRODUCTION_URL",
  "VERCEL_URL",
  // The GET probe pings the shared rate-limit store when one is configured.
  // Clearing these keeps `bun test` off the network on a machine that happens to
  // have real Redis credentials exported (the suite gates `prebuild`, so a live
  // probe here would put an unbudgeted round trip in front of every build).
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
];
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = {};
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  // Keep the suite offline: the OpenRouter auth/key probe must never fire from
  // `bun test` (it gates prebuild). Production leaves this unset.
  process.env.CHAT_SKIP_PROVIDER_PROBE = "1";
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function postReq(): Request {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify({ messages: [{ role: "user", content: "hola" }] }),
  });
}

test("POST with CHAT_ENABLED unset → 403 fail-closed", async () => {
  const res = await POST(postReq());
  expect(res.status).toBe(403);
  const body = (await res.json()) as { error: string };
  expect(body.error).toBe("chat_disabled");
});

test("POST with CHAT_ENABLED but no keys at all → not_configured", async () => {
  process.env.CHAT_ENABLED = "true";
  const res = await POST(postReq());
  expect(res.status).toBe(200); // SSE-shaped diagnostic, not an HTTP failure
  const body = await res.text();
  expect(body).toContain("event: error");
  expect(body).toContain("not_configured");
});

test("POST with CHAT_ENABLED + SOVEREIGN_INFERENCE_KEY but no URL → not_configured (the api-gate trap)", async () => {
  // chatApiKey() is non-null here, so the old key-presence gate would pass and
  // every request would die as an opaque upstream 401 with the sovereign key
  // sent to the wrong host. The chain gate reports the truth instead.
  process.env.CHAT_ENABLED = "true";
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";
  const res = await POST(postReq());
  const body = await res.text();
  expect(body).toContain("event: error");
  expect(body).toContain("not_configured");
});

test("GET health probe reports ok:false when CHAT_ENABLED is unset", async () => {
  process.env.ANTHROPIC_API_KEY = "an-key";
  const res = await GET();
  const body = (await res.json()) as { ok: boolean; configured: boolean; enabled: boolean };
  expect(body.enabled).toBe(false);
  expect(body.ok).toBe(false);
  expect(body.configured).toBe(false);
});

test("GET health probe reports ok:false for the key-without-URL misconfig", async () => {
  process.env.CHAT_ENABLED = "true";
  process.env.SOVEREIGN_INFERENCE_KEY = "sov-key";
  const res = await GET();
  const body = (await res.json()) as { ok: boolean; configured: boolean; provider: unknown };
  expect(body.ok).toBe(false);
  expect(body.configured).toBe(false);
  expect(body.provider).toBeNull();
});

test("GET health probe reports the primary provider for a valid config", async () => {
  process.env.CHAT_ENABLED = "true";
  process.env.ANTHROPIC_API_KEY = "an-key";
  const res = await GET();
  const body = (await res.json()) as {
    ok: boolean;
    provider: { id: string; model: string; sovereign: boolean };
    provider_key: { probed: boolean; ok: boolean; skipped?: string };
  };
  expect(body.ok).toBe(true);
  expect(body.provider.id).toBe("anthropic");
  expect(body.provider.sovereign).toBe(false);
  expect(body.provider.model).toBe("claude-sonnet-4-6");
  // Anthropic-direct: OpenRouter probe is skipped (not primary), so ok stays true.
  expect(body.provider_key.probed).toBe(false);
  expect(body.provider_key.ok).toBe(true);
});

test("GET health probe flips ok:false when the OpenRouter key is rejected", async () => {
  process.env.CHAT_ENABLED = "true";
  process.env.OPENROUTER_API_KEY = "or-dead-key";
  delete process.env.CHAT_SKIP_PROVIDER_PROBE;
  // Inject via the module's fetch by stubbing global fetch for this test only.
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: { message: "User not found." } }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
  try {
    const res = await GET();
    const body = (await res.json()) as {
      ok: boolean;
      configured: boolean;
      provider_key: { probed: boolean; ok: boolean; status?: number };
    };
    expect(body.configured).toBe(true);
    expect(body.provider_key.probed).toBe(true);
    expect(body.provider_key.ok).toBe(false);
    expect(body.provider_key.status).toBe(403);
    expect(body.ok).toBe(false);
  } finally {
    globalThis.fetch = original;
    process.env.CHAT_SKIP_PROVIDER_PROBE = "1";
  }
});

// The health probe answered ok:true for 21 hours on 2026-09-08 while every POST
// was refused, because it only ever checked env config — the shared rate-limit
// store had gone unreachable and nothing said so. `limiter` is that missing
// signal; with no store configured it must report the honest shape and, above
// all, make no network call.
test("GET health probe reports limiter posture, and pings nothing when no store is configured", async () => {
  process.env.CHAT_ENABLED = "true";
  process.env.ANTHROPIC_API_KEY = "an-key";
  const res = await GET();
  const body = (await res.json()) as {
    ok: boolean;
    limiter: { store_configured: boolean; store_reachable: boolean; degraded: boolean };
  };
  expect(body.ok).toBe(true);
  expect(body.limiter.store_configured).toBe(false);
  expect(body.limiter.store_reachable).toBe(false);
  // Unconfigured is a steady state, not a degradation: chat runs on per-instance
  // limits by design there (local dev, self-hosting).
  expect(body.limiter.degraded).toBe(false);
});

test("corpus origin: platform deployment URL beats a spoofed x-forwarded-host", async () => {
  process.env.VERCEL_PROJECT_PRODUCTION_URL = "futuros.vercel.app";
  const req = new Request("https://futuros.xyz/api/chat", {
    method: "POST",
    headers: { "x-forwarded-host": "attacker.example", host: "attacker.example" },
  });
  expect(corpusOrigin(req)).toBe("https://futuros.vercel.app");
});

test("corpus origin: off-platform (local dev) still falls back to the request host", async () => {
  // The Host request header itself is fetch-forbidden in some runtimes, so the
  // dev fallback is exercised via x-forwarded-host (what Vite's proxy sets).
  const req = new Request("http://localhost:5173/api/chat", {
    method: "POST",
    headers: { "x-forwarded-host": "localhost:5173", "x-forwarded-proto": "http" },
  });
  expect(corpusOrigin(req)).toBe("http://localhost:5173");
});

// 2026-09-15: the auth/key probe answered 200 (the key was valid) while every
// POST 403'd with "Key limit exceeded (total limit)" — the key's spend cap was
// exhausted. A 200 is not health when `limit_remaining` is 0: the probe must
// read the body and flip ok:false so monitors page on the real outage.
test("GET health probe flips ok:false when the OpenRouter key's spend cap is exhausted", async () => {
  process.env.CHAT_ENABLED = "true";
  process.env.OPENROUTER_API_KEY = "or-capped-key";
  delete process.env.CHAT_SKIP_PROVIDER_PROBE;
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({ data: { label: "prod", limit: 100, usage: 100.42, limit_remaining: 0, is_free_tier: false } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch;
  try {
    const res = await GET();
    const body = (await res.json()) as {
      ok: boolean;
      provider_key: { probed: boolean; ok: boolean; status?: number; exhausted?: boolean; limit_remaining?: number };
    };
    expect(body.provider_key.probed).toBe(true);
    expect(body.provider_key.status).toBe(200);
    expect(body.provider_key.ok).toBe(false);
    expect(body.provider_key.exhausted).toBe(true);
    expect(body.provider_key.limit_remaining).toBe(0);
    expect(body.ok).toBe(false);
  } finally {
    globalThis.fetch = original;
    process.env.CHAT_SKIP_PROVIDER_PROBE = "1";
  }
});

test("GET health probe stays ok:true when the OpenRouter key has remaining spend (or no cap)", async () => {
  process.env.CHAT_ENABLED = "true";
  process.env.OPENROUTER_API_KEY = "or-live-key";
  delete process.env.CHAT_SKIP_PROVIDER_PROBE;
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ data: { label: "prod", limit: null, usage: 12.5, limit_remaining: null } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
  try {
    const res = await GET();
    const body = (await res.json()) as { ok: boolean; provider_key: { ok: boolean; exhausted?: boolean } };
    expect(body.provider_key.ok).toBe(true);
    expect(body.provider_key.exhausted).toBeUndefined();
    expect(body.ok).toBe(true);
  } finally {
    globalThis.fetch = original;
    process.env.CHAT_SKIP_PROVIDER_PROBE = "1";
  }
});
