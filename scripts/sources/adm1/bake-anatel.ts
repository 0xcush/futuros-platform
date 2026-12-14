#!/usr/bin/env bun
/**
 * bake-adm1-anatel.ts · Brazil infraestructura ADM1 cells from ANATEL.
 *
 * Input (committed derived aggregate, no network here):
 *   scripts/sources/gap/wave-h/data/anatel-uf-acessos.json
 * built by `bun run scripts/sources/gap/wave-h/anatel-broadband.ts --build`.
 *
 * Output:
 *   1. SERIES  parameter-cache-adm1-series/infraestructura__BRA__<slug>.json
 *      Fixed-broadband (BLF) accesses, year-end stock (December; the newest
 *      year uses its latest published month, stated in notes_es). Mobile (SMP)
 *      accesses ride in `detail[]` with their own citation. Raw counts: no
 *      per-capita division, so no second (population) source is mixed in, and
 *      delta_series is left empty because a state-vs-national % gap is
 *      meaningless for absolute counts.
 *   2. POINT   parameter-cache-adm1/infraestructura__BRA__<slug>.json
 *      ANATEL's own BLF density (accesses per 100 households) for the latest
 *      month that passed the plausibility gate. Replaces the synthetic
 *      WB-anchored placeholder with an official measurement; the national
 *      anchor is ANATEL's Brasil row for the SAME month and file.
 *   3. citations.json upserts (by id): anatel-blf-uf-*, anatel-smp-uf-*,
 *      anatel-blf-dens-uf-*.
 *
 * Usage: bun run scripts/sources/adm1/bake-anatel.ts [--dry-run] [--series-only]
 * After a real run: bun run scripts/check-adm1-coverage.ts --write-index
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";
import { slugifyState } from "../../../src/lib/state-adm1";
import { BRA_UFS, SNAPSHOT_PATH, type AnatelSnapshot, type YearEnd } from "../gap/wave-h/anatel-broadband";

const ROOT = resolve(import.meta.dir, "../../..");
const SERIES_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const POINT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1");
const CITATIONS = resolve(ROOT, "public/data/citations.json");

export const SOURCE_NAME = "Anatel · Agência Nacional de Telecomunicações (Dados Abertos, painéis de acessos)";
const MONTHS_ES = ["", "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export interface UfUnit { uf: string; name: string; slug: string }

/** UF code → canonical geoBoundaries name + file slug. Throws on a missing unit (a code/table drift is a bug, not a gap). */
export function braUnits(): UfUnit[] {
  const units = ADM1_BY_ISO3.BRA ?? [];
  return BRA_UFS.map((uf) => {
    const u = units.find((x) => x.code === uf);
    if (!u) throw new Error(`ADM1_BY_ISO3.BRA has no unit with code ${uf}`);
    return { uf, name: u.name, slug: slugifyState(u.name) };
  });
}

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}
const pts = (s: YearEnd[]) => s.map((p) => ({ year: p.year, value: p.value }));
const endLabel = (p: YearEnd) => (p.month === 12 ? `dic. ${p.year}` : `${MONTHS_ES[p.month]} ${p.year}`);

export const blfSeriesCitationId = (slug: string, year: number) => `anatel-blf-uf-bra-${slug}-${year}`;
export const smpSeriesCitationId = (slug: string, year: number) => `anatel-smp-uf-bra-${slug}-${year}`;
export const blfDensityCitationId = (slug: string, period: string) => `anatel-blf-dens-uf-bra-${slug}-${period.replace("-", "")}`;

export interface Citation { id: string; source: string; title: string; url: string; retrieved_at: string; year: number; note: string }

/** Series cell for one UF, or null when the UF has fewer than 2 year-end points. */
export function buildSeriesCell(snap: AnatelSnapshot, u: UfUnit): { cell: Record<string, unknown>; citations: Citation[] } | null {
  const s = snap.blf.by_uf[u.uf] ?? [];
  if (s.length < 2) return null;
  const nat = snap.blf.national;
  const natByYear = new Map(nat.map((p) => [p.year, p.value]));
  const nationalSeries = s.filter((p) => natByYear.has(p.year)).map((p) => ({ year: p.year, value: natByYear.get(p.year)! }));
  const first = s[0]!, last = s[s.length - 1]!;
  const retrieved = `${snap.retrieved_at}T12:00:00.000Z`;
  const blfId = blfSeriesCitationId(u.slug, last.year);
  const citations: Citation[] = [{
    id: blfId,
    source: SOURCE_NAME,
    title: `Accesos de banda ancha fija · ${u.name} (BRA), ${first.year}-${last.year} (stock a ${endLabel(last)})`,
    url: snap.blf.zip_url,
    retrieved_at: retrieved,
    year: last.year,
    note: `Suma por UF de la columna mensual de ${snap.blf.entries.join(", ")} (acessos_banda_larga_fixa.zip). Stock a diciembre; ${last.year} a ${endLabel(last)}. Totales nacionales conciliados con Acessos_Banda_Larga_Fixa_Total.csv (tolerancia 0,5%).`,
  }];
  const detail: unknown[] = [];
  const m = snap.smp.by_uf[u.uf] ?? [];
  if (m.length >= 2) {
    const mLast = m[m.length - 1]!;
    const smpId = smpSeriesCitationId(u.slug, mLast.year);
    citations.push({
      id: smpId,
      source: SOURCE_NAME,
      title: `Accesos de telefonía móvil · ${u.name} (BRA), ${m[0]!.year}-${mLast.year} (stock a ${endLabel(mLast)})`,
      url: snap.smp.zip_url,
      retrieved_at: retrieved,
      year: mLast.year,
      note: `Suma por UF de ${snap.smp.entries.join(", ")} (acessos_telefonia_movel.zip). Stock a diciembre; ${mLast.year} a ${endLabel(mLast)}. Conciliado con Acessos_Telefonia_Movel_Total.csv (tolerancia 0,5%).`,
    });
    detail.push({ col: "anatel_smp_acessos_uf", label_es: "Accesos de telefonía móvil (stock a diciembre)", unit: "accesos", citation_id: smpId, source_url: snap.smp.zip_url, series: pts(m) });
  }
  const cell = {
    parameter: "infraestructura",
    geography_iso: "BRA",
    state_slug: u.slug,
    state_name: u.name,
    metric_label_es: "Accesos de banda ancha fija (stock a diciembre)",
    unit: "accesos",
    source: SOURCE_NAME,
    source_url: snap.blf.zip_url,
    citation_id: blfId,
    coverage: "official" as const,
    confidence: "high" as const,
    first_year: first.year,
    last_year: last.year,
    state_first: first.value,
    state_last: last.value,
    state_cagr_pct: cagr(first.value, last.value, last.year - first.year),
    national_first: nationalSeries[0]?.value ?? null,
    national_last: nationalSeries[nationalSeries.length - 1]?.value ?? null,
    national_series: nationalSeries,
    state_series: pts(s),
    delta_series: [] as unknown[],
    detail,
    notes_es:
      `Accesos de banda ancha fija en ${u.name} (UF ${u.uf}), ${first.year}-${last.year}, conteo absoluto de Anatel (no per cápita). ` +
      `Cada año es el stock de diciembre; ${last.year} usa ${endLabel(last)}, el último mes publicado. ` +
      `Años sin diciembre publicado se omiten, no se interpolan. El total nacional es la suma de las 27 UF y coincide con Acessos_Banda_Larga_Fixa_Total.csv.`,
    provenance: "cited" as const,
    vintage_year: last.year,
  };
  return { cell, citations };
}

/** Point cell (latest ANATEL BLF density) for one UF, or null when no plausible density shipped. */
export function buildPointCell(snap: AnatelSnapshot, u: UfUnit, stateId: string): { cell: Record<string, unknown>; citation: Citation } | null {
  const d = snap.blf.density_latest;
  const v = d?.by_uf[u.uf];
  if (!d || v == null || !(d.brasil > 0)) return null;
  const year = Number(d.period.slice(0, 4)), month = Number(d.period.slice(5, 7));
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const id = blfDensityCitationId(u.slug, d.period);
  const citation: Citation = {
    id,
    source: SOURCE_NAME,
    title: `Densidad de banda ancha fija (accesos por 100 hogares) · ${u.name} (BRA), ${MONTHS_ES[month]} ${year}`,
    url: snap.blf.zip_url,
    retrieved_at: `${snap.retrieved_at}T12:00:00.000Z`,
    year,
    note: `${d.entry} (acessos_banda_larga_fixa.zip), nivel UF, periodo ${d.period}. Densidad calculada por Anatel. Los meses anteriores del mismo archivo vienen vacíos o con denominador defectuoso y no se usan.`,
  };
  const cell = {
    parameter: "infraestructura",
    geography_iso: "BRA",
    state_id: stateId,
    state_name: u.name,
    state_slug: u.slug,
    national_value: r2(d.brasil),
    national_unit: "accesos/100 hogares",
    state_value: r2(v),
    state_value_display: `${r2(v).toFixed(1).replace(".", ",")} accesos/100 hogares`,
    delta_vs_country_pct: Math.round(((v - d.brasil) / d.brasil) * 100),
    good_direction: "up" as const,
    coverage: "official" as const,
    confidence: "high" as const,
    generated_at: `${snap.retrieved_at}T12:00:00.000Z`,
    citation_id: id,
    notes_es: `Densidad de banda ancha fija de Anatel (accesos por 100 hogares), ${u.name}, ${MONTHS_ES[month]} ${year}. Ancla nacional: fila Brasil del mismo archivo y mes (${r2(d.brasil)}).`,
    vintage_year: year,
  };
  return { cell, citation };
}

function upsert(list: Array<Record<string, unknown>>, rec: Citation): void {
  const i = list.findIndex((c) => c.id === rec.id);
  if (i >= 0) list[i] = { ...list[i], ...rec };
  else list.push({ ...rec });
}

if (import.meta.main) {
  const DRY = process.argv.includes("--dry-run");
  const SERIES_ONLY = process.argv.includes("--series-only");
  const snap = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as AnatelSnapshot;
  const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  if (!DRY) mkdirSync(SERIES_DIR, { recursive: true });
  let series = 0, points = 0;
  const skipped: string[] = [];
  for (const u of braUnits()) {
    const s = buildSeriesCell(snap, u);
    if (s) {
      series++;
      for (const c of s.citations) upsert(citations, c);
      if (!DRY) writeFileSync(resolve(SERIES_DIR, `infraestructura__BRA__${u.slug}.json`), JSON.stringify(s.cell, null, 2) + "\n");
    } else skipped.push(`series:${u.uf}`);
    if (SERIES_ONLY) continue;
    const pointPath = resolve(POINT_DIR, `infraestructura__BRA__${u.slug}.json`);
    const prev = existsSync(pointPath) ? (JSON.parse(readFileSync(pointPath, "utf8")) as { state_id?: string }) : {};
    const p = buildPointCell(snap, u, prev.state_id ?? `state:anatel-${u.slug}`);
    if (p) {
      points++;
      upsert(citations, p.citation);
      if (!DRY) writeFileSync(pointPath, JSON.stringify(p.cell, null, 2) + "\n");
    } else skipped.push(`point:${u.uf}`);
  }
  if (!DRY) writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");
  const lastN = snap.blf.national[snap.blf.national.length - 1];
  console.log(
    `✔ ANATEL ADM1: ${series} series + ${points} point cells ${DRY ? "(dry-run, nothing written)" : "written"} · ` +
    `BLF national ${lastN ? `${endLabel(lastN)} ${lastN.value}` : "-"} · density ${snap.blf.density_latest?.period ?? "none"}` +
    (skipped.length ? ` · skipped ${skipped.join(",")}` : ""),
  );
  if (!DRY) console.log("  next: bun run scripts/check-adm1-coverage.ts --write-index");
}
