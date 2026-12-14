#!/usr/bin/env bun
/**
 * check-citations.ts — citation-resolution gate (pre-build).
 *
 * The platform's core promise (Q8): every cited number resolves to a primary
 * source within 2 clicks. This enforces it for the pilot layer: every citation
 * id referenced by a pilot (citations[]) or an archetype (verifications,
 * comparable_cases, problem_metrics) MUST resolve to one of:
 *   1. a record in public/data/citations.json,
 *   2. a record in the archetype's own citations[],
 *   3. a known source-registry key (inferSourceKey ≠ UNKNOWN) — i.e. the
 *      synchronous drawer fallback can deep-link it.
 * A reference that resolves to none of these is a dead citation — the build
 * fails so it's fixed before it ships, never shown to a stakeholder as dead text.
 *
 * Run: bun run scripts/check-citations.ts
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { inferSourceKey } from "../src/lib/source-registry";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PILOTS = join(ROOT, "public/data/pilots");
const ARCHES = join(ROOT, "public/data/pilot-archetypes");
const CITATIONS = join(ROOT, "public/data/citations.json");

// 1. Records available globally.
const recordIds = new Set<string>();
try {
  const cit = JSON.parse(readFileSync(CITATIONS, "utf8"));
  const arr = Array.isArray(cit) ? cit : (cit.citations ?? cit.entries ?? []);
  for (const c of arr) if (c?.id) recordIds.add(c.id);
} catch (e) {
  console.error(`✗ check-citations: cannot read citations.json — ${(e as Error).message}`);
  process.exit(1);
}

// 2. Archetype records + the refs each archetype makes.
const archCitationIds = new Set<string>();
type Ref = { id: string; where: string };
const refs: Ref[] = [];

for (const f of readdirSync(ARCHES).filter((n) => n.endsWith(".json"))) {
  let a: any;
  try { a = JSON.parse(readFileSync(join(ARCHES, f), "utf8")); }
  catch (e) { console.error(`✗ ${f}: invalid JSON — ${(e as Error).message}`); process.exit(1); }
  for (const c of a.citations ?? []) if (c?.id) archCitationIds.add(c.id);
  for (const v of a.verifications ?? []) if (v?.citation_id) refs.push({ id: v.citation_id, where: f });
  for (const c of a.comparable_cases ?? []) if (c?.citation_id) refs.push({ id: c.citation_id, where: f });
  for (const m of a.problem_metrics ?? []) if (m?.citation_id) refs.push({ id: m.citation_id, where: f });
}

// 3. Pilot refs.
for (const f of readdirSync(PILOTS).filter((n) => n.endsWith(".json") && n !== "_index.json")) {
  let t: any;
  try { t = JSON.parse(readFileSync(join(PILOTS, f), "utf8")); }
  catch (e) { console.error(`✗ ${f}: invalid JSON — ${(e as Error).message}`); process.exit(1); }
  for (const id of t.citations ?? []) if (id) refs.push({ id, where: f });
}

// 4. Resolve.
const resolves = (id: string): boolean =>
  recordIds.has(id) || archCitationIds.has(id) || inferSourceKey(id) !== "UNKNOWN";

const dead = new Map<string, Set<string>>(); // id → files
for (const r of refs) {
  if (!resolves(r.id)) {
    if (!dead.has(r.id)) dead.set(r.id, new Set());
    dead.get(r.id)!.add(r.where);
  }
}

const distinctRefs = new Set(refs.map((r) => r.id));
if (dead.size > 0) {
  console.error(`\n✗ check-citations: ${dead.size} dead citation id(s) of ${distinctRefs.size} referenced — they resolve to no record and no known source:\n`);
  for (const [id, files] of [...dead].sort()) {
    const list = [...files].slice(0, 4).join(", ") + (files.size > 4 ? ` +${files.size - 4}` : "");
    console.error(`  ${id}  — ${list}`);
  }
  console.error(`\nFix: add a record to citations.json, an archetype citations[] entry, or a source-registry prefix in src/lib/source-registry.ts.`);
  process.exit(1);
}

console.log(`✓ check-citations: all ${distinctRefs.size} referenced citation ids resolve (${recordIds.size} global records, ${archCitationIds.size} archetype records).`);
