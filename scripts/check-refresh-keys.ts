#!/usr/bin/env bun
/**
 * check-refresh-keys.ts — preflight for the refresh paths that need credentials.
 *
 * The failure this closes: `scripts/build-search-index.ts`, `scripts/enrich.ts`
 * and the Exa provider in `scripts/sources/providers.ts` all skip SILENTLY when
 * their key is absent (`console.log(... skipping)` then `exit 0`). A scheduled
 * refresh therefore reported success while the news corpus and the search index
 * stood still, and the only trace was a `last_refreshed` in
 * public/data/refresh-meta.json that nobody was watching. Three weeks of a dead
 * corpus looked exactly like three weeks of a healthy one.
 *
 * Run this BEFORE any refresh that is supposed to advance the document corpus or
 * the search index. It exits non-zero and names the missing key, what that key
 * gates, and how stale the gated corpus already is (read from the ledger, so the
 * number is the real as-of date, not an estimate).
 *
 *   bun run scripts/check-refresh-keys.ts            # exit 1 if a key is missing
 *   bun run scripts/check-refresh-keys.ts --warn     # report, exit 0
 *   bun run scripts/check-refresh-keys.ts --require=EXA_API_KEY
 *
 * Keys are read from the environment only. This script never prints a key value.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const META = join(ROOT, "public", "data", "refresh-meta.json");

interface Gate {
  key: string;
  gates: string;
  scripts: string[];
  /** refresh-meta.json `sources` rows whose freshness this key controls. */
  ledgerRows: string[];
}

const GATES: Gate[] = [
  {
    key: "ANTHROPIC_API_KEY",
    gates: "cited signal extraction (public/data/signals via scripts/bake-signals.ts / ingest-all stage 3)",
    scripts: ["scripts/ingest-all.ts", "scripts/bake-signals.ts"],
    ledgerRows: ["signal:cli", "signal:_summary"],
  },
  {
    key: "EXA_API_KEY",
    gates: "news + document corpus (public/data/documents, public/data/news) and the chat web_search tool",
    scripts: ["scripts/ingest-documents.ts (via scripts/sources/providers.ts)", "scripts/ingest-all.ts", "scripts/enrich.ts"],
    ledgerRows: ["doc:exa", "doc:_summary"],
  },
  {
    key: "VOYAGE_API_KEY",
    gates: "baked semantic search index (public/data/search-index.json); without it chat retrieval falls back to keyword only",
    scripts: ["scripts/build-search-index.ts", "scripts/enrich.ts", "scripts/eval-retrieval.ts"],
    ledgerRows: [],
  },
];

function ledgerAge(rows: string[]): string | null {
  if (!rows.length) return null;
  let meta: { sources?: Record<string, { last_refreshed?: string }> };
  try {
    meta = JSON.parse(readFileSync(META, "utf8"));
  } catch {
    return null;
  }
  let newest = "";
  for (const r of rows) {
    const v = meta.sources?.[r]?.last_refreshed ?? "";
    if (v > newest) newest = v;
  }
  if (!newest) return null;
  const days = Math.floor((Date.now() - Date.parse(newest)) / 86_400_000);
  return `${newest.slice(0, 10)} (${days} days ago)`;
}

const warnOnly = process.argv.includes("--warn");
const required = process.argv
  .find((a) => a.startsWith("--require="))
  ?.split("=")[1]
  ?.split(",")
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean);

const checked = GATES.filter((g) => !required || required.includes(g.key));
const missing = checked.filter((g) => !process.env[g.key]?.trim());

for (const g of checked) {
  const present = !!process.env[g.key]?.trim();
  const age = ledgerAge(g.ledgerRows);
  console.log(`${present ? "OK  " : "MISS"} ${g.key} — ${g.gates}${age ? `\n       last advanced: ${age}` : ""}`);
}

if (!missing.length) {
  console.log(`[refresh-keys] all ${checked.length} required key(s) present.`);
  process.exit(0);
}

console.error("");
for (const g of missing) {
  const age = ledgerAge(g.ledgerRows);
  console.error(`[refresh-keys] MISSING ${g.key}`);
  console.error(`  gates: ${g.gates}`);
  console.error(`  scripts that will no-op without it: ${g.scripts.join(", ")}`);
  if (age) console.error(`  the gated corpus last advanced: ${age} — it will NOT move in this run`);
  console.error(`  set it in the environment (Vercel project env for deploys) and re-run.`);
}
console.error(
  `[refresh-keys] ${missing.length} of ${checked.length} refresh credential(s) missing. ` +
    `Refusing to report a refresh as complete.`,
);
process.exit(warnOnly ? 0 : 1);
