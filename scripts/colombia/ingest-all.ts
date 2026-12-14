/**
 * ingest-all.ts — run every Colombia ingest, in dependency order, then check.
 *
 * Order matters in one place: `ingest-seismic.ts` establishes the epicenter that
 * `ingest-demographics.ts` measures every municipality against. Everything after
 * that is independent, but running them in sequence rather than in parallel
 * keeps the datos.gov.co rate limit comfortable and the log readable.
 *
 * One source failing does not stop the rest. Each script records its own
 * `unavailable` outcome, and the final `check-real-data.ts` pass is what decides
 * whether the lane as a whole is shippable.
 *
 * Run: `bun run scripts/colombia/ingest-all.ts [--refresh] [--restamp]`
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Seismic first — it writes the epicenter demographics reads. Then the rest. */
const SCRIPTS = [
  "ingest-seismic.ts",
  "ingest-demographics.ts",
  "ingest-facilities.ts",
  "ingest-procurement.ts",
  "ingest-sitreps.ts",
  "ingest-fiscal.ts",
  "ingest-situation-reports.ts",
  "ingest-feeds.ts",
  "ingest-satellite.ts",
];

const passthrough = process.argv.slice(2).filter((a) => a.startsWith("--"));
const failed: string[] = [];

for (const script of SCRIPTS) {
  console.log(`\n──── ${script} ────`);
  const result = spawnSync("bun", ["run", path.join(__dirname, script), ...passthrough], {
    stdio: "inherit",
  });
  if (result.status !== 0) {
    failed.push(script);
    console.error(`[ingest-all] ${script} salió con código ${result.status} — se continúa con las demás fuentes.`);
  }
}

console.log(`\n──── check-real-data.ts ────`);
const check = spawnSync("bun", ["run", path.join(__dirname, "check-real-data.ts")], { stdio: "inherit" });

if (failed.length) {
  console.error(`\n[ingest-all] scripts con fallo: ${failed.join(", ")}`);
}
process.exit(check.status === 0 && failed.length === 0 ? 0 : 1);
