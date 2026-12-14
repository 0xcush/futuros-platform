// /api/prensa/{access,content}: per-slug unlock, status, lock and the gated
// brief. Fixtures only, no network. Run: bun test server/prensa
import { expect, test } from "bun:test";
import type { RateLimitOptions, RateLimitResult } from "../http/rate-limit.js";
import { signToken } from "../http/signed-token.js";
import type { PrensaBrief } from "../../src/lib/prensa-content.js";
import { loadBrief } from "./content.js";
import {
  PRENSA_SESSION_SECONDS,
  UNLOCK_GLOBAL,
  UNLOCK_PER_IP,
  cookieName,
  handleAccess,
  handleContent,
  sessionScope,
  type PrensaDeps,
} from "./handler.js";
import { passwordEnvName, readPrensaEnv } from "./env.js";

const ORIGIN = "https://futuros.xyz";
const NOW = Date.UTC(2026, 10, 14, 12, 0, 0);
// Test fixtures, not real secrets.
const PW_A = "fixture-password-a";
const PW_B = "fixture-password-b";
const ENV: Record<string, string> = {
  PRENSA_PASSWORD_EJEMPLO: PW_A,
  PRENSA_PASSWORD_OTRO_MEDIO: PW_B,
  PRENSA_SESSION_SECRET: "s".repeat(40),
};

const OTHER: PrensaBrief = { ...loadBrief("ejemplo")!, slug: "otro-medio", preparedFor: "Preparado para Otro Medio" };

function fakes(opts: { throws?: boolean; limit?: string[]; unavailable?: boolean } = {}) {
  const keys: Array<{ key: string; opts: RateLimitOptions }> = [];
  const clock = { now: NOW };
  const deps: PrensaDeps = {
    rateLimit: async (key, o): Promise<RateLimitResult> => {
      keys.push({ key, opts: o });
      if (opts.throws) throw new Error("store down");
      if (opts.unavailable && o.failClosed) return { limited: true, retryAfter: 30, unavailable: true };
      return (opts.limit ?? []).some((k) => key.startsWith(k)) ? { limited: true, retryAfter: 42 } : { limited: false, retryAfter: 0 };
    },
    now: () => clock.now,
    loadBrief: (slug) => (slug === "otro-medio" ? OTHER : loadBrief(slug)),
  };
  return { deps, keys, clock };
}

function req(path: string, init: { method?: string; body?: unknown; cookie?: string; origin?: string | null } = {}): Request {
  const headers: Record<string, string> = {};
  if (init.origin !== null) headers.origin = init.origin ?? ORIGIN;
  if (init.cookie) headers.cookie = init.cookie;
  let body: string | undefined;
  if (init.body !== undefined) {
    body = typeof init.body === "string" ? init.body : JSON.stringify(init.body);
    headers["content-type"] = "application/json";
  }
  return new Request(`${ORIGIN}${path}`, { method: init.method ?? "GET", headers, body });
}

const unlock = (slug: string, password: unknown, extra: { origin?: string | null } = {}) =>
  req(`/api/prensa/access?slug=${slug}`, { method: "POST", body: { password }, ...extra });
const content = (slug: string, cookie?: string) => req(`/api/prensa/content?slug=${slug}`, { cookie });
const status = (slug: string, cookie?: string) => req(`/api/prensa/access?slug=${slug}`, { cookie });
const cookieFrom = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0]!;

test("env names: one password per slug, dashes become underscores", () => {
  expect(passwordEnvName("ejemplo")).toBe("PRENSA_PASSWORD_EJEMPLO");
  expect(passwordEnvName("otro-medio")).toBe("PRENSA_PASSWORD_OTRO_MEDIO");
  expect(readPrensaEnv("ejemplo", ENV).ok).toBe(true);
  expect(readPrensaEnv("ejemplo", { ...ENV, PRENSA_PASSWORD_EJEMPLO: "short" })).toEqual({ ok: false, missing: ["PRENSA_PASSWORD_EJEMPLO"] });
});

test("wrong password → 401 wrong_password with no cookie", async () => {
  const res = await handleAccess(unlock("ejemplo", "nope-nope-nope"), ENV, fakes().deps);
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ ok: false, error: "wrong_password" });
  expect(res.headers.get("set-cookie")).toBeNull();
});

test("right password → 200 and a strict httpOnly per-slug cookie on /api/prensa for 14 days", async () => {
  const f = fakes();
  const res = await handleAccess(unlock("ejemplo", PW_A), ENV, f.deps);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: boolean; expiresAt: string };
  expect(body).toEqual({ ok: true, expiresAt: new Date(NOW + PRENSA_SESSION_SECONDS * 1000).toISOString() });
  const sc = res.headers.get("set-cookie")!;
  expect(sc).toMatch(/^futuros_prensa_ejemplo=v1\.\d+\.[A-Za-z0-9_-]+; /);
  expect(sc).toContain("HttpOnly");
  expect(sc).toContain("Secure");
  expect(sc).toContain("SameSite=Strict");
  expect(sc).toContain("Path=/api/prensa");
  expect(sc).toContain("Max-Age=1209600");
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  expect(f.keys.map((k) => k.key)).toEqual(["prensa-unlock:unknown", "prensa-unlock:global"]);
});

test("content: without a cookie → 401; with the cookie → the brief", async () => {
  const f = fakes();
  const none = await handleContent(content("ejemplo"), ENV, f.deps);
  expect(none.status).toBe(401);
  expect(await none.json()).toEqual({ ok: false, error: "locked" });
  expect(none.headers.get("vary")).toBe("Cookie");
  const cookie = cookieFrom(await handleAccess(unlock("ejemplo", PW_A), ENV, f.deps));
  const ok = await handleContent(content("ejemplo", cookie), ENV, f.deps);
  expect(ok.status).toBe(200);
  const brief = (await ok.json()) as PrensaBrief;
  expect(brief.slug).toBe("ejemplo");
  expect(brief.title).toBe("Un brief de ejemplo para la ruta /prensa");
  expect(ok.headers.get("cache-control")).toBe("private, no-store");
});

test("a cookie for slug A is rejected for slug B, even renamed to B's cookie", async () => {
  const f = fakes();
  const cookieA = cookieFrom(await handleAccess(unlock("ejemplo", PW_A), ENV, f.deps));
  const tokenA = cookieA.split("=")[1]!;
  expect((await handleContent(content("otro-medio", cookieA), ENV, f.deps)).status).toBe(401);
  const renamed = `${cookieName("otro-medio")}=${tokenA}`;
  expect((await handleContent(content("otro-medio", renamed), ENV, f.deps)).status).toBe(401);
  const st = await handleAccess(status("otro-medio", renamed), ENV, f.deps);
  expect(((await st.json()) as { unlocked: boolean }).unlocked).toBe(false);
  // Slug A's password does not open slug B either.
  expect((await handleAccess(unlock("otro-medio", PW_A), ENV, f.deps)).status).toBe(401);
  // And B's own cookie works for B.
  const cookieB = cookieFrom(await handleAccess(unlock("otro-medio", PW_B), ENV, f.deps));
  expect(cookieB.startsWith("futuros_prensa_otro_medio=")).toBe(true);
  expect((await handleContent(content("otro-medio", cookieB), ENV, f.deps)).status).toBe(200);
});

test("rotating a slug's password invalidates its old cookies", async () => {
  const f = fakes();
  const cookie = cookieFrom(await handleAccess(unlock("ejemplo", PW_A), ENV, f.deps));
  const rotated = { ...ENV, PRENSA_PASSWORD_EJEMPLO: "fixture-password-rotated" };
  expect((await handleContent(content("ejemplo", cookie), rotated, f.deps)).status).toBe(401);
  const st = await handleAccess(status("ejemplo", cookie), rotated, f.deps);
  expect(((await st.json()) as { unlocked: boolean }).unlocked).toBe(false);
  // The other slug's password changing does not touch this one.
  const other = { ...ENV, PRENSA_PASSWORD_OTRO_MEDIO: "fixture-password-b-rotated" };
  expect((await handleContent(content("ejemplo", cookie), other, f.deps)).status).toBe(200);
});

test("tampered, foreign-secret and expired cookies are rejected", async () => {
  const f = fakes();
  const cookie = cookieFrom(await handleAccess(unlock("ejemplo", PW_A), ENV, f.deps));
  const [name, token] = cookie.split("=");
  const [v, exp, sig] = token!.split(".");
  const unlocked = async (c: string) =>
    ((await (await handleAccess(status("ejemplo", c), ENV, f.deps)).json()) as { unlocked: boolean }).unlocked;
  expect(await unlocked(cookie)).toBe(true);
  expect(await unlocked(`${name}=${v}.${Number(exp) + 86400}.${sig}`)).toBe(false);
  expect(await unlocked(`${name}=${v}.${exp}.${sig!.replace(/^./, (c) => (c === "A" ? "B" : "A"))}`)).toBe(false);
  const foreign = signToken({ secret: "y".repeat(40), scope: sessionScope("ejemplo", PW_A), ttlSec: 60, now: NOW });
  expect(await unlocked(`${name}=${foreign.token}`)).toBe(false);
  f.clock.now = NOW + (PRENSA_SESSION_SECONDS + 1) * 1000;
  expect(await unlocked(cookie)).toBe(false);
});

test("an unknown or malformed slug → 404 on every method of both endpoints", async () => {
  const f = fakes();
  for (const slug of ["nadie", "", "EJEMPLO", "../ejemplo", "ejemplo%2F..", "a".repeat(60)]) {
    expect((await handleAccess(status(slug), ENV, f.deps)).status).toBe(404);
    expect((await handleAccess(unlock(slug, PW_A), ENV, f.deps)).status).toBe(404);
    expect((await handleAccess(req(`/api/prensa/access?slug=${slug}`, { method: "DELETE" }), ENV, f.deps)).status).toBe(404);
    const c = await handleContent(content(slug), ENV, f.deps);
    expect(c.status).toBe(404);
    expect(await c.json()).toEqual({ ok: false, error: "not_found" });
  }
  expect((await handleContent(req("/api/prensa/content"), ENV, f.deps)).status).toBe(404);
  expect(f.keys).toEqual([]);
});

test("on Vercel a missing or short env → 503 server_misconfigured, never a default", async () => {
  for (const drop of ["PRENSA_PASSWORD_EJEMPLO", "PRENSA_SESSION_SECRET"]) {
    const env: Record<string, string> = { ...ENV, VERCEL: "1" };
    delete env[drop];
    const res = await handleAccess(unlock("ejemplo", PW_A), env, fakes().deps);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: "server_misconfigured" });
    expect(res.headers.get("set-cookie")).toBeNull();
    expect((await handleContent(content("ejemplo"), env, fakes().deps)).status).toBe(503);
  }
  const short = await handleAccess(unlock("ejemplo", PW_A), { ...ENV, VERCEL: "1", PRENSA_SESSION_SECRET: "short" }, fakes().deps);
  expect(short.status).toBe(503);
  const st = await handleAccess(status("ejemplo"), { VERCEL: "1" }, fakes().deps);
  expect(await st.json()).toEqual({ unlocked: false, available: false, expiresAt: null, preparedFor: "Redacción de ejemplo" });
});

test("off Vercel the password never defaults; only the session secret does", async () => {
  expect((await handleAccess(unlock("ejemplo", PW_A), {}, fakes().deps)).status).toBe(503);
  const noSecret = await handleAccess(unlock("ejemplo", PW_A), { PRENSA_PASSWORD_EJEMPLO: PW_A }, fakes().deps);
  expect(noSecret.status).toBe(200);
});

test("the unlock rate limit fails closed: per IP, global, a store outage and a throwing limiter all refuse", async () => {
  expect(UNLOCK_PER_IP.failClosed).toBe(true);
  expect(UNLOCK_GLOBAL.failClosed).toBe(true);

  const perIp = await handleAccess(unlock("ejemplo", PW_A), ENV, fakes({ limit: ["prensa-unlock:unknown"] }).deps);
  expect(perIp.status).toBe(429);
  expect(await perIp.json()).toEqual({ ok: false, error: "rate_limited", retryAfterSec: 42 });
  expect(perIp.headers.get("retry-after")).toBe("42");
  expect(perIp.headers.get("set-cookie")).toBeNull();

  const global = await handleAccess(unlock("ejemplo", PW_A), ENV, fakes({ limit: ["prensa-unlock:global"] }).deps);
  expect(global.status).toBe(429);
  expect(global.headers.get("set-cookie")).toBeNull();

  const down = fakes({ unavailable: true });
  const outage = await handleAccess(unlock("ejemplo", PW_A), ENV, down.deps);
  expect(outage.status).toBe(429);
  expect(outage.headers.get("set-cookie")).toBeNull();
  expect(down.keys[0]!.opts.failClosed).toBe(true);

  const thrown = await handleAccess(unlock("ejemplo", PW_A), ENV, fakes({ throws: true }).deps);
  expect(thrown.status).toBe(429);
  expect(thrown.headers.get("set-cookie")).toBeNull();
});

test("bad body → 400, oversized → 413; bad or missing Origin → 403 on POST and DELETE", async () => {
  const f = fakes();
  expect((await handleAccess(req("/api/prensa/access?slug=ejemplo", { method: "POST", body: "{not json" }), ENV, f.deps)).status).toBe(400);
  expect((await handleAccess(req("/api/prensa/access?slug=ejemplo", { method: "POST", body: { pass: PW_A } }), ENV, f.deps)).status).toBe(400);
  expect((await handleAccess(unlock("ejemplo", "x".repeat(3000)), ENV, f.deps)).status).toBe(413);
  const g = fakes();
  expect((await handleAccess(unlock("ejemplo", PW_A, { origin: "https://evil.example" }), ENV, g.deps)).status).toBe(403);
  expect((await handleAccess(unlock("ejemplo", PW_A, { origin: null }), ENV, g.deps)).status).toBe(403);
  expect((await handleAccess(req("/api/prensa/access?slug=ejemplo", { method: "DELETE", origin: "https://evil.example" }), ENV, g.deps)).status).toBe(403);
  expect(g.keys).toEqual([]);
});

test("GET reflects the cookie with preparedFor; DELETE clears it; other methods 405", async () => {
  const f = fakes();
  const cookie = cookieFrom(await handleAccess(unlock("ejemplo", PW_A), ENV, f.deps));
  const st = await handleAccess(status("ejemplo", cookie), ENV, f.deps);
  expect(await st.json()).toEqual({
    unlocked: true,
    available: true,
    expiresAt: new Date(NOW + PRENSA_SESSION_SECONDS * 1000).toISOString(),
    preparedFor: "Redacción de ejemplo",
  });
  const del = await handleAccess(req("/api/prensa/access?slug=ejemplo", { method: "DELETE" }), ENV, f.deps);
  expect(del.status).toBe(200);
  expect(del.headers.get("set-cookie")).toContain("futuros_prensa_ejemplo=;");
  expect(del.headers.get("set-cookie")).toContain("Max-Age=0");
  expect((await handleAccess(req("/api/prensa/access?slug=ejemplo", { method: "PUT" }), ENV, f.deps)).status).toBe(405);
  expect((await handleContent(req("/api/prensa/content?slug=ejemplo", { method: "POST" }), ENV, f.deps)).status).toBe(405);
});

test("the status endpoint never carries brief text", async () => {
  const st = await handleAccess(status("ejemplo"), ENV, fakes().deps);
  const text = await st.text();
  expect(text).not.toContain("ecuación de capacidad");
  expect(Object.keys(JSON.parse(text)).sort()).toEqual(["available", "expiresAt", "preparedFor", "unlocked"]);
});
