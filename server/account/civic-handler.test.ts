import { beforeEach, expect, test } from "bun:test";
import { resetDefaultLimiter } from "../http/rate-limit.js";
import type { PublicCivicRow } from "./civic.js";
import { handleCivicDelete, handleCivicGet, handleCivicPatch, handleCivicPost } from "./civic-handler.js";
import { alice, asUser, bob, browserReq, depsFor, type TestDeps } from "./testing.js";

beforeEach(() => resetDefaultLimiter());

const post = (deps: TestDeps, body: unknown) => handleCivicPost(browserReq("/api/civic", { method: "POST", body: JSON.stringify(body) }), deps);
const get = (deps: TestDeps, qs: string) => handleCivicGet(browserReq(`/api/civic?${qs}`), deps);

test("vote: second POST on the same proposal updates (one per person); counts reflect it", async () => {
  const deps = depsFor(alice);
  expect((await post(deps, { kind: "vote", target: "proposal:p1", payload: { value: "support" } })).status).toBe(201);
  expect((await post(deps, { kind: "vote", target: "proposal:p1", payload: { value: "oppose" } })).status).toBe(200);
  const r = (await (await get(deps, "kind=vote&target=proposal:p1")).json()) as { mine: PublicCivicRow; counts: Record<string, number> };
  expect(r.counts).toEqual({ support: 0, concern: 0, oppose: 1 });
  expect(r.mine.payload).toEqual({ value: "oppose" });
});

test("a vote that loses a race to the unique index is folded into an update", async () => {
  const deps = depsFor(alice);
  const real = deps.store.insertCivic.bind(deps.store);
  let first = true;
  deps.store.insertCivic = async (row, at) => {
    if (first) {
      first = false;
      await real(row, at);
    }
    return real(row, at);
  };
  const res = await post(deps, { kind: "vote", target: "proposal:p9", payload: { value: "concern" } });
  expect(res.status).toBe(200);
});

test("amendments list with endorsements from one query; DELETE withdraws own row only", async () => {
  const deps = depsFor(alice);
  const other = asUser(deps, bob);
  const created = (await (await post(deps, { kind: "amendment", target: "proposal:p1", payload: { text: "Enmienda uno" } })).json()) as { item: PublicCivicRow };
  await post(deps, { kind: "amendment", target: "proposal:p1", payload: { text: "Enmienda dos" } });
  await post(other, { kind: "vote", target: `amendment:${created.item.id}`, payload: { value: "endorse" } });
  let listCalls = 0;
  const realMany = deps.store.listCivicForTargets.bind(deps.store);
  deps.store.listCivicForTargets = async (k, t) => {
    listCalls++;
    return realMany(k, t);
  };
  const mine = (await (await get(deps, "kind=amendment&target=proposal:p1")).json()) as { items: PublicCivicRow[] };
  expect(listCalls).toBe(1); // no N+1
  const first = mine.items.find((i) => i.id === created.item.id)!;
  expect(first.endorsements).toBe(1);
  expect(first.endorsed_by_me).toBe(false);
  expect(first.my_endorsement_id).toBeNull();
  const asBob = (await (await get(other, "kind=amendment&target=proposal:p1")).json()) as { items: PublicCivicRow[] };
  expect(asBob.items.find((i) => i.id === created.item.id)!.my_endorsement_id).toBeTruthy();
  expect(first.mine).toBe(true);
  expect(first.payload.display_name).toBe("Alice");
  const del = (d: TestDeps) => handleCivicDelete(browserReq(`/api/civic?id=${created.item.id}`, { method: "DELETE" }), d);
  expect((await del(other)).status).toBe(404);
  expect((await del(deps)).status).toBe(200);
  const after = (await (await get(deps, "kind=amendment&target=proposal:p1")).json()) as { items: PublicCivicRow[] };
  expect(after.items.length).toBe(1);
});

test("endorsing an unknown or withdrawn amendment -> 404", async () => {
  const deps = depsFor(alice);
  expect((await post(deps, { kind: "vote", target: "amendment:nope", payload: { value: "endorse" } })).status).toBe(404);
});

test("PATCH edits own comment text and keeps display_name", async () => {
  const deps = depsFor(alice);
  const created = (await (await post(deps, { kind: "comment", target: "proposal:p1", payload: { text: "Primera versión" } })).json()) as { item: PublicCivicRow };
  const patch = (d: TestDeps, id: string, text: string) =>
    handleCivicPatch(browserReq("/api/civic", { method: "PATCH", body: JSON.stringify({ id, payload: { text } }) }), d);
  const r = await patch(deps, created.item.id, "Segunda versión");
  expect(r.status).toBe(200);
  expect(((await r.json()) as { item: PublicCivicRow }).item.payload).toEqual({ text: "Segunda versión", display_name: "Alice", org_name: null });
  expect((await patch(asUser(deps, bob), created.item.id, "hackeado")).status).toBe(404);
  expect((await patch(deps, "nope", "abc")).status).toBe(404);
});

test("consensus GET returns identified vectors only; summary groups by target", async () => {
  const deps = depsFor(alice);
  await post(deps, { kind: "consensus", target: "consenso:latam-2035", payload: { votes: "aadpaadpaadp" } });
  const c = (await (await get(deps, "kind=consensus&target=consenso:latam-2035")).json()) as { vectors: string[]; mine: PublicCivicRow };
  expect(c.vectors).toEqual(["aadpaadpaadp"]);
  await post(deps, { kind: "vote", target: "proposal:p2", payload: { value: "concern" } });
  const s = (await (await get(deps, "kind=vote&summary=proposal:")).json()) as { summary: Record<string, { concern: number }> };
  expect(s.summary["proposal:p2"].concern).toBe(1);
});

test("GET with bad kind/target -> 400; POST invalid -> 400; unauthenticated -> 401", async () => {
  const deps = depsFor(alice);
  expect((await get(deps, "kind=nope&target=proposal:p1")).status).toBe(400);
  expect((await get(deps, "kind=vote&target=user:x")).status).toBe(400);
  expect((await post(deps, { kind: "vote", target: "proposal:p1", payload: { value: "maybe" } })).status).toBe(400);
  expect((await get(depsFor(null), "kind=vote&target=proposal:p1")).status).toBe(401);
});

test("writes are rate limited per user", async () => {
  const deps = depsFor(alice);
  let last = 0;
  for (let i = 0; i < 61; i++) last = (await post(deps, { kind: "vote", target: "proposal:p1", payload: { value: "support" } })).status;
  expect(last).toBe(429);
});
