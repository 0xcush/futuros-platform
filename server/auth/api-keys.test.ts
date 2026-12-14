import { describe, expect, test } from "bun:test";
import {
  keyFailureResponse,
  parseCreateKeyBody,
  verifyKeyString,
  verifyPresentedKey,
  type ApiKeyVerifier,
  type VerifyApiKeyResult,
} from "./api-keys.js";
import { apiKeyMaxPerMinute } from "./machine-credentials.js";

const GOOD = "ft_live_" + "a".repeat(48);
const VALID: VerifyApiKeyResult = { valid: true, error: null, key: { id: "k_1", referenceId: "u_1", name: "ci" } };
const verifier = (r: VerifyApiKeyResult, calls: string[] = []): ApiKeyVerifier => ({
  verify: async (k) => (calls.push(k), r),
});
const alive = { userDeleted: async () => false };

describe("verifyKeyString", () => {
  test("missing key → 401 missing without calling the verifier", async () => {
    const calls: string[] = [];
    expect(await verifyKeyString(null, { verifier: verifier(VALID, calls) })).toEqual({ ok: false, status: 401, code: "missing" });
    expect(calls).toHaveLength(0);
  });
  test("valid key → owner is the plugin's referenceId", async () => {
    expect(await verifyKeyString(GOOD, { verifier: verifier(VALID), store: alive })).toEqual({ ok: true, userId: "u_1", keyId: "k_1", name: "ci" });
  });
  test("invalid / expired / disabled / not found all read as invalid", async () => {
    for (const code of ["INVALID_API_KEY", "KEY_EXPIRED", "KEY_DISABLED", "KEY_NOT_FOUND"]) {
      const r = await verifyKeyString(GOOD, { verifier: verifier({ valid: false, error: { code }, key: null }), store: alive });
      expect(r).toEqual({ ok: false, status: 401, code: "invalid" });
    }
  });
  test("a key whose owner is deleted is invalid even though the plugin says valid", async () => {
    const r = await verifyKeyString(GOOD, { verifier: verifier(VALID), store: { userDeleted: async (id) => id === "u_1" } });
    expect(r).toEqual({ ok: false, status: 401, code: "invalid" });
  });
  test("verifier or owner lookup failure → 503, never ok", async () => {
    expect(await verifyKeyString(GOOD, { verifier: { verify: async () => Promise.reject(new Error("down")) } })).toEqual({ ok: false, status: 503, code: "unavailable" });
    const r = await verifyKeyString(GOOD, { verifier: verifier(VALID), store: { userDeleted: async () => Promise.reject(new Error("down")) } });
    expect(r).toMatchObject({ ok: false, status: 503 });
  });
});

describe("verifyPresentedKey (the credential extractor)", () => {
  test("Bearer (any case), trailing space and X-Api-Key are read; non-ft_live shapes never reach the verifier", async () => {
    const calls: string[] = [];
    const deps = { verifier: verifier(VALID, calls), store: alive };
    for (const h of [{ authorization: `Bearer ${GOOD}` }, { authorization: `bearer ${GOOD}  ` }, { "x-api-key": GOOD }]) {
      expect((await verifyPresentedKey(new Request("https://x", { headers: h }), deps)).ok).toBe(true);
    }
    const bad = await verifyPresentedKey(new Request("https://x", { headers: { authorization: "Bearer sk_other_123" } }), deps);
    expect(bad).toEqual({ ok: false, status: 401, code: "missing" });
    expect(calls).toHaveLength(3);
  });
});

test("keyFailureResponse: 401 carries WWW-Authenticate, 503 Retry-After, extra headers pass through", async () => {
  const r401 = keyFailureResponse({ ok: false, status: 401, code: "invalid" }, { "Access-Control-Allow-Origin": "*" });
  expect(r401.headers.get("www-authenticate")).toBe("Bearer");
  expect(r401.headers.get("access-control-allow-origin")).toBe("*");
  expect(await r401.json()).toEqual({ error: "invalid_api_key" });
  expect(keyFailureResponse({ ok: false, status: 503, code: "unavailable" }).headers.get("retry-after")).toBe("30");
});

test("parseCreateKeyBody: name 1..60, expiry only from the fixed choices", () => {
  expect(parseCreateKeyBody({ name: "  CI runner " })).toEqual({ name: "CI runner", expiresInSeconds: null });
  expect(parseCreateKeyBody({ name: "x", expiresInDays: 90 })).toEqual({ name: "x", expiresInSeconds: 90 * 86_400 });
  for (const bad of [{ name: "x", expiresInDays: 7 }, { name: "" }, { name: "a".repeat(61) }, null]) expect(parseCreateKeyBody(bad)).toBeNull();
});

test("apiKeyMaxPerMinute: 600 by default, env lever, garbage ignored", () => {
  expect(apiKeyMaxPerMinute({})).toBe(600);
  expect(apiKeyMaxPerMinute({ API_KEY_MAX_PER_MINUTE: "120" })).toBe(120);
  expect(apiKeyMaxPerMinute({ API_KEY_MAX_PER_MINUTE: "-5" })).toBe(600);
  expect(apiKeyMaxPerMinute({ API_KEY_MAX_PER_MINUTE: "lots" })).toBe(600);
});
