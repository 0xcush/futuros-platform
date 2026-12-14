import { beforeEach, expect, test } from "bun:test";
import { resetDefaultLimiter } from "../http/rate-limit.js";
import { handleExportGet, handleExportPost } from "./export-handler.js";
import { signExportToken } from "./export-token.js";
import { alice, asUser, bob, browserReq, depsFor, SECRET, type TestDeps } from "./testing.js";
import { createMemoryStore } from "./store-memory.js";

beforeEach(() => resetDefaultLimiter());

const post = (deps: TestDeps) => handleExportPost(browserReq("/api/account/export", { method: "POST", body: "{}" }), deps);
const get = (deps: TestDeps, token: string) => handleExportGet(browserReq(`/api/account/export?token=${token}`), deps);
const tokenFor = (deps: TestDeps, uid: string, part = 0, delta = 1000) => signExportToken({ uid, part, exp: deps.now().getTime() + delta }, SECRET);

test("POST emails one signed link per part through the shared sender and audits with a hashed target", async () => {
  const deps = depsFor(alice);
  const res = await post(deps);
  expect(res.status).toBe(202);
  expect(((await res.json()) as { parts: number }).parts).toBe(1);
  expect(deps.sent.length).toBe(1);
  expect(deps.sent[0].to).toBe(alice.email);
  expect(deps.sent[0].text).toContain("/api/account/export?token=");
  const rec = deps.audits.find((a) => a.action === "account_export_requested")!;
  expect(rec.actorUserId).toBe(alice.id);
  expect(rec.target).toMatch(/^[0-9a-f]{32}$/);
  expect(JSON.stringify(deps.audits)).not.toContain(alice.email);
});

test("POST without RESEND_API_KEY -> 503 not_configured + audit row, never a crash", async () => {
  const deps = depsFor(alice);
  deps.env = { ...deps.env, RESEND_API_KEY: undefined };
  const res = await post(deps);
  expect(res.status).toBe(503);
  expect(deps.audits.map((a) => a.action)).toEqual(["account_export_unavailable"]);
  expect(deps.sent.length).toBe(0);
});

test("POST is limited to one per hour per user; a failed send is a 502 with its own audit row", async () => {
  const deps = depsFor(alice);
  expect((await post(deps)).status).toBe(202);
  expect((await post(deps)).status).toBe(429);
  resetDefaultLimiter();
  const failing = depsFor(alice);
  failing.sendEmail = async () => ({ ok: false, error: "boom" });
  expect((await post(failing)).status).toBe(502);
  expect(failing.audits.map((a) => a.action)).toEqual(["account_export_mail_failed"]);
});

test("GET needs BOTH the signed-in session of the token's user and the token", async () => {
  const deps = depsFor(alice);
  const good = tokenFor(deps, alice.id);
  const res = await get(deps, good);
  expect(res.status).toBe(200);
  expect(res.headers.get("Content-Disposition")).toContain("attachment");
  const bundle = (await res.json()) as { profile: { id: string }; parts_total: number };
  expect(bundle.profile.id).toBe(alice.id);
  expect(bundle.parts_total).toBe(1);
  // token alone (no session): 401
  expect((await get(depsFor(null), good)).status).toBe(401);
  // someone else's session with alice's token: 403, and no bundle
  const wrong = await get(asUser(deps, bob), good);
  expect(wrong.status).toBe(403);
  expect(JSON.stringify(await wrong.json())).not.toContain(alice.email);
});

test("GET: expired and tampered tokens -> 401, a part past the end -> 404", async () => {
  const deps = depsFor(alice);
  expect((await get(deps, tokenFor(deps, alice.id, 0, -1))).status).toBe(401);
  expect((await get(deps, `${tokenFor(deps, alice.id)}x`)).status).toBe(401);
  expect((await get(deps, tokenFor(deps, alice.id, 7))).status).toBe(404);
});

test("GET for a soft-deleted user -> 401 (their session is gone); a stale store row -> 410", async () => {
  const gone = { ...alice, deletedAt: "2026-10-13T00:00:00.000Z" };
  const d1 = depsFor(gone);
  expect((await get(d1, tokenFor(d1, alice.id))).status).toBe(401);
  const d2 = depsFor(alice, createMemoryStore({ users: [gone] }));
  expect((await get(d2, tokenFor(d2, alice.id))).status).toBe(410);
});
