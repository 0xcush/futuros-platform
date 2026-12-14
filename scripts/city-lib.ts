/**
 * city-lib.ts — shared cell contract for the CITY grain (parameter-cache-city).
 *
 * One JSON file per city, mirroring the parameter-cache-adm1-universal overlay
 * shape: a small set of REAL, cited indicators rather than 0–100 eje indices.
 * Mapping raw census/labour indicators onto eje scores would be modelling, and
 * the city grain's contract is measured-only: every value is an NSO-published
 * figure with a citation row and a deep-link source_url — same citation
 * contract as the national parameter-cache. No scraping, no imputation, no
 * invented KPIs; a city an NSO doesn't serve simply has no cell.
 *
 * Validated by scripts/check-city-cells.ts (prebuild). Written by the
 * ingest-city-*.ts family (one script per source).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");
export const CITY_DIR = path.join(ROOT, "public", "data", "parameter-cache-city");
export const CITATIONS_PATH = path.join(ROOT, "public", "data", "citations.json");

/** Measured-only coverage vocabulary — the city grain never ships modelled tiers. */
export type CityCoverage = "official" | "primary" | "partial";

export interface CityIndicator {
  label_es: string;
  value: number;
  unit_es: string;
  /** Vintage of THIS indicator (the citation_id must end in -<year>). */
  year: number;
  citation_id: string;
  /** Deep link to the exact record/query — never a portal landing. */
  source_url: string;
  coverage: CityCoverage;
  notes_es?: string;
}

export interface CityCell {
  iso3: string;
  city_slug: string;
  city_name: string;
  /** `city:<iso3lower>-<slug>` — parallel to ADM1's `state:` id convention. */
  city_id: string;
  grain_es: string;
  nso_code: string;
  adm1_code: string;
  source: string;
  coverage: CityCoverage;
  generated_at: string;
  /** max(indicators[].year) — the cell's headline vintage. */
  vintage_year: number;
  indicators: Record<string, CityIndicator>;
  note_es: string;
}

/**
 * Byte-identical to the ADM1 drawer slugify (src/lib/state-adm1.ts /
 * scripts/bake-subnational.ts). Any divergence here is a 404 in a consumer.
 */
export function slugifyCity(s: string): string {
  return s.toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function cityCellPath(iso3: string, slug: string): string {
  return path.join(CITY_DIR, `${iso3}__${slug}.json`);
}

export function cityId(iso3: string, slug: string): string {
  return `city:${iso3.toLowerCase()}-${slug}`;
}

/** Trailing -<year> of a citation id, or null. check-city-cells enforces it. */
export function citationYear(citationId: string): number | null {
  const m = /-(\d{4})$/.exec(citationId);
  return m ? Number(m[1]) : null;
}

export function maxIndicatorYear(indicators: Record<string, CityIndicator>): number {
  return Math.max(...Object.values(indicators).map((i) => i.year));
}

export function writeCityCell(cell: CityCell): void {
  fs.mkdirSync(CITY_DIR, { recursive: true });
  fs.writeFileSync(
    cityCellPath(cell.iso3, cell.city_slug),
    JSON.stringify(cell, null, 2) + "\n",
  );
}

export interface CitationRow {
  id: string;
  source: string;
  title: string;
  url: string;
  retrieved_at: string;
  year: number;
}

/**
 * Ingest spec — the hardcoded, probe-verified data a city module declares.
 * Zero network (ingest-adm1-homicide precedent): every value here was read
 * from the cited machine-readable endpoint/file and re-verified by a second
 * independent fetch before being pinned. Refresh = re-verify + bump constants.
 *
 * A value is either `value` (published as-is by the source) or `derive` — a
 * transparent quotient of two figures from the SAME source record (the
 * bake-adm1-ibge precedent), with the formula stated in notes_es.
 */
export interface CityIndicatorSpec {
  key: string;
  label_es: string;
  unit_es: string;
  year: number;
  value?: number;
  derive?: { numerator: number; denominator: number; scale: number };
  /** Decimals to round a DERIVED value to (published values ship verbatim). */
  round?: number;
  citation: { id: string; source: string; title: string; url: string };
  source_url: string;
  coverage: CityCoverage;
  notes_es: string;
}

export interface CitySpec {
  iso3: string;
  slug: string;
  source: string;
  coverage: CityCoverage;
  note_es: string;
  indicators: CityIndicatorSpec[];
}

export function resolveIndicatorValue(spec: CityIndicatorSpec): number {
  if (spec.value !== undefined) return spec.value;
  if (!spec.derive) throw new Error(`${spec.key}: neither value nor derive`);
  const { numerator, denominator, scale } = spec.derive;
  const raw = (numerator * scale) / denominator;
  const d = spec.round ?? 2;
  return Number(raw.toFixed(d));
}

/** Idempotent upsert-by-id into public/data/citations.json (bake-adm1-ibge pattern). */
export function upsertCitations(rows: CitationRow[]): void {
  const citations: CitationRow[] = JSON.parse(fs.readFileSync(CITATIONS_PATH, "utf8"));
  const byId = new Map<string, CitationRow>(citations.map((c) => [c.id, c]));
  for (const row of rows) byId.set(row.id, row);
  fs.writeFileSync(CITATIONS_PATH, JSON.stringify([...byId.values()], null, 2) + "\n");
}
