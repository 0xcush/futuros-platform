#!/usr/bin/env bun
/**
 * bake-adm1-bcb-pix.ts · ADM1 (UF) annual series for Brazil from the Banco
 * Central do Brasil Pix open data (Olinda OData `TransacoesPixPorMunicipio`).
 *
 * Metric: Pix transactions initiated per PF payer per month (annual ratio of
 * summed monthly transactions to summed monthly distinct payers). Complete
 * calendar years only (2021 onward); national anchor = the same ratio over the
 * sum of the 27 UFs.
 *
 * Output (per UF): public/data/parameter-cache-adm1-series/
 *   innovacion-soberania-tecnologica__BRA__<slug>.json
 * plus one citation per UF upserted by id into public/data/citations.json
 * (`bcb-pix-txpagador-bra-<slug>-<lastYear>`, deep link = the OData query for
 * that UF-year).
 *
 * Input: committed monthly UF aggregate
 *   scripts/sources/gap/wave-h/data/bcb-pix-uf-monthly.json
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-bcb-pix.ts --fetch [--to=YYYYMM]   # refresh the aggregate from Olinda (network, ~5-15 min)
 *   bun run scripts/sources/adm1/bake-bcb-pix.ts --dry-run               # print cells, write nothing under public/data
 *   bun run scripts/sources/adm1/bake-bcb-pix.ts                         # write cells + citations
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  BCB_PIX_CITATION_PREFIX,
  BCB_PIX_PARAMETER,
  BCB_PIX_SOURCE_NAME,
  IBGE_UF,
  avgTicket,
  bcbPixUfYearUrl,
  buildSeries,
  fetchPixSnapshot,
  ufSlug,
  type PixSnapshot,
} from "../gap/wave-h/bcb-pix";

const ROOT = resolve(import.meta.dir, "../../..");
const SNAPSHOT = resolve(ROOT, "scripts/sources/gap/wave-h/data/bcb-pix-uf-monthly.json");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const POINT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const argv = process.argv.slice(2);
const DRY = argv.includes("--dry-run");
const FETCH = argv.includes("--fetch");
const toArg = argv.find((a) => a.startsWith("--to="))?.slice(5);

const LABEL_ES = "Transacciones Pix por persona pagadora (PF) al mes";
const UNIT = "transacciones por pagador PF/mes";

function defaultTo(): number {
  // Latest month Olinda may already publish; a partial month only feeds a
  // partial year, which rollupAnnual drops anyway.
  const d = new Date();
  return d.getUTCFullYear() * 100 + (d.getUTCMonth() + 1);
}

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}
const round1 = (n: number) => Math.round(n * 10) / 10;

async function main() {
  if (FETCH) {
    const to = toArg ? Number(toArg) : defaultTo();
    const snap = await fetchPixSnapshot({ to });
    const n = Object.keys(snap.months).length;
    if (n < 12) {
      console.error(`[bcb-pix] only ${n} months fetched; snapshot NOT written`);
      process.exitCode = 1;
      return;
    }
    mkdirSync(resolve(SNAPSHOT, ".."), { recursive: true });
    writeFileSync(SNAPSHOT, JSON.stringify(snap, null, 1) + "\n");
    console.log(`[bcb-pix] snapshot ${n} months → ${SNAPSHOT}`);
  }

  const snap = JSON.parse(readFileSync(SNAPSHOT, "utf8")) as PixSnapshot;
  const { byUf, national } = buildSeries(snap);
  const ticket = buildSeries(snap, avgTicket);
  const natByYear = new Map(national.map((p) => [p.year, p.value]));
  const nowIso = `${snap.retrieved_at}T12:00:00.000Z`;

  const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  const byId = new Map(citations.map((c, i) => [String(c.id), i]));
  let written = 0;
  let missingPoints = 0;

  for (const [code, meta] of Object.entries(IBGE_UF)) {
    const uf = Number(code);
    const stateSeries = byUf.get(uf) ?? [];
    if (stateSeries.length < 2) {
      console.warn(`[bcb-pix] ${meta.sigla}: ${stateSeries.length} complete years, cell skipped`);
      continue;
    }
    const slug = ufSlug(meta.name);
    const nationalSeries: { year: number; value: number }[] = [];
    const deltaSeries: { year: number; value: number }[] = [];
    for (const p of stateSeries) {
      const nv = natByYear.get(p.year);
      if (nv == null || nv <= 0) continue;
      nationalSeries.push({ year: p.year, value: nv });
      deltaSeries.push({ year: p.year, value: round1(((p.value - nv) / nv) * 100) });
    }
    const first = stateSeries[0]!;
    const last = stateSeries[stateSeries.length - 1]!;
    const citationId = `${BCB_PIX_CITATION_PREFIX}-bra-${slug}-${last.year}`;
    const url = bcbPixUfYearUrl(uf, last.year);
    const tk = ticket.byUf.get(uf)?.find((p) => p.year === last.year)?.value;
    const tkNat = ticket.national.find((p) => p.year === last.year)?.value;

    const cell = {
      parameter: BCB_PIX_PARAMETER,
      geography_iso: "BRA",
      state_slug: slug,
      state_name: meta.name,
      metric_label_es: LABEL_ES,
      unit: UNIT,
      source: BCB_PIX_SOURCE_NAME,
      source_url: url,
      citation_id: citationId,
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
      state_series: stateSeries,
      delta_series: deltaSeries,
      detail: [] as unknown[],
      notes_es:
        `${LABEL_ES}, ${meta.name} (${meta.sigla}), años calendario completos ${first.year}–${last.year}. ` +
        `Cociente anual = suma de transacciones Pix iniciadas por personas físicas / suma mensual de pagadores PF distintos (TransacoesPixPorMunicipio, agregado por UF). ` +
        `Ancla nacional = mismo cociente sobre la suma de las 27 UF (se excluyen filas sin UF). ` +
        (tk != null ? `Ticket medio PF ${last.year}: R$ ${tk.toFixed(2)} (Brasil: R$ ${tkNat?.toFixed(2) ?? "s/d"}). ` : "") +
        `Años parciales (2020, año en curso) no se anualizan.`,
      provenance: "cited" as const,
      generated_at: nowIso,
      vintage_year: last.year,
    };

    const rec = {
      id: citationId,
      source: BCB_PIX_SOURCE_NAME,
      title: `${LABEL_ES} (Pix transactions per individual payer per month) · ${meta.name}, Brasil, ${first.year}–${last.year}`,
      url,
      retrieved_at: nowIso,
      year: last.year,
      note: `OData Pix_DadosAbertos/TransacoesPixPorMunicipio filtrado a Estado_Ibge ${uf}, ${last.year}. Licencia ODbL.`,
    };
    const idx = byId.get(citationId);
    if (idx != null) citations[idx] = { ...citations[idx], ...rec };
    else {
      byId.set(citationId, citations.length);
      citations.push(rec);
    }

    if (!existsSync(resolve(POINT_DIR, `${BCB_PIX_PARAMETER}__BRA__${slug}.json`))) {
      console.warn(`  WARN no platform point cell for ${slug}`);
      missingPoints++;
    }
    const out = resolve(OUT_DIR, `${BCB_PIX_PARAMETER}__BRA__${slug}.json`);
    if (DRY) {
      console.log(
        `${meta.sigla} ${slug}: ${stateSeries.map((p) => `${p.year}=${p.value}`).join(" ")} · Δ${last.year} ${deltaSeries.at(-1)?.value}% · ${citationId}`,
      );
    } else writeFileSync(out, JSON.stringify(cell, null, 2) + "\n");
    written++;
  }

  if (!DRY) writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");
  console.log(`BRA national: ${national.map((p) => `${p.year}=${p.value}`).join(" ")}`);
  console.log(`✔ BCB Pix ADM1 series: ${written} UFs ${DRY ? "(dry-run, nothing written)" : "written"}`);
  if (missingPoints) process.exitCode = 1;
}

await main();
