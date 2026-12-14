/**
 * check-hf-publish — only nasa-power.json may live under
 * public/data/hf-observations/, and it must be a non-empty NASA_POWER store.
 *
 * Empty shells (observations: []) and unpublished feeds (CHIRPS, FIRMS, Ember,
 * …) are a defect: they serve a 200 that looks live.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const HF_DIR = join(ROOT, "public/data/hf-observations");
const ALLOWED = "nasa-power.json";

if (!existsSync(HF_DIR)) {
  console.error(`✗ ${HF_DIR} missing`);
  process.exit(1);
}

const files = readdirSync(HF_DIR).filter((f) => f.endsWith(".json")).sort();
const extra = files.filter((f) => f !== ALLOWED);
let failed = extra.length > 0;
if (extra.length) {
  console.error(`✗ unpublished HF JSON (delete, do not serve empty/extra stores):\n  ${extra.join("\n  ")}`);
}

const powerPath = join(HF_DIR, ALLOWED);
if (!existsSync(powerPath)) {
  console.error(`✗ missing published HF feed: ${ALLOWED}`);
  process.exit(1);
}

let raw: { source?: string; observations?: unknown };
try {
  raw = JSON.parse(readFileSync(powerPath, "utf8")) as { source?: string; observations?: unknown };
} catch (e) {
  console.error(`✗ ${ALLOWED} is not JSON: ${(e as Error).message}`);
  process.exit(1);
}

if (raw.source !== "NASA_POWER") {
  console.error(`✗ ${ALLOWED} source=${raw.source} — expected NASA_POWER`);
  failed = true;
}
const nObs = Array.isArray(raw.observations) ? raw.observations.length : 0;
if (nObs === 0) {
  console.error(`✗ ${ALLOWED} has empty observations — unpublished, not a live store`);
  failed = true;
}

if (failed) process.exit(1);
console.log(`✓ HF publish: ${ALLOWED} (${nObs} observations), no extra shells`);
