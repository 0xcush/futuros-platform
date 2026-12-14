// /api/mcp key gate. No network, no database: the key backend is the
// mcpDeps seam; the rate limiter falls back to its in-memory implementation.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { resetDefaultLimiter } from "../server/http/rate-limit.js";
import { GET, POST, mcpDeps } from "./mcp.js";

const KEY = "ft_live_" + "a".repeat(48);
const SAVED = { ...process.env };
const realKeyAuth = mcpDeps.keyAuth;

beforeEach(() => {
  resetDefaultLimiter();
  // Hermetic: whatever the build environment carries (a Vercel preview sets
  // DATABASE_URL + BETTER_AUTH_SECRET), start from "no accounts stack, wall on".
  for (const k of [
    "KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN",
    "ACCESS_ENABLED", "AUTH_WALL_DISABLED", "DATABASE_URL", "DATABASE_URL_UNPOOLED", "BETTER_AUTH_SECRET", "AUTH_SECRET",
  ]) delete process.env[k];
  process.env.MCP_ENABLED = "true";
  process.env.DATABASE_URL = "postgres://u:p@127.0.0.1:1/x";
  process.env.BETTER_AUTH_SECRET = "s".repeat(32);
  mcpDeps.keyAuth = async () => ({
    verifier: {
      verify: async (k) =>
        k === KEY
          ? { valid: true, error: null, key: { id: "key_1", referenceId: "u_1", name: null } }
          : { valid: false, error: { code: "KEY_NOT_FOUND" }, key: null },
    },
    store: { userDeleted: async () => false },
  });
});
afterEach(() => {
  mcpDeps.keyAuth = realKeyAuth;
  for (const k of Object.keys(process.env)) if (!(k in SAVED)) delete process.env[k];
  Object.assign(process.env, SAVED);
});

const rpc = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } } };
// Every real request arrives with x-vercel-id; that is what turns the key gate on.
const call = (headers: Record<string, string> = {}, edge = true) =>
  POST(
    new Request("https://futuros.xyz/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", ...(edge ? { "x-vercel-id": "gru1::abc-123" } : {}), ...headers },
      body: JSON.stringify(rpc),
    }),
  );

test("POST without a key → 401 api_key_required (with CORS so browser agents can read it)", async () => {
  const r = await call();
  expect(r.status).toBe(401);
  expect(await r.json()).toEqual({ error: "api_key_required" });
  expect(r.headers.get("www-authenticate")).toBe("Bearer");
  expect(r.headers.get("access-control-allow-origin")).toBe("*");
});

test("an unknown / revoked key → 401 invalid_api_key", async () => {
  const r = await call({ authorization: "Bearer ft_live_" + "0".repeat(48) });
  expect(r.status).toBe(401);
  expect(await r.json()).toEqual({ error: "invalid_api_key" });
});

test("a valid key (Bearer or X-Api-Key) reaches the MCP handler", async () => {
  for (const h of [{ authorization: `Bearer ${KEY}` }, { "x-api-key": KEY }]) {
    const r = await call(h);
    expect(r.status).toBe(200);
    expect((await r.json()).result).toBeDefined();
  }
});

test("a deployment without the accounts stack keeps anonymous MCP (local dev, self-hosting); a presented bad key is still refused", async () => {
  delete process.env.DATABASE_URL;
  expect((await call()).status).toBe(200);
  expect((await call({ authorization: "Bearer ft_live_" + "0".repeat(48) })).status).toBe(401);
});

test("a direct invocation with no Vercel edge in front is not the public surface: anonymous passes even with the stack configured (hermetic tests rely on it)", async () => {
  expect((await call({}, false)).status).toBe(200);
  expect((await call({ authorization: "Bearer ft_live_" + "0".repeat(48) }, false)).status).toBe(401);
});

test("the backend being down is a 503, never an anonymous pass", async () => {
  mcpDeps.keyAuth = async () => Promise.reject(new Error("db down"));
  const r = await call({ authorization: `Bearer ${KEY}` });
  expect(r.status).toBe(503);
});

test("AUTH_WALL_DISABLED=1 restores anonymous MCP, but a presented bad key is still refused", async () => {
  process.env.AUTH_WALL_DISABLED = "1";
  expect((await call()).status).toBe(200);
  expect((await call({ authorization: "Bearer ft_live_" + "0".repeat(48) })).status).toBe(401);
});

test("the paid-credit gate (ACCESS_ENABLED) is untouched: no key → 401 api_key_required from the legacy path", async () => {
  process.env.ACCESS_ENABLED = "true";
  process.env.ACCESS_KEY_PEPPER = "p";
  process.env.UPSTASH_REDIS_REST_URL = "https://example.invalid";
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
  const r = await call();
  expect(r.status).toBe(401);
  expect((await r.json()).error).toBe("api_key_required");
});

test("GET ?health=1 advertises account keys and where to manage them", async () => {
  const r = await GET(new Request("https://futuros.xyz/api/mcp?health=1"));
  expect((await r.json()).access).toMatchObject({ account_keys: true, manage: "/cuenta/claves" });
});
