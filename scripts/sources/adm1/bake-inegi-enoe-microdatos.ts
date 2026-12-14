#!/usr/bin/env bun
/**
 * bake-adm1-inegi-enoe-microdatos.ts · ADM1 time series for Mexico labour
 * informality (TIL1) or underemployment, computed from INEGI's KEYLESS ENOE
 * open microdata (no INEGI_TOKEN). One quarter per year (default T2).
 * See scripts/sources/inegi-enoe-microdatos.ts for method + honesty contract.
 *
 * DEFAULT IS A DRY RUN (the live probe): downloads, aggregates, prints a
 * summary, writes nothing.
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-inegi-enoe-microdatos.ts                         # dry run, T2 of 2022..2026, til1
 *   bun run scripts/sources/adm1/bake-inegi-enoe-microdatos.ts --years=2025,2026 --metric=subocupacion
 *   bun run scripts/sources/adm1/bake-inegi-enoe-microdatos.ts --cache-dir=/tmp/enoe  # reuse / keep downloaded zips
 *   bun run scripts/sources/adm1/bake-inegi-enoe-microdatos.ts --json                  # machine summary
 *   bun run scripts/sources/adm1/bake-inegi-enoe-microdatos.ts --write [--eje=cohesion-social-inclusion] [--allow-replace]
 *
 * Destination collision (read before --write): every
 * parameter-cache-adm1-series/<eje>__MEX__<slug>.json for the four UI-fetched
 * ejes already holds a GDL series, and the UI reads one series file per eje.
 * --write REFUSES to overwrite a cell whose citation_id is not enoe-til1-* /
 * enoe-subocup-*, unless --allow-replace is passed as an explicit integrator
 * decision. Default eje is cohesion-social-inclusion so this stream never
 * contends with the wave-H ENOE stream, which targets trabajo-economia.
 *
 * Exit codes: 0 ok · 1 nothing usable fetched / refused write · schema guard
 * errors are thrown (non-zero, loud).
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve, basename } from "node:path";
import {
  MEX_ENTIDADES,
  NATIONAL_CVE,
  ENOE_MD_PREFIX,
  buildEnoeCells,
  fetchEnoeQuarter,
  rateFor,
  unemploymentRate,
  type EnoeMetric,
  type EnoeQuarter,
} from "../inegi-enoe-microdatos";

const ROOT = resolve(import.meta.dir, "../../..");
const argv = process.argv.slice(2);
const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const WRITE = argv.includes("--write");
const JSON_OUT = argv.includes("--json");
const ALLOW_REPLACE = argv.includes("--allow-replace");
const EJE = arg("eje") ?? "cohesion-social-inclusion";
const METRIC = (arg("metric") ?? "til1") as EnoeMetric;
const QUARTER = Number(arg("quarter") ?? "2");
const YEARS = (arg("years") ?? "2022,2023,2024,2025,2026").split(",").map((y) => Number(y.trim())).filter(Number.isFinite);
const CACHE_DIR = arg("cache-dir");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const CITATIONS = resolve(ROOT, "public/data/citations.json");

if (!(METRIC in ENOE_MD_PREFIX)) throw new Error(`--metric must be one of ${Object.keys(ENOE_MD_PREFIX).join(", ")}`);

function cachePath(url: string): string | null {
  return CACHE_DIR ? resolve(CACHE_DIR, basename(url)) : null;
}

async function main() {
  const quarters: EnoeQuarter[] = [];
  for (const year of YEARS) {
    const t0 = Date.now();
    const q = await fetchEnoeQuarter(year, QUARTER, {
      readLocal: (url) => {
        const p = cachePath(url);
        return p && existsSync(p) ? readFileSync(p) : null;
      },
      saveLocal: (url, buf) => {
        const p = cachePath(url);
        if (!p) return;
        mkdirSync(CACHE_DIR!, { recursive: true });
        writeFileSync(p, buf);
      },
    });
    if (q) {
      quarters.push(q);
      if (!JSON_OUT) {
        const nat = q.agg.get(NATIONAL_CVE)!;
        console.log(
          `  ${year} T${QUARTER}: ocupada ${Math.round(nat.ocupada).toLocaleString("en")} · TIL1 ${rateFor(nat, "til1", 0)}% · ` +
            `subocupación ${rateFor(nat, "subocupacion", 0)}% · TD (cross-check only) ${unemploymentRate(nat)}% · ${((Date.now() - t0) / 1000).toFixed(0)}s`,
        );
      }
    }
  }
  const { cells, citation, national } = buildEnoeCells(quarters, METRIC, EJE);
  const summary = {
    metric: METRIC,
    eje: EJE,
    quarters: quarters.map((q) => `${q.year}T${q.quarter}`),
    national,
    cells: cells.length,
    citation_id: citation?.id ?? null,
    sample: cells
      .filter((c) => ["ciudad-de-mexico", "chiapas", "nuevo-leon", "oaxaca"].includes(c.state_slug))
      .map((c) => ({ slug: c.state_slug, series: c.state_series })),
  };
  if (JSON_OUT) console.log(JSON.stringify(summary, null, 2));
  else {
    console.log(`inegi-enoe-microdatos ${METRIC}: ${cells.length}/${MEX_ENTIDADES.length} entidades with >=2 points · citation ${summary.citation_id}`);
    console.log(`  national: ${national.map((p) => `${p.year}=${p.value}`).join(" ")}`);
    for (const s of summary.sample) console.log(`  ${s.slug}: ${s.series.map((p) => `${p.year}=${p.value}`).join(" ")}`);
  }
  if (!citation || cells.length === 0) {
    console.warn("inegi-enoe-microdatos: nothing usable fetched; nothing to bake.");
    process.exitCode = 1;
    return;
  }
  if (!WRITE) {
    if (!JSON_OUT) console.log("  (dry run: nothing written; pass --write to bake)");
    return;
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const refused: string[] = [];
  const ours = Object.values(ENOE_MD_PREFIX).map((p) => `${p}-`);
  for (const cell of cells) {
    const out = resolve(OUT_DIR, `${EJE}__MEX__${cell.state_slug}.json`);
    if (existsSync(out) && !ALLOW_REPLACE) {
      const prev = JSON.parse(readFileSync(out, "utf8")) as { citation_id?: string };
      if (!ours.some((p) => String(prev.citation_id ?? "").startsWith(p))) {
        refused.push(`${basename(out)} (holds ${prev.citation_id})`);
        continue;
      }
    }
    writeFileSync(out, JSON.stringify(cell, null, 2) + "\n");
  }
  if (refused.length) {
    console.warn(`  refused ${refused.length} cell(s) owned by another source (pass --allow-replace to override):\n    ${refused.join("\n    ")}`);
    process.exitCode = 1;
    if (refused.length === cells.length) return;
  }
  const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  const existing = citations.find((c) => c.id === citation.id);
  if (existing) Object.assign(existing, citation);
  else citations.push({ ...citation });
  writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");
  console.log(`✔ wrote ${cells.length - refused.length} cells · upserted citation ${citation.id}`);
}

await main();
