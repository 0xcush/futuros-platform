#!/usr/bin/env bun
/**
 * bake-adm1-sii-empresas.ts · Chile ADM1 time series from SII Estadísticas de
 * Empresas (PUB_TRAM5_REG.xlsb), años comerciales 2005-latest, 16 regions.
 *
 * Writes (unless --dry-run):
 *   public/data/parameter-cache-adm1-series/trabajo-economia__CHL__<slug>.json
 *     metric sii_empresas_total  · número de empresas por región de casa matriz
 *   public/data/parameter-cache-adm1-series/cohesion-social-inclusion__CHL__<slug>.json
 *     metric sii_trabajadoras_share · % mujeres en trabajadores dependientes informados
 * and upserts two citations (sii-empresas-total-chl-<year>,
 * sii-empresas-trabfem-chl-<year>) into public/data/citations.json.
 *
 * It refuses to overwrite a series cell owned by another source (a cell whose
 * citation_id does not start with "sii-empresas-") unless --force is passed.
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-sii-empresas.ts --dry-run          # live fetch, print, write nothing
 *   bun run scripts/sources/adm1/bake-sii-empresas.ts                    # live fetch, write
 *   bun run scripts/sources/adm1/bake-sii-empresas.ts --file=/path/PUB_TRAM5_REG.xlsb [--dry-run]
 * Then: bun run scripts/check-adm1-coverage.ts --write-index
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import * as XLSX from "xlsx";
import { BROWSER_UA } from "../lib";
import {
  SII_EXPECTED_LATEST_YEAR,
  SII_METRICS,
  SII_TRAM5_REG_URL,
  SII_CITATION_PREFIX,
  buildAllCells,
  citationFor,
  latestYear,
  parseTram5RegRows,
} from "./chile-sii-empresas";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const DRY = process.argv.includes("--dry-run");
const FORCE = process.argv.includes("--force");
const FILE = process.argv.find((a) => a.startsWith("--file="))?.slice("--file=".length);

async function fetchXlsb(url: string, timeoutMs = 60_000, retries = 2): Promise<ArrayBuffer | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return await res.arrayBuffer();
      console.warn(`  SII ${url} → HTTP ${res.status} (attempt ${attempt + 1})`);
    } catch (e) {
      console.warn(`  SII ${url} → ${(e as Error).message} (attempt ${attempt + 1})`);
    }
  }
  return null;
}

async function main() {
  const buf = FILE ? readFileSync(FILE) : await fetchXlsb(SII_TRAM5_REG_URL);
  if (!buf) {
    console.error("✗ SII PUB_TRAM5_REG.xlsb unavailable · nothing written");
    process.exit(1);
  }
  const wb = XLSX.read(buf, { type: FILE ? "buffer" : "array" });
  const sheet = wb.Sheets["Datos"];
  if (!sheet) {
    console.error(`✗ sheet "Datos" missing (sheets: ${wb.SheetNames.join(", ")}) · nothing written`);
    process.exit(1);
  }
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false }) as unknown[][];
  const parsed = parseTram5RegRows(rows);
  for (const w of parsed.warnings) console.warn(`  WARN ${w}`);
  if (parsed.unknownRegions.length) {
    console.error("✗ unrecognised SII region labels · extend SII_REGION_TO_ADM1; nothing written");
    process.exit(1);
  }
  const latest = latestYear(parsed);
  if (latest == null || latest < SII_EXPECTED_LATEST_YEAR) {
    console.error(`✗ latest año comercial ${latest} < pinned ${SII_EXPECTED_LATEST_YEAR} · upstream regressed; nothing written`);
    process.exit(1);
  }
  if (latest > SII_EXPECTED_LATEST_YEAR) console.warn(`  NOTE newer vintage ${latest} > pinned ${SII_EXPECTED_LATEST_YEAR}; bump SII_EXPECTED_LATEST_YEAR`);

  const { cells, national, skipped } = buildAllCells(parsed);
  for (const s of skipped) console.warn(`  SKIP ${s}`);

  const natLast = national.get(latest);
  console.log(
    `SII PUB_TRAM5_REG: ${rows.length - 1} rows · regions ${parsed.regions.size} · years ${Math.min(...national.keys())}-${latest} · ` +
      `national(16 reg) ${latest}: ${natLast?.firms} empresas, ${natLast?.workers} trabajadores, ${natLast?.workersFem} mujeres · ` +
      `unassigned ${parsed.unassignedFirms.get(latest) ?? 0} empresas`,
  );

  mkdirSync(OUT_DIR, { recursive: true });
  let written = 0;
  let refused = 0;
  for (const c of cells) {
    const out = resolve(OUT_DIR, `${c.parameter}__CHL__${c.state_slug}.json`);
    if (existsSync(out) && !FORCE) {
      const prev = JSON.parse(readFileSync(out, "utf8")) as { citation_id?: string };
      if (!String(prev.citation_id ?? "").startsWith(SII_CITATION_PREFIX)) {
        console.warn(`  REFUSE ${c.parameter}__CHL__${c.state_slug}.json owned by ${prev.citation_id} (use --force)`);
        refused++;
        continue;
      }
    }
    console.log(
      `  ${c.parameter}__CHL__${c.state_slug}: ${c.first_year}-${c.last_year} ${c.state_first} → ${c.state_last} ${c.unit}` +
        (c.national_last != null ? ` (nac ${c.national_last})` : ""),
    );
    if (!DRY) writeFileSync(out, JSON.stringify(c, null, 2) + "\n");
    written++;
  }

  const retrievedAt = new Date().toISOString();
  const firstYear = Math.min(...cells.map((c) => c.first_year));
  const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  for (const m of SII_METRICS) {
    if (!cells.some((c) => c.metric_id === m.indicator_id)) continue;
    const rec = citationFor(m, latest, firstYear, retrievedAt);
    // prune older vintages of this metric's citation id, then upsert
    const stalePrefix = `${SII_CITATION_PREFIX}${m.key}-chl-`;
    for (let i = citations.length - 1; i >= 0; i--) {
      const id = String(citations[i]!.id);
      if (id.startsWith(stalePrefix) && id !== rec.id) citations.splice(i, 1);
    }
    const existing = citations.find((c) => c.id === rec.id);
    if (existing) Object.assign(existing, rec);
    else citations.push(rec as unknown as Record<string, unknown>);
    console.log(`  citation ${rec.id}`);
  }
  if (!DRY) writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");

  console.log(`✔ SII ADM1 series: ${written} cells ${DRY ? "(dry-run, nothing written)" : "written"} · refused ${refused}`);
  if (refused) process.exitCode = 1;
}

main().catch((e) => {
  console.error("✗ bake-adm1-sii-empresas fatal:", e);
  process.exit(1);
});
