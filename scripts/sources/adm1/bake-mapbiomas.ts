#!/usr/bin/env bun
/**
 * bake-adm1-mapbiomas.ts · ADM1 land cover / land use series (medio-ambiente-clima)
 * from the MapBiomas national initiatives: BRA (27 UF, Col.11, 1985-2025),
 * ARG (24 provincias, Col.3, 1985-2025), CHL (16 regiones, Col.2, 1999-2024).
 *
 * Writes public/data/parameter-cache-adm1-series/medio-ambiente-clima__<ISO3>__<slug>.json
 * (headline = native vegetation share; forest share, forest ha and agro share in
 * detail[]) and upserts one citation per unit into public/data/citations.json,
 * id mapbiomas-lulc-<iso3>-<slug>-<lastYear>, resolved to MAPBIOMAS by the
 * built-in `mapbiomas-` prefix rule.
 *
 * Pinned vintages live in scripts/sources/mapbiomas-stats.ts. The bake warns
 * (and with --strict-vintage aborts) when the landing page lists a newer file.
 *
 * Usage:
 *   bun run scripts/sources/adm1/bake-mapbiomas.ts --dry-run [--only=BRA,CHL,ARG] [--json]
 *   bun run scripts/sources/adm1/bake-mapbiomas.ts [--only=...] [--strict-vintage]
 *   then: bun run scripts/check-adm1-coverage.ts --write-index
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  MAPBIOMAS_INITIATIVES,
  buildCell,
  checkVintage,
  loadInitiative,
  nationalAgg,
  slugifyState,
  type CitationRecord,
  type MapbiomasIso3,
  type SeriesCell,
} from "../mapbiomas-stats";
import { ADM1_BY_ISO3 } from "../../../src/data/adm1-units";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT_DIR = resolve(ROOT, "public/data/parameter-cache-adm1-series");
const CITATIONS = resolve(ROOT, "public/data/citations.json");
const argv = process.argv.slice(2);
const DRY = argv.includes("--dry-run");
const JSON_OUT = argv.includes("--json");
const STRICT = argv.includes("--strict-vintage");
const onlyArg = argv.find((a) => a.startsWith("--only="))?.slice(7);
const ISOS = (onlyArg ? onlyArg.split(",").map((s) => s.trim().toUpperCase()) : ["BRA", "ARG", "CHL"])
  .filter((s): s is MapbiomasIso3 => s in MAPBIOMAS_INITIATIVES);

async function main() {
  const now = new Date().toISOString();
  const cells: SeriesCell[] = [];
  const cites: CitationRecord[] = [];
  const report: Record<string, unknown> = {};

  for (const iso3 of ISOS) {
    const ini = MAPBIOMAS_INITIATIVES[iso3];
    const newer = await checkVintage(ini);
    if (newer == null) console.warn(`  ${iso3}: landing page unreachable, vintage drift not checked`);
    else if (newer.length) {
      const msg = `${iso3}: a newer MapBiomas file is listed (${newer.join(", ")}); pinned ${ini.fileUrl}`;
      if (STRICT) throw new Error(msg);
      console.warn(`  WARN ${msg}`);
    }
    const agg = await loadInitiative(iso3);
    if (!agg) { console.warn(`  ${iso3}: source unreachable, nothing baked (existing cells untouched)`); continue; }
    for (const w of agg.warnings) console.warn(`  WARN ${w}`);
    if (agg.unresolved.length) console.warn(`  WARN ${iso3}: unresolved upstream units dropped: ${agg.unresolved.join(", ")}`);
    const nat = nationalAgg(agg);
    const built: SeriesCell[] = [];
    for (const st of agg.states.values()) {
      const area = ADM1_BY_ISO3[iso3]?.find((u) => slugifyState(u.name) === st.slug)?.area_km2;
      const b = buildCell(ini, st, nat, now, area);
      if (!b) { console.warn(`  ${iso3}/${st.slug}: <2 observed years, skipped`); continue; }
      built.push(b.cell);
      cites.push(b.citation);
    }
    const lastYear = Math.max(...built.map((c) => c.last_year));
    if (lastYear !== ini.lastYear) console.warn(`  WARN ${iso3}: newest year ${lastYear} != pinned ${ini.lastYear}`);
    cells.push(...built);
    const units = ADM1_COUNT(iso3);
    report[iso3] = {
      units_baked: built.length,
      adm1_units: units,
      years: built.length ? `${Math.min(...built.map((c) => c.first_year))}-${lastYear}` : null,
      national_last: built[0]?.national_last ?? null,
      sample: built
        .slice()
        .sort((a, b) => a.state_slug.localeCompare(b.state_slug))
        .map((c) => ({
          slug: c.state_slug,
          native_first: `${c.state_first}% (${c.first_year})`,
          native_last: `${c.state_last}% (${c.last_year})`,
          forest_share_last: c.detail.find((d) => d.col === "forest_share")?.series.at(-1)?.value,
          forest_ha_last: c.detail.find((d) => d.col === "forest_ha")?.series.at(-1)?.value,
          agro_share_last: c.detail.find((d) => d.col === "agro_share")?.series.at(-1)?.value,
          citation_id: c.citation_id,
        })),
    };
  }

  if (JSON_OUT) console.log(JSON.stringify(report, null, 2));
  else {
    for (const [iso, r] of Object.entries(report) as Array<[string, any]>) {
      console.log(`\n${iso}: ${r.units_baked}/${r.adm1_units} units · ${r.years} · national native ${r.national_last}%`);
      for (const s of r.sample) console.log(`  ${s.slug.padEnd(28)} native ${s.native_first} -> ${s.native_last} · forest ${s.forest_share_last}% (${s.forest_ha_last} ha) · agro ${s.agro_share_last}%`);
    }
  }

  if (DRY) { console.log(`\n(dry-run) ${cells.length} cells, ${cites.length} citations NOT written`); return; }
  if (!cells.length) { console.warn("nothing to write"); process.exitCode = 1; return; }

  mkdirSync(OUT_DIR, { recursive: true });
  for (const c of cells) {
    writeFileSync(resolve(OUT_DIR, `${c.parameter}__${c.geography_iso}__${c.state_slug}.json`), JSON.stringify(c, null, 2) + "\n");
  }
  const citations = JSON.parse(readFileSync(CITATIONS, "utf8")) as Array<Record<string, unknown>>;
  // Drop earlier vintages of the same unit (id differs only by year) before upserting.
  const fresh = new Set(cites.map((c) => c.id));
  const stems = new Set(cites.map((c) => c.id.replace(/-\d{4}$/, "-")));
  const kept = citations.filter((c) => {
    const id = String(c.id ?? "");
    return fresh.has(id) || ![...stems].some((s) => id.startsWith(s) && /^\d{4}$/.test(id.slice(s.length)));
  });
  const byId = new Map(kept.map((c) => [String(c.id), c]));
  for (const c of cites) {
    const ex = byId.get(c.id);
    if (ex) Object.assign(ex, c);
    else kept.push(c as unknown as Record<string, unknown>);
  }
  writeFileSync(CITATIONS, JSON.stringify(kept, null, 2) + "\n");
  console.log(`\n✔ MapBiomas ADM1 series: ${cells.length} cells written · ${cites.length} citations upserted`);
  console.log("  next: bun run scripts/check-adm1-coverage.ts --write-index");
}

function ADM1_COUNT(iso3: string): number { return ADM1_BY_ISO3[iso3]?.length ?? 0; }

main().catch((e) => { console.error(e); process.exit(1); });
