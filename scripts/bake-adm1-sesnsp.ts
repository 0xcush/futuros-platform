#!/usr/bin/env bun
/**
 * bake-adm1-sesnsp.ts - ADM1 time series for Mexico seguridad from SESNSP
 * estatal incidencia (homicidio doloso carpetas), 2015-2025.
 *
 * Complements (does not replace) INEGI /100k point cells in parameter-cache-adm1
 * (see ingest-adm1-homicide.ts). SESNSP is the official subnational *trend*
 * producer; INEGI vital stats remain preferred for absolute rates.
 *
 * Input: committed aggregate at
 *   scripts/sources/gap/wave-e/data/sesnsp-estatal-homicidio-doloso-2015-2025.json
 * (derived from Wayback INM_estatal_dic25.csv - live repodatos WAF 403 from
 * many egresses; full CSV > Firecrawl 50 MiB). series_break at 2026 RNID -
 * do not splice the new methodology into this series.
 *
 * Usage: bun run scripts/bake-adm1-sesnsp.ts [--dry-run]
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const SNAPSHOT = resolve(
  ROOT,
  "scripts/sources/gap/wave-e/data/sesnsp-estatal-homicidio-doloso-2015-2025.json",
);
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const DRY = process.argv.includes("--dry-run");

type Pt = { year: number; value: number };
type Entity = { clave_ent: string; slug: string; name: string; series: Pt[] };
type Snap = {
  indicator_id: string;
  label_es: string;
  unit: string;
  source_name: string;
  source_url: string;
  citation_id: string;
  vintage_note: string;
  series_break?: string;
  wayback_url: string;
  retrieved_at: string;
  national_series: Pt[];
  entities: Entity[];
};

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

const snap = JSON.parse(readFileSync(SNAPSHOT, "utf8")) as Snap;
mkdirSync(OUT_DIR, { recursive: true });

const natByYear = new Map(snap.national_series.map((p) => [p.year, p.value]));
let written = 0;

for (const ent of snap.entities) {
  if (ent.series.length < 2) continue;
  const stateSeries = ent.series.map((p) => ({ year: p.year, value: p.value }));
  const nationalSeries: Pt[] = [];
  const deltaSeries: Pt[] = [];
  for (const p of stateSeries) {
    const nv = natByYear.get(p.year);
    if (nv == null || nv <= 0) continue;
    nationalSeries.push({ year: p.year, value: nv });
    deltaSeries.push({ year: p.year, value: round1(((p.value - nv) / nv) * 100) });
  }
  const sFirst = stateSeries[0]!;
  const sLast = stateSeries[stateSeries.length - 1]!;
  const span = sLast.year - sFirst.year;
  const breakNote = snap.series_break ? ` series_break: ${snap.series_break}` : "";

  const cell = {
    parameter: "seguridad",
    geography_iso: "MEX",
    state_slug: ent.slug,
    state_name: ent.name,
    metric_label_es: snap.label_es,
    unit: snap.unit,
    source: snap.source_name,
    source_url: snap.source_url,
    citation_id: snap.citation_id,
    coverage: "official" as const,
    confidence: "high" as const,
    first_year: sFirst.year,
    last_year: sLast.year,
    state_first: sFirst.value,
    state_last: sLast.value,
    state_cagr_pct: cagr(sFirst.value, sLast.value, span),
    national_first: nationalSeries[0]?.value ?? null,
    national_last: nationalSeries[nationalSeries.length - 1]?.value ?? null,
    national_series: nationalSeries,
    state_series: stateSeries,
    delta_series: deltaSeries,
    detail: [] as unknown[],
    notes_es:
      `${snap.label_es}, ${ent.name} (MEX), serie ${sFirst.year}-${sLast.year}. ` +
      `${snap.vintage_note}${breakNote} Clave entidad SESNSP: ${ent.clave_ent}.`,
    provenance: "cited" as const,
    archive_url: snap.wayback_url,
    ...(snap.series_break ? { series_break: snap.series_break } : {}),
  };

  const out = resolve(OUT_DIR, `seguridad__MEX__${ent.slug}.json`);
  if (!DRY) writeFileSync(out, JSON.stringify(cell, null, 2) + "\n");
  written++;
}

// Upsert citation
const now = `${snap.retrieved_at}T12:00:00.000Z`;
let citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
const existing = citations.find((c) => c.id === snap.citation_id);
const lastYear = snap.national_series[snap.national_series.length - 1]?.year ?? 2025;
const firstYear = snap.national_series[0]?.year ?? 2015;
const rec = {
  id: snap.citation_id,
  source: snap.source_name,
  title:
    `Homicidio doloso · carpetas de investigación por entidad federativa, ${firstYear}-${lastYear} (INM_estatal)`,
  url: snap.source_url,
  archive_url: snap.wayback_url,
  retrieved_at: now,
  year: lastYear,
  note: snap.series_break ? `${snap.vintage_note} ${snap.series_break}` : snap.vintage_note,
};
if (existing) Object.assign(existing, rec);
else citations.push(rec);
if (!DRY) writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");

console.log(
  `✔ SESNSP ADM1 series: ${written} entities ${DRY ? "(dry-run)" : "written"} · citation ${snap.citation_id}`,
);

// Sanity: every cell file referenced by bake should already exist as point cell
let missingPoints = 0;
for (const ent of snap.entities) {
  const point = resolve(ROOT, `public/data/parameter-cache-adm1/seguridad__MEX__${ent.slug}.json`);
  if (!existsSync(point)) {
    console.warn(`  WARN missing point cell: seguridad__MEX__${ent.slug}.json`);
    missingPoints++;
  }
}
if (missingPoints) process.exitCode = 1;
