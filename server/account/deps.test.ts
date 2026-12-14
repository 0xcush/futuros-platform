import { beforeEach, expect, test } from "bun:test";
import { resetDefaultLimiter } from "../http/rate-limit.js";
import { authenticate, originAllowed, requireWrite } from "./deps.js";
import { alice, browserReq, depsFor } from "./testing.js";

beforeEach(() => resetDefaultLimiter());

test("authenticate: no session -> 401 auth_required", async () => {
  const r = await authenticate(browserReq("/api/preferences"), depsFor(null));
  expect("response" in r && r.response.status).toBe(401);
});

test("authenticate: a soft-deleted user reads as signed out (401), the tab holding the cookie writes nothing", async () => {
  const r = await authenticate(browserReq("/api/preferences"), depsFor({ ...alice, deletedAt: "2026-10-13T00:00:00.000Z" }));
  expect("response" in r && r.response.status).toBe(401);
});

test("originAllowed: only Origin counts, Sec-Fetch-* is ignored", () => {
  const env = { VERCEL_ENV: "development" };
  const mk = (h: Record<string, string>) => new Request("https://futuros.xyz/api/saved", { method: "POST", headers: h });
  expect(originAllowed(mk({ origin: "https://futuros.xyz" }), env)).toBe(true);
  expect(originAllowed(mk({ origin: "https://evil.example", "sec-fetch-site": "same-origin" }), env)).toBe(false);
  expect(originAllowed(mk({ "sec-fetch-site": "same-origin" }), env)).toBe(false);
});

test("requireWrite: cross-origin -> 403, same-origin -> user", async () => {
  const cross = new Request("https://futuros.xyz/api/saved", { method: "POST", headers: { origin: "https://evil.example" } });
  const r1 = await requireWrite(cross, depsFor(alice), "ws");
  expect("response" in r1 && r1.response.status).toBe(403);
  const r2 = await requireWrite(browserReq("/api/saved", { method: "POST" }), depsFor(alice), "ws");
  expect("user" in r2 && r2.user.id).toBe("u_alice");
});

test("requireWrite: budget exhausted -> 429 with Retry-After", async () => {
  const deps = depsFor(alice);
  for (let i = 0; i < 3; i++) await requireWrite(browserReq("/api/saved", { method: "POST" }), deps, "tiny", 3);
  const r = await requireWrite(browserReq("/api/saved", { method: "POST" }), deps, "tiny", 3);
  expect("response" in r && r.response.status).toBe(429);
  if ("response" in r) expect(r.response.headers.get("Retry-After")).toBeTruthy();
});
