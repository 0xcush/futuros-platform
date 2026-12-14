// The real api/machine-verify.ts entry (not the handler): it must refuse the
// public before it touches the database or the auth instance.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { POST } from "./machine-verify.js";

const SAVED = { ...process.env };
const SECRET = "internal-secret-0123456789abcdef";
const body = JSON.stringify({ kind: "api_key", value: "ft_live_" + "a".repeat(48), path: "/api/v1/index.json" });
const call = (headers: Record<string, string> = {}) =>
  POST(new Request("https://futuros.xyz/api/machine-verify", { method: "POST", headers: { "content-type": "application/json", ...headers }, body }));

beforeEach(() => {
  process.env.AUTH_INTERNAL_SECRET = SECRET;
  delete process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_UNPOOLED;
  delete process.env.BETTER_AUTH_SECRET;
  delete process.env.AUTH_SECRET;
});
afterEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in SAVED)) delete process.env[k];
  Object.assign(process.env, SAVED);
});

test("without the internal secret → 401, and the database is never opened", async () => {
  const r = await call();
  expect(r.status).toBe(401);
  expect(await r.json()).toEqual({ error: "auth_required" });
});

test("the scrape observer's header is not the secret", async () => {
  expect((await call({ "x-futuros-internal": "1" })).status).toBe(401);
  expect((await call({ "x-futuros-internal": SECRET })).status).toBe(401);
});

test("a wrong secret → 401; no secret configured at all → 401 for everyone", async () => {
  expect((await call({ "x-futuros-auth-internal": SECRET + "x" })).status).toBe(401);
  delete process.env.AUTH_INTERNAL_SECRET;
  expect((await call({ "x-futuros-auth-internal": "" })).status).toBe(401);
  expect((await call({ "x-futuros-auth-internal": SECRET })).status).toBe(401);
});

test("the right secret on a deployment with no database answers 'unavailable' (the wall turns it into a 503), never ok", async () => {
  const r = await call({ "x-futuros-auth-internal": SECRET });
  expect(await r.json()).toEqual({ ok: false, reason: "unavailable" });
});
