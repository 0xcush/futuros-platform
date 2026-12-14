#!/usr/bin/env bun
/**
 * bake-subnational-all.ts — one command to regenerate the whole subnational +
 * cross-source intelligence layer, then verify it against the source.
 *
 * Runs, in order:
 *   1. ingest-adm1-series-gdl       — 33-yr ADM1 trajectories (GDL 1990–2022)
 *   2. bake-subnational-convergence — within-country σ/β convergence
 *   3. bake-subnational-gender      — gender gap (GDI + dimension ratios)
 *   4. bake-regional-convergence    — cross-country (LatAm-wide) convergence
 *   5. bake-triangulation           — cross-source agreement/disagreement
 *   6. check-subnational-series     — honesty gate (every point vs GDL source)
 *
 * Failure-isolated: a failing baker is reported but the rest still run, so a
 * transient GDL download hiccup doesn't block the others. The honesty gate runs
 * last and its failure makes the whole command exit non-zero.
 *
 * This is the "repeatable + scalable" entry point for the subnational layer —
 * wire it on the daemon's data cadence (or run by hand) so the derived data
 * stays in step with GDL + the parameter-cache as they update.
 *
 * Usage: bun run scripts/bake-subnational-all.ts
 */

import { spawnSync } from "node:child_process";

const BAKERS: [script: string, desc: string][] = [
  ["ingest-adm1-series-gdl", "subnational time series (GDL 1990–2022)"],
  ["bake-subnational-convergence", "within-country convergence (σ/β)"],
  ["bake-subnational-gender", "gender gap over time"],
  ["bake-regional-convergence", "cross-country LatAm convergence"],
  ["bake-triangulation", "cross-source validation"],
];

function run(script: string): boolean {
  const r = spawnSync("bun", ["run", `scripts/${script}.ts`], { stdio: "inherit" });
  return r.status === 0;
}

let failed = 0;
for (const [script, desc] of BAKERS) {
  console.log(`\n▶ ${desc}  (${script})`);
  if (!run(script)) { console.error(`✗ ${script} failed (continuing)`); failed++; }
}

console.log(`\n▶ honesty gate (check-subnational-series)`);
const gateOk = run("check-subnational-series");
if (!gateOk) failed++;

console.log(
  failed
    ? `\n✗ subnational regen finished with ${failed} failure(s) — see logs above`
    : `\n✓ subnational layer regenerated and verified against GDL source`,
);
process.exit(failed ? 1 : 0);
