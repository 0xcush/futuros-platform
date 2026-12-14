#!/usr/bin/env bun
/**
 * build-fixture-chain.ts — writes and verifies the Fondo Milagro hash chain.
 *
 * The Fondo is pitched as a ledger whose past cannot be edited quietly, so the
 * fixture has to actually hold that property — a demo that shows a green
 * "íntegra" badge over hashes nobody can recompute is worse than no badge.
 *
 * The rule, and the only definition of it in the repo:
 *
 *   prev_hash(0) = "0" * 64
 *   prev_hash(n) = hash(n-1)
 *   hash(n)      = sha256( prev_hash(n) + canonical(entry n without `hash`) )
 *
 * `canonical` is JSON.stringify with object keys sorted at every depth, so the
 * digest depends on the entry's content and not on its key order on disk. The
 * browser-side verifier in /colombia/fondo-milagro must implement exactly this
 * with WebCrypto; any divergence shows up as a broken chain, which is the point.
 *
 * Usage:
 *   bun run scripts/colombia/build-fixture-chain.ts          # write hashes
 *   bun run scripts/colombia/build-fixture-chain.ts --check  # verify only, exit 1 on break
 */

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname;
const LEDGER = join(ROOT, "public/data/colombia/fixtures/fondo-ledger.json");
const GENESIS = "0".repeat(64);

interface Entry {
  id: string;
  hash: string;
  prev_hash: string;
  [k: string]: unknown;
}
interface LedgerFile {
  entries: Entry[];
  [k: string]: unknown;
}

/** JSON with keys sorted at every depth — order-independent digest input. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const body = Object.keys(obj)
    .sort()
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
    .join(",");
  return `{${body}}`;
}

export function entryHash(entry: Entry, prevHash: string): string {
  const { hash: _drop, ...rest } = entry;
  void _drop;
  return createHash("sha256")
    .update(prevHash + canonical({ ...rest, prev_hash: prevHash }))
    .digest("hex");
}

// Guarded so the sibling test can import canonical()/entryHash() without the
// import rewriting the fixture as a side effect.
if (import.meta.main) {
  const check = process.argv.includes("--check");
  const file = JSON.parse(readFileSync(LEDGER, "utf8")) as LedgerFile;

  let prev = GENESIS;
  let broken = -1;
  for (let i = 0; i < file.entries.length; i++) {
    const e = file.entries[i];
    const want = entryHash(e, prev);
    if (check) {
      if (e.prev_hash !== prev || e.hash !== want) {
        broken = i;
        break;
      }
    } else {
      e.prev_hash = prev;
      e.hash = want;
    }
    prev = want;
  }

  if (check) {
    if (broken >= 0) {
      console.error(
        `✗ fondo-ledger chain broken at entry ${broken} (${file.entries[broken]?.id ?? "?"})`,
      );
      process.exit(1);
    }
    console.log(`✓ fondo-ledger chain intact · ${file.entries.length} entries · head ${prev}`);
  } else {
    writeFileSync(LEDGER, JSON.stringify(file, null, 2) + "\n");
    console.log(`✓ wrote chain over ${file.entries.length} entries · head ${prev}`);
  }
}
