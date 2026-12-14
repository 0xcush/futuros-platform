import { beforeEach, expect, test } from "bun:test";
import { resetDefaultLimiter } from "../http/rate-limit.js";
import { handleSavedDelete, handleSavedGet, handleSavedPost, handleSavedPut } from "./saved-handler.js";
import { alice, asUser, bob, browserReq, depsFor, type TestDeps } from "./testing.js";
import type { SavedItemRow } from "./types.js";

beforeEach(() => resetDefaultLimiter());

const post = (deps: TestDeps, body: unknown) => handleSavedPost(browserReq("/api/saved", { method: "POST", body: JSON.stringify(body) }), deps);
const list = async (deps: TestDeps, kind: string) =>
  ((await (await handleSavedGet(browserReq(`/api/saved?kind=${kind}`), deps)).json()) as { items: SavedItemRow[] }).items;

test("singleton kind: first POST creates (201), second updates the same row (200)", async () => {
  const deps = depsFor(alice);
  expect((await post(deps, { kind: "watchlist", payload: { isos: ["MEX"] } })).status).toBe(201);
  expect((await post(deps, { kind: "watchlist", payload: { isos: ["MEX", "BRA"] } })).status).toBe(200);
  const items = await list(deps, "watchlist");
  expect(items.length).toBe(1);
  expect(items[0].payload).toEqual({ isos: ["MEX", "BRA"] });
});

test("explore_view with an existing name updates that row instead of adding one", async () => {
  const deps = depsFor(alice);
  await post(deps, { kind: "explore_view", name: "Energía", payload: { search: { m: "a" } } });
  expect((await post(deps, { kind: "explore_view", name: "Energía", payload: { search: { m: "b" } } })).status).toBe(200);
  const items = await list(deps, "explore_view");
  expect(items.length).toBe(1);
  expect(items[0].payload).toEqual({ search: { m: "b" } });
});

test("if_absent (second-device migration): existing server state is never overwritten", async () => {
  const deps = depsFor(alice);
  await post(deps, { kind: "watchlist", payload: { isos: ["MEX", "BRA"] } });
  await post(deps, { kind: "explore_view", name: "Mi vista", payload: { search: { m: "server" } } });
  // a fresh device with an empty watchlist and a stale same-named view
  const r1 = await post(deps, { kind: "watchlist", if_absent: true, payload: { isos: [] } });
  const r2 = await post(deps, { kind: "explore_view", name: "Mi vista", if_absent: true, payload: { search: { m: "stale" } } });
  expect(r1.status).toBe(200);
  expect(((await r1.json()) as { created: boolean }).created).toBe(false);
  expect(r2.status).toBe(200);
  expect((await list(deps, "watchlist"))[0].payload).toEqual({ isos: ["MEX", "BRA"] });
  expect((await list(deps, "explore_view"))[0].payload).toEqual({ search: { m: "server" } });
  // absent on the server: it is created
  expect((await post(deps, { kind: "compare_pilots", if_absent: true, payload: { slugs: ["p-1"] } })).status).toBe(201);
});

test("a concurrent insert that loses the unique index is answered 200, never 500", async () => {
  const deps = depsFor(alice);
  const real = deps.store.insertSaved.bind(deps.store);
  let raced = false;
  deps.store.insertSaved = async (row, at) => {
    if (!raced) {
      raced = true;
      await real(row, at); // the other tab wins first
    }
    return real(row, at); // ours now hits the unique index -> null
  };
  const res = await post(deps, { kind: "watchlist", payload: { isos: ["ARG"] } });
  expect(res.status).toBe(200);
  expect(await list(deps, "watchlist")).toHaveLength(1);
  expect((await list(deps, "watchlist"))[0].payload).toEqual({ isos: ["ARG"] });
});

test("PUT and DELETE only touch the owner's rows", async () => {
  const deps = depsFor(alice);
  const created = (await (await post(deps, { kind: "portfolio", name: "P1", payload: { ids: ["x"], saved_at: "2026-10-14T00:00:00.000Z" } })).json()) as { item: SavedItemRow };
  const other = asUser(deps, bob);
  const put = (d: TestDeps, name: string) => handleSavedPut(browserReq("/api/saved", { method: "PUT", body: JSON.stringify({ id: created.item.id, name }) }), d);
  const del = (d: TestDeps) => handleSavedDelete(browserReq(`/api/saved?id=${created.item.id}`, { method: "DELETE" }), d);
  expect((await put(other, "stolen")).status).toBe(404);
  expect((await del(other)).status).toBe(404);
  expect((await put(deps, "P2")).status).toBe(200);
  expect((await del(deps)).status).toBe(200);
  expect(await list(deps, "portfolio")).toHaveLength(0);
});

test("invalid payload -> 400 with reason; bad kind filter on GET -> 400; no session -> 401", async () => {
  const deps = depsFor(alice);
  const r = await post(deps, { kind: "watchlist", payload: { isos: ["mex"] } });
  expect(r.status).toBe(400);
  expect(((await r.json()) as { reason: string }).reason).toContain("isos");
  expect((await handleSavedGet(browserReq("/api/saved?kind=nope"), deps)).status).toBe(400);
  expect((await handleSavedGet(browserReq("/api/saved"), depsFor(null))).status).toBe(401);
});

test("per-kind cap refuses the 201st row", async () => {
  const deps = depsFor(alice);
  for (let i = 0; i < 200; i++) {
    if (i % 100 === 99) resetDefaultLimiter(); // stay under the 120/min write budget
    await post(deps, { kind: "explore_view", name: `v${i}`, payload: { search: {} } });
  }
  resetDefaultLimiter();
  expect((await post(deps, { kind: "explore_view", name: "v200", payload: { search: {} } })).status).toBe(409);
});
