// The login wall — pure decision logic, injected fetchImpl, no network.
// Run with `bun test server/auth/wall.test.ts`.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { INTERNAL_HEADER } from "../scrape/internal.js";
import {
  SESSION_CACHE_MAX,
  SESSION_CACHE_TTL_MS,
  __resetWallState,
  authWall,
  checkSession,
  extractSessionToken,
  isDocumentNavigation,
  isMachineSurface,
  isWallPublicPath,
  loginRedirectLocation,
  normalizeWallPath,
  type FetchLike,
} from "./wall.js";

const ORIGIN = "https://futuros.xyz";
const COOKIE = "__Secure-futuros.session_token=tok123.sig456";
const USER = { session: { id: "s1", expiresAt: "2026-11-13T00:00:00.000Z" }, user: { id: "u1", email: "a@b.c" } };

function nav(path: string, extra: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", accept: "text/html,*/*", ...extra },
  });
}
function xhr(path: string, extra: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    headers: { "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", accept: "application/json", ...extra },
  });
}

/** Fake get-session: records calls; `bodies[i]` answers call i (last one repeats). */
function fakeSession(bodies: Array<unknown | "500" | "throw" | "hang">) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl: FetchLike = (url, init) => {
    calls.push({ url, init });
    const b = bodies[Math.min(calls.length - 1, bodies.length - 1)];
    if (b === "throw") return Promise.reject(new Error("ECONNRESET"));
    if (b === "hang")
      return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    if (b === "500") return Promise.resolve(new Response("boom", { status: 500 }));
    return Promise.resolve(new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } }));
  };
  return { calls, fetchImpl };
}

beforeEach(() => __resetWallState());
afterEach(() => __resetWallState());

test("normalize strips a trailing slash except on root", () => {
  expect(normalizeWallPath("/en/")).toBe("/en");
  expect(normalizeWallPath("/")).toBe("/");
  expect(normalizeWallPath("")).toBe("/");
});

test("the public allowlist is public; app routes, data and APIs are not", () => {
  const open = [
    "/", "/login", "/invite/abc", "/privacidad", "/terminos", "/roles", "/roles/cto", "/api/auth/get-session",
    "/api/auth/callback/google", "/api/health", "/manifest.webmanifest", "/sw.js", "/assets/index-abc.js",
    "/fonts/inter.woff2", "/favicon.svg", "/favicon.ico", "/robots.txt", "/sitemap.xml", "/sitemap-pilotos.xml",
    "/og/atlas.png", "/en", "/en/", "/pt", "/o/550e8400-e29b-41d4-a716-446655440000", "/api/o",
    "/api/alerts-digest", "/api/account-purge", "/api/access-webhook", "/api/questions", "/api/chat-turns", "/.well-known/security.txt",
    // Public overrides: investor deck + shell icons + landing shell
    "/deck", "/deck.html", "/api/deck-access", "/api/deck-slide", "/icons/icon-192.png", "/landing.html",
    // Futuros Institute landing (exact entries only)
    "/investigacion", "/investigacion/", "/api/investigacion/access", "/api/investigacion/content", "/api/investigacion/join",
    // Confidential press briefs: one slug segment, plus their two gated endpoints
    "/prensa/ejemplo", "/prensa/ejemplo/", "/prensa/otro-medio", "/api/prensa/access", "/api/prensa/content",
  ];
  for (const p of open) expect(isWallPublicPath(p)).toBe(true);
  const closed = [
    "/atlas", "/atlas/CHL", "/sala", "/mercados", "/embed/stat", "/incrustar", "/api/chat", "/api/mcp",
    "/api/v1/index.json", "/data/atlas/col.json", "/data.json", "/feeds/novedades.xml", "/research/x.md",
    "/geo/latam.geojson", "/personas/x.json", "/investigacion/x", "/presentation.html",
    "/datos-internos/x",
    // /investigacion is exact: the library and the research files stay walled.
    "/investigacion/biblioteca", "/investigacion/index.json", "/investigacion/coverage.json", "/investigacion/papers/x.json",
    "/investigacion/local-transfer-board.csv", "/api/investigacion/other", "/api/investigacionx", "/Investigacion",
    // /prensa is one segment only: the bare path, deeper paths and other APIs stay walled.
    "/prensa", "/prensa/", "/prensa/ejemplo/x", "/prensa/Ejemplo", "/prensa/a.json", "/prensax/ejemplo",
    "/api/prensa", "/api/prensa/other", "/api/prensa/accessx",
    "/api/preferences", "/api/saved", "/api/civic", "/api/account/export", "/api/account/delete", "/api/contribute", "/api/env-levers", "/loginx", "/apix", "/invite", "/sitemap.txt",
  ];
  for (const p of closed) expect(isWallPublicPath(p)).toBe(false);
});

test("machine surfaces are exactly /api/v1, /feeds, /data.json, /api/mcp, /api/chat, /embed", () => {
  for (const p of ["/api/v1/index.json", "/feeds/index.json", "/data.json", "/api/mcp", "/api/chat", "/embed/stat"]) expect(isMachineSurface(p)).toBe(true);
  for (const p of ["/atlas", "/data/x.json", "/api/contribute", "/embedx"]) expect(isMachineSurface(p)).toBe(false);
});

test("document navigation = GET/HEAD navigate to a document; iframes, fetches and POSTs are not", () => {
  expect(isDocumentNavigation(nav("/atlas"))).toBe(true);
  expect(isDocumentNavigation(new Request(`${ORIGIN}/atlas`, { method: "HEAD", headers: { "sec-fetch-mode": "navigate" } }))).toBe(true);
  expect(isDocumentNavigation(new Request(`${ORIGIN}/atlas`, { headers: { accept: "text/html" } }))).toBe(true); // no Sec-Fetch (old UA)
  expect(isDocumentNavigation(xhr("/api/chat"))).toBe(false);
  expect(isDocumentNavigation(new Request(`${ORIGIN}/embed/stat`, { headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" } }))).toBe(false);
  expect(isDocumentNavigation(new Request(`${ORIGIN}/atlas`, { method: "POST", headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } }))).toBe(false);
  expect(isDocumentNavigation(new Request(`${ORIGIN}/api/v1/x`, { headers: { accept: "*/*" } }))).toBe(false); // curl
  // What Vercel's Node middleware actually hands us for a browser navigation:
  // Sec-Fetch-Mode rewritten to "cors", Sec-Fetch-Dest dropped (seen on preview).
  expect(isDocumentNavigation(new Request(`${ORIGIN}/atlas`, { headers: { "sec-fetch-mode": "cors", accept: "text/html,application/xhtml+xml" } }))).toBe(true);
  expect(isDocumentNavigation(new Request(`${ORIGIN}/data/x.json`, { headers: { "sec-fetch-mode": "cors", accept: "*/*" } }))).toBe(false);
});

test("session token extraction accepts the futuros prefix with/without __Secure- and the library default", () => {
  expect(extractSessionToken("a=1; __Secure-futuros.session_token=tok.sig; b=2")).toBe("tok.sig");
  expect(extractSessionToken("futuros.session_token=tok.sig")).toBe("tok.sig");
  expect(extractSessionToken("better-auth.session_token=tok.sig")).toBe("tok.sig");
  expect(extractSessionToken("__Secure-better-auth.session_token=tok.sig")).toBe("tok.sig");
  expect(extractSessionToken("futuros.session_data=xyz; futuros_lang=es")).toBeNull();
  expect(extractSessionToken(null)).toBeNull();
  expect(extractSessionToken("futuros.session_token=")).toBeNull();
});

test("the redirect carries path + query in next", () => {
  expect(loginRedirectLocation(new URL(`${ORIGIN}/atlas/CHL?param=salud`))).toBe("/login?next=%2Fatlas%2FCHL%3Fparam%3Dsalud");
});

test("kill switch: everything passes and the switch is logged exactly once per cold start", async () => {
  const lines: string[] = [];
  const env = { AUTH_WALL_DISABLED: "1" };
  expect(await authWall(nav("/atlas"), env, { log: (l) => lines.push(l) })).toBeUndefined();
  expect(await authWall(xhr("/api/chat"), env, { log: (l) => lines.push(l) })).toBeUndefined();
  expect(lines.filter((l) => l.includes("AUTH_WALL_DISABLED"))).toHaveLength(1);
});

test("public paths and OPTIONS never touch the session endpoint", async () => {
  const { calls, fetchImpl } = fakeSession([USER]);
  expect(await authWall(nav("/login"), {}, { fetchImpl })).toBeUndefined();
  expect(await authWall(nav("/"), {}, { fetchImpl })).toBeUndefined();
  expect(await authWall(nav("/deck"), {}, { fetchImpl })).toBeUndefined();
  expect(await authWall(new Request(`${ORIGIN}/api/chat`, { method: "OPTIONS" }), {}, { fetchImpl })).toBeUndefined();
  // /api/v1 preflights are answered by the wall itself (a browser preflight never carries the key).
  const pre = await authWall(new Request(`${ORIGIN}/api/v1/index.json`, { method: "OPTIONS" }), {}, { fetchImpl });
  expect(pre?.status).toBe(204);
  expect(pre?.headers.get("access-control-allow-headers")).toContain("Authorization");
  expect(pre?.headers.get("access-control-allow-headers")).toContain("X-Api-Key");
  expect(calls).toHaveLength(0);
});

test("/investigacion and its API make no session fetch; the library still does", async () => {
  const { calls, fetchImpl } = fakeSession([USER]);
  expect(await authWall(nav("/investigacion"), {}, { fetchImpl })).toBeUndefined();
  expect(await authWall(nav("/investigacion/"), {}, { fetchImpl })).toBeUndefined();
  expect(await authWall(xhr("/api/investigacion/content?lang=en"), {}, { fetchImpl })).toBeUndefined();
  expect(await authWall(new Request(`${ORIGIN}/api/investigacion/access`, { method: "POST" }), {}, { fetchImpl })).toBeUndefined();
  expect(calls).toHaveLength(0);
  const lib = await authWall(nav("/investigacion/biblioteca"), {}, { fetchImpl });
  expect(lib?.status).toBe(302);
});

test("/prensa/<slug> and its API make no session fetch; deeper paths still do", async () => {
  const { calls, fetchImpl } = fakeSession([USER]);
  expect(await authWall(nav("/prensa/ejemplo"), {}, { fetchImpl })).toBeUndefined();
  expect(await authWall(nav("/prensa/ejemplo/"), {}, { fetchImpl })).toBeUndefined();
  expect(await authWall(xhr("/api/prensa/access?slug=ejemplo"), {}, { fetchImpl })).toBeUndefined();
  expect(await authWall(xhr("/api/prensa/content?slug=ejemplo"), {}, { fetchImpl })).toBeUndefined();
  expect(await authWall(new Request(`${ORIGIN}/api/prensa/access?slug=ejemplo`, { method: "POST" }), {}, { fetchImpl })).toBeUndefined();
  expect(calls).toHaveLength(0);
  expect((await authWall(nav("/prensa"), {}, { fetchImpl }))?.status).toBe(302);
  expect((await authWall(nav("/prensa/ejemplo/extra"), {}, { fetchImpl }))?.status).toBe(302);
  expect((await authWall(xhr("/api/prensa/other"), {}, { fetchImpl }))?.status).toBe(401);
});

test("no cookie: navigation → 302 /login?next=…, fetch → 401 JSON with WWW-Authenticate; no fetch is made", async () => {
  const { calls, fetchImpl } = fakeSession([USER]);
  const r1 = await authWall(nav("/atlas/CHL?param=salud"), {}, { fetchImpl });
  expect(r1?.status).toBe(302);
  expect(r1?.headers.get("location")).toBe("/login?next=%2Fatlas%2FCHL%3Fparam%3Dsalud");
  expect(r1?.headers.get("cache-control")).toBe("no-store");
  const r2 = await authWall(xhr("/api/chat"), {}, { fetchImpl });
  expect(r2?.status).toBe(401);
  expect(r2?.headers.get("www-authenticate")).toBe('Bearer realm="futuros"');
  expect(await r2?.json()).toEqual({ error: "auth_required" });
  const r3 = await authWall(xhr("/data/atlas/col.json"), {}, { fetchImpl });
  expect(r3?.status).toBe(401);
  const r4 = await authWall(xhr("/api/v1/x"), {}, { fetchImpl });
  expect(r4?.status).toBe(401);
  expect(calls).toHaveLength(0);
});

test("valid cookie: passes, forwards cookie + internal header to get-session on the request's own origin, caches 60 s", async () => {
  const { calls, fetchImpl } = fakeSession([USER]);
  let t = 1_000_000;
  const deps = { fetchImpl, now: () => t };
  expect(await authWall(nav("/atlas", { cookie: COOKIE }), {}, deps)).toBeUndefined();
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe(`${ORIGIN}/api/auth/get-session`);
  const h = new Headers(calls[0].init?.headers);
  expect(h.get("cookie")).toBe(COOKIE);
  expect(h.get(INTERNAL_HEADER)).toBe("1");
  expect(h.get("accept")).toBe("application/json");
  t += SESSION_CACHE_TTL_MS - 1; // inside the window: cache hit, no fetch
  expect(await authWall(xhr("/api/chat", { cookie: COOKIE }), {}, deps)).toBeUndefined();
  expect(calls).toHaveLength(1);
  t += 2; // window elapsed: re-validated
  expect(await authWall(xhr("/api/chat", { cookie: COOKIE }), {}, deps)).toBeUndefined();
  expect(calls).toHaveLength(2);
});

test("AUTH_INTERNAL_ORIGIN overrides the self origin; the protection-bypass secret is forwarded when set", async () => {
  const { calls, fetchImpl } = fakeSession([USER]);
  const env = { AUTH_INTERNAL_ORIGIN: "https://futuros-git-x.vercel.app/", VERCEL_AUTOMATION_BYPASS_SECRET: "byp" };
  await authWall(nav("/atlas", { cookie: COOKIE }), env, { fetchImpl });
  expect(calls[0].url).toBe("https://futuros-git-x.vercel.app/api/auth/get-session");
  expect(new Headers(calls[0].init?.headers).get("x-vercel-protection-bypass")).toBe("byp");
});

test("a null session is never cached: two requests, two fetches, both refused", async () => {
  const { calls, fetchImpl } = fakeSession([null]);
  const r1 = await authWall(nav("/atlas", { cookie: COOKIE }), {}, { fetchImpl });
  expect(r1?.status).toBe(302);
  const r2 = await authWall(xhr("/api/chat", { cookie: COOKIE }), {}, { fetchImpl });
  expect(r2?.status).toBe(401);
  expect(calls).toHaveLength(2);
  expect(await checkSession(nav("/atlas", { cookie: COOKIE }), {}, { fetchImpl })).toBe("invalid");
});

test("a 500 from get-session fails closed and logs one [auth] line without the cookie", async () => {
  const { fetchImpl } = fakeSession(["500"]);
  const lines: string[] = [];
  const r = await authWall(nav("/sala", { cookie: COOKIE }), {}, { fetchImpl, log: (l) => lines.push(l) });
  expect(r?.status).toBe(302);
  expect(lines).toHaveLength(1);
  expect(lines[0].startsWith("[auth]")).toBe(true);
  expect(lines[0]).toContain("/sala");
  expect(lines[0]).not.toContain("tok123");
  const { fetchImpl: throwing } = fakeSession(["throw"]);
  const r2 = await authWall(xhr("/api/chat", { cookie: COOKIE }), {}, { fetchImpl: throwing, log: () => {} });
  expect(r2?.status).toBe(401);
});

test("a hung internal fetch fails closed inside the timeout", async () => {
  const { fetchImpl } = fakeSession(["hang"]);
  const started = Date.now();
  const r = await authWall(nav("/atlas", { cookie: COOKIE }), {}, { fetchImpl, timeoutMs: 25, log: () => {} });
  expect(r?.status).toBe(302);
  expect(Date.now() - started).toBeLessThan(2_000);
});

test("a malformed JSON body from get-session is an error, not a pass", async () => {
  const fetchImpl: FetchLike = async () => new Response("<html>", { status: 200 });
  expect(await checkSession(nav("/atlas", { cookie: COOKIE }), {}, { fetchImpl })).toBe("error");
});

test("machine surfaces: a presented credential goes to the machine verifier, never to the cookie path; a cookie still works there", async () => {
  const { calls, fetchImpl } = fakeSession([USER]);
  const seen: string[] = [];
  const refuse = async (c: { kind: string }) => {
    seen.push(c.kind);
    return { ok: false as const, reason: "invalid_credential" };
  };
  const r = await authWall(
    new Request(`${ORIGIN}/api/v1/index.json`, { headers: { Authorization: "Bearer ft_live_" + "a".repeat(48) } }),
    {},
    { fetchImpl, verifyMachine: refuse },
  );
  expect(r?.status).toBe(401);
  expect(await r?.json()).toEqual({ error: "auth_required", reason: "invalid_credential" });
  expect(r?.headers.get("access-control-allow-origin")).toBe("*"); // a browser app can read the 401
  expect(seen).toEqual(["api_key"]);
  expect(calls).toHaveLength(0); // a presented credential never falls back to the cookie path
  expect(await authWall(xhr("/api/v1/index.json", { cookie: COOKIE }), {}, { fetchImpl })).toBeUndefined();
  const accepted = await authWall(
    new Request(`${ORIGIN}/embed/stat?et=${"b".repeat(32)}`, { headers: { "sec-fetch-dest": "iframe", "sec-fetch-mode": "navigate" } }),
    {},
    { fetchImpl, verifyMachine: async () => ({ ok: true, userId: "u9" }) },
  );
  expect(accepted).toBeUndefined();
});

test("a 429 / 503 verdict keeps its status and carries Retry-After", async () => {
  const key = { headers: { Authorization: "Bearer ft_live_" + "a".repeat(48) } };
  const limited = await authWall(new Request(`${ORIGIN}/api/v1/x.json`, key), {}, {
    verifyMachine: async () => ({ ok: false, reason: "rate_limited", status: 429, retryAfter: 17 }),
  });
  expect(limited?.status).toBe(429);
  expect(limited?.headers.get("retry-after")).toBe("17");
  const down = await authWall(new Request(`${ORIGIN}/api/v1/x.json`, key), {}, {
    log: () => {},
    verifyMachine: async () => ({ ok: false, reason: "machine_credentials_unavailable", status: 503 }),
  });
  expect(down?.status).toBe(503);
  expect(down?.headers.get("retry-after")).toBe("30");
});

test("/api/machine-verify is allowlisted at the wall (it authenticates itself with AUTH_INTERNAL_SECRET)", () => {
  expect(isWallPublicPath("/api/machine-verify")).toBe(true);
});

test("/embed without a token is a 401, not a redirect (it is an iframe, not a document)", async () => {
  const r = await authWall(new Request(`${ORIGIN}/embed/stat?param=salud`, { headers: { "sec-fetch-dest": "iframe", "sec-fetch-mode": "navigate" } }), {}, {});
  expect(r?.status).toBe(401);
});

test("the cache is bounded: the oldest entry is evicted and re-validated", async () => {
  const { fetchImpl } = fakeSession([USER]);
  for (let i = 0; i < SESSION_CACHE_MAX + 5; i++) {
    await authWall(xhr("/api/chat", { cookie: `futuros.session_token=t${i}.s` }), {}, { fetchImpl });
  }
  const { calls, fetchImpl: again } = fakeSession([USER]);
  await authWall(xhr("/api/chat", { cookie: "futuros.session_token=t0.s" }), {}, { fetchImpl: again });
  expect(calls).toHaveLength(1);
});

test("server-side corpus reads: /data passes only with the valid AUTH_INTERNAL_SECRET header", async () => {
  const secret = "s".repeat(24);
  const env = { AUTH_INTERNAL_SECRET: secret };
  const { fetchImpl } = fakeSession([]);
  expect(await authWall(xhr("/data/registry.json", { "x-futuros-auth-internal": secret }), env, { fetchImpl })).toBeUndefined();
  expect((await authWall(xhr("/data/registry.json"), env, { fetchImpl }))?.status).toBe(401);
  expect((await authWall(xhr("/data/registry.json", { "x-futuros-auth-internal": "wrong".repeat(5) }), env, { fetchImpl }))?.status).toBe(401);
  expect((await authWall(xhr("/data/registry.json", { [INTERNAL_HEADER]: "1" }), env, { fetchImpl }))?.status).toBe(401);
  // Not a blanket pass: other private paths stay behind the wall.
  expect((await authWall(xhr("/api/saved", { "x-futuros-auth-internal": secret }), env, { fetchImpl }))?.status).toBe(401);
});
