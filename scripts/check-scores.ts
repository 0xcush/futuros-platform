/**
 * Prebuild gate: the composite index (public/data/scores.json) must exist and
 * be well-formed before a build ships. The country overview now reads its
 * headline scores from this file; a missing or corrupt index would silently
 * degrade every score to zero. Fail the build instead.
 *
 * Checks:
 *   - file present and parseable
 *   - covers every geography found in parameter-cache (minus quarantined)
 *   - every geo has ≥1 pillar with a score, and composite ∈ [0,100]
 *   - no NaN / out-of-range scores in any pillar series
 *
 * This is a shape/coverage gate, not a freshness gate — run `bun run
 * scripts/bake-composite-scores.ts` after changing parameter-cache to refresh.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SCORES = path.join(ROOT, "public", "data", "scores.json");
const CACHE_DIR = path.join(ROOT, "public", "data", "parameter-cache");

function fail(msg: string): never {
  console.error(`✗ check-scores: ${msg}`);
  process.exit(1);
}

const raw = await fs.readFile(SCORES, "utf8").catch(() => null);
if (!raw) fail("public/data/scores.json missing — run scripts/bake-composite-scores.ts");

let data: any;
try {
  data = JSON.parse(raw!);
} catch {
  fail("scores.json is not valid JSON");
}

if (!data.geographies || typeof data.geographies !== "object") fail("scores.json has no geographies map");

// Expected geographies = those present (non-quarantined) in parameter-cache.
const cacheFiles = (await fs.readdir(CACHE_DIR)).filter((f) => f.endsWith(".json"));
const expectedGeos = new Set<string>();
for (const f of cacheFiles) {
  const env = JSON.parse(await fs.readFile(path.join(CACHE_DIR, f), "utf8"));
  if (env.quarantine) continue;
  expectedGeos.add(f.replace(/\.json$/, "").split("__")[1]);
}

const missing = [...expectedGeos].filter((g) => !data.geographies[g]);
if (missing.length) fail(`missing geographies in scores.json: ${missing.join(", ")}`);

let geoCount = 0;
let pillarScores = 0;
for (const [geo, gs] of Object.entries<any>(data.geographies)) {
  geoCount++;
  if (typeof gs.composite !== "number" || gs.composite < 0 || gs.composite > 100)
    fail(`${geo}: composite out of range (${gs.composite})`);
  const pillars = Object.values<any>(gs.pillars ?? {});
  if (pillars.length === 0) fail(`${geo}: no pillars`);
  for (const p of pillars) {
    if (typeof p.latest !== "number" || p.latest < 0 || p.latest > 100)
      fail(`${geo}: pillar latest out of range (${p.latest})`);
    for (const pt of p.series ?? []) {
      if (typeof pt.score !== "number" || !Number.isFinite(pt.score) || pt.score < 0 || pt.score > 100)
        fail(`${geo}: pillar series score out of range (${pt.score})`);
    }
    pillarScores++;
  }
}

console.log(`✓ check-scores: ${geoCount} geographies, ${pillarScores} pillar scores, all in [0,100]`);
