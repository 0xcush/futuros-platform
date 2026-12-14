// Tests for the NL→governed-metric resolver, run against the REAL 488-metric
// registry (no network). Verifies the deterministic ranking + the pillar filter
// + the refuse-rather-than-guess empty path. Run with `bun test`.

import { test, expect } from "bun:test";
import { FsDataSource } from "./data-fs.js";
import { rankMetrics, executeSemanticTool, type RegistryMetric, type RegistryFile } from "./tools-semantic.js";

const data = new FsDataSource(`${import.meta.dir}/../../public/data`);
/* eslint-disable @typescript-eslint/no-explicit-any */

async function loadReg(): Promise<RegistryMetric[]> {
  const f = await data.readJson<RegistryFile>("metrics/registry.json");
  if (!f?.metrics) throw new Error("registry missing");
  return f.metrics;
}

test("resolves 'bosques' to the governed forest-cover metric, in its pillar", async () => {
  const reg = await loadReg();
  const hits = rankMetrics(reg, "bosques", null, 6);
  expect(hits.length).toBeGreaterThan(0);
  expect(hits[0].id).toBe("ag_lnd_frst_zs");
  expect(hits[0].pillar).toBe("medio-ambiente-clima");
  expect(hits[0].unit).toBe("%");
});

test("pillar filter restricts every candidate to that pillar", async () => {
  const reg = await loadReg();
  const hits = rankMetrics(reg, "tasa", "seguridad", 8);
  expect(hits.length).toBeGreaterThan(0);
  for (const h of hits) {
    expect(h.pillar === "seguridad" || (h.pillars ?? []).includes("seguridad")).toBe(true);
  }
});

test("executeSemanticTool returns matches (no error); empty query is a structured error", async () => {
  const ok = await executeSemanticTool("resolve_metric", { query: "bosques" }, data, "es");
  expect((ok.result as any).matches.length).toBeGreaterThan(0);
  expect(ok.isError).toBeFalsy();

  const bad = await executeSemanticTool("resolve_metric", { query: "" }, data, "es");
  expect(bad.isError).toBe(true);
});

test("a PT metric name resolves against the registry's label_pt — no false absence", async () => {
  // A Brazilian ministry advisor asks "taxa de desemprego": before matching
  // label_pt this returned [] and the prompt then instructed a false
  // "o Futuros não rastreia essa métrica" for a metric the registry tracks.
  const reg = await loadReg();
  const hits = rankMetrics(reg, "taxa de desemprego", null, 6);
  expect(hits.length).toBeGreaterThan(0);
  expect(hits[0].label).toMatch(/desempleo|desocupación/i);
});

test("an EN metric name resolves against the registry's label_en — no false absence", async () => {
  const reg = await loadReg();
  const hits = rankMetrics(reg, "unemployment rate", null, 6);
  expect(hits.length).toBeGreaterThan(0);
  expect(hits[0].label).toMatch(/desempleo|desocupación/i);
});

test("a concept the corpus does not track returns an empty match (refuse, not guess)", async () => {
  const reg = await loadReg();
  expect(rankMetrics(reg, "zxqwv qwertz nonsense", null, 6).length).toBe(0);
  const out = await executeSemanticTool("resolve_metric", { query: "zxqwv qwertz nonsense" }, data, "es");
  expect((out.result as any).matches.length).toBe(0);
  expect(out.isError).toBeFalsy(); // empty is a valid answer, not an error
});
