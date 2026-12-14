#!/usr/bin/env bun
/**
 * bake-law-term-index.ts — local term index covering 100% of the regulation
 * instrument corpus. No Voyage / paid embeddings. Fail-closed Voyage stays
 * opt-in via VOYAGE_API_KEY on the separate semantic bake.
 *
 * Output: public/data/regulation/term-index.json
 * Gate:   scripts/check-law-term-index.ts
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REG = join(ROOT, "public/data/regulation");
const OUT = join(REG, "term-index.json");

interface Instrument {
  id: string;
  title?: string;
  title_es?: string;
  title_en?: string;
  title_pt?: string;
  type?: string;
  year?: number | null;
  status?: string;
  url?: string | null;
  summary_es?: string;
}

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 3);
}

const index = JSON.parse(readFileSync(join(REG, "_index.json"), "utf8")) as {
  instrument_count: number;
  cells: Array<{ pillar: string; iso3: string; instrument_count: number }>;
};

const instruments: Array<{
  id: string;
  pillar: string;
  iso3: string;
  title: string;
  type?: string;
  year?: number | null;
  status?: string;
  url?: string | null;
  terms: string[];
}> = [];

const seen = new Set<string>();

for (const cell of index.cells) {
  if (!cell.instrument_count) continue;
  const path = join(REG, `${cell.pillar}__${cell.iso3}.json`);
  if (!existsSync(path)) continue;
  const data = JSON.parse(readFileSync(path, "utf8")) as { instruments?: Instrument[] };
  for (const inst of data.instruments ?? []) {
    if (!inst?.id || seen.has(inst.id)) continue;
    seen.add(inst.id);
    const title = inst.title_es || inst.title || inst.title_en || inst.title_pt || inst.id;
    const terms = [
      ...tokenize(title),
      ...tokenize(inst.summary_es ?? ""),
      ...tokenize(inst.type ?? ""),
      cell.pillar,
      cell.iso3.toLowerCase(),
    ];
    instruments.push({
      id: inst.id,
      pillar: cell.pillar,
      iso3: cell.iso3,
      title,
      type: inst.type,
      year: inst.year ?? null,
      status: inst.status,
      url: inst.url ?? null,
      terms: [...new Set(terms)],
    });
  }
}

const payload = {
  generated_at: new Date().toISOString(),
  kind: "local-term-index",
  voyage: false,
  expected_instruments: index.instrument_count,
  indexed: instruments.length,
  coverage: index.instrument_count === 0 ? 1 : instruments.length / index.instrument_count,
  instruments,
};

writeFileSync(OUT, JSON.stringify(payload));
console.log(
  `✓ law term-index: ${payload.indexed}/${payload.expected_instruments} (${Math.round(payload.coverage * 100)}%) → ${OUT}`,
);
if (payload.indexed < payload.expected_instruments) {
  console.error("✗ incomplete law term index — do not drop instruments to hit 100%");
  process.exit(1);
}
