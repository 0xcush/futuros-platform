#!/usr/bin/env bun
/**
 * fix-cache-orphans.ts — close orphan citation_ids in parameter-cache.
 *
 * Orphans fall into two classes we fix without shrinking the corpus:
 *   1. `corr-*` — derived correlation chips. They are not observed figures; strip
 *      the citation_id so CiteRef never invents a synthetic chip for them.
 *   2. Year-forward / missing-year ids (e.g. wb-…-2025) — remap to the nearest
 *      existing citations.json record for the same indicator+geo prefix, or strip
 *      when no sibling exists.
 *
 * Does NOT invent citations. Does NOT drop instruments or indicators.
 *
 * Run: bun run scripts/fix-cache-orphans.ts [--write]
 * Then: bun run scripts/check-parameter-cache-citations.ts
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WRITE = process.argv.includes("--write");
const CITATIONS = join(ROOT, "public/data/citations.json");
const CACHE = join(ROOT, "public/data/parameter-cache");

const cites = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<{ id: string }>;
const ids = new Set(cites.map((c) => c.id));

/** Prefer exact year-1, then year-2 … then any same-prefix sibling. */
function remapId(id: string): string | null {
  if (ids.has(id)) return id;
  const m = id.match(/^(.*-)(\d{4})$/);
  if (m) {
    const base = m[1];
    const year = Number(m[2]);
    for (let d = 1; d <= 6; d++) {
      for (const y of [year - d, year + d]) {
        const cand = `${base}${y}`;
        if (ids.has(cand)) return cand;
      }
    }
  }
  return null;
}

let strippedCorr = 0;
let remapped = 0;
let strippedOther = 0;
let filesTouched = 0;

function walk(o: any): boolean {
  let changed = false;
  if (!o || typeof o !== "object") return false;
  if (Array.isArray(o)) {
    for (const x of o) if (walk(x)) changed = true;
    return changed;
  }
  if (typeof o.citation_id === "string") {
    const id = o.citation_id;
    if (!ids.has(id)) {
      if (id.startsWith("corr-")) {
        delete o.citation_id;
        strippedCorr++;
        changed = true;
      } else {
        const next = remapId(id);
        if (next) {
          o.citation_id = next;
          remapped++;
          changed = true;
        } else {
          delete o.citation_id;
          strippedOther++;
          changed = true;
        }
      }
    }
  }
  for (const v of Object.values(o)) if (walk(v)) changed = true;
  return changed;
}

for (const f of readdirSync(CACHE).filter((n) => n.endsWith(".json"))) {
  const p = join(CACHE, f);
  const cell = JSON.parse(readFileSync(p, "utf8"));
  if (walk(cell)) {
    filesTouched++;
    if (WRITE) writeFileSync(p, JSON.stringify(cell) + "\n");
  }
}

console.log(
  `${WRITE ? "wrote" : "would write"}: files=${filesTouched} stripped_corr=${strippedCorr} remapped=${remapped} stripped_other=${strippedOther}`,
);
if (!WRITE) console.log("Re-run with --write to apply.");
