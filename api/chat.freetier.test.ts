// Forged same-origin headers from a script must land on the FREE tier's limits:
// the per-IP window still applies (never unlimited), and no paid key is debited
// or required (never the paid tier). Headers are a routing hint, not auth.

import { test, expect, beforeEach, afterEach } from "bun:test";
import { POST, chatDeps } from "./chat.js";
import { resetDefaultLimiter } from "../server/http/rate-limit.js";

const KEYS = [
  "CHAT_ENABLED", "CHAT_SKIP_PROVIDER_PROBE", "OPENROUTER_API_KEY", "ACCESS_ENABLED",
  "SOVEREIGN_INFERENCE_URL", "SOVEREIGN_INFERENCE_KEY", "ANTHROPIC_API_KEY",
  "KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN",
  "DATABASE_URL", "DATABASE_URL_UNPOOLED",
];
let saved: Record<string, string | undefined>;
const realRun = chatDeps.run;
let runs = 0;

beforeEach(() => {
  saved = {};
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  process.env.CHAT_ENABLED = "true";
  process.env.CHAT_SKIP_PROVIDER_PROBE = "1";
  process.env.OPENROUTER_API_KEY = "test-key";
  resetDefaultLimiter();
  runs = 0;
  chatDeps.run = (async () => {
    runs++;
    return new ReadableStream({ start: (c) => c.close() });
  }) as unknown as typeof chatDeps.run;
});
afterEach(() => {
  chatDeps.run = realRun;
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetDefaultLimiter();
});

const forged = () =>
  new Request("https://futuros.xyz/api/chat", {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin", origin: "https://futuros.xyz" },
    body: JSON.stringify({ messages: [{ role: "user", content: "hola" }] }),
  });

for (const accessOn of [false, true]) {
  test(`forged same-origin headers hit the free per-IP limit (ACCESS_ENABLED=${accessOn})`, async () => {
    if (accessOn) process.env.ACCESS_ENABLED = "true";
    let limited = 0;
    for (let i = 0; i < 30; i++) {
      const text = await (await POST(forged())).text();
      if (text.includes("rate_limited")) limited++;
    }
    expect(limited).toBeGreaterThan(0);
    expect(runs).toBeLessThanOrEqual(20);
  });
}
