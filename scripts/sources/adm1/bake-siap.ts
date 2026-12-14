#!/usr/bin/env bun
/**
 * bake-adm1-siap.ts · ADM1 time series for Mexico agriculture from SIAP
 * (DGSIAP/SADER) "Cierre de la producción agrícola", 2003..2025.
 *
 * Input: committed aggregate scripts/sources/gap/wave-h/data/siap-mex-agricola.json
 * (refresh: `bun run scripts/sources/gap/wave-h/siap-mex.ts --write`). Baking is
 * offline, like bake-adm1-sesnsp.ts.
 *
 * Output: public/data/parameter-cache-adm1-series/medio-ambiente-clima__MEX__<slug>.json
 *   headline metric = superficie agrícola siniestrada (% de la sembrada)
 *   detail[]        = valor de la producción (mmdp corrientes), superficie
 *                     sembrada (ha), maíz grano (t), each with its own national series
 *
 * Why medio-ambiente-clima: the trabajo-economia and cohesion-social-inclusion
 * series slots for MEX already hold the Global Data Lab SHDI trajectories (one
 * file per eje x state), and overwriting them would delete a measured series.
 * The medio-ambiente-clima slot is empty for all 32 entidades. It only renders
 * once "medio-ambiente-clima" is in ADM1_SERIES_SLUGS (src/lib/state-adm1.ts).
 *
 * Citations: one per entidad, `siap-agricola-mex-<slug>-<lastYear>`, url = the
 * exact keyless CSV for the latest year (per-record, never the landing page).
 *
 * Usage: bun run scripts/sources/adm1/bake-siap.ts [--dry-run]
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { siapCsvUrl, SIAP_SNAPSHOT_REL, type SiapSnapshot, type SiapMetrics } from "../gap/wave-h/siap-mex";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const DRY = process.argv.includes("--dry-run");
const PARAM = "medio-ambiente-clima";

type Pt = { year: number; value: number };
type Row = { year: number } & SiapMetrics;

const DETAIL: Array<{ key: keyof SiapMetrics; id: string; label_es: string; label_en: string; unit: string }> = [
  { key: "valor_mmdp", id: "siap_valor_produccion_agricola", label_es: "Valor de la producción agrícola", label_en: "Value of agricultural production", unit: "miles de millones MXN corrientes" },
  { key: "sembrada_ha", id: "siap_superficie_sembrada", label_es: "Superficie agrícola sembrada", label_en: "Planted agricultural area", unit: "hectáreas" },
  { key: "maiz_grano_t", id: "siap_maiz_grano_volumen", label_es: "Producción de maíz grano", label_en: "Grain maize production", unit: "toneladas" },
];
const HEAD = {
  key: "siniestrada_pct" as const,
  id: "siap_superficie_siniestrada_pct",
  label_es: "Superficie agrícola siniestrada (% de la sembrada)",
  label_en: "Agricultural area lost to damage (% of planted)",
  unit: "%",
};

export function seriesOf(rows: Row[], key: keyof SiapMetrics): Pt[] {
  const out: Pt[] = [];
  for (const r of rows) {
    const v = r[key];
    if (typeof v === "number" && Number.isFinite(v)) out.push({ year: r.year, value: v });
  }
  return out.sort((a, b) => a.year - b.year);
}

function cagr(a: number, b: number, yrs: number): number | null {
  if (yrs <= 0 || a <= 0 || b <= 0) return null;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}
const r1 = (n: number) => Math.round(n * 10) / 10;

export function siapCitationId(slug: string, lastYear: number): string {
  return `siap-agricola-mex-${slug}-${lastYear}`;
}

export function bakeCells(snap: SiapSnapshot, generatedAt: string) {
  const cells: Array<{ file: string; cell: Record<string, unknown> }> = [];
  const citations: Array<Record<string, unknown>> = [];
  const firstYear = snap.years[0]!;
  const lastYear = snap.years[snap.years.length - 1]!;
  const url = siapCsvUrl(lastYear);
  const natHead = seriesOf(snap.national_series, HEAD.key);
  const natByYear = new Map(natHead.map((p) => [p.year, p.value]));

  for (const ent of snap.entities) {
    const stateSeries = seriesOf(ent.series, HEAD.key);
    if (stateSeries.length < 2) continue; // no imputation, no single-point series
    const nationalSeries: Pt[] = [];
    const deltaSeries: Pt[] = [];
    for (const p of stateSeries) {
      const nv = natByYear.get(p.year);
      if (nv == null) continue;
      nationalSeries.push({ year: p.year, value: nv });
      // percentage-point gap: a % of 0 nationally would make a relative delta meaningless
      deltaSeries.push({ year: p.year, value: r1(p.value - nv) });
    }
    const sFirst = stateSeries[0]!;
    const sLast = stateSeries[stateSeries.length - 1]!;
    const citation_id = siapCitationId(ent.slug, lastYear);
    const detail = DETAIL.map((d) => ({
      id: d.id,
      metric_label_es: d.label_es,
      metric_label_en: d.label_en,
      unit: d.unit,
      state_series: seriesOf(ent.series, d.key),
      national_series: seriesOf(snap.national_series, d.key),
      citation_id,
    }));
    cells.push({
      file: `${PARAM}__MEX__${ent.slug}.json`,
      cell: {
        parameter: PARAM,
        geography_iso: "MEX",
        state_slug: ent.slug,
        state_name: ent.name,
        metric_id: HEAD.id,
        metric_label_es: HEAD.label_es,
        metric_label_en: HEAD.label_en,
        unit: HEAD.unit,
        good_direction: "down",
        source: snap.source_name,
        source_url: url,
        citation_id,
        coverage: "official",
        confidence: "high",
        first_year: sFirst.year,
        last_year: sLast.year,
        vintage_year: sLast.year,
        state_first: sFirst.value,
        state_last: sLast.value,
        state_cagr_pct: cagr(sFirst.value, sLast.value, sLast.year - sFirst.year),
        national_first: nationalSeries[0]?.value ?? null,
        national_last: nationalSeries[nationalSeries.length - 1]?.value ?? null,
        national_series: nationalSeries,
        state_series: stateSeries,
        delta_series: deltaSeries,
        delta_unit: "pp",
        detail,
        notes_es:
          `${HEAD.label_es}, ${ent.name} (MEX), serie ${sFirst.year}·${sLast.year}. ` +
          `Nacional = suma de las 32 entidades. ${snap.vintage_note} Clave entidad INEGI: ${ent.clave_ent}.`,
        generated_at: generatedAt,
        provenance: "cited",
      },
    });
    citations.push({
      id: citation_id,
      source: snap.source_name,
      title: `Cierre de la producción agrícola (Agricultural production close) · ${ent.name}, México, ${firstYear}·${lastYear}`,
      url,
      retrieved_at: `${snap.retrieved_at}T12:00:00.000Z`,
      year: lastYear,
      note: `Archivo por año: ${snap.url_pattern}. ${snap.license}.`,
    });
  }
  return { cells, citations };
}

if (import.meta.main) {
  const snap = JSON.parse(readFileSync(resolve(ROOT, SIAP_SNAPSHOT_REL), "utf8")) as SiapSnapshot;
  const { cells, citations } = bakeCells(snap, new Date().toISOString());
  if (!DRY) {
    mkdirSync(OUT_DIR, { recursive: true });
    for (const { file, cell } of cells) writeFileSync(resolve(OUT_DIR, file), JSON.stringify(cell, null, 2) + "\n");
    const all = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
    const byId = new Map(all.map((c, i) => [c.id as string, i]));
    for (const c of citations) {
      const i = byId.get(c.id as string);
      if (i != null) all[i] = { ...all[i], ...c };
      else all.push(c);
    }
    writeFileSync(CITATIONS, JSON.stringify(all, null, 2) + "\n");
  }
  const ex = cells.find((c) => c.cell.state_slug === "michoacan")?.cell;
  console.log(
    `✔ SIAP ADM1 series: ${cells.length} entidades ${DRY ? "(dry-run, nothing written)" : "written"} · ${citations.length} citations · years ${snap.years[0]}..${snap.years[snap.years.length - 1]}`,
  );
  if (ex) console.log(`  e.g. ${ex.state_name}: siniestrada ${ex.state_first}% (${ex.first_year}) -> ${ex.state_last}% (${ex.last_year}); nacional ${ex.national_last}% · ${ex.citation_id}`);
}
