#!/usr/bin/env bun
/**
 * bake-adm1-pnadc.ts · Brazil PNAD Contínua quarterly labour indicators by UF.
 *
 * IBGE SIDRA (keyless, open data, credit IBGE):
 *   4099/v4099   taxa de desocupação (%)                    → trabajo-economia
 *   8529/v12466  taxa de informalidade dos ocupados (%)     → trabajo-economia
 *   5436/v5932   rendimento médio real habitual (R$)        → cohesion-social-inclusion
 *
 * Output (one file per UF, all three indicators, AdmSeries-compatible blocks):
 *   public/data/parameter-cache-adm1-series-icfes/pnadc__BRA__<slug>.json
 *   public/data/parameter-cache-adm1-series-icfes/_pnadc-index.json
 * plus one citation per (indicator, UF) upserted by id into public/data/citations.json.
 *
 * Why a separate directory and not parameter-cache-adm1-series: that family is
 * one metric per (eje, unit) file and the BRA trabajo-economia / cohesion files
 * are the GDL SHDI series, which check-subnational-series re-verifies against
 * the GDL CSV. Writing PNADC there would either clobber GDL or fail that gate.
 *
 * Honesty: values are exactly what SIDRA returns; a UF or quarter IBGE does not
 * publish is absent, never filled. The newest quarter in each response must
 * equal the table's metadata `periodicidade.fim`, or the bake aborts (a stale
 * cache or partial response would otherwise ship as "latest").
 *
 * Usage: bun run scripts/sources/adm1/bake-pnadc.ts [--dry-run]
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";
import {
  PNADC_SPECS,
  SOURCE_NAME,
  buildIndicatorBlock,
  fetchSidraJson,
  metadataNewest,
  metadataUrl,
  newestCode,
  parseSidraValues,
  sidraDeepLink,
  sidraValuesUrl,
  slugifyState,
  type GeoSeries,
  type IndicatorBlock,
  type PnadcSpec,
} from "../sidra-pnadc";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series-icfes");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const DRY = process.argv.includes("--dry-run");

const CANON = new Map((ADM1_BY_ISO3.BRA ?? []).map((u) => [slugifyState(u.name), u]));

async function loadSpec(spec: PnadcSpec): Promise<Map<string, GeoSeries>> {
  // Values API (apisidra) is the source of truth. Metadata (servicodados) is a
  // freshness cross-check only; some egresses fail its TLS chain, so we fall
  // back to the newest quarter present in the values payload.
  const rows = await fetchSidraJson(sidraValuesUrl(spec));
  if (!rows) throw new Error(`SIDRA ${spec.table}/v${spec.variable}: no response`);
  const parsed = parseSidraValues(rows, spec.variable);
  const got = newestCode(parsed);
  if (!got) throw new Error(`SIDRA ${spec.table}: no quarter codes in values`);
  const meta = await fetchSidraJson(metadataUrl(spec.table));
  const published = meta ? metadataNewest(meta) : null;
  if (published && got !== published) {
    throw new Error(
      `SIDRA ${spec.table}: newest quarter in data ${got} != metadata fim ${published}; refusing a partial/stale bake`,
    );
  }
  if (!published) {
    console.warn(`  ! SIDRA ${spec.table}: metadata unavailable; accepting values newest ${got}`);
  }
  if (![...parsed.values()].some((g) => g.level === "n1")) throw new Error(`SIDRA ${spec.table}: no national (n1) row`);
  return parsed;
}

async function main() {
  const bySpec = new Map<PnadcSpec, Map<string, GeoSeries>>();
  for (const spec of PNADC_SPECS) bySpec.set(spec, await loadSpec(spec));

  const units = new Map<string, { code: string; name: string; slug: string; blocks: IndicatorBlock[] }>();
  for (const [spec, parsed] of bySpec) {
    const national = [...parsed.values()].find((g) => g.level === "n1");
    for (const g of parsed.values()) {
      if (g.level !== "n3") continue;
      const slug = slugifyState(g.name);
      if (!CANON.has(slug)) {
        console.warn(`  ! ${g.name} → slug ${slug} is not a canonical BRA ADM1 unit; skipped`);
        continue;
      }
      const block = buildIndicatorBlock(spec, g, national, slug);
      if (!block) {
        console.warn(`  ! ${spec.table} ${g.name}: <2 Q4 points; skipped`);
        continue;
      }
      const u = units.get(slug) ?? { code: g.code, name: CANON.get(slug)!.name, slug, blocks: [] };
      u.blocks.push(block);
      units.set(slug, u);
    }
  }

  const generatedAt = new Date().toISOString();
  if (!DRY) mkdirSync(OUT_DIR, { recursive: true });
  const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  const citeIdx = new Map(citations.map((c, i) => [String(c.id), i]));
  let citeNew = 0;
  let citeUpd = 0;

  const index: Array<Record<string, unknown>> = [];
  for (const u of [...units.values()].sort((a, b) => a.slug.localeCompare(b.slug))) {
    const cell = {
      geography_iso: "BRA",
      state_slug: u.slug,
      state_name: u.name,
      ibge_uf_code: u.code,
      source: SOURCE_NAME,
      source_key: "IBGE",
      generated_at: generatedAt,
      provenance: "cited",
      indicators: u.blocks,
    };
    if (!DRY) writeFileSync(resolve(OUT_DIR, `pnadc__BRA__${u.slug}.json`), JSON.stringify(cell, null, 2) + "\n");
    index.push({
      state_slug: u.slug,
      state_name: u.name,
      indicators: u.blocks.map((b) => ({ id: b.id, latest: b.latest_quarter, last_year: b.last_year })),
    });
    for (const b of u.blocks) {
      const spec = PNADC_SPECS.find((s) => s.id === b.id)!;
      const rec = {
        id: b.citation_id,
        source: SOURCE_NAME,
        title: `${spec.label_es} (${spec.label_en}) · ${u.name}, Brasil, ${b.first_year}–${b.latest_quarter.period}`,
        url: sidraDeepLink(spec, u.code),
        retrieved_at: generatedAt,
        year: Number(b.latest_quarter.period.slice(0, 4)),
        note: `SIDRA tabla ${spec.table}, variable ${spec.variable}; serie anual = valor del 4º trimestre publicado.`,
      };
      const at = citeIdx.get(rec.id);
      if (at != null) {
        citations[at] = { ...citations[at], ...rec };
        citeUpd++;
      } else {
        citeIdx.set(rec.id, citations.length);
        citations.push(rec);
        citeNew++;
      }
    }
  }

  const summary = {
    generated_at: generatedAt,
    source: SOURCE_NAME,
    tables: PNADC_SPECS.map((s) => ({ id: s.id, table: s.table, variable: s.variable, parameter: s.parameter, newest: newestCode(bySpec.get(s)!) })),
    units: index,
  };
  if (!DRY) {
    writeFileSync(resolve(OUT_DIR, "_pnadc-index.json"), JSON.stringify(summary, null, 2) + "\n");
    writeFileSync(CITATIONS, JSON.stringify(citations, null, 2) + "\n");
  }

  console.log(
    `✔ PNADC ADM1: ${units.size} UFs × ${PNADC_SPECS.length} indicators ${DRY ? "(dry-run, nothing written)" : "written"} · citations +${citeNew} new, ${citeUpd} updated`,
  );
  for (const t of summary.tables) console.log(`  ${t.table}/v${t.variable} ${t.id} newest=${t.newest}`);
  for (const slug of ["sao-paulo", "bahia", "distrito-federal"]) {
    const u = units.get(slug);
    if (!u) continue;
    for (const b of u.blocks) {
      console.log(
        `  ${u.name.padEnd(18)} ${b.id.padEnd(30)} ${b.latest_quarter.period}=${b.latest_quarter.value} (BR ${b.latest_quarter.national_value}) · Q4 ${b.first_year}=${b.state_first} → ${b.last_year}=${b.state_last} · ${b.citation_id}`,
      );
    }
  }
  if (units.size < 27) {
    console.warn(`  ! only ${units.size}/27 UFs produced blocks`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(`✗ bake-adm1-pnadc: ${(e as Error).message}`);
  process.exit(1);
});
