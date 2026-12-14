// Delivery: PostHog capture shape (no raw IP), ops-alert fan-out, gating.

import { test, expect } from "bun:test";
import {
  captureFlag,
  alertFlag,
  hashIp,
  shouldDeliver,
  takeAlertBudget,
  type ScrapeEvent,
} from "./emit.js";
import { resetDefaultLimiter } from "../http/rate-limit.js";
import { ZERO_COUNTS } from "./store.js";

function event(): ScrapeEvent {
  return {
    flag: { flag: "ai_copy", severity: "alert", reason: "page sweep + mcp dump" },
    ip: "203.0.113.7",
    ipHash: "abcd1234abcd1234",
    uaCls: "tool",
    agent: "python-requests",
    ua: "python-requests/2.32.0",
    pathCls: "mcp",
    path: "/api/mcp",
    counts: { ...ZERO_COUNTS, pages: 25, mcp: 10, tripwire: 1 },
    fingerprint: [],
    windowStart: 1_700_000_000_000,
  };
}

function captureFetch() {
  const calls: { url: string; body: string }[] = [];
  const fetchImpl = async (url: string, init: { body?: unknown }) => {
    calls.push({ url, body: String(init.body ?? "") });
    return { ok: true, status: 200 };
  };
  return { calls, fetchImpl };
}

test("hashIp is stable per salt and never the raw ip", async () => {
  const a = await hashIp("203.0.113.7", {});
  const b = await hashIp("203.0.113.7", {});
  const salted = await hashIp("203.0.113.7", { SCRAPE_HASH_SALT: "s3cret" });
  expect(a).toBe(b);
  expect(a).toHaveLength(16);
  expect(a).not.toBe(salted);
  expect(a).not.toContain("203");
});

test("hashIp refuses the public default salt in production, keeps it in dev", async () => {
  // Dev/preview: the committed salt is fine — nothing is delivered off-box.
  expect(await hashIp("203.0.113.7", { VERCEL_ENV: "preview" })).toHaveLength(16);
  // Production without SCRAPE_HASH_SALT: no hash at all rather than a hash
  // anyone with the repo can reverse (2^32 IPv4 preimages).
  expect(await hashIp("203.0.113.7", { VERCEL_ENV: "production" })).toBe("");
  // Production WITH a salt: normal pseudonymous join key.
  const salted = await hashIp("203.0.113.7", {
    VERCEL_ENV: "production",
    SCRAPE_HASH_SALT: "s3cret",
  });
  expect(salted).toHaveLength(16);
  expect(salted).toBe(await hashIp("203.0.113.7", { SCRAPE_HASH_SALT: "s3cret" }));
});

test("captureFlag omits ip_hash entirely when there is no salted hash", async () => {
  const { calls, fetchImpl } = captureFetch();
  await captureFlag({ ...event(), ipHash: "" }, {}, fetchImpl);
  const body = JSON.parse(calls[0]!.body) as {
    distinct_id: string;
    properties: Record<string, unknown>;
  };
  // The detection itself still ships — losing the record would blind the
  // documented triage surface — but nothing looks like a per-client id.
  expect(body.properties.flag).toBe("ai_copy");
  expect(body.properties.pages).toBe(25);
  expect("ip_hash" in body.properties).toBe(false);
  expect(body.distinct_id).toBe("scrape:unsalted");
  expect(calls[0]!.body).not.toContain("203.0.113.7");
});

test("captureFlag posts a scrape_flag event with hash, no raw IP, no person profile", async () => {
  const { calls, fetchImpl } = captureFetch();
  await captureFlag(event(), {}, fetchImpl);
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toBe("https://us.i.posthog.com/capture/");
  const body = JSON.parse(calls[0]!.body) as {
    event: string;
    distinct_id: string;
    properties: Record<string, unknown>;
  };
  expect(body.event).toBe("scrape_flag");
  expect(body.distinct_id).toBe("scrape:abcd1234abcd1234");
  expect(body.properties.$process_person_profile).toBe(false);
  expect(body.properties.flag).toBe("ai_copy");
  expect(body.properties.pages).toBe(25);
  expect(body.properties.tripwire_hits).toBe(1);
  expect(calls[0]!.body).not.toContain("203.0.113.7"); // raw IP never reaches PostHog
});

test("captureFlag honors host/key overrides and never throws on network failure", async () => {
  const { calls, fetchImpl } = captureFetch();
  await captureFlag(event(), { SCRAPE_POSTHOG_HOST: "https://eu.i.posthog.com/", SCRAPE_POSTHOG_KEY: "phc_x" }, fetchImpl);
  expect(calls[0]!.url).toBe("https://eu.i.posthog.com/capture/");
  expect(JSON.parse(calls[0]!.body).api_key).toBe("phc_x");

  const failing = async () => {
    throw new Error("offline");
  };
  await captureFlag(event(), {}, failing as never); // must resolve, not reject
});

test("alertFlag fans out to every webhook and to Mailgun when configured", async () => {
  const { calls, fetchImpl } = captureFetch();
  await alertFlag(
    event(),
    {
      ALERTS_WEBHOOKS: "https://hook.one/a, https://hook.two/b",
      MAILGUN_API_KEY: "key",
      MAILGUN_DOMAIN: "mg.futuros.xyz",
      MAILGUN_FROM: "Futuros <alerts@mg.futuros.xyz>",
      ALERTS_NOTIFY_EMAIL: "ops@futuros.xyz",
    },
    fetchImpl,
  );
  const urls = calls.map((c) => c.url).sort();
  expect(urls).toEqual([
    "https://api.mailgun.net/v3/mg.futuros.xyz/messages",
    "https://hook.one/a",
    "https://hook.two/b",
  ]);
  const hookBody = JSON.parse(calls.find((c) => c.url === "https://hook.one/a")!.body) as Record<string, unknown>;
  expect(hookBody.source).toBe("futuros-scrape");
  expect(hookBody.ip).toBe("203.0.113.7"); // ops channels DO get the raw IP
  const mail = calls.find((c) => c.url.includes("mailgun"))!.body;
  expect(mail).toContain("ai_copy");
  expect(new URLSearchParams(mail).get("text")).toContain("tripwire=1"); // form-encoded, so decode first
});

test("alertFlag names the missing salt instead of printing an empty hash", async () => {
  const { calls, fetchImpl } = captureFetch();
  await alertFlag({ ...event(), ipHash: "" }, { ALERTS_WEBHOOKS: "https://hook.one/a" }, fetchImpl);
  const body = JSON.parse(calls[0]!.body) as Record<string, unknown>;
  expect(body.ip).toBe("203.0.113.7"); // ops channels still get the raw IP
  expect(body.ip_hash).toBeNull();
});

/** Force the in-memory limiter (rateLimit reads the store from process.env
 *  directly, so a configured KV would send these counts over the network). */
async function onMemoryLimiter(fn: () => Promise<void>): Promise<void> {
  const keys = ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
  const saved: Record<string, string | undefined> = {};
  for (const k of keys) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  resetDefaultLimiter();
  try {
    await fn();
  } finally {
    resetDefaultLimiter();
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test("takeAlertBudget sheds the push leg past the hourly ceiling", async () => {
  // Per-IP dedup bounds one scraper; this bounds a rotating-IP flood turning
  // our own tripwire into a mail-bomb aimed at the operator.
  await onMemoryLimiter(async () => {
    const env = { SCRAPE_ALERT_MAX_PER_HOUR: "3" };
    expect(await takeAlertBudget(env)).toBe(true);
    expect(await takeAlertBudget(env)).toBe(true);
    expect(await takeAlertBudget(env)).toBe(true);
    expect(await takeAlertBudget(env)).toBe(false); // 4th in the window is shed
    expect(await takeAlertBudget(env)).toBe(false);
  });
});

test("takeAlertBudget falls back to the default ceiling on a junk override", async () => {
  await onMemoryLimiter(async () => {
    // 0/negative/garbage must not silence alerts altogether.
    expect(await takeAlertBudget({ SCRAPE_ALERT_MAX_PER_HOUR: "0" })).toBe(true);
    expect(await takeAlertBudget({ SCRAPE_ALERT_MAX_PER_HOUR: "abc" })).toBe(true);
    expect(await takeAlertBudget({})).toBe(true);
  });
});

test("alertFlag with nothing configured is a quiet no-op", async () => {
  const { calls, fetchImpl } = captureFetch();
  await alertFlag(event(), {}, fetchImpl);
  expect(calls).toEqual([]);
});

test("shouldDeliver: requires SCRAPE_WRITE_ENABLED=true and production", () => {
  expect(shouldDeliver({ VERCEL_ENV: "production", SCRAPE_WRITE_ENABLED: "true" })).toBe(true);
  expect(shouldDeliver({ VERCEL_ENV: "production" })).toBe(false); // observe-only
  expect(shouldDeliver({ VERCEL_ENV: "preview", SCRAPE_WRITE_ENABLED: "true" })).toBe(false);
  expect(shouldDeliver({})).toBe(false);
  expect(shouldDeliver({ VERCEL_ENV: "production", SCRAPE_WRITE_ENABLED: "true", SCRAPE_OBS_DISABLED: "1" })).toBe(false);
});
