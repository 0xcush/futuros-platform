/**
 * Prebuild gate: no fabricated provenance in public/data.
 *
 * The 2026-07-23 data audit found 89 hash-shaped strings that were never
 * digests: 51 policy proposals and 38 bills carried truncated 16-hex
 * "sha256:…" values, and 124 AI-register rows carried ellipsis stubs like
 * "sha256:8e2f1a4c…". They rendered next to real citations and implied a
 * cryptographic guarantee that does not exist. Two route files also passed
 * hardcoded fake digests into ProvenanceFooter.
 *
 * Rule: any string under a *_hash / *Hash / hash / digest / signature /
 * merkle_root key must either be a full 64-hex SHA-256 digest (optionally
 * "sha256:"-prefixed) or an explicit non-digest placeholder from ALLOWED_
 * PLACEHOLDERS. Anything in between (a truncated hex run, an ellipsis stub,
 * a made-up token) fails the build.
 *
 * Fix by removing the field or writing an honest generation record instead:
 * see public/data/policies/proposals.json (ai_provenance.verification) and
 * scripts/stream-f/gen_governance.py (provenance()).
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "public", "data");
const SRC = path.join(ROOT, "src");

/** Keys whose string values are read as a cryptographic digest. */
const HASH_KEY = /(^|_)(hash|digest|signature|checksum)$|(^|_)merkle_root$|Hash$/i;

/** A real SHA-256: 64 hex chars, with or without the algorithm prefix. */
const REAL_SHA256 = /^(sha256:)?[0-9a-f]{64}$/i;

/** Values that plainly announce "this is not a digest". */
const ALLOWED_PLACEHOLDERS = new Set(["", "n/a", "n/a (demo)", "sin digest", "no disponible"]);

/** Hash-shaped enough to mislead: an algorithm prefix, or a long hex run. */
function looksLikeDigest(v: string): boolean {
  return /^(sha256|sha1|sha512|md5|blake2b?|keccak256)[:=]/i.test(v) || /^(0x)?[0-9a-f]{16,}/i.test(v);
}

const problems: string[] = [];

function walk(node: unknown, file: string, trail: string): void {
  if (Array.isArray(node)) {
    node.forEach((v, i) => walk(v, file, `${trail}[${i}]`));
    return;
  }
  if (!node || typeof node !== "object") return;
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const at = trail ? `${trail}.${k}` : k;
    if (typeof v === "string" && HASH_KEY.test(k)) {
      if (REAL_SHA256.test(v)) continue;
      if (ALLOWED_PLACEHOLDERS.has(v.trim().toLowerCase())) continue;
      if (looksLikeDigest(v)) {
        problems.push(`${file} · ${at} = ${JSON.stringify(v)} (not a 64-hex sha256)`);
      } else {
        problems.push(
          `${file} · ${at} = ${JSON.stringify(v)} (hash-named field with a non-digest value; ` +
            `rename the field or use an allowed placeholder)`,
        );
      }
    }
    walk(v, file, at);
  }
}

async function jsonFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await jsonFiles(p)));
    else if (e.name.endsWith(".json")) out.push(p);
  }
  return out;
}

const files = await jsonFiles(DATA);
let scanned = 0;
for (const f of files) {
  const raw = await fs.readFile(f, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    continue; // shape gates elsewhere own malformed JSON
  }
  scanned++;
  walk(parsed, path.relative(ROOT, f), "");
}

// Same rule for hashes hardcoded in the UI: a literal digest-shaped string
// passed as a *Hash prop is the exact pattern the audit found in two routes.
const srcHits: string[] = [];
async function tsxFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await tsxFiles(p)));
    else if (/\.(tsx?|jsx?)$/.test(e.name)) out.push(p);
  }
  return out;
}
for (const f of await tsxFiles(SRC)) {
  const raw = await fs.readFile(f, "utf8");
  const re = /\b\w*[Hh]ash\w*\s*=\s*"((?:sha256|sha1|md5|blake2b?)[:=][^"]*)"/g;
  for (const m of raw.matchAll(re)) {
    if (REAL_SHA256.test(m[1])) continue;
    srcHits.push(`${path.relative(ROOT, f)} · ${JSON.stringify(m[1])}`);
  }
}

if (problems.length || srcHits.length) {
  console.error("✗ check-provenance: fabricated digest(s) found");
  for (const p of [...problems, ...srcHits].slice(0, 40)) console.error(`  · ${p}`);
  const total = problems.length + srcHits.length;
  if (total > 40) console.error(`  · … and ${total - 40} more`);
  console.error(
    "\n  A digest must be a full 64-hex sha256 of content you can recompute.\n" +
      "  If there is no digest, delete the field and write an honest generation\n" +
      "  record instead (model, agent, real date) - see proposals.json.",
  );
  process.exit(1);
}

console.log(`✓ check-provenance: ${scanned} data files + src, no fabricated digests`);
