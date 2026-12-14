#!/usr/bin/env bun
/**
 * bake-adm1-icfes.ts · ADM1 time series for Colombia educacion from ICFES
 * Saber 11 (mean punt_global, calendar-A sitting, 2014-2022, 33 departments).
 *
 * Two steps, SESNSP pattern:
 *   1. `--fetch` re-queries datos.gov.co (server-side GROUP BY, aggregates
 *      only) and rewrites the committed snapshot
 *      scripts/sources/icfes-saber11/data/icfes-saber11-depto.json.
 *   2. Default: bake cells from that snapshot offline, and upsert one
 *      citation per (department, latest year) plus the national anchor.
 *
 * Output directory: the GDL series already owns
 * `parameter-cache-adm1-series/educacion__COL__<slug>.json` (one file per
 * eje x unit, and check-subnational-series asserts that file is GDL), so the
 * ICFES cells go to their own family directory
 *   public/data/parameter-cache-adm1-series-icfes/educacion__COL__<slug>.json
 * with the same cell shape. Override with --out=<dir>.
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-icfes.ts --fetch --dry-run   # live probe, prints, writes nothing
 *   bun run scripts/sources/adm1/bake-icfes.ts --fetch             # refresh snapshot only
 *   bun run scripts/sources/adm1/bake-icfes.ts [--dry-run] [--out=<dir>]
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ICFES_PERIODS,
  fetchIcfesSnapshot,
  icfesCitationId,
  icfesDeptRecordUrl,
  icfesNationalCitationId,
  icfesNationalQueryUrl,
  type IcfesSnapshot,
} from "../icfes-saber11/index";

const ROOT = resolve(import.meta.dir, "../../..");
const SNAPSHOT = resolve(ROOT, "scripts/sources/icfes-saber11/data/icfes-saber11-depto.json");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const argOut = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
const OUT_DIR = resolve(ROOT, argOut ?? "public/data/parameter-cache-adm1-series-icfes");
const DRY = process.argv.includes("--dry-run");
const FETCH = process.argv.includes("--fetch");

type Pt = { year: number; value: number };
const round1 = (n: number) => Math.round(n * 10) / 10;
function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}

export interface IcfesCell {
  parameter: "educacion";
  geography_iso: "COL";
  state_slug: string;
  state_name: string;
  metric_label_es: string;
  unit: string;
  source: string;
  source_url: string;
  citation_id: string;
  coverage: "official";
  confidence: "high";
  first_year: number;
  last_year: number;
  state_first: number;
  state_last: number;
  state_cagr_pct: number;
  national_first: number | null;
  national_last: number | null;
  national_series: Pt[];
  state_series: Pt[];
  delta_series: Pt[];
  detail: Array<{ col: string; label_es: string; unit: string; series: Pt[] }>;
  notes_es: string;
  provenance: "cited";
  vintage_year: number;
}

/** Snapshot → cells + citations. Pure (exported for the test). */
export function cellsFromSnapshot(snap: IcfesSnapshot): { cells: IcfesCell[]; citations: Array<Record<string, unknown>> } {
  const natByYear = new Map(snap.national_series.map((p) => [p.year, p.value]));
  const periodByYear = new Map(ICFES_PERIODS.map((p) => [p.year, p]));
  const cells: IcfesCell[] = [];
  const citations: Array<Record<string, unknown>> = [];
  const retrievedAt = `${snap.retrieved_at}T12:00:00.000Z`;

  for (const ent of snap.entities) {
    if (ent.series.length < 2) continue;
    const stateSeries: Pt[] = ent.series.map((p) => ({ year: p.year, value: p.value }));
    const nationalSeries: Pt[] = [];
    const deltaSeries: Pt[] = [];
    for (const p of stateSeries) {
      const nv = natByYear.get(p.year);
      if (nv == null || nv <= 0) continue;
      nationalSeries.push({ year: p.year, value: nv });
      deltaSeries.push({ year: p.year, value: round1(((p.value - nv) / nv) * 100) });
    }
    const first = stateSeries[0]!;
    const last = stateSeries[stateSeries.length - 1]!;
    const period = periodByYear.get(last.year);
    if (!period) continue;
    const citationId = icfesCitationId(ent.slug, last.year);
    const url = icfesDeptRecordUrl(period, ent.dane);
    cells.push({
      parameter: "educacion",
      geography_iso: "COL",
      state_slug: ent.slug,
      state_name: ent.name,
      metric_label_es: snap.label_es,
      unit: snap.unit,
      source: snap.source_name,
      source_url: url,
      citation_id: citationId,
      coverage: "official",
      confidence: "high",
      first_year: first.year,
      last_year: last.year,
      state_first: first.value,
      state_last: last.value,
      state_cagr_pct: cagr(first.value, last.value, last.year - first.year),
      national_first: nationalSeries[0]?.value ?? null,
      national_last: nationalSeries[nationalSeries.length - 1]?.value ?? null,
      national_series: nationalSeries,
      state_series: stateSeries,
      delta_series: deltaSeries,
      detail: [
        {
          col: "n_students",
          label_es: "Estudiantes evaluados (distintos)",
          unit: "estudiantes",
          series: ent.series.map((p) => ({ year: p.year, value: p.n_students })),
        },
      ],
      notes_es:
        `${snap.label_es}, ${ent.name} (COL), ${first.year}-${last.year}. ` +
        `Promedio de punt_global por departamento del colegio (código DANE ${ent.dane}), agregado en el servidor de datos.gov.co. ` +
        snap.gaps_note,
      provenance: "cited",
      vintage_year: last.year,
    });
    citations.push({
      id: citationId,
      source: snap.source_name,
      title: `${snap.label_es} (${snap.label_en}) · ${ent.name}, Colombia, ${last.year}`,
      url,
      retrieved_at: retrievedAt,
      year: last.year,
      notes: `Licencia ${snap.license}. Periodo ${period.periodo}, dataset ${period.dataset}. ${snap.gaps_note}`,
    });
  }

  const natLast = snap.national_series[snap.national_series.length - 1];
  const natPeriod = natLast ? periodByYear.get(natLast.year) : undefined;
  if (natLast && natPeriod) {
    citations.push({
      id: icfesNationalCitationId(natLast.year),
      source: snap.source_name,
      title: `${snap.label_es} (${snap.label_en}) · Colombia, ${natLast.year}`,
      url: icfesNationalQueryUrl(natPeriod),
      retrieved_at: retrievedAt,
      year: natLast.year,
      notes: `Licencia ${snap.license}. Ancla nacional, mismo cálculo que los departamentos. Periodo ${natPeriod.periodo}.`,
    });
  }
  return { cells, citations };
}

async function main() {
  if (FETCH) {
    const snap = await fetchIcfesSnapshot();
    if (!snap) {
      console.error("✖ ICFES: no sitting returned data; snapshot left untouched.");
      process.exitCode = 1;
      return;
    }
    console.log(
      `✔ ICFES snapshot: ${snap.entities.length} departments, years ${snap.national_series.map((p) => p.year).join(",")}`,
    );
    for (const p of snap.national_series) console.log(`  COL national ${p.year} = ${p.value} (n=${p.n_students})`);
    const last = snap.national_series[snap.national_series.length - 1]?.year;
    const lastRows = snap.entities
      .map((e) => ({ name: e.name, v: e.series.find((p) => p.year === last)?.value }))
      .filter((r) => r.v != null)
      .sort((a, b) => b.v! - a.v!);
    for (const r of lastRows) console.log(`  COL/${r.name} ${last} = ${r.v}`);
    if (!DRY) {
      mkdirSync(resolve(SNAPSHOT, ".."), { recursive: true });
      writeFileSync(SNAPSHOT, JSON.stringify(snap, null, 2) + "\n");
      console.log(`  wrote ${SNAPSHOT}`);
    }
    return;
  }

  if (!existsSync(SNAPSHOT)) throw new Error(`missing snapshot ${SNAPSHOT}; run with --fetch first`);
  const snap = JSON.parse(readFileSync(SNAPSHOT, "utf8")) as IcfesSnapshot;
  const { cells, citations } = cellsFromSnapshot(snap);
  if (!DRY) {
    mkdirSync(OUT_DIR, { recursive: true });
    for (const c of cells) {
      writeFileSync(resolve(OUT_DIR, `educacion__COL__${c.state_slug}.json`), JSON.stringify(c, null, 2) + "\n");
    }
    const all = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
    const byId = new Map(all.map((c) => [c.id as string, c]));
    for (const rec of citations) {
      const ex = byId.get(rec.id as string);
      if (ex) Object.assign(ex, rec);
      else all.push(rec);
    }
    writeFileSync(CITATIONS, JSON.stringify(all, null, 2) + "\n");
  }
  console.log(
    `✔ ICFES ADM1 series: ${cells.length} departments ${DRY ? "(dry-run)" : `written to ${OUT_DIR}`} · ${citations.length} citations`,
  );
}

if (import.meta.main) await main();
