// One-shot data export: queries the local Postgres v2 DB and writes static JSON
// snapshots into ../public/data/ for the frontend to consume directly.
//
// Run: bun run bake
//
// Reads from local Postgres (v2's DATABASE_URL) and produces:
//   public/data/parameters.json
//   public/data/geographies.json
//   public/data/citations.json
//   public/data/parameter-cache/<param-slug>__<iso>.json (one per cache row)
//   public/data/_index.json (manifest of (param-slug, geo-iso) keys with content)

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data");

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgres://futuros:futuros_local_dev@localhost:5432/futuros_v2";

interface ParamRow {
  id: string;
  slug: string;
  name_es: string;
  name_en: string;
  description_es: string | null;
  display_order: number;
  color: string | null;
}

interface GeoRow {
  id: string;
  iso_code: string | null;
  slug: string;
  name_es: string;
  name_en: string | null;
  parent_id: string | null;
  level: string;
  centroid_lon: number | null;
  centroid_lat: number | null;
  bbox_west: number | null;
  bbox_south: number | null;
  bbox_east: number | null;
  bbox_north: number | null;
  population_2024: number | null;
  area_km2: number | null;
  capital_city: string | null;
  sub_region: string | null;
  camera_zoom: number | null;
  camera_pitch: number | null;
}

interface CacheRow {
  param_slug: string;
  geo_iso: string;
  geo_id: string;
  payload: any;
  validator_status: string;
  red_team_status: string;
  quarantine: boolean;
  confidence: string | null;
  generated_at: Date;
}

interface CitationRow {
  id: string;
  source_name: string | null;
  source_url: string | null;
  vintage: string | null;
  language: string | null;
  notes: string | null;
}

async function main() {
  console.log(`[bake] connecting to ${DATABASE_URL.replace(/:[^:@]+@/, ":***@")}`);
  const sql = postgres(DATABASE_URL, { prepare: false, max: 1 });

  await fs.mkdir(OUT, { recursive: true });
  await fs.mkdir(path.join(OUT, "parameter-cache"), { recursive: true });

  // 1. Parameters
  const params = await sql<ParamRow[]>`
    SELECT id, slug, name_es, name_en, description_es, display_order, color
    FROM parameters
    ORDER BY display_order
  `;
  await fs.writeFile(path.join(OUT, "parameters.json"), JSON.stringify(params, null, 2));
  console.log(`[bake] parameters.json — ${params.length} rows`);

  // 2. Geographies
  const geos = await sql<GeoRow[]>`
    SELECT id, iso_code, slug, name_es, name_en, parent_id, level,
           centroid_lon, centroid_lat,
           bbox_west, bbox_south, bbox_east, bbox_north,
           population_2024, area_km2, capital_city, sub_region,
           camera_zoom, camera_pitch
    FROM geographies
    ORDER BY level, name_es
  `;
  await fs.writeFile(path.join(OUT, "geographies.json"), JSON.stringify(geos, null, 2));
  console.log(`[bake] geographies.json — ${geos.length} rows`);

  // 3. Citations — cap to keep size reasonable. Stream 6 has ~68K extracted facts;
  //    we only need the curated ones (those Stream 4 narratives reference).
  const citations = await sql<CitationRow[]>`
    SELECT id, source_name, source_url, vintage, language, notes
    FROM citations
    WHERE id NOT LIKE 'auto-%' OR id IN (
      SELECT DISTINCT citation_id FROM facts WHERE citation_id IS NOT NULL LIMIT 500
    )
    LIMIT 1000
  `;
  await fs.writeFile(path.join(OUT, "citations.json"), JSON.stringify(citations, null, 2));
  console.log(`[bake] citations.json — ${citations.length} rows`);

  // 4. Parameter cache rows — one JSON file per (param × geo) with a payload.
  const rows = await sql<CacheRow[]>`
    SELECT
      p.slug AS param_slug,
      g.iso_code AS geo_iso,
      g.id AS geo_id,
      pgc.payload,
      pgc.validator_status::text AS validator_status,
      pgc.red_team_status::text AS red_team_status,
      pgc.quarantine,
      pgc.confidence,
      pgc.generated_at
    FROM parameter_geography_cache pgc
    JOIN parameters p ON pgc.parameter_id = p.id
    JOIN geographies g ON pgc.geography_id = g.id
    WHERE pgc.payload IS NOT NULL AND g.iso_code IS NOT NULL
  `;
  let written = 0;
  const indexEntries: { param: string; geo: string; quarantine: boolean; confidence: string | null }[] = [];

  // Look up each geography's display name from the geos array (for payload labels)
  const geoByIso = new Map<string, GeoRow>();
  for (const g of geos) if (g.iso_code) geoByIso.set(g.iso_code, g);
  const paramBySlug = new Map<string, ParamRow>();
  for (const p of params) paramBySlug.set(p.slug, p);

  for (const r of rows) {
    const filename = `${r.param_slug}__${r.geo_iso}.json`;
    // Normalize Stream 4's payload shape into Stream 8's expected ParameterPayload.
    const norm = normalizePayload(r, paramBySlug.get(r.param_slug), geoByIso.get(r.geo_iso));
    const envelope = {
      status: "ready",
      parameter_slug: r.param_slug,
      geography_iso: r.geo_iso,
      geography_id: r.geo_id,
      payload: norm,
      validator_status: r.validator_status,
      red_team_status: r.red_team_status,
      quarantine: r.quarantine,
      confidence: r.confidence,
      generated_at: r.generated_at,
    };
    await fs.writeFile(path.join(OUT, "parameter-cache", filename), JSON.stringify(envelope, null, 2));
    indexEntries.push({
      param: r.param_slug,
      geo: r.geo_iso,
      quarantine: r.quarantine,
      confidence: r.confidence,
    });
    written++;
  }
  console.log(`[bake] parameter-cache/ — ${written} files`);

  // 5. Manifest
  const index = {
    generated_at: new Date().toISOString(),
    parameters: params.length,
    geographies: geos.length,
    citations: citations.length,
    cache_rows: written,
    keys: indexEntries,
  };
  await fs.writeFile(path.join(OUT, "_index.json"), JSON.stringify(index, null, 2));
  console.log(`[bake] _index.json`);

  // 6. News stub (empty — Stream 3 ingest never populated news_items).
  await fs.mkdir(path.join(OUT, "news"), { recursive: true });
  await fs.writeFile(path.join(OUT, "news", "_default.json"), JSON.stringify([], null, 2));
  console.log(`[bake] news/_default.json (empty stub)`);

  await sql.end();
  console.log(`[bake] done — wrote ${written} cache files + manifests in ${path.relative(process.cwd(), OUT)}`);
}

/**
 * Map Stream 4's payload (overview_es, simulator_inputs/outputs, overview_citations)
 * to the shape Stream 8's ParameterPayload expects (overview_md, simulator: {sliders, kpis},
 * citations, etc).
 */
function normalizePayload(r: CacheRow, param: ParamRow | undefined, geo: GeoRow | undefined): any {
  const p = r.payload || {};
  const sliders = Array.isArray(p.simulator_inputs)
    ? p.simulator_inputs.map((s: any) => ({
        id: s.id ?? s.key ?? "x",
        label: s.label ?? s.name_es ?? s.id ?? "Variable",
        unit: s.unit ?? "",
        min: typeof s.min === "number" ? s.min : 0,
        max: typeof s.max === "number" ? s.max : 100,
        default: typeof s.default === "number" ? s.default : (s.value ?? 50),
        weight: typeof s.weight === "number" ? s.weight : 1,
      }))
    : [];
  const kpis = Array.isArray(p.simulator_outputs)
    ? p.simulator_outputs.map((k: any) => ({
        id: k.id ?? k.key ?? "kpi",
        label: k.label ?? k.name_es ?? k.id ?? "KPI",
        unit: k.unit ?? "",
        baseline: typeof k.baseline === "number" ? k.baseline : (k.value ?? 0),
        formula_id: k.formula_id ?? "linear",
      }))
    : [];

  // Citations: combine Stream 4's overview_citations + sources (deduplicated).
  const citationIds: string[] = [];
  if (Array.isArray(p.overview_citations)) citationIds.push(...p.overview_citations);
  if (Array.isArray(p.sources)) citationIds.push(...p.sources.filter((s: any) => typeof s === "string"));
  const seenCi = new Set<string>();
  const citations = citationIds
    .filter((id) => !!id && !seenCi.has(id) && (seenCi.add(id), true))
    .map((id) => ({
      id,
      source: "Stream 6 registry",
      title: id,
      url: undefined,
      retrieved_at: r.generated_at?.toISOString?.() ?? new Date().toISOString(),
      year: undefined,
    }));

  // Indicators: pass through but ensure each has the expected shape.
  const indicators = Array.isArray(p.indicators)
    ? p.indicators.map((i: any, idx: number) => ({
        id: i.id ?? i.key ?? `ind-${idx}`,
        label: i.label ?? i.name_es ?? i.indicator ?? `Indicator ${idx}`,
        unit: i.unit ?? "",
        value: typeof i.value === "number" ? i.value : null,
        delta_pct: typeof i.delta_pct === "number" ? i.delta_pct : null,
        series: Array.isArray(i.series) ? i.series : [],
        citation_id: i.citation_id ?? "",
        good_direction: i.good_direction ?? "neutral",
        benchmark: i.benchmark,
      }))
    : [];

  return {
    parameter: r.param_slug,
    parameter_label: param?.name_es ?? r.param_slug,
    geography_id: r.geo_iso,
    geography_label: geo?.name_es ?? r.geo_iso,
    geography_level: geo?.level ?? "country",
    generated_at: r.generated_at?.toISOString?.() ?? new Date().toISOString(),
    validator_score: r.validator_status === "pass" ? 1 : r.validator_status === "fail" ? 0 : 0.5,
    falsifier_status: "intact",
    quarantine: !!r.quarantine,
    confidence: r.confidence ?? "medium",
    overview_md: typeof p.overview_es === "string" ? p.overview_es : (p.overview_md ?? ""),
    indicators,
    heatmap: Array.isArray(p.heatmap) ? p.heatmap : [],
    comparison: Array.isArray(p.comparison) ? p.comparison : [],
    trends: p.trends ?? { primary: [], events: [], primary_citation_id: "" },
    governance: p.governance ?? {
      ministry: undefined,
      regulator: undefined,
      civil_society: [],
      capture_risk: null,
      notes_md: "",
    },
    correlations: Array.isArray(p.correlations) ? p.correlations : [],
    simulator: { sliders, kpis, pilot_template_id: p.simulator_pilot_template_id ?? null },
    citations,
    news: Array.isArray(p.news) ? p.news : [],
  };
}

main().catch((err) => {
  console.error("[bake] failed:", err);
  process.exit(1);
});
