#!/usr/bin/env bun
/**
 * bake-adm1-inpe-prodes.ts · ADM1 time series for Brazil medio-ambiente-clima from
 * INPE PRODES (TerraBrasilis): official Legal Amazon annual rate per UF (1988→)
 * and PRODES Cerrado annual increment per UF (2013→, 12-month periods only).
 *
 * Writes public/data/parameter-cache-adm1-series/medio-ambiente-clima__BRA__<slug>__inpe_prodes.json
 * (one cell per UF; Amazon states headline the Amazon rate and carry Cerrado in
 * detail[]) and upserts two citations into public/data/citations.json.
 * Parsing/cell logic lives in scripts/sources/inpe-prodes.ts (pure, tested).
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-inpe-prodes.ts --dry-run          # fetch + print, write nothing
 *   bun run scripts/sources/adm1/bake-inpe-prodes.ts --dry-run --json   # machine-readable summary
 *   bun run scripts/sources/adm1/bake-inpe-prodes.ts                    # write cells + citations
 *
 * Aborts (exit 1, nothing written) when the fetch fails, the pinned Legal Amazon
 * UF map or the PRODES 2004 tripwire disagrees, or a slug is not a canonical
 * BRA ADM1 unit.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";
import { buildCells, fetchProdes, slugifyUf } from "../inpe-prodes";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series-icfes");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const DRY = process.argv.includes("--dry-run");
const JSON_OUT = process.argv.includes("--json");

async function main() {
  const f = await fetchProdes();
  if (!f || !f.amazon.length) {
    console.error("✘ inpe-prodes: upstream unavailable, nothing written");
    process.exit(1);
  }
  const retrievedAt = new Date().toISOString();
  const { cells, citations } = buildCells(f, retrievedAt);

  const canon = new Set((ADM1_BY_ISO3.BRA ?? []).map((u) => slugifyUf(u.name)));
  const bad = cells.filter((c) => !canon.has(String(c.cell.state_slug)));
  if (bad.length) {
    console.error(`✘ inpe-prodes: non-canonical slugs ${bad.map((c) => c.cell.state_slug).join(",")}`);
    process.exit(1);
  }

  const summary = {
    release_year: f.releaseYear,
    amazon_ufs: f.amazon.length,
    cerrado_ufs: f.cerrado.length,
    cells: cells.length,
    citations: citations.map((c) => c.id),
    rows: cells.map((c) => ({
      file: c.file,
      metric: c.cell.indicator_id,
      span: `${c.cell.first_year}-${c.cell.last_year}`,
      points: (c.cell.state_series as unknown[]).length,
      last: c.cell.state_last,
      biome_total_last: c.cell.national_last,
      detail: (c.cell.detail as unknown[]).length,
    })),
  };

  if (JSON_OUT) console.log(JSON.stringify(summary, null, 2));
  else {
    console.log(`INPE PRODES · rates${f.releaseYear}.json · ${f.amazon.length} Amazon UF · ${f.cerrado.length} Cerrado UF`);
    for (const r of summary.rows)
      console.log(`  ${r.file.padEnd(52)} ${String(r.metric).padEnd(38)} ${r.span} n=${r.points} last=${r.last} total=${r.biome_total_last}${r.detail ? " +cerrado" : ""}`);
  }

  if (DRY) {
    console.log(`(dry-run) ${cells.length} cells, ${citations.length} citations, nothing written`);
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  for (const c of cells) writeFileSync(resolve(OUT_DIR, c.file), JSON.stringify(c.cell, null, 2) + "\n");

  const all = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  for (const rec of citations) {
    const i = all.findIndex((c) => c.id === rec.id);
    if (i >= 0) all[i] = { ...all[i], ...rec };
    else all.push({ ...rec });
  }
  writeFileSync(CITATIONS, JSON.stringify(all, null, 2) + "\n");
  console.log(`✔ inpe-prodes: ${cells.length} series cells written · citations ${citations.map((c) => c.id).join(", ")}`);
}

main().catch((e) => {
  console.error(`✘ inpe-prodes: ${(e as Error).message}`);
  process.exit(1);
});
