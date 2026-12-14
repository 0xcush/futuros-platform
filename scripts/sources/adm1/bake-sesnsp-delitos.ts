#!/usr/bin/env bun
/**
 * bake-adm1-sesnsp-delitos.ts · ADM1 time series for Mexico seguridad from
 * the committed SESNSP aggregate (refresh-sesnsp-delitos.ts).
 *
 * Supersedes bake-adm1-sesnsp.ts (homicidio doloso 2015-2024 from a Wayback
 * copy of INM_estatal_jul25.csv): same 32 cells, same headline metric, now
 *   - 2015-2025 from SESNSP's own Estatal-Delitos-2015-2025 file (adds 2025),
 *   - five more delitos in `detail[]` (feminicidio, extorsión, secuestro,
 *     violencia familiar, robo con violencia), same {col,label_es,unit,series}
 *     shape the GDL cells use,
 *   - a separate `monthly_rnid` block with the RNID 2026+ monthly counts.
 * The RNID block is never spliced onto the annual series (methodology break;
 * see SESNSP_RNID_NOTE_URL) and carries its own citation.
 *
 * Input:  scripts/sources/gap/wave-h/data/sesnsp-delitos-estatal.json
 * Output: public/data/parameter-cache-adm1-series/seguridad__MEX__<slug>.json
 *         + two citations upserted into public/data/citations.json
 *
 * Usage: bun run scripts/sources/adm1/bake-sesnsp-delitos.ts [--dry-run]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  DELITOS,
  type DelitoKey,
  type SesnspSnapshot,
  type YearPt,
} from "../gap/wave-h/sesnsp-municipal";

const ROOT = resolve(import.meta.dir, "../../..");
const SNAPSHOT = resolve(ROOT, "scripts/sources/gap/wave-h/data/sesnsp-delitos-estatal.json");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const DRY = process.argv.includes("--dry-run");

const round1 = (n: number) => Math.round(n * 10) / 10;
function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return round1((Math.pow(b / a, 1 / yrs) - 1) * 100);
}

/** Pure: snapshot → cells (exported for the test). */
export function buildCells(snap: SesnspSnapshot) {
  const a = snap.annual;
  if (!a) return [];
  const m = snap.monthly_rnid;
  const head: DelitoKey = "homicidio_doloso";
  const headSpec = DELITOS.find((d) => d.key === head)!;
  const nat = new Map((a.national[head] ?? []).map((p) => [p.year, p.value]));
  const cells: Array<{ slug: string; cell: Record<string, unknown> }> = [];
  for (const ent of a.entities) {
    const state = ent.annual?.[head] ?? [];
    if (state.length < 2) continue;
    const national: YearPt[] = [];
    const delta: YearPt[] = [];
    for (const p of state) {
      const nv = nat.get(p.year);
      if (nv == null || nv <= 0) continue;
      national.push({ year: p.year, value: nv });
      delta.push({ year: p.year, value: round1(((p.value - nv) / nv) * 100) });
    }
    const first = state[0]!;
    const last = state[state.length - 1]!;
    const detail = DELITOS.filter((d) => d.key !== head && (ent.annual?.[d.key]?.length ?? 0) >= 2).map((d) => ({
      col: d.key,
      indicator_id: d.indicator_id,
      label_es: d.label_es,
      unit: snap.unit,
      series: ent.annual![d.key]!,
      national_series: a.national[d.key] ?? [],
    }));
    const mEnt = m?.entities.find((e) => e.clave === ent.clave);
    const monthly_rnid = m && mEnt?.monthly
      ? {
          methodology_es:
            "RNID (metodología 2026). No comparable directamente con la serie anual 2015-2025; no se empalma.",
          methodology_url: snap.rnid_note_url,
          citation_id: m.citation_id,
          source_url: m.file.share_url,
          last_period: m.last_period,
          series: DELITOS.filter((d) => mEnt.monthly![d.key]).map((d) => ({
            col: d.key,
            label_es: d.label_es,
            unit: snap.unit,
            state: mEnt.monthly![d.key]!,
            national: m.national[d.key] ?? [],
          })),
        }
      : undefined;
    cells.push({
      slug: ent.slug,
      cell: {
        parameter: "seguridad",
        geography_iso: "MEX",
        state_slug: ent.slug,
        state_name: ent.name,
        metric_label_es: headSpec.label_es,
        unit: snap.unit,
        source: snap.source_name,
        source_url: a.file.share_url,
        citation_id: a.citation_id,
        coverage: "official",
        confidence: "high",
        first_year: first.year,
        last_year: last.year,
        state_first: first.value,
        state_last: last.value,
        state_cagr_pct: cagr(first.value, last.value, last.year - first.year),
        national_first: national[0]?.value ?? null,
        national_last: national[national.length - 1]?.value ?? null,
        national_series: national,
        state_series: state,
        delta_series: delta,
        detail,
        ...(monthly_rnid ? { monthly_rnid } : {}),
        notes_es:
          `${headSpec.label_es}, ${ent.name} (MEX), años completos ${first.year}-${last.year} ` +
          `(archivo ${a.file.filename}, corte ${a.file.vintage}). Carpetas de investigación, no víctimas. ` +
          `Clave entidad SESNSP: ${ent.clave}.`,
        provenance: "cited",
      },
    });
  }
  return cells;
}

export function buildCitations(snap: SesnspSnapshot) {
  const out: Array<Record<string, unknown>> = [];
  const at = `${snap.retrieved_at}T12:00:00.000Z`;
  if (snap.annual) {
    const a = snap.annual;
    const years = (a.national.homicidio_doloso ?? []).map((p) => p.year);
    out.push({
      id: a.citation_id,
      source: snap.source_name,
      title:
        `Incidencia delictiva del fuero común por entidad federativa, ${Math.min(...years)}-${Math.max(...years)} ` +
        `(${a.file.filename})`,
      url: a.file.share_url,
      retrieved_at: at,
      year: Math.max(...years),
      note:
        `Archivo ${a.file.filename} (corte ${a.file.vintage}) listado en ${snap.listing_url}. ` +
        "Metodología 2015-2025; carpetas de investigación.",
    });
  }
  if (snap.monthly_rnid) {
    const m = snap.monthly_rnid;
    out.push({
      id: m.citation_id,
      source: snap.source_name,
      title: `Registro Nacional de Incidencia Delictiva (RNID), fuero común por entidad, mensual a ${m.last_period} (${m.file.filename})`,
      url: m.file.share_url,
      retrieved_at: at,
      year: Number(m.last_period.slice(0, 4)),
      note:
        `Archivo ${m.file.filename} listado en ${snap.listing_url}. Metodología RNID 2026; ` +
        `no comparable con 2015-2025 (${snap.rnid_note_url}).`,
    });
  }
  return out;
}

if (import.meta.main) {
  const snap = JSON.parse(readFileSync(SNAPSHOT, "utf8")) as SesnspSnapshot;
  const cells = buildCells(snap);
  if (!DRY) mkdirSync(OUT_DIR, { recursive: true });
  let missingPoint = 0;
  for (const { slug, cell } of cells) {
    if (!existsSync(resolve(ROOT, `public/data/parameter-cache-adm1/seguridad__MEX__${slug}.json`))) {
      console.warn(`  WARN no point cell for seguridad__MEX__${slug}`);
      missingPoint++;
    }
    if (!DRY) writeFileSync(resolve(OUT_DIR, `seguridad__MEX__${slug}.json`), JSON.stringify(cell, null, 2) + "\n");
  }
  const recs = buildCitations(snap);
  if (!DRY) {
    const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
    for (const rec of recs) {
      const i = citations.findIndex((c) => c.id === rec.id);
      if (i >= 0) citations[i] = rec;
      else citations.push(rec);
    }
    writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");
  }
  const s = cells.find((c) => c.slug === "sinaloa")?.cell as Record<string, unknown> | undefined;
  console.log(
    `✔ SESNSP delitos ADM1 series: ${cells.length} entidades ${DRY ? "(dry-run, nothing written)" : "written"} · ` +
      `citations ${recs.map((r) => r.id).join(", ")}`,
  );
  if (s) console.log(`  sinaloa ${s.first_year}-${s.last_year}: ${JSON.stringify(s.state_series)}`);
  if (missingPoint) process.exitCode = 1;
}
