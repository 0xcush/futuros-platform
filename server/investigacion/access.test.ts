// /api/investigacion/access: unlock, status, lock. Run: bun test server/investigacion
import { expect, test } from "bun:test";
import { handleAccess, INV_SESSION_SECONDS, sessionScope } from "./handler.js";
import { signToken } from "../http/signed-token.js";
import { cookieFrom, ENV, fakes, NOW, PASSWORD, req } from "./test-fixtures.js";

const unlock = (body: unknown, extra: Parameters<typeof req>[1] = {}) =>
  req("/api/investigacion/access", { method: "POST", body, ...extra });

test("right password: 200, expiresAt and a strict httpOnly cookie on /api/investigacion", async () => {
  const f = fakes();
  const res = await handleAccess(unlock({ password: PASSWORD }), ENV, f.deps);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: boolean; expiresAt: string };
  expect(body.ok).toBe(true);
  expect(body.expiresAt).toBe(new Date(NOW + INV_SESSION_SECONDS * 1000).toISOString());
  const sc = res.headers.get("set-cookie")!;
  expect(sc).toMatch(/^futuros_inv=v1\.\d+\.[A-Za-z0-9_-]+; /);
  expect(sc).toContain("HttpOnly");
  expect(sc).toContain("Secure");
  expect(sc).toContain("SameSite=Strict");
  expect(sc).toContain("Path=/api/investigacion");
  expect(sc).toContain("Max-Age=2592000");
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  expect(res.headers.get("content-type")).toContain("application/json");
  expect(f.rlKeys).toEqual(["inv-unlock:unknown", "inv-unlock:global"]);
});

test("no Secure flag on plain http (local dev)", async () => {
  const f = fakes();
  const r = new Request("http://localhost:5173/api/investigacion/access", {
    method: "POST",
    headers: { origin: "http://localhost:5173", "content-type": "application/json" },
    body: JSON.stringify({ password: PASSWORD }),
  });
  const res = await handleAccess(r, ENV, f.deps);
  expect(res.status).toBe(200);
  expect(res.headers.get("set-cookie")).not.toContain("Secure");
});

test("wrong password → 401 wrong_password, no cookie", async () => {
  const res = await handleAccess(unlock({ password: "nope-nope" }), ENV, fakes().deps);
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ ok: false, error: "wrong_password" });
  expect(res.headers.get("set-cookie")).toBeNull();
});

test("bad body → 400, oversized → 413", async () => {
  const f = fakes();
  expect((await handleAccess(unlock("{not json"), ENV, f.deps)).status).toBe(400);
  expect((await handleAccess(unlock({ pass: PASSWORD }), ENV, f.deps)).status).toBe(400);
  const big = await handleAccess(unlock({ password: "x".repeat(3000) }), ENV, f.deps);
  expect(big.status).toBe(413);
  expect(await big.json()).toEqual({ ok: false, error: "body_too_large" });
});

test("missing env on Vercel → 503 server_misconfigured, status says unavailable", async () => {
  for (const drop of Object.keys(ENV)) {
    const env: Record<string, string> = { ...ENV, VERCEL: "1" };
    delete env[drop];
    const res = await handleAccess(unlock({ password: PASSWORD }), env, fakes().deps);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: "server_misconfigured" });
  }
  const short = await handleAccess(unlock({ password: PASSWORD }), { ...ENV, VERCEL: "1", INVESTIGACION_SESSION_SECRET: "short" }, fakes().deps);
  expect(short.status).toBe(503);
  const st = await handleAccess(req("/api/investigacion/access"), { VERCEL: "1" }, fakes().deps);
  expect(await st.json()).toEqual({ unlocked: false, available: false, expiresAt: null });
});

test("off Vercel the password still never defaults", async () => {
  const res = await handleAccess(unlock({ password: PASSWORD }), {}, fakes().deps);
  expect(res.status).toBe(503);
});

test("rate limited → 429 with retryAfterSec and Retry-After", async () => {
  const f = fakes();
  f.limit.add("inv-unlock:unknown");
  const res = await handleAccess(unlock({ password: PASSWORD }), ENV, f.deps);
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ ok: false, error: "rate_limited", retryAfterSec: 42 });
  expect(res.headers.get("retry-after")).toBe("42");
  const g = fakes();
  g.limit.add("inv-unlock:global");
  expect((await handleAccess(unlock({ password: PASSWORD }), ENV, g.deps)).status).toBe(429);
});

test("bad or missing Origin → 403 bad_origin on POST and DELETE", async () => {
  const f = fakes();
  const cross = await handleAccess(unlock({ password: PASSWORD }, { origin: "https://evil.example" }), ENV, f.deps);
  expect(cross.status).toBe(403);
  expect(await cross.json()).toEqual({ ok: false, error: "bad_origin" });
  expect((await handleAccess(unlock({ password: PASSWORD }, { origin: null }), ENV, f.deps)).status).toBe(403);
  expect((await handleAccess(req("/api/investigacion/access", { method: "DELETE", origin: "https://evil.example" }), ENV, f.deps)).status).toBe(403);
  expect(f.rlKeys).toEqual([]);
});

test("GET reflects the cookie; DELETE clears it; other methods 405", async () => {
  const f = fakes();
  const ok = await handleAccess(unlock({ password: PASSWORD }), ENV, f.deps);
  const cookie = cookieFrom(ok);
  const st = await handleAccess(req("/api/investigacion/access", { cookie }), ENV, f.deps);
  expect(await st.json()).toEqual({
    unlocked: true,
    available: true,
    expiresAt: new Date(NOW + INV_SESSION_SECONDS * 1000).toISOString(),
  });
  const del = await handleAccess(req("/api/investigacion/access", { method: "DELETE" }), ENV, f.deps);
  expect(del.status).toBe(200);
  expect(del.headers.get("set-cookie")).toContain("futuros_inv=;");
  expect(del.headers.get("set-cookie")).toContain("Max-Age=0");
  expect((await handleAccess(req("/api/investigacion/access", { method: "PUT" }), ENV, f.deps)).status).toBe(405);
});

test("rotating the password invalidates an old cookie", async () => {
  const f = fakes();
  const cookie = cookieFrom(await handleAccess(unlock({ password: PASSWORD }), ENV, f.deps));
  const rotated = { ...ENV, INVESTIGACION_PASSWORD: "otra-contrasena-nueva" };
  const st = await handleAccess(req("/api/investigacion/access", { cookie }), rotated, f.deps);
  expect(((await st.json()) as { unlocked: boolean }).unlocked).toBe(false);
});

test("tampered, foreign-secret and expired cookies are rejected", async () => {
  const f = fakes();
  const cookie = cookieFrom(await handleAccess(unlock({ password: PASSWORD }), ENV, f.deps));
  const [name, token] = cookie.split("=");
  const [v, exp, sig] = token!.split(".");
  const status = async (c: string) =>
    ((await (await handleAccess(req("/api/investigacion/access", { cookie: c }), ENV, f.deps)).json()) as { unlocked: boolean }).unlocked;
  expect(await status(`${name}=${v}.${Number(exp) + 86400}.${sig}`)).toBe(false);
  expect(await status(`${name}=${v}.${exp}.${sig!.replace(/^./, (c) => (c === "A" ? "B" : "A"))}`)).toBe(false);
  const foreign = signToken({ secret: "y".repeat(40), scope: sessionScope(PASSWORD), ttlSec: 60, now: NOW });
  expect(await status(`${name}=${foreign.token}`)).toBe(false);
  f.clock.now = NOW + (INV_SESSION_SECONDS + 1) * 1000;
  expect(await status(cookie)).toBe(false);
});
