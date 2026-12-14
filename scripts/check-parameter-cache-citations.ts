#!/usr/bin/env bun
/**
 * check-parameter-cache-citations.ts — every citation_id in parameter-cache must
 * resolve in public/data/citations.json. No syntheticCitation fallback allowed.
 *
 * This is the gate the brief asked for: the public API was clean; the cache it
 * is baked from must stay clean too.
 *
 * Run: bun run scripts/check-parameter-cache-citations.ts
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CITATIONS = join(ROOT, "public/data/citations.json");
const CACHE = join(ROOT, "public/data/parameter-cache");

const cites = JSON.parse(readFileSync(CITATIONS, "utf8"));
const arr = Array.isArray(cites) ? cites : (cites.citations ?? []);
const ids = new Set<string>(arr.map((c: { id?: string }) => c?.id).filter(Boolean));

const orphan = new Map<string, Set<string>>();
let refs = 0;

function walk(o: unknown, file: string): void {
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) {
    for (const x of o) walk(x, file);
    return;
  }
  const rec = o as Record<string, unknown>;
  if (typeof rec.citation_id === "string") {
    refs++;
    if (!ids.has(rec.citation_id)) {
      if (!orphan.has(rec.citation_id)) orphan.set(rec.citation_id, new Set());
      orphan.get(rec.citation_id)!.add(file);
    }
  }
  for (const v of Object.values(rec)) walk(v, file);
}

for (const f of readdirSync(CACHE).filter((n) => n.endsWith(".json"))) {
  try {
    walk(JSON.parse(readFileSync(join(CACHE, f), "utf8")), f);
  } catch (e) {
    console.error(`✗ parameter-cache/${f}: ${(e as Error).message}`);
    process.exit(1);
  }
}

if (orphan.size > 0) {
  console.error(
    `\n✗ check-parameter-cache-citations: ${orphan.size} orphan citation_id(s) across ${refs} refs in parameter-cache:\n`,
  );
  for (const [id, files] of [...orphan].sort().slice(0, 40)) {
    console.error(`  ${id}  — ${[...files].slice(0, 3).join(", ")}`);
  }
  if (orphan.size > 40) console.error(`  … +${orphan.size - 40} more`);
  console.error(`\nFix: bun run scripts/fix-cache-orphans.ts --write`);
  process.exit(1);
}

console.log(
  `✓ check-parameter-cache-citations: ${refs} citation_id refs resolve (${ids.size} catalog records).`,
);
