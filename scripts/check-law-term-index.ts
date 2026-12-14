#!/usr/bin/env bun
/**
 * check-law-term-index.ts — law term-index coverage must be 100% of the
 * regulation corpus (instrument_count from regulation/_index.json). Local term
 * index only; Voyage remains opt-in and fail-closed.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REG = join(ROOT, "public/data/regulation");
const INDEX = join(REG, "_index.json");
const TERM = join(REG, "term-index.json");

if (!existsSync(TERM)) {
  console.error("✗ check-law-term-index: missing public/data/regulation/term-index.json — run bun run scripts/bake-law-term-index.ts");
  process.exit(1);
}

const reg = JSON.parse(readFileSync(INDEX, "utf8")) as { instrument_count: number };
const term = JSON.parse(readFileSync(TERM, "utf8")) as {
  indexed: number;
  expected_instruments: number;
  voyage?: boolean;
};

if (term.voyage === true) {
  console.error("✗ check-law-term-index: term-index must be local (voyage:false); paid Voyage stays opt-in elsewhere");
  process.exit(1);
}

if (term.expected_instruments !== reg.instrument_count) {
  console.error(
    `✗ check-law-term-index: term-index expected ${term.expected_instruments} but regulation/_index has ${reg.instrument_count}`,
  );
  process.exit(1);
}

if (term.indexed !== reg.instrument_count) {
  console.error(
    `✗ check-law-term-index: coverage ${term.indexed}/${reg.instrument_count} — must be 100% of the law corpus (do not drop instruments)`,
  );
  process.exit(1);
}

console.log(`✓ check-law-term-index: ${term.indexed}/${reg.instrument_count} local terms (voyage opt-in elsewhere).`);
