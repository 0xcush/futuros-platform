#!/usr/bin/env bun
/**
 * check-search-index.ts — fail the build when the baked semantic index has
 * drifted materially behind the corpus it is supposed to cover.
 *
 * Why this exists as a separate gate: baking the index needs VOYAGE_API_KEY, so
 * it can never run on an ordinary build, and an artifact nothing verifies simply
 * rots. It rotted: the index shipped covering 8 datasets while the registry had
 * grown well past that, so newly registered surfaces were reachable by a direct
 * `get_dataset` call but invisible to `search_corpus` — the tool the model reaches
 * for on every discovery question. The failure mode is the expensive kind, because
 * the chat then tells a minister "no tenemos ese dato" about data the platform
 * demonstrably has.
 *
 * This check needs NO key: it enumerates what the bake WOULD write (the shared
 * walk in search-index-docs.ts) and compares against what the committed index
 * actually holds.
 *
 * Thresholds are deliberately loose. Day-to-day the corpus grows a few records at
 * a time between bakes and that is fine; what must never pass silently is a whole
 * dataset missing, or the index falling far enough behind that retrieval quality
 * is quietly degraded.
 *
 *   bun run scripts/check-search-index.ts          # gate (exit 1 on drift)
 *   bun run scripts/check-search-index.ts --warn   # report only (exit 0)
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { collectDocs } from "./search-index-docs.js";

const ROOT = new URL("..", import.meta.url).pathname;
const INDEX = join(ROOT, "public", "data", "search-index.json");

// A dataset registered as searchable but with ZERO vectors is always a failure:
// it means search_corpus cannot surface that surface at all.
// Beyond that, allow the index to trail the corpus by this much before failing.
const MIN_TOTAL_COVERAGE = 0.85; // index entries / expected docs
const MIN_DATASET_COVERAGE = 0.5; // per registered dataset

const warnOnly = process.argv.includes("--warn");

interface IndexFile {
  model?: string;
  count?: number;
  entries?: Array<{ dataset_id?: string }>;
}

let index: IndexFile;
try {
  index = JSON.parse(readFileSync(INDEX, "utf8")) as IndexFile;
} catch {
  console.error("[search-index] MISSING or unreadable public/data/search-index.json — run `bun run build:search-index` with VOYAGE_API_KEY set.");
  process.exit(warnOnly ? 0 : 1);
}

const entries = index.entries ?? [];
const expected = collectDocs();

const tally = (rows: Array<{ dataset_id?: string }>): Map<string, number> => {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = String(r.dataset_id ?? "");
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
};
const have = tally(entries);
const want = tally(expected);

const problems: string[] = [];
const notes: string[] = [];

for (const [dataset, wantN] of [...want.entries()].sort()) {
  const haveN = have.get(dataset) ?? 0;
  const pct = wantN === 0 ? 1 : haveN / wantN;
  if (haveN === 0) {
    problems.push(`${dataset}: NOT INDEXED AT ALL (${wantN} records in the corpus) — search_corpus cannot surface it`);
  } else if (pct < MIN_DATASET_COVERAGE) {
    problems.push(`${dataset}: ${haveN}/${wantN} indexed (${Math.round(pct * 100)}%)`);
  } else if (haveN < wantN) {
    notes.push(`${dataset}: ${haveN}/${wantN} (${Math.round(pct * 100)}%)`);
  }
}

// Vectors for a dataset that no longer exists are stale rather than dangerous:
// the runtime filters by the live registry, so they only waste bytes. Report, never fail.
for (const [dataset, haveN] of [...have.entries()].sort()) {
  if (!want.has(dataset)) notes.push(`${dataset}: ${haveN} indexed but no longer produced by the bake (stale rows)`);
}

const totalPct = expected.length === 0 ? 1 : entries.length / expected.length;
if (totalPct < MIN_TOTAL_COVERAGE) {
  problems.push(`overall: ${entries.length}/${expected.length} documents indexed (${Math.round(totalPct * 100)}%, floor ${Math.round(MIN_TOTAL_COVERAGE * 100)}%)`);
}

console.log(`[search-index] ${entries.length} vectors vs ${expected.length} corpus documents (${Math.round(totalPct * 100)}%), model ${index.model ?? "unknown"}`);
for (const n of notes) console.log(`[search-index]   trailing — ${n}`);

if (!problems.length) {
  console.log("[search-index] coverage OK.");
  process.exit(0);
}

for (const p of problems) console.error(`[search-index]   DRIFT — ${p}`);
console.error(
  "[search-index] re-bake with:  VOYAGE_API_KEY=... bun run build:search-index\n" +
    "[search-index] (the bake is resumable; a rate-limited run can simply be re-run)\n" +
    // --warn exits 0, so without a pointer this drift scrolls past in a green
    // build and nobody owns it. Name the tracked follow-up, not just the fix.
    "[search-index] tracked as FU-1 in state/FOLLOWUPS_AUDIT_JUANDI.md",
);
process.exit(warnOnly ? 0 : 1);
