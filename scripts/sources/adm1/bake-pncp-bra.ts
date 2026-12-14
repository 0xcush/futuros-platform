#!/usr/bin/env bun
/**
 * bake-adm1-pncp-bra.ts · ADM1 time series for Brazil gobernanza-democratica
 * from PNCP (Pregão Eletrônico processes published per UF x year, 2024+).
 *
 * Input: committed aggregate scripts/sources/gap/wave-h/data/pncp-bra-pregao-uf.json
 * (27 UFs x complete calendar years, built from the keyless consulta API's
 * totalRegistros, one throttled annual call per UF x year). No record-level data is stored.
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-pncp-bra.ts --refresh --dry-run   # live fetch -> rewrite snapshot only
 *   bun run scripts/sources/adm1/bake-pncp-bra.ts --dry-run             # report what would be written
 *   bun run scripts/sources/adm1/bake-pncp-bra.ts                       # write cells + upsert citations
 *
 * --refresh always rewrites the snapshot (it lives under scripts/, not public/).
 * Without --dry-run the cells land in public/data/parameter-cache-adm1-series/
 * and the citations are upserted by id into public/data/citations.json.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  BRA_UFS,
  buildPncpCells,
  completeYears,
  fetchPncpSnapshot,
  PNCP_INDICATOR,
  type PncpSnapshot,
} from "../gap/wave-h/pncp-bra";

const ROOT = resolve(import.meta.dir, "../../..");
const SNAPSHOT = resolve(ROOT, "scripts/sources/gap/wave-h/data/pncp-bra-pregao-uf.json");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const DRY = process.argv.includes("--dry-run");
const REFRESH = process.argv.includes("--refresh");

async function main() {
  let snap: PncpSnapshot;
  if (REFRESH) {
    const years = completeYears(new Date());
    console.log(`PNCP live fetch · years ${years.join(",")} · ${BRA_UFS.length} UFs, one annual query each (+ national)`);
    snap = await fetchPncpSnapshot({ years, log: (s) => console.log(s) });
    const complete = snap.entities.filter((e) => e.series.length === years.length).length;
    if (complete < BRA_UFS.length) {
      console.warn(`WARN only ${complete}/${BRA_UFS.length} UFs complete for every year; gaps are dropped, not filled`);
    }
    if (snap.entities.every((e) => e.series.length === 0)) {
      console.error("PNCP returned nothing usable; snapshot NOT rewritten.");
      process.exit(1);
    }
    mkdirSync(dirname(SNAPSHOT), { recursive: true });
    writeFileSync(SNAPSHOT, JSON.stringify(snap, null, 2) + "\n");
    console.log(`snapshot written: ${SNAPSHOT}`);
  } else {
    if (!existsSync(SNAPSHOT)) {
      console.error(`missing snapshot ${SNAPSHOT}; run with --refresh first`);
      process.exit(1);
    }
    snap = JSON.parse(readFileSync(SNAPSHOT, "utf8")) as PncpSnapshot;
  }

  // Reconciliation: sum of UFs vs uf-less national count (informational).
  for (const p of snap.national_series) {
    const u = snap.national_unfiltered.find((q) => q.year === p.year);
    if (u) console.log(`  ${p.year}: sum(UF)=${p.value} · uf-less=${u.value} · diff=${u.value - p.value}`);
  }

  const { cells, citations } = buildPncpCells(snap);
  if (!DRY) {
    mkdirSync(OUT_DIR, { recursive: true });
    for (const c of cells) {
      writeFileSync(
        resolve(OUT_DIR, `${PNCP_INDICATOR.parameter}__BRA__${c.state_slug}.json`),
        JSON.stringify(c, null, 2) + "\n",
      );
    }
    const all = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
    const prefix = `${PNCP_INDICATOR.citation_prefix}-`;
    const kept = all.filter((c) => !(typeof c.id === "string" && c.id.startsWith(prefix)));
    writeFileSync(CITATIONS, JSON.stringify([...kept, ...citations], null, 2) + "\n");
  }
  console.log(
    `✔ PNCP ADM1 series: ${cells.length} UFs ${DRY ? "(dry-run)" : "written"} · ${citations.length} citations`,
  );
  for (const c of cells.slice(0, 5)) {
    console.log(`  ${c.state_slug}: ${c.state_series.map((p) => `${p.year}=${p.value}`).join(" ")}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
