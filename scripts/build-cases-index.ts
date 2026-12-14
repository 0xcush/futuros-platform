#!/usr/bin/env bun
// Builds /public/data/cases/_index.json by reading every *.json case file
// and extracting the index-relevant subset. Run after authoring/editing cases.
//
//   bun run scripts/build-cases-index.ts

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CASES_DIR = join(import.meta.dir, "..", "public", "data", "cases");
const OUT = join(CASES_DIR, "_index.json");

// Fields lifted from each case file into _index.json.
//
// The `*_en` / `*_pt` siblings MUST travel with their Spanish base: the cards on
// /casos and in the country appendix read the index (not the full case file), so
// dropping them rendered every card in Spanish while the case detail page — which
// reads the full file — rendered fully translated. `outcome_metrics` is copied
// wholesale, so each metric's `label_en` / `label_pt` ride along inside it.
const indexFields = [
  "slug",
  "tab",
  "name",
  "name_en",
  "name_pt",
  "geography",
  "year_start",
  "year_end",
  "outcome",
  "parameters",
  "sectors",
  "one_liner",
  "one_liner_en",
  "one_liner_pt",
  "replicability",
  "outcome_metrics",
  "photo_placeholder",
] as const;

const files = readdirSync(CASES_DIR).filter(
  (f) => f.endsWith(".json") && f !== "_index.json"
);

const cases = files
  .map((f) => {
    const raw = JSON.parse(readFileSync(join(CASES_DIR, f), "utf8"));
    const slim: Record<string, unknown> = {};
    // Omit absent keys entirely (rather than writing `undefined`/`null`) so a
    // missing translation falls back to the Spanish base in the UI resolvers.
    for (const k of indexFields) if (raw[k] !== undefined) slim[k] = raw[k];
    return slim;
  })
  .sort((a, b) => String(a.slug).localeCompare(String(b.slug)));

const index = {
  generated_at: new Date().toISOString(),
  cases,
};

writeFileSync(OUT, JSON.stringify(index, null, 2));
console.log(`wrote ${OUT} — ${cases.length} cases`);
