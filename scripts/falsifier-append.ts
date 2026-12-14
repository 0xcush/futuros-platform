#!/usr/bin/env bun
/**
 * falsifier-append.ts — append an entry to public/data/falsifications.json.
 *
 * The agent system invokes this when a previously-published number is
 * corrected. Keeps the public ledger fresh without hand-editing JSON.
 *
 * Two invocation modes:
 *
 *   1. Flag-based:
 *      bun run scripts/falsifier-append.ts \
 *        --citation_id wb-energy-atacama-2025 \
 *        --claim "Costo nivelado solar Atacama" \
 *        --prior "USD 2.5/MWh" \
 *        --corrected "USD 13.6/MWh" \
 *        --diff "+USD 11.1/MWh (≈5.4×)" \
 *        --reason "Confusión 2030 vs 2024 PPA …" \
 *        [--source_url https://…] \
 *        [--id fix-2026-04-22-atacama-mwh] \
 *        [--date 2026-04-22]
 *
 *   2. JSON via stdin:
 *      echo '{"citation_id":"…", …}' | bun run scripts/falsifier-append.ts -
 *
 * Behavior:
 *   • Atomic write (tmp + rename).
 *   • Refuses to add a duplicate id; prints existing entry and exits 2.
 *   • Auto-generates `id` from `date + slug(claim)` if not given.
 *   • Backs up the prior file as falsifications.json.bak.<unix>.
 */

import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const PATH = join(ROOT, "public", "data", "falsifications.json");

interface Entry {
  id: string;
  citation_id: string;
  claim: string;
  prior_value: string;
  corrected_value: string;
  date: string;
  diff: string;
  reason: string;
  source_url?: string;
}

interface FalsificationFile {
  version: string;
  description: string;
  entries: Entry[];
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function parseFlags(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = argv[i + 1];
      if (v != null && !v.startsWith("--")) {
        out[k] = v;
        i++;
      } else {
        out[k] = "true";
      }
    }
  }
  return out;
}

function readInputJsonFromStdin(): Record<string, string> {
  const raw = readFileSync(0, "utf8");
  return JSON.parse(raw);
}

function buildEntry(input: Record<string, string>): Entry {
  const required = ["citation_id", "claim", "prior_value", "corrected_value", "diff", "reason"];
  for (const k of required) {
    if (!input[k] || !input[k].trim()) {
      throw new Error(`Missing required field: ${k}`);
    }
  }
  const date = input.date?.trim() || new Date().toISOString().slice(0, 10);
  const id = input.id?.trim() || `fix-${date}-${slug(input.claim)}`;
  return {
    id,
    citation_id: input.citation_id.trim(),
    claim: input.claim.trim(),
    prior_value: input.prior_value.trim(),
    corrected_value: input.corrected_value.trim(),
    date,
    diff: input.diff.trim(),
    reason: input.reason.trim(),
    ...(input.source_url ? { source_url: input.source_url.trim() } : {}),
  };
}

function loadFile(): FalsificationFile {
  if (!existsSync(PATH)) {
    return {
      version: "0.1.0",
      description:
        "Public ledger of corrections to numeric claims previously surfaced by Futuros.",
      entries: [],
    };
  }
  return JSON.parse(readFileSync(PATH, "utf8"));
}

function writeAtomic(file: FalsificationFile) {
  // Backup
  if (existsSync(PATH)) {
    const bak = `${PATH}.bak.${Math.floor(Date.now() / 1000)}`;
    writeFileSync(bak, readFileSync(PATH));
  }
  // Atomic via tmp + rename
  const tmp = `${PATH}.tmp`;
  writeFileSync(tmp, JSON.stringify(file, null, 2) + "\n");
  renameSync(tmp, PATH);
}

function main(): number {
  const argv = process.argv.slice(2);
  let input: Record<string, string>;

  if (argv[0] === "-") {
    input = readInputJsonFromStdin() as Record<string, string>;
  } else {
    input = parseFlags(argv);
  }

  let entry: Entry;
  try {
    entry = buildEntry(input);
  } catch (e) {
    console.error(`✗ ${(e as Error).message}`);
    console.error(
      "Required: --citation_id, --claim, --prior, --corrected, --diff, --reason",
    );
    return 1;
  }

  const file = loadFile();
  const existing = file.entries.find((x) => x.id === entry.id);
  if (existing) {
    console.error(`✗ duplicate id ${entry.id}; existing entry:`);
    console.error(JSON.stringify(existing, null, 2));
    return 2;
  }

  file.entries.push(entry);
  // Sort newest first
  file.entries.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  writeAtomic(file);
  console.log(`✓ appended ${entry.id} (${file.entries.length} total entries)`);
  return 0;
}

process.exit(main());
