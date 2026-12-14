import { beforeEach, expect, test } from "bun:test";
import { resetDefaultLimiter } from "../http/rate-limit.js";
import { handlePreferencesGet, handlePreferencesPost } from "./preferences-handler.js";
import { alice, browserReq, depsFor } from "./testing.js";

beforeEach(() => resetDefaultLimiter());

const post = (deps: ReturnType<typeof depsFor>, body: unknown, headers: Record<string, string> = {}) =>
  handlePreferencesPost(browserReq("/api/preferences", { method: "POST", body: JSON.stringify(body), headers }), deps);

test("GET without session -> 401", async () => {
  const res = await handlePreferencesGet(browserReq("/api/preferences"), depsFor(null));
  expect(res.status).toBe(401);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
});

test("POST stores accepted keys, reports rejected ones, GET reads them back", async () => {
  const deps = depsFor(alice);
  const res = await post(deps, { entries: [{ key: "lang", value: "en" }, { key: "ui", value: { haptics: "yes" } }, { key: "zzz", value: 1 }] });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { accepted: string[]; rejected: Array<{ key: string }> };
  expect(body.accepted).toEqual(["lang"]);
  expect(body.rejected.map((r) => r.key)).toEqual(["ui", "zzz"]);
  const get = await handlePreferencesGet(browserReq("/api/preferences"), deps);
  expect(await get.json()).toEqual({ ok: true, preferences: { lang: "en" } });
});

test("if_absent: a fresh device's local state never overwrites server preferences", async () => {
  const deps = depsFor(alice);
  await post(deps, { entries: [{ key: "lang", value: "pt" }] });
  await post(deps, { if_absent: true, entries: [{ key: "lang", value: "es" }, { key: "chat_model", value: "anthropic/claude-sonnet-5" }] });
  expect(await deps.store.getPreferences(alice.id)).toEqual({ lang: "pt", chat_model: "anthropic/claude-sonnet-5" });
});

test("a cross-origin POST is refused; a missing Origin too", async () => {
  const deps = depsFor(alice);
  const evil = new Request("https://futuros.xyz/api/preferences", { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" });
  expect((await handlePreferencesPost(evil, deps)).status).toBe(403);
  const none = new Request("https://futuros.xyz/api/preferences", { method: "POST", body: "{}" });
  expect((await handlePreferencesPost(none, deps)).status).toBe(403);
});

test("POST with a non-object body -> 400; over the cap -> 413", async () => {
  const deps = depsFor(alice);
  expect((await handlePreferencesPost(browserReq("/api/preferences", { method: "POST", body: "[1,2]" }), deps)).status).toBe(400);
  const huge = JSON.stringify({ entries: [{ key: "tour", value: { resume_at: "x".repeat(70_000) } }] });
  expect((await handlePreferencesPost(browserReq("/api/preferences", { method: "POST", body: huge }), deps)).status).toBe(413);
});

test("reads are rate limited per user", async () => {
  const deps = depsFor(alice);
  let last = 200;
  for (let i = 0; i < 301; i++) last = (await handlePreferencesGet(browserReq("/api/preferences"), deps)).status;
  expect(last).toBe(429);
});
