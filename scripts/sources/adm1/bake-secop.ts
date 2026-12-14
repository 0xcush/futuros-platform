#!/usr/bin/env bun
/**
 * bake-adm1-secop.ts · ADM1 time series for Colombia gobernanza-democratica
 * from SECOP II (datos.gov.co jbjy-vk9h), department × year, 2022-2025.
 *
 * Headline: direct-award share of contracted value. Detail: contract count,
 * contracted value, direct-award value. Pure logic in
 * scripts/sources/gap/wave-h/secop-col.ts.
 *
 * Input: committed aggregate snapshot
 *   scripts/sources/gap/wave-h/data/secop-col-dept.json
 * refreshed with --fetch (one keyless grouped SoQL query, ~60 s).
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-secop.ts --fetch --dry-run   # live probe, writes nothing
 *   bun run scripts/sources/adm1/bake-secop.ts --fetch --snapshot-only  # refresh snapshot only
 *   bun run scripts/sources/adm1/bake-secop.ts                     # bake series cells + citations
 *   bun run scripts/sources/adm1/bake-secop.ts --with-points       # also replace the synthetic
 *                                                          # gobernanza-democratica__COL__* point cells
 * After a real bake: bun run scripts/check-adm1-coverage.ts --write-index
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildSecopSeriesCells,
  fetchSecopSnapshot,
  pointCellFromSeries,
  SECOP_PARAMETER,
  type SecopSnapshot,
} from "../gap/wave-h/secop-col";

const ROOT = resolve(import.meta.dir, "../../..");
const SNAPSHOT = resolve(ROOT, "scripts/sources/gap/wave-h/data/secop-col-dept.json");
const SERIES_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const POINT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const argv = process.argv.slice(2);
const DRY = argv.includes("--dry-run");
const FETCH = argv.includes("--fetch");
const SNAPSHOT_ONLY = argv.includes("--snapshot-only");
const WITH_POINTS = argv.includes("--with-points");

async function main() {
  let snap: SecopSnapshot | null;
  if (FETCH) {
    snap = await fetchSecopSnapshot();
    if (!snap) {
      console.warn("✗ SECOP live fetch failed; nothing written");
      process.exitCode = 1;
      return;
    }
    if (!DRY) writeFileSync(SNAPSHOT, JSON.stringify(snap, null, 2) + "\n");
    console.log(
      `  snapshot ${DRY ? "(dry-run, not written)" : "written"}: ${snap.departments.length} departments, ` +
        `years ${snap.years.join(",")}, retrieved ${snap.retrieved_at}`,
    );
    if (SNAPSHOT_ONLY) return;
  } else {
    if (!existsSync(SNAPSHOT)) {
      console.warn(`✗ missing snapshot ${SNAPSHOT}; run with --fetch`);
      process.exitCode = 1;
      return;
    }
    snap = JSON.parse(readFileSync(SNAPSHOT, "utf8")) as SecopSnapshot;
  }

  const { cells, citations } = buildSecopSeriesCells(snap);
  if (cells.length < 30) {
    console.warn(`✗ only ${cells.length} department cells (expected 33); refusing to bake`);
    process.exitCode = 1;
    return;
  }

  if (DRY) {
    const nat = snap.national.map((a) => `${a.year}:${a.contracts}/${(a.value_cop / 1e12).toFixed(2)}tn`);
    console.log(`  national (all buckets): ${nat.join(" ")}`);
    for (const c of cells) {
      const d = c.detail;
      console.log(
        `  ${c.state_slug.padEnd(26)} share ${c.state_series.map((p) => `${p.year}=${p.value}%`).join(" ")} ` +
          `| n ${d[0]!.series.map((p) => p.value).join("/")} | v(bn) ${d[1]!.series.at(-1)?.value}`,
      );
    }
  }

  mkdirSync(SERIES_DIR, { recursive: true });
  const now = new Date().toISOString();
  let points = 0;
  for (const c of cells) {
    const out = resolve(SERIES_DIR, `${SECOP_PARAMETER}__COL__${c.state_slug}.json`);
    if (!DRY) writeFileSync(out, JSON.stringify(c, null, 2) + "\n");
    if (WITH_POINTS) {
      const pointPath = resolve(POINT_DIR, `${SECOP_PARAMETER}__COL__${c.state_slug}.json`);
      if (!existsSync(pointPath)) {
        console.warn(`  WARN no canonical point cell for ${c.state_slug}; not created`);
        continue;
      }
      const existing = JSON.parse(readFileSync(pointPath, "utf8")) as { state_id?: string };
      if (!existing.state_id) continue;
      const pc = pointCellFromSeries(c, existing.state_id, now);
      if (!pc) continue;
      if (!DRY) writeFileSync(pointPath, JSON.stringify(pc, null, 2) + "\n");
      points++;
    }
  }

  const all = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  const byId = new Map(all.map((c, i) => [c.id as string, i]));
  for (const rec of citations) {
    const i = byId.get(rec.id);
    if (i != null) all[i] = { ...all[i], ...rec };
    else all.push({ ...rec });
  }
  if (!DRY) writeFileSync(CITATIONS, JSON.stringify(all, null, 2) + "\n");

  console.log(
    `✔ SECOP ADM1 series: ${cells.length} departments ${DRY ? "(dry-run)" : "written"} · ` +
      `${citations.length} citations · ${WITH_POINTS ? `${points} point cells` : "point cells untouched"}`,
  );
}

main().catch((e) => {
  console.warn(`✗ bake-adm1-secop: ${(e as Error).message}`);
  process.exitCode = 1;
});
