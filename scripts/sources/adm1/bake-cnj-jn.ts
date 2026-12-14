#!/usr/bin/env bun
/**
 * bake-adm1-cnj-jn.ts · ADM1 time series for Brazil justicia-estado-derecho
 * from CNJ "Justiça em Números" (27 state courts TJ<UF>/TJDFT, 2009..latest).
 *
 * Keyless path for the DATAJUD_API_KEY-gated source: the DataJud API serves
 * per-case metadata; this bulk base serves the court-year AGGREGATES CNJ itself
 * publishes. Headline = Taxa de Congestionamento (TC); detail[] carries IAD,
 * casos novos/100k hab. and magistrados/100k hab. National anchor = CNJ's own
 * "TJ" aggregate row (same definitions, all state courts).
 *
 * Writes parameter-cache-adm1-series/justicia-estado-derecho__BRA__<slug>.json
 * and upserts ONE citation (the exact release ZIP) into citations.json.
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-cnj-jn.ts --dry-run   # live fetch + parse, writes nothing (probe)
 *   bun run scripts/sources/adm1/bake-cnj-jn.ts             # write cells + citation
 *
 * Fails loudly (exit 1, nothing written) when the upstream layout drifts.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";
import { slugifyState } from "../../../src/lib/state-adm1";
import {
  fetchJnRelease,
  parseJnCsv,
  JN_METRICS,
  JN_PARAMETER,
  JN_ISO3,
  JN_SOURCE_NAME,
  JnLayoutError,
  type JnParsed,
  type Pt,
} from "../cnj-justica-numeros";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const DRY = process.argv.includes("--dry-run") || process.argv.includes("--probe");

export function jnCitationId(latestYear: number): string {
  return `cnj-jn-tc-bra-${latestYear}`;
}

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return Math.round((Math.pow(b / a, 1 / yrs) - 1) * 1000) / 10;
}

export interface CellInput {
  parsed: JnParsed;
  uf: string;
  stateName: string;
  slug: string;
  zipUrl: string;
  baseDate: string | null;
}

/** Build one adm1-series cell (pure). Null when the headline has < 2 points. */
export function buildJnCell(inp: CellInput) {
  const [head, ...rest] = JN_METRICS;
  const stateSeries = inp.parsed.byState.get(head!.col)!.get(inp.uf) ?? [];
  if (stateSeries.length < 2) return null;
  const natBy = new Map(inp.parsed.national.get(head!.col)!.map((p) => [p.year, p.value]));
  const nationalSeries: Pt[] = [];
  const deltaSeries: Pt[] = [];
  for (const p of stateSeries) {
    const nv = natBy.get(p.year);
    if (nv == null || nv <= 0) continue;
    nationalSeries.push({ year: p.year, value: nv });
    deltaSeries.push({ year: p.year, value: Math.round(((p.value - nv) / nv) * 1000) / 10 });
  }
  const sFirst = stateSeries[0]!;
  const sLast = stateSeries[stateSeries.length - 1]!;
  const detail = rest
    .map((m) => ({
      col: m.col,
      label_es: m.label_es,
      unit: m.unit,
      good_direction: m.good_direction,
      series: inp.parsed.byState.get(m.col)!.get(inp.uf) ?? [],
      national_series: inp.parsed.national.get(m.col)!,
    }))
    .filter((d) => d.series.length >= 2);
  const base = inp.baseDate ? ` (base ${inp.baseDate})` : "";
  return {
    parameter: JN_PARAMETER,
    geography_iso: JN_ISO3,
    state_slug: inp.slug,
    state_name: inp.stateName,
    metric_label_es: head!.label_es,
    unit: head!.unit,
    good_direction: head!.good_direction,
    source: JN_SOURCE_NAME,
    source_url: inp.zipUrl,
    citation_id: jnCitationId(inp.parsed.latestYear),
    coverage: "official" as const,
    confidence: "high" as const,
    first_year: sFirst.year,
    last_year: sLast.year,
    state_first: sFirst.value,
    state_last: sLast.value,
    state_cagr_pct: cagr(sFirst.value, sLast.value, sLast.year - sFirst.year),
    national_first: nationalSeries[0]?.value ?? null,
    national_last: nationalSeries[nationalSeries.length - 1]?.value ?? null,
    national_series: nationalSeries,
    state_series: stateSeries,
    delta_series: deltaSeries,
    detail,
    notes_es:
      `Tasa de congestión del Tribunal de Justicia de ${inp.stateName} (casos pendientes / (pendientes + resueltos)), ` +
      `serie ${sFirst.year}·${sLast.year}, valores publicados por el CNJ en Justiça em Números${base}. ` +
      `Referencia nacional = agregado "TJ" del CNJ (todos los tribunales estatales). Sin imputación: años "nd" omitidos.`,
    provenance: "cited" as const,
    vintage_year: sLast.year,
  };
}

async function main() {
  const fetched = await fetchJnRelease();
  if (!fetched) {
    console.error("✖ cnj-jn: upstream fetch failed · nothing written");
    process.exit(1);
  }
  const units = ADM1_BY_ISO3[JN_ISO3] ?? [];
  const byCode = new Map(units.map((u) => [u.code, u.name] as const));
  let parsed: JnParsed;
  try {
    parsed = parseJnCsv(fetched.text, new Set(byCode.keys()));
  } catch (e) {
    if (e instanceof JnLayoutError) {
      console.error(`✖ ${e.message} · ${fetched.release.zipUrl} · nothing written`);
      process.exit(1);
    }
    throw e;
  }
  console.log(
    `cnj-jn release ${fetched.release.zipUrl} · ${fetched.csvName} (base ${fetched.baseDate ?? "?"}) · years ${parsed.firstYear}..${parsed.latestYear}`,
  );
  const head = JN_METRICS[0]!.col;
  const nat = parsed.national.get(head)!;
  console.log(`  national TJ aggregate ${head}: ${nat.slice(-3).map((p) => `${p.year}=${p.value}`).join(" ")}`);

  if (!DRY) mkdirSync(OUT_DIR, { recursive: true });
  let written = 0;
  const sample: string[] = [];
  for (const [uf, name] of byCode) {
    const slug = slugifyState(name);
    const cell = buildJnCell({ parsed, uf, stateName: name, slug, zipUrl: fetched.release.zipUrl, baseDate: fetched.baseDate });
    if (!cell) {
      console.warn(`  skip ${uf} (${slug}): < 2 points`);
      continue;
    }
    written++;
    if (["SP", "DF", "AC", "RR"].includes(uf)) {
      const d = Object.fromEntries(cell.detail.map((x) => [x.col, x.series[x.series.length - 1]?.value]));
      sample.push(`  ${uf} ${slug} ${cell.last_year}: tc=${cell.state_last}% iad=${d.iad}% ch=${d.ch} f2=${d.f2} (n=${cell.state_series.length})`);
    }
    if (!DRY) {
      writeFileSync(resolve(OUT_DIR, `${JN_PARAMETER}__${JN_ISO3}__${slug}.json`), JSON.stringify(cell, null, 2) + "\n");
    }
  }
  sample.forEach((s) => console.log(s));

  const cid = jnCitationId(parsed.latestYear);
  const rec = {
    id: cid,
    source: JN_SOURCE_NAME,
    title: `Taxa de Congestionamento e indicadores por Tribunal de Justiça estadual, ${parsed.firstYear}·${parsed.latestYear} (Justiça em Números${fetched.baseDate ? `, base ${fetched.baseDate}` : ""})`,
    url: fetched.release.zipUrl,
    retrieved_at: new Date().toISOString(),
    year: parsed.latestYear,
    note: `Arquivo ${fetched.csvName}; colunas tc, iad, ch, f2; justica = Estadual. Dados públicos do CNJ (Lei 12.527/2011).`,
  };
  if (!DRY) {
    const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
    const existing = citations.find((c) => c.id === cid);
    if (existing) Object.assign(existing, rec);
    else citations.push(rec);
    writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");
  }
  console.log(`✔ cnj-jn ADM1 series: ${written}/${byCode.size} states ${DRY ? "(dry-run, nothing written)" : "written"} · citation ${cid}`);
}

if (import.meta.main) await main();
