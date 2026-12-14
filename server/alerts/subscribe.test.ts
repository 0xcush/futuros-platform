// Unit tests for the self-serve subscription core — pure validation, localized
// message building, and the Mailgun POST shape (injected fetch, no network) —
// plus transport-level anti-email-bomb gates on the Vercel POST handler:
// the cross-instance per-ADDRESS cap (primary; survives IP rotation across
// serverless instances) and the aggregate/global send ceiling.

import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import {
  validateSubscription,
  readMailgunEnv,
  mailgunConfigured,
  buildMessages,
  sendMailgun,
  addressSendAllowed,
  resetAddressLimiter,
  canonicalEmail,
} from "./subscribe.js";
import { POST } from "../../api/alerts-subscribe.js";
import { resetDefaultLimiter } from "../http/rate-limit.js";

test("validateSubscription normalizes a good body", () => {
  const r = validateSubscription({ email: "  Ada@Example.COM ", country: "bra", parameter: "salud", lang: "en" });
  expect(r.ok).toBe(true);
  if (r.ok) {
    expect(r.sub.email).toBe("ada@example.com");
    expect(r.sub.country).toBe("BRA");
    expect(r.sub.parameter).toBe("salud");
    expect(r.sub.lang).toBe("en");
  }
});

test("optional country/parameter default to null (all), lang defaults to es", () => {
  const r = validateSubscription({ email: "x@y.io" });
  expect(r.ok).toBe(true);
  if (r.ok) {
    expect(r.sub.country).toBeNull();
    expect(r.sub.parameter).toBeNull();
    expect(r.sub.lang).toBe("es");
  }
});

test("rejects a missing/invalid email and bogus fields", () => {
  expect(validateSubscription({}).ok).toBe(false);
  expect(validateSubscription({ email: "not-an-email" }).ok).toBe(false);
  const r = validateSubscription({ email: "x@y.io", country: "Brazil", parameter: "BAD SLUG" });
  expect(r.ok).toBe(true);
  if (r.ok) {
    expect(r.sub.country).toBeNull(); // "Brazil" is not ISO3 → dropped, not guessed
    expect(r.sub.parameter).toBeNull();
  }
});

test("mailgunConfigured needs apiKey + domain + from", () => {
  expect(mailgunConfigured(readMailgunEnv({}))).toBe(false);
  expect(mailgunConfigured(readMailgunEnv({ MAILGUN_API_KEY: "k", MAILGUN_DOMAIN: "d" }))).toBe(false);
  expect(mailgunConfigured(readMailgunEnv({ MAILGUN_API_KEY: "k", MAILGUN_DOMAIN: "d", MAILGUN_FROM: "f@d" }))).toBe(true);
});

test("buildMessages localizes the confirmation and includes the scope", () => {
  const { confirm, notify } = buildMessages({ email: "a@b.io", country: "PRY", parameter: "educacion", lang: "es" }, "inbox@futuros.xyz");
  expect(confirm.to).toBe("a@b.io");
  expect(confirm.subject).toContain("Futuros");
  expect(confirm.text).toContain("educacion");
  expect(confirm.text).toContain("PRY");
  // honest: it does NOT promise per-topic filtering
  expect(confirm.text.toLowerCase()).toContain("regional");
  expect(notify?.to).toBe("inbox@futuros.xyz");
  expect(notify?.text).toContain("a@b.io");
});

test("buildMessages omits the notify when no inbox is set", () => {
  const { notify } = buildMessages({ email: "a@b.io", country: null, parameter: null, lang: "en" });
  expect(notify).toBeUndefined();
});

test("sendMailgun POSTs form-encoded with Basic auth to the messages endpoint", async () => {
  const calls: Array<{ url: string; init: any }> = [];
  const fakeFetch = async (url: string, init: any) => { calls.push({ url, init }); return { ok: true, status: 200 }; };
  const res = await sendMailgun(
    { apiKey: "key-123", domain: "mg.futuros.xyz", from: "Futuros <no-reply@futuros.xyz>" },
    { to: "a@b.io", subject: "hi", text: "body" },
    fakeFetch as never,
  );
  expect(res.ok).toBe(true);
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("https://api.mailgun.net/v3/mg.futuros.xyz/messages");
  expect(calls[0].init.method).toBe("POST");
  expect(calls[0].init.headers.Authorization).toBe("Basic " + btoa("api:key-123"));
  expect(calls[0].init.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
  expect(calls[0].init.body).toContain("to=a%40b.io");
  expect(calls[0].init.body).toContain("subject=hi");
});

test("addressSendAllowed (in-memory backstop) caps per-address sends and recovers after the window", () => {
  resetAddressLimiter();
  const t0 = 1_000_000;
  expect(addressSendAllowed("v@x.io", t0).allowed).toBe(true);
  expect(addressSendAllowed("V@X.IO ", t0).allowed).toBe(true); // normalized to same key
  expect(addressSendAllowed("v@x.io", t0).allowed).toBe(true);
  const fourth = addressSendAllowed("v@x.io", t0);
  expect(fourth.allowed).toBe(false);
  expect(fourth.retryAfter).toBeGreaterThan(0);
  // window elapsed → allowed again
  expect(addressSendAllowed("v@x.io", t0 + 60 * 60 * 1000 + 1).allowed).toBe(true);
  resetAddressLimiter();
});

// ---- Transport gates on the Vercel POST handler ------------------------------------
// These exercise api/alerts-subscribe.ts end-to-end with Mailgun's fetch stubbed.
// TRUST_PROXY_HEADERS=1 lets the test rotate x-real-ip like an IP-rotating attacker;
// no Upstash env is set, so `rateLimit` runs its in-memory path — the point under
// test is that the per-address and global gates use the CROSS-INSTANCE helper keys,
// not the per-instance Map.
describe("POST /api/alerts-subscribe anti-email-bomb gates", () => {
  const realFetch = globalThis.fetch;
  const ENV_KEYS = [
    "MAILGUN_API_KEY",
    "MAILGUN_DOMAIN",
    "MAILGUN_FROM",
    "MAILGUN_NOTIFY",
    "ALERTS_NOTIFY_EMAIL",
    "TRUST_PROXY_HEADERS",
  ] as const;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of ENV_KEYS) saved[k] = process.env[k];
    process.env.MAILGUN_API_KEY = "k";
    process.env.MAILGUN_DOMAIN = "mg.test";
    process.env.MAILGUN_FROM = "Futuros <no-reply@test>";
    delete process.env.MAILGUN_NOTIFY;
    delete process.env.ALERTS_NOTIFY_EMAIL;
    process.env.TRUST_PROXY_HEADERS = "1";
    globalThis.fetch = (async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
    resetDefaultLimiter();
    resetAddressLimiter();
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k]!;
    }
    resetDefaultLimiter();
    resetAddressLimiter();
  });

  const post = (ip: string, email: string) =>
    POST(
      new Request("https://futuros.xyz/api/alerts-subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-real-ip": ip },
        body: JSON.stringify({ email }),
      }),
    );

  test("per-ADDRESS cap holds under IP rotation (3/h per address via rateLimit)", async () => {
    for (let i = 1; i <= 3; i++) {
      expect((await post(`10.0.0.${i}`, "victim@example.com")).status).toBe(200);
    }
    // 4th confirmation to the SAME inbox from yet another IP → limited.
    const res = await post("10.0.0.99", "victim@example.com");
    expect(res.status).toBe(429);
    const body = (await res.json()) as { reason: string; retry_after: number };
    expect(body.reason).toBe("rate_limited");
    expect(body.retry_after).toBeGreaterThan(0);
    // A different address from a fresh IP is unaffected (legitimate users preserved).
    expect((await post("10.0.1.1", "other@example.com")).status).toBe(200);
  });

  test("global ceiling caps aggregate sends across distinct IPs AND distinct addresses", async () => {
    for (let i = 0; i < 100; i++) {
      const ip = `10.20.${(i >> 8) & 255}.${i & 255}`; // one fresh IP per request
      expect((await post(ip, `u${i}@example.com`)).status).toBe(200);
    }
    // 101st send in the window — fresh IP, fresh address — hits the global ceiling.
    const res = await post("10.21.0.1", "u-final@example.com");
    expect(res.status).toBe(429);
    expect(((await res.json()) as { reason: string }).reason).toBe("rate_limited");
  });
});

// ---- Rate-limit KEY hygiene: no PII in the store, no sub-addressing bypass ----------
// Two defects in one line. (1) The per-address cap was keyed on the raw address, so
// every subscriber's email was written verbatim into the Upstash keyspace — a store
// shared by every endpoint whose premise is that it holds no PII. (2) The same cap was
// walked past with `victim+1@`, `victim+2@`, … which all reach ONE inbox. The fix keys
// on an HMAC of the CANONICAL address; what we store, send and echo back is unchanged.

test("canonicalEmail folds +tag and case, and only for keying", () => {
  expect(canonicalEmail("Victim+1@Example.COM")).toBe("victim@example.com");
  expect(canonicalEmail("victim+anything+else@example.com")).toBe("victim@example.com");
  expect(canonicalEmail("  victim@example.com  ")).toBe("victim@example.com");
  // Dots are NOT folded: `a.b@` ≡ `ab@` is a Google convention, not an email rule —
  // folding it everywhere would merge distinct mailboxes on every other provider.
  expect(canonicalEmail("a.b@example.com")).toBe("a.b@example.com");
  // A leading '+' has no tag to strip; truncating it would fold unrelated mailboxes.
  expect(canonicalEmail("+tag@example.com")).toBe("+tag@example.com");
  // Distinct inboxes stay distinct.
  expect(canonicalEmail("other@example.com")).not.toBe(canonicalEmail("victim@example.com"));
});

describe("POST /api/alerts-subscribe address-key hygiene", () => {
  const realFetch = globalThis.fetch;
  const ENV_KEYS = [
    "MAILGUN_API_KEY",
    "MAILGUN_DOMAIN",
    "MAILGUN_FROM",
    "MAILGUN_NOTIFY",
    "ALERTS_NOTIFY_EMAIL",
    "TRUST_PROXY_HEADERS",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
    "KV_REST_API_URL",
    "KV_REST_API_TOKEN",
    "RATE_LIMIT_KEY_SALT",
    "TRUST_ID_SALT",
  ] as const;
  const saved: Record<string, string | undefined> = {};
  let mailgunBodies: string[] = [];
  let storeCommands: unknown[][] = [];

  beforeEach(() => {
    for (const k of ENV_KEYS) saved[k] = process.env[k];
    process.env.MAILGUN_API_KEY = "k";
    process.env.MAILGUN_DOMAIN = "mg.test";
    process.env.MAILGUN_FROM = "Futuros <no-reply@test>";
    delete process.env.MAILGUN_NOTIFY;
    delete process.env.ALERTS_NOTIFY_EMAIL;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    process.env.TRUST_PROXY_HEADERS = "1";
    mailgunBodies = [];
    storeCommands = [];
    // One stub for both outbound calls: the Upstash pipeline (never limited — the
    // point under test is the KEY, not the verdict) and the Mailgun send.
    globalThis.fetch = (async (url: string, init: { body: string }) => {
      if (String(url).includes("/pipeline")) {
        const cmds = JSON.parse(init.body) as unknown[][];
        storeCommands.push(...cmds);
        return { ok: true, status: 200, json: async () => cmds.map(() => ({ result: 1 })) };
      }
      mailgunBodies.push(init.body);
      return { ok: true, status: 200 };
    }) as unknown as typeof fetch;
    resetDefaultLimiter();
    resetAddressLimiter();
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k]!;
    }
    resetDefaultLimiter();
    resetAddressLimiter();
  });

  const post = (ip: string, email: string) =>
    POST(
      new Request("https://futuros.xyz/api/alerts-subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-real-ip": ip },
        body: JSON.stringify({ email }),
      }),
    );

  test("sub-addressed variants all charge the SAME inbox's cap", async () => {
    for (let i = 1; i <= 3; i++) {
      expect((await post(`10.30.0.${i}`, `victim+${i}@example.com`)).status).toBe(200);
    }
    // A 4th tag from a 4th IP is the same victim inbox → limited.
    const res = await post("10.30.0.99", "victim+4@example.com");
    expect(res.status).toBe(429);
    expect(((await res.json()) as { reason: string }).reason).toBe("rate_limited");
    // A genuinely different mailbox on the same domain is untouched.
    expect((await post("10.30.1.1", "someone-else@example.com")).status).toBe(200);
  });

  test("the store never sees the address: keys are opaque digests, the EMAIL still is not", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://store.test";
    process.env.UPSTASH_REDIS_REST_TOKEN = "t";
    process.env.RATE_LIMIT_KEY_SALT = "operator-secret";
    expect((await post("10.31.0.1", "Victim+Tag@Example.com")).status).toBe(200);

    const keys = storeCommands.map((c) => String(c[1]));
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      expect(k).not.toContain("victim");
      expect(k).not.toContain("example.com");
    }
    const addrKey = keys.find((k) => k.startsWith("rl:alerts-subscribe-addr:"));
    expect(addrKey).toMatch(/^rl:alerts-subscribe-addr:[0-9a-f]{32}$/);

    // Keying only: the confirmation still goes to the address the user typed, tag
    // intact — canonicalization must never reach delivery.
    expect(mailgunBodies.join("|")).toContain(encodeURIComponent("victim+tag@example.com"));
  });

  test("an UNSET key salt degrades to the public default, it does not 500 the endpoint", async () => {
    // createHmac throws on an undefined key: reading two optional env vars without a
    // literal fallback would make every subscribe fail wherever no salt is configured.
    delete process.env.RATE_LIMIT_KEY_SALT;
    delete process.env.TRUST_ID_SALT;
    expect((await post("10.32.0.1", "nosalt@example.com")).status).toBe(200);
  });
});
