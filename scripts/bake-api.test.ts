// The two /api/v1 contract fixes only matter if the baked tree actually holds
// them: every signals cell must resolve (the 10 regional <param>__LATAM cells
// bake an explicit `[]` instead of 404ing) and the governance family must
// travel under the versioned contract with its endpoints in the manifest.
// The fill computation is pure and unit-tested directly; the baked tree under
// public/api/v1 is asserted structurally (existence + shape, never byte
// equality against public/data — the tree re-bakes on every deploy, so content
// drift between bakes is check-api's job, not this suite's).
// Run with `bun test scripts/bake-api.test.ts`.

import { test, expect } from "bun:test";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { latamSignalFills, GOVERNANCE_FAMILY } from "./bake-api.js";

const ROOT = new URL("..", import.meta.url).pathname;
const DATA = join(ROOT, "public", "data");
const API = join(ROOT, "public", "api", "v1");
const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8"));

test("latamSignalFills names exactly the regional cells the harvest missed", () => {
  const fills = latamSignalFills(
    ["salud", "educacion"],
    ["salud__ARG.json", "educacion__LATAM.json"],
  );
  expect(fills).toEqual(["salud__LATAM.json"]);
});

test("latamSignalFills is empty when every regional cell already has a file", () => {
  expect(latamSignalFills(["salud"], ["salud__LATAM.json"])).toEqual([]);
  expect(latamSignalFills([], [])).toEqual([]);
});

test("baked signals tree: every parameter's LATAM cell exists and parses as an array", () => {
  const params = readJson(join(DATA, "parameters.json")) as Array<{ slug: string }>;
  expect(params.length).toBeGreaterThan(0);
  for (const p of params) {
    const f = join(API, "signals", `${p.slug}__LATAM.json`);
    expect(existsSync(f)).toBe(true);
    expect(Array.isArray(readJson(f))).toBe(true);
  }
});

test("manifest counts.signal_files equals the number of baked signal files", () => {
  const index = readJson(join(API, "index.json"));
  const files = readdirSync(join(API, "signals")).filter((f) => f.endsWith(".json"));
  expect(index.counts.signal_files).toBe(files.length);
});

test("governance family: every source present in the corpus is baked with its expected shape", () => {
  // Identifying top-level markers per dataset — a wrong file copied under the
  // right name would slip past a bare existence check.
  const markers: Record<string, string> = {
    "resilience.json": "subindices",
    "regulation-index.json": "pillars",
    "scores.json": "geographies",
  };
  for (const g of GOVERNANCE_FAMILY) {
    expect(existsSync(join(DATA, g.src))).toBe(true); // family sources exist today
    const out = join(API, "governance", g.out);
    expect(existsSync(out)).toBe(true);
    const body = readJson(out);
    expect(body[markers[g.out]]).toBeDefined();
    expect(typeof body.generated_at).toBe("string");
  }
});

test("manifest registers the governance endpoints and their count", () => {
  const index = readJson(join(API, "index.json"));
  for (const g of GOVERNANCE_FAMILY) {
    expect(index.endpoints[g.endpoint_key]).toBe(`/api/v1/governance/${g.out}`);
  }
  expect(index.counts.governance_datasets).toBe(GOVERNANCE_FAMILY.length);
});

test("openapi declares the governance routes", () => {
  const openapi = readJson(join(API, "openapi.json"));
  for (const g of GOVERNANCE_FAMILY) {
    expect(openapi.paths[`/governance/${g.out}`]).toBeDefined();
  }
});

test("public contributions artifact NEVER carries the secret revocation handle", () => {
  // api/revoke.ts authenticates a revoke with only (contribution_id, email), so the
  // world-readable, CORS-open /api/v1/contributions.json must omit contribution_id
  // (and the contributor_id email hash + salt_version) — mirrors the computeStats
  // `recent` projection test in server/trust/ledger.test.ts. receipt_hash is the one
  // safe public handle.
  const artifact = readJson(join(API, "contributions.json"));
  expect(Array.isArray(artifact.contributions)).toBe(true);
  for (const c of artifact.contributions as Array<Record<string, unknown>>) {
    expect("contribution_id" in c).toBe(false);
    expect("contributor_id" in c).toBe(false);
    expect("salt_version" in c).toBe(false);
  }
  expect(JSON.stringify(artifact)).not.toContain('"contribution_id"');
  expect(JSON.stringify(artifact)).not.toContain('"contributor_id"');
});

test("public contributions seed (public/data) is redacted — statically served world-readable", () => {
  // scripts/export-contributions.ts writes this seed from the live ledger; it must
  // hold only the redacted shape (see redactForPublicSeed) since Vite ships public/**
  // with Cache-Control: public.
  const seed = readJson(join(DATA, "contributions.json")) as Array<Record<string, unknown>>;
  expect(Array.isArray(seed)).toBe(true);
  for (const r of seed) {
    expect("contribution_id" in r).toBe(false);
    expect("contributor_id" in r).toBe(false);
    expect("salt_version" in r).toBe(false);
  }
});
