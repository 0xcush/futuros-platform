import { expect, test } from "bun:test";
import { SINGLETON_KINDS, validateSavedInput, validateSavedPatch } from "./saved.js";

test("singleton kinds are watchlist + the two compare trays", () => {
  expect([...SINGLETON_KINDS].sort()).toEqual(["compare_personas", "compare_pilots", "watchlist"]);
});

test("watchlist: uppercase ISO3 only, max 25, deduped", () => {
  expect(validateSavedInput({ kind: "watchlist", payload: { isos: ["MEX", "mex"] } }).ok).toBe(false);
  expect(validateSavedInput({ kind: "watchlist", payload: { isos: ["MEX", "BRA", "MEX"] } })).toEqual({
    ok: true,
    kind: "watchlist",
    name: "",
    payload: { isos: ["MEX", "BRA"] },
  });
  const many = Array.from({ length: 26 }, (_, i) => "A" + String.fromCharCode(65 + i) + "A");
  expect(validateSavedInput({ kind: "watchlist", payload: { isos: many } }).ok).toBe(false);
});

test("explore_view requires a name and a flat string map", () => {
  expect(validateSavedInput({ kind: "explore_view", payload: { search: { m: "a,b" } } }).ok).toBe(false);
  expect(validateSavedInput({ kind: "explore_view", name: "Mi vista", payload: { search: { m: "a,b", junk: 1 } } }).ok).toBe(false);
  expect(validateSavedInput({ kind: "explore_view", name: "  Mi vista ", payload: { search: { m: "a,b", view: "trend" } } })).toEqual({
    ok: true,
    kind: "explore_view",
    name: "Mi vista",
    payload: { search: { m: "a,b", view: "trend" } },
  });
});

test("compare trays cap at 3 / 4", () => {
  expect(validateSavedInput({ kind: "compare_pilots", payload: { slugs: ["a", "b", "c", "d"] } }).ok).toBe(false);
  expect(validateSavedInput({ kind: "compare_personas", payload: { ids: ["a", "b", "c", "d"] } }).ok).toBe(true);
});

test("portfolio needs 1–8 ids and an ISO saved_at", () => {
  expect(validateSavedInput({ kind: "portfolio", name: "P", payload: { ids: ["x"], saved_at: "not a date" } }).ok).toBe(false);
  expect(validateSavedInput({ kind: "portfolio", name: "P", payload: { ids: [], saved_at: "2026-10-14T00:00:00.000Z" } }).ok).toBe(false);
  expect(validateSavedInput({ kind: "portfolio", name: "P", payload: { ids: ["x"], saved_at: "2026-10-14T00:00:00.000Z" } }).ok).toBe(true);
});

test("unknown kind and oversize payload are rejected", () => {
  expect(validateSavedInput({ kind: "bookmarks", payload: {} }).ok).toBe(false);
  expect(validateSavedInput({ kind: "explore_view", name: "x", payload: { search: { m: "y".repeat(501) } } }).ok).toBe(false);
});

test("patch validates against the row's kind", () => {
  expect(validateSavedPatch("watchlist", { payload: { isos: ["ARG"] } })).toEqual({ ok: true, patch: { payload: { isos: ["ARG"] } } });
  expect(validateSavedPatch("watchlist", { name: "renamed" })).toEqual({ ok: true, patch: { name: "renamed" } });
  expect(validateSavedPatch("watchlist", {}).ok).toBe(false);
  expect(validateSavedPatch("portfolio", { payload: { ids: [] } }).ok).toBe(false);
});
