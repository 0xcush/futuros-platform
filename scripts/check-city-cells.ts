/**
 * check-city-cells.ts — honesty gate for the CITY grain (parameter-cache-city).
 *
 * The city store's contract is stricter than ADM1's: measured-only. Rules:
 *   Y1  no orphan files — every <ISO3>__<slug>.json resolves in src/data/city-units.ts
 *   Y2  no missing cells — every registered CityUnit has a cell (the registry
 *       IS the coverage claim; a city without data is not registered)
 *   Y3  identity fields match the registry (city_id/grain/nso_code/adm1_code,
 *       and adm1_code resolves in src/data/adm1-units.ts)
 *   Y4  every indicator: finite value, non-empty unit_es, sane year, coverage
 *       from the MEASURED vocabulary only (official|primary|partial — modelled
 *       tiers are structurally impossible in this store)
 *   Y5  citation contract: citation_id ends in -<year> matching the indicator
 *       year, resolves to a literal row in public/data/citations.json whose
 *       url equals the cell's source_url (the cell and its citation row can
 *       never deep-link to different places), and source_url is an https
 *       deep link (never the source's url_root landing)
 *   Y6  vintage_year == max(indicators[].year)
 *
 * Strict (exit 1 on any violation) — the store was born clean; no ratchet.
 * Runs in prebuild beside check-adm1-coverage. Run: bun run check:city
 */

import fs from "node:fs";
import path from "node:path";
import { CITY_DIR, CITATIONS_PATH, cityId, citationYear, maxIndicatorYear } from "./city-lib";
import type { CityCell } from "./city-lib";
import { CITY_UNITS, findCityUnit } from "../src/data/city-units";
import { ADM1_BY_ISO3 } from "../src/data/adm1-units";
import { sourceFor } from "../src/lib/source-registry";

const MEASURED = new Set(["official", "primary", "partial"]);
const MIN_YEAR = 2015; // sanity floor — older than the oldest census we'd cite

export interface Violation { rule: string; file: string; detail: string }

export function validateCityCell(
  file: string,
  cell: CityCell,
  citationUrls: ReadonlyMap<string, string | undefined>,
): Violation[] {
  const v: Violation[] = [];
  const bad = (rule: string, detail: string) => v.push({ rule, file, detail });

  const m = /^([A-Z]{3})__([a-z0-9-]+)\.json$/.exec(path.basename(file));
  if (!m) { bad("Y1", "filename is not <ISO3>__<slug>.json"); return v; }
  const [, iso3, slug] = m;

  const unit = findCityUnit(iso3, slug);
  if (!unit) { bad("Y1", `orphan: ${iso3}/${slug} not in src/data/city-units.ts`); return v; }

  if (cell.iso3 !== iso3 || cell.city_slug !== slug)
    bad("Y3", `cell identity ${cell.iso3}/${cell.city_slug} ≠ filename ${iso3}/${slug}`);
  if (cell.city_id !== cityId(iso3, slug))
    bad("Y3", `city_id ${cell.city_id} ≠ ${cityId(iso3, slug)}`);
  if (cell.city_name !== unit.name) bad("Y3", `city_name ${cell.city_name} ≠ ${unit.name}`);
  if (cell.grain_es !== unit.grain_es) bad("Y3", `grain_es ${cell.grain_es} ≠ ${unit.grain_es}`);
  if (cell.nso_code !== unit.nso_code) bad("Y3", `nso_code ${cell.nso_code} ≠ ${unit.nso_code}`);
  if (cell.adm1_code !== unit.adm1_code) bad("Y3", `adm1_code ${cell.adm1_code} ≠ ${unit.adm1_code}`);
  if (!(ADM1_BY_ISO3[iso3] ?? []).some((u) => u.code === unit.adm1_code))
    bad("Y3", `adm1_code ${unit.adm1_code} not in ADM1_BY_ISO3[${iso3}]`);
  if (!MEASURED.has(cell.coverage)) bad("Y4", `cell coverage "${cell.coverage}" not measured`);

  const entries = Object.entries(cell.indicators ?? {});
  if (!entries.length) { bad("Y4", "cell has no indicators"); return v; }

  const nowYear = new Date().getFullYear();
  for (const [key, ind] of entries) {
    const at = (rule: string, detail: string) => bad(rule, `${key}: ${detail}`);
    if (!Number.isFinite(ind.value)) at("Y4", `value ${ind.value} not finite`);
    if (!ind.unit_es) at("Y4", "empty unit_es");
    if (!ind.label_es) at("Y4", "empty label_es");
    if (!Number.isInteger(ind.year) || ind.year < MIN_YEAR || ind.year > nowYear)
      at("Y4", `year ${ind.year} outside [${MIN_YEAR}, ${nowYear}]`);
    if (!MEASURED.has(ind.coverage)) at("Y4", `coverage "${ind.coverage}" not measured`);
    if (citationYear(ind.citation_id) !== ind.year)
      at("Y5", `citation_id ${ind.citation_id} does not end in -${ind.year}`);
    if (!citationUrls.has(ind.citation_id))
      at("Y5", `citation_id ${ind.citation_id} has no row in citations.json`);
    else {
      const rowUrl = citationUrls.get(ind.citation_id);
      if (rowUrl && rowUrl !== ind.source_url)
        at("Y5", `source_url ≠ its citation row's url (${rowUrl})`);
    }
    if (!/^https:\/\//.test(ind.source_url ?? ""))
      at("Y5", `source_url ${ind.source_url || "(empty)"} is not https`);
    else {
      const root = sourceFor(ind.citation_id).url_root;
      if (ind.source_url === root || ind.source_url === root + "/")
        at("Y5", `source_url is the ${ind.citation_id} landing page, not a deep link`);
    }
  }

  if (cell.vintage_year !== maxIndicatorYear(cell.indicators))
    bad("Y6", `vintage_year ${cell.vintage_year} ≠ max indicator year ${maxIndicatorYear(cell.indicators)}`);

  return v;
}

export function checkCityCells(): Violation[] {
  const violations: Violation[] = [];
  const files = fs.existsSync(CITY_DIR)
    ? fs.readdirSync(CITY_DIR).filter((f) => f.endsWith(".json"))
    : [];

  const citations: Array<{ id: string; url?: string }> = JSON.parse(
    fs.readFileSync(CITATIONS_PATH, "utf8"),
  );
  const citationUrls = new Map<string, string | undefined>(citations.map((c) => [c.id, c.url]));

  for (const f of files) {
    const cell = JSON.parse(fs.readFileSync(path.join(CITY_DIR, f), "utf8")) as CityCell;
    violations.push(...validateCityCell(f, cell, citationUrls));
  }

  for (const u of CITY_UNITS) {
    if (!files.includes(`${u.iso3}__${u.slug}.json`))
      violations.push({
        rule: "Y2",
        file: `${u.iso3}__${u.slug}.json`,
        detail: `registered city ${u.name} has no cell — unregister it or ingest it`,
      });
  }
  return violations;
}

if (import.meta.main) {
  const violations = checkCityCells();
  if (violations.length) {
    console.error(`✗ check-city-cells: ${violations.length} violation(s):`);
    for (const v of violations) console.error(`  [${v.rule}] ${v.file} — ${v.detail}`);
    process.exit(1);
  }
  const n = fs.existsSync(CITY_DIR)
    ? fs.readdirSync(CITY_DIR).filter((f) => f.endsWith(".json")).length
    : 0;
  console.log(`✓ check-city-cells: ${n} city cell(s), ${CITY_UNITS.length} registered unit(s), 0 violations`);
}
