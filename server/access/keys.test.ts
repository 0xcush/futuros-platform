import { describe, expect, test } from "bun:test";
import { CREDIT_COSTS, CREDIT_PACKS, packById } from "./pricing.js";
import {
  hashEmail,
  hashKey,
  isFuturosApiKeyShape,
  mintPlaintextKey,
  mintAccessKey,
  debitCredits,
  findAccessKey,
  creditOrMint,
} from "./keys.js";
import { extractApiKey, isFreeTierChatRequest, isSameOriginBrowserChat, accessEnabled } from "./auth.js";
import { parseCheckoutCompleted, verifyStripeSignature, createCheckoutSession } from "./stripe.js";
import { createHmac } from "node:crypto";

const ENV = {
  ACCESS_KEY_PEPPER: "test-pepper-not-for-prod",
  UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "tok",
};

test("pricing packs are positive USD with ascending credits", () => {
  expect(CREDIT_PACKS.length).toBe(3);
  let prev = 0;
  for (const p of CREDIT_PACKS) {
    expect(p.amount_cents).toBeGreaterThan(0);
    expect(p.credits).toBeGreaterThan(prev);
    prev = p.credits;
    expect(packById(p.id)?.id).toBe(p.id);
  }
  expect(CREDIT_COSTS.mcp_tool_call).toBe(1);
  expect(CREDIT_COSTS.chat_turn).toBeGreaterThan(CREDIT_COSTS.mcp_tool_call);
  expect(CREDIT_COSTS.chat_briefing).toBeGreaterThan(CREDIT_COSTS.chat_turn);
});

test("key shape + hashing are stable", () => {
  const k = mintPlaintextKey();
  expect(isFuturosApiKeyShape(k)).toBe(true);
  expect(isFuturosApiKeyShape("sk-bad")).toBe(false);
  expect(hashKey(k, ENV)).toBe(hashKey(k, ENV));
  expect(hashKey(k, ENV)).not.toBe(hashKey(k + "x", ENV));
  expect(hashEmail("A@B.com", ENV)).toBe(hashEmail("a@b.com", ENV));
});

test("extractApiKey reads Bearer and X-Api-Key", () => {
  const k = mintPlaintextKey();
  expect(extractApiKey(new Request("https://x", { headers: { Authorization: `Bearer ${k}` } }))).toBe(k);
  expect(extractApiKey(new Request("https://x", { headers: { "X-Api-Key": k } }))).toBe(k);
  expect(extractApiKey(new Request("https://x"))).toBeNull();
  expect(accessEnabled({ ACCESS_ENABLED: "true" })).toBe(true);
  expect(accessEnabled({})).toBe(false);
});

test("isFreeTierChatRequest needs Sec-Fetch-Site AND a matching Origin, ACCESS_ENABLED on or off", () => {
  const url = "https://futuros.xyz/api/chat";
  const fetchOnly = new Request(url, { headers: { "sec-fetch-site": "same-origin" } });
  const originOnly = new Request(url, { headers: { Origin: "https://futuros.xyz" } });
  const wrongOrigin = new Request(url, {
    headers: { "sec-fetch-site": "same-origin", Origin: "https://evil.example" },
  });
  const browser = new Request(url, {
    headers: { "sec-fetch-site": "same-origin", Origin: "https://futuros.xyz" },
  });
  for (const accessOn of [false, true]) {
    const saved = process.env.ACCESS_ENABLED;
    if (accessOn) process.env.ACCESS_ENABLED = "true";
    else delete process.env.ACCESS_ENABLED;
    try {
      expect(isFreeTierChatRequest(new Request(url))).toBe(false);
      expect(isFreeTierChatRequest(fetchOnly)).toBe(false);
      expect(isFreeTierChatRequest(originOnly)).toBe(false);
      expect(isFreeTierChatRequest(wrongOrigin)).toBe(false);
      expect(isFreeTierChatRequest(browser)).toBe(true);
    } finally {
      if (saved === undefined) delete process.env.ACCESS_ENABLED;
      else process.env.ACCESS_ENABLED = saved;
    }
  }
});

test("isSameOriginBrowserChat (conversations CSRF guard) keeps its either-header rule when ACCESS_ENABLED is off", () => {
  const req = new Request("https://futuros.xyz/api/x", { headers: { "sec-fetch-site": "same-origin" } });
  expect(isSameOriginBrowserChat(req, {})).toBe(true);
  expect(isSameOriginBrowserChat(req, { ACCESS_ENABLED: "true" })).toBe(false);
});

/** In-memory fake Upstash REST that understands SET/GET/DECRBY/INCRBY. */
function fakeRedis() {
  const store = new Map<string, string>();
  const fetchImpl = async (_url: string, init: { body?: string }) => {
    const cmd = JSON.parse(init.body || "[]") as Array<string | number>;
    const op = String(cmd[0]).toUpperCase();
    let result: unknown = null;
    if (op === "SET") {
      store.set(String(cmd[1]), String(cmd[2]));
      result = "OK";
    } else if (op === "GET") {
      result = store.has(String(cmd[1])) ? store.get(String(cmd[1]))! : null;
    } else if (op === "DECRBY") {
      const k = String(cmd[1]);
      const n = Number(store.get(k) || "0") - Number(cmd[2]);
      store.set(k, String(n));
      result = n;
    } else if (op === "INCRBY") {
      const k = String(cmd[1]);
      const n = Number(store.get(k) || "0") + Number(cmd[2]);
      store.set(k, String(n));
      result = n;
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ result }),
      text: async () => "",
    };
  };
  return { store, fetchImpl };
}

test("mint → find → debit → insufficient", async () => {
  const { fetchImpl } = fakeRedis();
  const minted = await mintAccessKey({
    email: "ops@example.com",
    credits: 5,
    pack: "starter",
    env: ENV,
    fetchImpl,
  });
  expect(minted.plaintext.startsWith("ft_live_")).toBe(true);
  const found = await findAccessKey(minted.plaintext, ENV, fetchImpl);
  expect(found?.credits).toBe(5);

  const ok = await debitCredits(minted.plaintext, 3, ENV, fetchImpl);
  expect(ok.ok).toBe(true);
  if (ok.ok) expect(ok.remaining).toBe(2);

  const fail = await debitCredits(minted.plaintext, 5, ENV, fetchImpl);
  expect(fail.ok).toBe(false);
  if (!fail.ok) expect(fail.reason).toBe("insufficient");

  const after = await findAccessKey(minted.plaintext, ENV, fetchImpl);
  expect(after?.credits).toBe(2);
});

test("creditOrMint tops up same email and is idempotent on session", async () => {
  const { fetchImpl } = fakeRedis();
  const first = await creditOrMint({
    email: "ops@example.com",
    credits: 300,
    pack: "starter",
    sessionId: "cs_1",
    env: ENV,
    fetchImpl,
  });
  expect(first.minted).toBe(true);
  expect(first.plaintext).toBeTruthy();

  const top = await creditOrMint({
    email: "ops@example.com",
    credits: 300,
    pack: "starter",
    sessionId: "cs_2",
    env: ENV,
    fetchImpl,
  });
  expect(top.minted).toBe(false);
  expect(top.plaintext).toBeNull();
  expect(top.credits).toBe(600);

  const again = await creditOrMint({
    email: "ops@example.com",
    credits: 300,
    pack: "starter",
    sessionId: "cs_2",
    env: ENV,
    fetchImpl,
  });
  expect(again.credits).toBe(600);
});

test("verifyStripeSignature accepts a valid v1 header", () => {
  const secret = "whsec_test";
  const body = '{"id":"evt_1"}';
  const ts = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
  expect(verifyStripeSignature(body, `t=${ts},v1=${v1}`, secret)).toBe(true);
  expect(verifyStripeSignature(body, `t=${ts},v1=dead`, secret)).toBe(false);
});

test("parseCheckoutCompleted extracts pack + email", () => {
  const parsed = parseCheckoutCompleted({
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test",
        payment_status: "paid",
        customer_email: "a@b.com",
        metadata: { pack: "builder", credits: "1200" },
      },
    },
  });
  expect(parsed).toEqual({ id: "cs_test", email: "a@b.com", pack: "builder", credits: 1200 });
});

test("createCheckoutSession posts form-encoded line items", async () => {
  let saw = "";
  const res = await createCheckoutSession({
    pack: CREDIT_PACKS[0],
    email: "a@b.com",
    successUrl: "https://futuros.xyz/acceso?ok=1",
    cancelUrl: "https://futuros.xyz/acceso",
    env: { secretKey: "sk_test" },
    fetchImpl: async (_u, init) => {
      saw = init.body || "";
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: "cs_x", url: "https://checkout.stripe.com/x" }),
        text: async () => "",
      };
    },
  });
  expect(res.ok).toBe(true);
  expect(saw).toContain("mode=payment");
  expect(saw).toContain("unit_amount%5D=2900");
  expect(saw).toContain("metadata%5Bpack%5D=starter");
});
