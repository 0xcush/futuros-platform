import { describe, expect, test } from "bun:test";
import { gateAccountKey, type KeyAuth } from "./key-gate.js";

const KEY = "ft_live_" + "a".repeat(48);
const auth = (valid = true, deleted = false): KeyAuth => ({
  verifier: { verify: async () => (valid ? { valid: true, error: null, key: { id: "k1", referenceId: "u_1", name: null } } : { valid: false, error: { code: "KEY_NOT_FOUND" }, key: null }) },
  store: { userDeleted: async () => deleted },
});
const req = (headers: Record<string, string> = {}) => new Request("https://futuros.xyz/api/mcp", { method: "POST", headers });

describe("gateAccountKey", () => {
  test("required and absent → 401 api_key_required with the caller's headers (CORS)", async () => {
    const g = await gateAccountKey(req(), { required: true, auth: async () => auth(), headers: { "Access-Control-Allow-Origin": "*" } });
    expect(g.kind).toBe("deny");
    if (g.kind !== "deny") return;
    expect(g.response.status).toBe(401);
    expect(await g.response.json()).toEqual({ error: "api_key_required" });
    expect(g.response.headers.get("access-control-allow-origin")).toBe("*");
  });
  test("not required and absent → none (the session / pre-feature path is untouched)", async () => {
    expect(await gateAccountKey(req(), { required: false, auth: async () => auth() })).toEqual({ kind: "none" });
  });
  test("a valid key identifies its owner; Bearer and X-Api-Key both work", async () => {
    for (const h of [{ authorization: `Bearer ${KEY}` }, { "x-api-key": KEY }]) {
      expect(await gateAccountKey(req(h), { required: true, auth: async () => auth() })).toEqual({ kind: "key", userId: "u_1", keyId: "k1" });
    }
  });
  test("invalid key and deleted owner → 401 invalid_api_key, even when keys are optional", async () => {
    for (const a of [auth(false), auth(true, true)]) {
      const g = await gateAccountKey(req({ authorization: `Bearer ${KEY}` }), { required: false, auth: async () => a });
      expect(g.kind).toBe("deny");
      if (g.kind === "deny") expect(await g.response.json()).toEqual({ error: "invalid_api_key" });
    }
  });
  test("the verifier backend failing is a 503, never a pass", async () => {
    const g = await gateAccountKey(req({ authorization: `Bearer ${KEY}` }), { required: true, auth: async () => Promise.reject(new Error("db down")) });
    expect(g.kind).toBe("deny");
    if (g.kind === "deny") expect(g.response.status).toBe(503);
  });
});
