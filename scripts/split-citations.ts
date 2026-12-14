#!/usr/bin/env bun
/**
 * split-citations.ts — per-country citation shards for the country Fuentes panel.
 *
 * The full public/data/citations.json is ~990KB / ~3,068 records and was fetched
 * whole by CountrySources (the per-country "09 · fuentes" panel) just to filter
 * it down to one country's ~100 rows. This script emits per-country shards so
 * that panel fetches ~30x less.
 *
 * WHAT THIS DOES NOT TOUCH: the SourceTrace citation drawer resolves ARBITRARY
 * citation IDs from an in-memory registry (components/citations/registry.tsx)
 * populated by the parameter/chat/case payloads, with a synchronous source-
 * registry fallback — it never reads citations.json. So sharding the Fuentes
 * panel is safe: arbitrary-ID resolution is unaffected, and the full file stays
 * in place as the fallback (and as the source the build's check-source-links
 * gate validates).
 *
 * Partition rule: a record belongs to country <ISO> when its id contains
 * `-<iso>-` (lowercased) — exactly the filter CountrySources already applies.
 * The ~24 records that mention two countries land in BOTH shards (correct: the
 * panel would surface them under either country). Regional/aggregate records
 * (no `-<iso>-`) are intentionally excluded — the panel never shows them.
 *
 * Output: public/data/citations/<iso>.json (one array per country) + an
 * _index.json manifest. Idempotent; safe to re-run after re-baking citations.
 *
 * Usage: bun run scripts/split-citations.ts
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SRC = join(ROOT, "public", "data", "citations.json");
const OUT_DIR = join(ROOT, "public", "data", "citations");

// Canonical 25-country roster (matches src/data/geographies.ts COUNTRIES).
const ISO3 = [
  "MEX", "GTM", "BLZ", "HND", "SLV", "NIC", "CRI", "PAN",
  "COL", "VEN", "ECU", "PER", "BOL",
  "CHL", "ARG", "URY", "PRY",
  "BRA",
  "GUY", "SUR",
  "CUB", "DOM", "HTI", "JAM", "TTO",
];

interface CitationRec {
  id: string;
  title?: string;
  source?: string;
  year?: number | string;
  url?: string;
  [k: string]: unknown;
}

function main(): void {
  if (!existsSync(SRC)) {
    console.error(`split-citations: ${SRC} not found`);
    process.exit(1);
  }
  const raw = JSON.parse(readFileSync(SRC, "utf8"));
  const all: CitationRec[] = Array.isArray(raw)
    ? raw
    : (raw.citations ?? raw.entries ?? []);

  if (!all.length) {
    console.error("split-citations: source has 0 records");
    process.exit(1);
  }

  mkdirSync(OUT_DIR, { recursive: true });

  const manifest: Record<string, number> = {};
  let totalSharded = 0;

  for (const iso of ISO3) {
    const needle = `-${iso.toLowerCase()}-`;
    const shard = all.filter((c) => (c.id ?? "").toLowerCase().includes(needle));
    writeFileSync(join(OUT_DIR, `${iso}.json`), JSON.stringify(shard));
    manifest[iso] = shard.length;
    totalSharded += shard.length;
  }

  writeFileSync(
    join(OUT_DIR, "_index.json"),
    JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        source: "public/data/citations.json",
        total_records: all.length,
        countries: ISO3.length,
        sharded_records: totalSharded,
        per_country: manifest,
      },
      null,
      2,
    ),
  );

  const matched = new Set<string>();
  for (const c of all) {
    const id = (c.id ?? "").toLowerCase();
    if (ISO3.some((iso) => id.includes(`-${iso.toLowerCase()}-`))) matched.add(c.id);
  }

  console.log(
    `✓ split-citations: ${ISO3.length} shards from ${all.length} records ` +
      `(${matched.size} country-matched, ${all.length - matched.size} regional/aggregate kept only in the full file).`,
  );
}

main();
