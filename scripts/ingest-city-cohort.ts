#!/usr/bin/env bun
/**
 * ingest-city-cohort.ts — write the first-cohort CITY-grain cells
 * (parameter-cache-city) and register their citations.
 *
 * Zero network, deterministic (ingest-adm1-homicide precedent): every value is
 * a hardcoded, probe-verified constant declared in scripts/city-data/*.ts —
 * one module per city+source — each read from its cited keyless machine-readable
 * endpoint/file and re-verified by a second independent fetch on 2026-09-01.
 * Derived values are transparent quotients of same-source figures, computed
 * here from the declared inputs. Refresh = re-verify upstream + bump constants.
 *
 * Usage: bun run ingest:city   [--dry-run]
 */

import { CITY_UNITS, findCityUnit } from "../src/data/city-units";
import type { CityUnit } from "../src/data/city-units";
import {
  cityId, maxIndicatorYear, resolveIndicatorValue, upsertCitations, writeCityCell,
} from "./city-lib";
import type { CityCell, CitySpec, CitationRow } from "./city-lib";
import { ARG_CABA } from "./city-data/arg-caba";
import { BRA_SAO_PAULO } from "./city-data/bra-sao-paulo";
import { CHL_SANTIAGO } from "./city-data/chl-santiago";
import { COL_BOGOTA } from "./city-data/col-bogota";
import { MEX_CIUDAD_DE_MEXICO } from "./city-data/mex-ciudad-de-mexico";

export const CITY_SPECS: CitySpec[] = [
  ARG_CABA, BRA_SAO_PAULO, CHL_SANTIAGO, COL_BOGOTA, MEX_CIUDAD_DE_MEXICO,
];

// Pinned for determinism — the date the values were probed and re-verified.
export const GEN_AT = "2026-09-01T19:30:00.000Z";

export function buildCityCell(spec: CitySpec, unit: CityUnit): CityCell {
  const indicators: CityCell["indicators"] = {};
  for (const ind of spec.indicators) {
    indicators[ind.key] = {
      label_es: ind.label_es,
      value: resolveIndicatorValue(ind),
      unit_es: ind.unit_es,
      year: ind.year,
      citation_id: ind.citation.id,
      source_url: ind.source_url,
      coverage: ind.coverage,
      notes_es: ind.notes_es,
    };
  }
  return {
    iso3: spec.iso3,
    city_slug: spec.slug,
    city_name: unit.name,
    city_id: cityId(spec.iso3, spec.slug),
    grain_es: unit.grain_es,
    nso_code: unit.nso_code,
    adm1_code: unit.adm1_code,
    source: spec.source,
    coverage: spec.coverage,
    generated_at: GEN_AT,
    vintage_year: maxIndicatorYear(indicators),
    indicators,
    note_es: spec.note_es,
  };
}

export function collectCitations(specs: CitySpec[]): CitationRow[] {
  return specs.flatMap((s) =>
    s.indicators.map((i) => ({
      id: i.citation.id,
      source: i.citation.source,
      title: i.citation.title,
      url: i.citation.url,
      retrieved_at: GEN_AT,
      year: i.year,
    })),
  );
}

function main() {
  const dryRun = process.argv.includes("--dry-run");
  let cells = 0;
  for (const spec of CITY_SPECS) {
    const unit = findCityUnit(spec.iso3, spec.slug);
    if (!unit) throw new Error(`${spec.iso3}/${spec.slug} not in src/data/city-units.ts`);
    const cell = buildCityCell(spec, unit);
    if (dryRun) {
      console.log(`[dry-run] ${spec.iso3}__${spec.slug}: ${Object.keys(cell.indicators).length} indicators, vintage ${cell.vintage_year}`);
    } else {
      writeCityCell(cell);
    }
    cells++;
  }
  const citations = collectCitations(CITY_SPECS);
  if (!dryRun) upsertCitations(citations);
  console.log(
    `[ingest:city] ${cells} city cell(s) ${dryRun ? "validated (dry-run)" : "written"}, ` +
    `${citations.length} citation(s) ${dryRun ? "collected" : "upserted"}; ` +
    `${CITY_UNITS.length} registered unit(s).`,
  );
}

if (import.meta.main) main();
