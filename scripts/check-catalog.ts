#!/usr/bin/env bun
/**
 * check-catalog.ts — prebuild guard for the chat dataset registry.
 *
 * The chat's generic tools (get_dataset / search_corpus) address datasets by
 * the paths declared in server/chat/datasets.ts. If a dataset is renamed,
 * moved, or empties out, those tools 404 silently and the chat quietly loses
 * coverage. This gate fails the BUILD instead: for every registered dataset it
 * asserts the index file (or the data directory) it points at exists and is
 * populated. It also (re)emits public/data/catalog.json — a checked-in machine
 * inventory of the corpus (id, label, kind, addressing, count).
 *
 * Exits 0 on pass, 1 on the first batch of violations. Usage:
 *   bun run scripts/check-catalog.ts
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DATASETS } from "../server/chat/datasets.js";

const ROOT = new URL("..", import.meta.url).pathname;
const DATA = join(ROOT, "public", "data");

function dirHasData(relDir: string): boolean {
  const abs = join(DATA, relDir);
  if (!existsSync(abs)) return false;
  return readdirSync(abs).some((f) => f.endsWith(".json") && f !== "_index.json");
}

const errors: string[] = [];
const warnings: string[] = [];
const catalog: Array<Record<string, unknown>> = [];

// Live datasets populated by an external cadence job (the social-pulse GH Action /
// the /futuros-tick daemon), from a clean IP. They may legitimately be EMPTY in a
// fresh checkout — the ingestion code can merge before its first run (a static
// dataset never should be). Empty → warn, not fail; they still list in catalog.json.
const CADENCE_DATASETS = new Set(["social-trends", "civic-pulse", "civic-attention"]);

for (const d of DATASETS) {
  const a = d.addressing;
  let count: number | undefined;

  if (a.mode === "index") {
    const abs = join(DATA, a.indexPath);
    if (!existsSync(abs)) {
      errors.push(`${d.id}: index file missing → ${a.indexPath}`);
    } else {
      try {
        const raw = JSON.parse(readFileSync(abs, "utf8"));
        const arr = a.arrayKey ? raw[a.arrayKey] : raw;
        if (!Array.isArray(arr) || arr.length === 0) errors.push(`${d.id}: empty/malformed index → ${a.indexPath}${a.arrayKey ? ` [${a.arrayKey}]` : ""}`);
        else count = arr.length;
      } catch (e) {
        errors.push(`${d.id}: unreadable index ${a.indexPath} (${(e as Error).message})`);
      }
    }
  } else {
    const sample =
      a.mode === "cell" ? a.path({ parameter: "x", country: "XXX", state: "x" })
      : a.mode === "byCountry" ? a.path("XXX")
      : a.path("x");
    const dir = dirname(sample);
    if (!dirHasData(dir)) {
      if (CADENCE_DATASETS.has(d.id)) warnings.push(`${d.id}: no data files yet under ${dir}/ (cadence-populated — ok until first ingest)`);
      else errors.push(`${d.id}: no data files under ${dir}/`);
    }
  }

  catalog.push({
    id: d.id,
    title_es: d.title_es,
    title_en: d.title_en,
    kind: d.kind,
    summary: d.summary,
    addressing: a.mode,
    searchable: !!d.searchable,
    ...(count != null ? { count } : {}),
  });
}

// Deterministic artifact (no timestamp) so the committed file only changes when
// the registry or corpus shape changes.
writeFileSync(join(DATA, "catalog.json"), JSON.stringify({ datasets: catalog }, null, 2) + "\n");

for (const w of warnings) console.warn(`⚠ catalog: ${w}`);

if (errors.length) {
  console.error(`✗ catalog check: ${errors.length} dataset(s) broken:`);
  for (const e of errors) console.error(`   - ${e}`);
  process.exit(1);
}
console.log(`✓ catalog check: ${DATASETS.length} datasets validated → public/data/catalog.json`);
