import { describe, expect, test } from "bun:test";
import { AUTH_INTERNAL_HEADER, authInternalHeaders, isAuthInternalRequest } from "./internal-secret.js";
import { handleMachineVerify, parseVerifyBody, type MachineVerifyDeps } from "./machine-verify-handler.js";
import { INTERNAL_HEADER } from "../scrape/internal.js";
import { ENV } from "./testing/http.js";

const KEY = "ft_live_" + "a".repeat(48);

function deps(over: Partial<MachineVerifyDeps> = {}): MachineVerifyDeps & { touched: string[] } {
  const touched: string[] = [];
  return {
    env: ENV,
    verifier: {
      verify: async (k) =>
        k === KEY
          ? { valid: true, error: null, key: { id: "k1", referenceId: "u_1", name: null } }
          : { valid: false, error: { code: "INVALID_API_KEY" }, key: null },
    },
    keys: { userDeleted: async () => false, touch: async (id) => void touched.push(id) },
    embeds: { findByHash: async () => null, userDeleted: async () => false },
    now: () => new Date(),
    touched,
    ...over,
  };
}

const call = (headers: Record<string, string>, body: unknown = { kind: "api_key", value: KEY, path: "/api/v1/x" }, method = "POST") =>
  new Request("https://futuros.xyz/api/machine-verify", { method, headers: { "content-type": "application/json", ...headers }, body: method === "POST" ? JSON.stringify(body) : undefined });

describe("/api/machine-verify authentication", () => {
  test("without the internal secret → 401, whatever else the request carries", async () => {
    const d = deps();
    expect((await handleMachineVerify(call({}), d)).status).toBe(401);
    expect((await handleMachineVerify(call({ [AUTH_INTERNAL_HEADER]: "wrong-secret-wrong-secret" }), d)).status).toBe(401);
    // The scrape observer's exemption header (even with the right token value) is NOT this secret.
    expect((await handleMachineVerify(call({ [INTERNAL_HEADER]: "1" }), d)).status).toBe(401);
    expect((await handleMachineVerify(call({ [INTERNAL_HEADER]: ENV.AUTH_INTERNAL_SECRET }), d)).status).toBe(401);
    expect(d.touched).toHaveLength(0);
  });

  test("a deployment with no (or a too short) AUTH_INTERNAL_SECRET accepts nothing, not even an empty header", async () => {
    for (const secret of [undefined, "", "short"]) {
      const env = { ...ENV, AUTH_INTERNAL_SECRET: secret };
      const r = await handleMachineVerify(call({ [AUTH_INTERNAL_HEADER]: secret ?? "" }), deps({ env }));
      expect(r.status).toBe(401);
    }
  });

  test("the secret compare is constant-time shaped (digest equality), and only the exact secret passes", () => {
    const headers = (v: string) => new Headers({ [AUTH_INTERNAL_HEADER]: v });
    expect(isAuthInternalRequest(headers(ENV.AUTH_INTERNAL_SECRET), ENV)).toBe(true);
    expect(isAuthInternalRequest(headers(ENV.AUTH_INTERNAL_SECRET + "x"), ENV)).toBe(false);
    expect(isAuthInternalRequest(headers(ENV.AUTH_INTERNAL_SECRET.slice(0, -1)), ENV)).toBe(false);
    expect(authInternalHeaders({})).toEqual({});
  });

  test("GET → 405; configured-but-no-database → 503", async () => {
    const hdr = authInternalHeaders(ENV);
    expect((await handleMachineVerify(call(hdr, null, "GET"), deps())).status).toBe(405);
    expect((await handleMachineVerify(call(hdr), deps({ env: { ...ENV, DATABASE_URL: "" } }))).status).toBe(503);
  });
});

describe("/api/machine-verify verdicts", () => {
  const hdr = authInternalHeaders(ENV);
  test("valid key → ok with user and key id; stamps last use", async () => {
    const d = deps();
    const res = await handleMachineVerify(call(hdr), d);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, user_id: "u_1", key_id: "k1" });
    expect(d.touched).toEqual(["k1"]);
  });
  test("invalid key and bad bodies → ok:false invalid (200)", async () => {
    const d = deps();
    expect(await (await handleMachineVerify(call(hdr, { kind: "api_key", value: "ft_live_" + "0".repeat(48), path: "/x" }), d)).json()).toEqual({ ok: false, reason: "invalid" });
    expect(await (await handleMachineVerify(call(hdr, { kind: "nope" }), d)).json()).toEqual({ ok: false, reason: "invalid" });
  });
  test("a verifier or store failure is reported as unavailable, never ok", async () => {
    const boom = deps({ verifier: { verify: async () => Promise.reject(new Error("db down")) } });
    expect(await (await handleMachineVerify(call(hdr), boom)).json()).toEqual({ ok: false, reason: "unavailable" });
    const noPepper = deps({ env: { ...ENV, EMBED_TOKEN_PEPPER: "" } });
    expect(await (await handleMachineVerify(call(hdr, { kind: "embed_token", value: "ft_embed_" + "a".repeat(43), path: "/embed/stat" }), noPepper)).json()).toEqual({ ok: false, reason: "unavailable" });
  });
  test("parseVerifyBody", () => {
    expect(parseVerifyBody({ kind: "api_key", value: KEY, path: "/api/v1/x" })).not.toBeNull();
    expect(parseVerifyBody({ kind: "api_key", value: "short", path: "/x" })).toBeNull();
    expect(parseVerifyBody({ kind: "api_key", value: KEY, path: "x" })).toBeNull();
  });
});
