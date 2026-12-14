#!/usr/bin/env bun
// Builds /public/data/positions/_index.json from every *.json position pair.
//
//   bun run build:positions-index    # rewrite the index from the pair files
//   bun run check:positions          # verify the committed index matches (prebuild gate)
//
// The index is DERIVED data: /api/chat addresses the positions dataset through it
// (server/chat/datasets.ts -> indexPath "positions/_index.json", arrayKey "pairs"),
// so a stale index means the assistant cannot see a pair that exists on disk, or
// serves a topic/case list that no longer matches the pair file. Until now the index
// had no committed generator and was last rebuilt by hand, so it drifted. The check
// runs in prebuild to stop that recurring.
//
// generated_at is deliberately sticky: it is re-stamped (to the UTC day, not the wall
// clock) only when the derived pairs actually change. Rebuilding an unchanged index is
// therefore byte-identical and produces no diff churn.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "..", "public", "data", "positions");
const OUT = join(DIR, "_index.json");
const CASES_INDEX = join(import.meta.dir, "..", "public", "data", "cases", "_index.json");
const PILOTS_INDEX = join(import.meta.dir, "..", "public", "data", "pilots", "_index.json");

const CHECK = process.argv.includes("--check");

const indexFields = ["id", "topic", "parameters", "case_slugs", "pilot_slugs"] as const;

type Pair = Record<(typeof indexFields)[number], unknown>;

const errors: string[] = [];
const warnings: string[] = [];

/* ── derive the pairs ─────────────────────────────────────────────────────── */

const files = readdirSync(DIR)
  .filter((f) => f.endsWith(".json") && f !== "_index.json")
  .sort();

const pairs: Pair[] = files
  .map((f) => {
    const raw = JSON.parse(readFileSync(join(DIR, f), "utf8")) as Record<string, unknown>;
    const expectedId = f.replace(/\.json$/, "");
    if (raw.id !== expectedId) {
      errors.push(`${f}: "id" is ${JSON.stringify(raw.id)}, expected "${expectedId}" (id must match filename)`);
    }
    if (typeof raw.topic !== "string" || !raw.topic.trim()) {
      errors.push(`${f}: missing or empty "topic"`);
    }
    for (const arrayField of ["parameters", "case_slugs", "pilot_slugs"] as const) {
      if (!Array.isArray(raw[arrayField])) {
        errors.push(`${f}: "${arrayField}" must be an array (got ${typeof raw[arrayField]})`);
      }
    }
    const slim = {} as Pair;
    for (const k of indexFields) slim[k] = raw[k];
    return slim;
  })
  .sort((a, b) => String(a.id).localeCompare(String(b.id)));

/* ── referential integrity of the slugs the index carries ─────────────────── */

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

if (existsSync(CASES_INDEX)) {
  const caseIndex = JSON.parse(readFileSync(CASES_INDEX, "utf8")) as { cases?: Array<{ slug?: unknown }> };
  const known = new Set((caseIndex.cases ?? []).map((c) => String(c.slug)));
  for (const p of pairs) {
    for (const slug of strings(p.case_slugs)) {
      if (!known.has(slug)) errors.push(`${String(p.id)}: case_slug "${slug}" is not in cases/_index.json`);
    }
  }
} else {
  warnings.push("cases/_index.json not found — skipped case_slug integrity check");
}

// pilot_slugs are reported but NOT enforced: all 15 slugs currently referenced by the
// pair files are dangling (no matching entry in pilots/_index.json). That is a
// pre-existing defect in the position files, which this generator cannot invent a fix
// for; enforcing it here would only produce a gate nobody can pass. Repair the position
// files (or add the pilots), then promote this warning to an error.
if (existsSync(PILOTS_INDEX)) {
  const pilotIndex = JSON.parse(readFileSync(PILOTS_INDEX, "utf8")) as Array<{ slug?: unknown }>;
  const known = new Set((Array.isArray(pilotIndex) ? pilotIndex : []).map((p) => String(p.slug)));
  const dangling = pairs.flatMap((p) =>
    strings(p.pilot_slugs)
      .filter((s) => !known.has(s))
      .map((s) => `${String(p.id)} -> ${s}`)
  );
  if (dangling.length) {
    const shown = dangling.slice(0, 5).join(", ");
    const rest = dangling.length > 5 ? `, +${dangling.length - 5} more` : "";
    warnings.push(`${dangling.length} pilot_slug(s) resolve to no pilot (pre-existing): ${shown}${rest}`);
  }
}

/* ── compare against what is committed, then write or report ──────────────── */

type Index = { generated_at: string; pairs: Pair[] };

const committed: Index | null = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, "utf8")) as Index) : null;
const pairsChanged = JSON.stringify(committed?.pairs ?? null) !== JSON.stringify(pairs);

const generated_at =
  committed && !pairsChanged
    ? committed.generated_at // sticky: unchanged data keeps its stamp, so no diff churn
    : `${new Date().toISOString().slice(0, 10)}T00:00:00Z`;

const index: Index = { generated_at, pairs };
const serialized = `${JSON.stringify(index, null, 2)}\n`;

for (const w of warnings) console.warn(`  warn: ${w}`);

if (errors.length) {
  console.error(`positions index: ${errors.length} error(s)`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

if (CHECK) {
  if (committed === null) {
    console.error(`positions index: ${OUT} is missing — run \`bun run build:positions-index\``);
    process.exit(1);
  }
  if (pairsChanged || readFileSync(OUT, "utf8") !== serialized) {
    const why = pairsChanged ? "pair content differs" : "formatting differs";
    console.error(`positions index: ${OUT} is stale (${why}) — run \`bun run build:positions-index\``);
    process.exit(1);
  }
  console.log(`positions index OK — ${pairs.length} pairs in sync`);
} else {
  writeFileSync(OUT, serialized);
  console.log(`wrote ${OUT} — ${pairs.length} pairs${pairsChanged ? "" : " (unchanged)"}`);
}
