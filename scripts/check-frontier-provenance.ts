#!/usr/bin/env bun
/**
 * check-frontier-provenance.ts — the frontier bake may not fabricate. Fail-closed.
 *
 * WHY THIS EXISTS (2026-08-23)
 * ---------------------------------------------------------------------------
 * `scripts/bake-frontier-indicators.ts` used to hold a `REGIONAL_PROFILE` table
 * of numbers typed by hand for 25 countries. Four of its eight indicators were
 * `provenance: "synthesised"`; two more claimed `provenance: "cited"` while
 * coming from the same table. Those values were served to the chat and rendered
 * on the country pillar card. Nothing in the build objected, because nothing
 * looked at them. This gate is what makes that class of defect loud.
 *
 * A row in public/data/frontier-indicators/** fails if it:
 *   1. carries `provenance` other than "cited" or null (a synthesised, modelled
 *      or estimated value has no place on a cited surface);
 *   2. carries `simulated: true` anywhere in its subtree;
 *   3. has a numeric `value` without a `citation_id`;
 *   4. cites an id that resolves to nothing — not a record in the file's own
 *      `citations[]`, not a record in public/data/citations.json, and not a
 *      source-registry key the drawer could deep-link (`inferSourceKey`);
 *   5. confuses absence with zero: `value: null` must be `status: "no-source"`,
 *      a numeric value must be "sourced" (non-zero) or "sourced-zero" (exactly 0);
 *   6. names a `source_key` that `state/frontier-sources.json` marks
 *      `redistribute: false` — a cite-only source's values may never be baked.
 *
 * Run: bun run scripts/check-frontier-provenance.ts
 */

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { inferSourceKey } from "../src/lib/source-registry";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(ROOT, "public", "data", "frontier-indicators");
const CITATIONS = join(ROOT, "public", "data", "citations.json");
const FRONTIER_SOURCES = join(ROOT, "state", "frontier-sources.json");

const ALLOWED_PROVENANCE = new Set(["cited"]);

const problems: string[] = [];
const fail = (msg: string) => problems.push(msg);

if (!existsSync(DIR)) {
  console.error(`✗ check-frontier-provenance: ${DIR} does not exist — run bake-frontier-indicators.ts`);
  process.exit(1);
}

// ─── Global citation records ────────────────────────────────────────────────
const globalIds = new Set<string>();
try {
  const raw = JSON.parse(readFileSync(CITATIONS, "utf8"));
  const arr = Array.isArray(raw) ? raw : (raw.citations ?? raw.entries ?? []);
  for (const c of arr) if (c?.id) globalIds.add(c.id);
} catch (e) {
  console.error(`✗ check-frontier-provenance: cannot read citations.json — ${(e as Error).message}`);
  process.exit(1);
}

// ─── Cite-only source keys ──────────────────────────────────────────────────
const citeOnly = new Set<string>();
try {
  const recs = JSON.parse(readFileSync(FRONTIER_SOURCES, "utf8")) as {
    key: string; license?: { redistribute?: boolean };
  }[];
  for (const r of recs) if (r?.license?.redistribute === false) citeOnly.add(r.key);
} catch (e) {
  // The licence gate is structural: without the record file we cannot prove a
  // baked value is redistributable, so refuse rather than pass silently.
  console.error(`✗ check-frontier-provenance: cannot read state/frontier-sources.json — ${(e as Error).message}`);
  process.exit(1);
}

/** Any `simulated: true` anywhere under a node, at any depth. */
function findSimulated(node: unknown, trail: string, file: string): void {
  if (Array.isArray(node)) {
    node.forEach((v, i) => findSimulated(v, `${trail}[${i}]`, file));
    return;
  }
  if (!node || typeof node !== "object") return;
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const at = trail ? `${trail}.${k}` : k;
    if (k === "simulated" && v === true) fail(`${file} · ${at} = true (a simulated value on a cited surface)`);
    findSimulated(v, at, file);
  }
}

interface Row {
  id?: string;
  value?: number | null;
  status?: string;
  provenance?: unknown;
  citation_id?: string | null;
  source_key?: string;
}

function checkRows(rows: Row[], file: string, where: string, localIds: Set<string>): void {
  rows.forEach((r, i) => {
    const at = `${where}[${i}] (${r.id ?? "?"})`;

    if (r.provenance != null && !ALLOWED_PROVENANCE.has(String(r.provenance))) {
      fail(`${file} · ${at}: provenance ${JSON.stringify(r.provenance)} — only "cited" or null may ship`);
    }

    const hasValue = typeof r.value === "number" && Number.isFinite(r.value);

    if (hasValue) {
      if (r.provenance !== "cited") {
        fail(`${file} · ${at}: has a value but provenance is ${JSON.stringify(r.provenance)}`);
      }
      if (!r.citation_id) {
        fail(`${file} · ${at}: value ${r.value} with no citation_id`);
      }
      const expected = r.value === 0 ? "sourced-zero" : "sourced";
      if (r.status !== expected) {
        fail(`${file} · ${at}: value ${r.value} carries status ${JSON.stringify(r.status)}, expected "${expected}"`);
      }
    } else {
      if (r.value !== null && r.value !== undefined) {
        fail(`${file} · ${at}: non-numeric value ${JSON.stringify(r.value)}`);
      }
      if (r.status !== "no-source") {
        fail(`${file} · ${at}: no value but status is ${JSON.stringify(r.status)} — absence is "no-source", never a zero`);
      }
      if (r.citation_id) {
        fail(`${file} · ${at}: no value but cites ${r.citation_id}`);
      }
    }

    if (r.citation_id && !localIds.has(r.citation_id) && !globalIds.has(r.citation_id)
        && inferSourceKey(r.citation_id) === "UNKNOWN") {
      fail(`${file} · ${at}: citation ${r.citation_id} resolves to nothing`);
    }

    if (r.source_key && citeOnly.has(r.source_key) && hasValue) {
      fail(`${file} · ${at}: ${r.source_key} is redistribute:false — its values may never be baked`);
    }
  });
}

// ─── Walk ───────────────────────────────────────────────────────────────────
const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();
if (!files.length) {
  console.error(`✗ check-frontier-provenance: no JSON under ${DIR}`);
  process.exit(1);
}

let rowsChecked = 0;
let valuesChecked = 0;

for (const name of files) {
  let doc: any;
  try {
    doc = JSON.parse(readFileSync(join(DIR, name), "utf8"));
  } catch (e) {
    fail(`${name}: invalid JSON — ${(e as Error).message}`);
    continue;
  }

  findSimulated(doc, "", name);

  const localIds = new Set<string>(
    ((doc.citations ?? []) as any[]).map((c) => c?.id).filter(Boolean),
  );
  for (const c of (doc.regional?.citations ?? []) as any[]) if (c?.id) localIds.add(c.id);

  const groups: [string, Row[]][] = [
    ["indicators", (doc.indicators ?? []) as Row[]],
    ["regional.indicators", (doc.regional?.indicators ?? []) as Row[]],
  ];
  for (const [where, rows] of groups) {
    if (!rows.length) continue;
    checkRows(rows, name, where, localIds);
    rowsChecked += rows.length;
    valuesChecked += rows.filter((r) => typeof r.value === "number").length;
  }
}

if (problems.length) {
  console.error(`✗ check-frontier-provenance: ${problems.length} problem(s)\n`);
  for (const p of problems.slice(0, 40)) console.error(`  ${p}`);
  if (problems.length > 40) console.error(`  … and ${problems.length - 40} more`);
  console.error(
    `\nFix by re-running bun run scripts/bake-frontier-indicators.ts. Every frontier value must be ` +
      `read out of parameter-cache with its citation; a missing value is "no-source", never a zero.`,
  );
  process.exit(1);
}

console.log(
  `✓ check-frontier-provenance: ${files.length} file(s), ${rowsChecked} rows, ` +
    `${valuesChecked} cited values — 0 synthesised, 0 simulated, 0 dead citations`,
);
