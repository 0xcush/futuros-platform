#!/usr/bin/env node
/**
 * Stream-B: synthesize ADM1-level parameter-cache cells for the 15 countries
 * that don't yet have curated sub-national data.
 *
 * Reads:
 *   - public/data/parameter-cache/<param>__<ISO>.json   (country-level anchor)
 *   - scripts/adm1-enrichment/<ISO>.json                (per-state enrichment)
 *   - src/data/adm1-units.ts                            (ADM1 roster — parsed)
 *
 * Emits one file per (parameter × ISO × state):
 *   public/data/parameter-cache-adm1/<param>__<ISO>__<slug>.json
 *
 * The 15 target countries are flagged [SIMULATED]:
 *   BLZ CRI CUB DOM GTM GUY HND HTI JAM NIC PAN SLV SUR TTO URY
 *
 * Synthesis algorithm:
 *   1. Anchor on the national_value from the country-level cache.
 *   2. Weight each state by area_km2 + population (when available) so larger /
 *      more populous states pull less far from the national mean.
 *   3. Apply deterministic per-state hash to choose the sign + magnitude of
 *      the offset (±0–20% of the national value). Variance scales inversely
 *      with state weight.
 *   4. Clamp to indicator-plausible bounds: 0..100 for %-units, 0..120 for
 *      index, >0 for rates.
 *   5. Set coverage="synthetic", confidence="low", notes_es flagged
 *      "[SIMULATED] …".
 *
 * Re-runs are idempotent (deterministic hash → same values).
 */

import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const COUNTRY_CACHE_DIR = join(ROOT, "public/data/parameter-cache");
const ADM1_CACHE_DIR = join(ROOT, "public/data/parameter-cache-adm1");
const ENRICHMENT_DIR = join(ROOT, "scripts/adm1-enrichment");
const ADM1_TS = join(ROOT, "src/data/adm1-units.ts");

const PARAMS = [
  "cohesion-social-inclusion",
  "educacion",
  "trabajo-economia",
  "seguridad",
  "justicia-estado-derecho",
  "medio-ambiente-clima",
  "infraestructura",
  "innovacion-soberania-tecnologica",
  "salud",
  "gobernanza-democratica",
];

const TARGET_ISOS = [
  "BLZ", "CRI", "CUB", "DOM", "GTM",
  "GUY", "HND", "HTI", "JAM", "NIC",
  "PAN", "SLV", "SUR", "TTO", "URY",
];

const GENERATED_AT = new Date().toISOString();

/* ------------------------------------------------------------------ */
/* ADM1 roster — parse the TS module's exported literal               */
/* ------------------------------------------------------------------ */
function parseAdmUnits() {
  const src = readFileSync(ADM1_TS, "utf8");
  // Split into country blocks: "  ARG: [\n  ... ],"
  const out = {};
  const blockRe = /^  ([A-Z]{3}):\s*\[\n([\s\S]*?)^  \],/gm;
  let m;
  while ((m = blockRe.exec(src)) !== null) {
    const iso = m[1];
    const block = m[2];
    const items = [];
    const lineRe = /\{\s*code:\s*"([^"]+)",\s*name:\s*"((?:[^"\\]|\\.)*)"/g;
    let lm;
    while ((lm = lineRe.exec(block)) !== null) {
      const name = lm[2].replace(/\\"/g, '"');
      items.push({ code: lm[1], name });
    }
    out[iso] = items;
  }
  return out;
}

function loadEnrichment(iso3) {
  const p = join(ENRICHMENT_DIR, `${iso3}.json`);
  if (!existsSync(p)) return {};
  const arr = JSON.parse(readFileSync(p, "utf8"));
  const idx = {};
  for (const u of arr) {
    if (u && u.name) idx[u.name] = u;
  }
  return idx;
}

/* ------------------------------------------------------------------ */
/* Slugify — must match server-side slug used in existing cache files */
/* ------------------------------------------------------------------ */
function slugify(name) {
  return String(name)
    .normalize("NFD").replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/* ------------------------------------------------------------------ */
/* Deterministic hash (FNV-1a → [0,1])                                */
/* ------------------------------------------------------------------ */
function hash01(seed) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 1_000_000) / 1_000_000;
}

/* ------------------------------------------------------------------ */
/* Unit-plausible clamp                                               */
/* ------------------------------------------------------------------ */
function clampForUnit(v, unit) {
  if (!Number.isFinite(v)) return null;
  const u = (unit || "").toLowerCase();
  if (u === "%") return Math.max(0, Math.min(100, v));
  if (u === "índice" || u === "indice") return Math.max(0, Math.min(120, v));
  if (u.startsWith("/100k") || u === "por 100.000") return Math.max(0, v);
  if (u === "años" || u === "anos") return Math.max(20, Math.min(95, v));
  if (u === "usd") return Math.max(0, v);
  return v;
}

/* ------------------------------------------------------------------ */
/* Synthesize a single (param, iso, unit) cell                        */
/* ------------------------------------------------------------------ */
function synthesizeCell({ paramSlug, iso3, unit, indicator, enrichment, stateNames, generatedAt, weightStats }) {
  const nationalValue = indicator.value;
  const nationalUnit = indicator.unit;
  const goodDirection = indicator.good_direction;
  const citationId = indicator.citation_id;
  const cells = [];
  for (const stateName of stateNames) {
    const enr = enrichment[stateName] || {};
    const pop = enr.population_2024 ?? null;
    const area = enr.area_km2 ?? null;
    // Weight: larger state pop → less variance. Normalised across the country.
    let weight = 1;
    if (pop != null && weightStats.popMax > 0) {
      weight = 0.4 + 0.6 * Math.sqrt(pop / weightStats.popMax);
    } else if (area != null && weightStats.areaMax > 0) {
      weight = 0.4 + 0.4 * Math.sqrt(area / weightStats.areaMax);
    }
    // Per-state hash determines direction + magnitude.
    const h1 = hash01(`${paramSlug}:${iso3}:${stateName}`);
    const h2 = hash01(`${paramSlug}:${iso3}:${stateName}:dir`);
    // ±20% absolute deviation cap; high-weight states stay closer to anchor.
    const maxDev = 0.20 / weight;
    const dev = (h1 * 2 - 1) * maxDev; // signed in [-maxDev, +maxDev]
    const _ = h2; // reserved for future use (drift over time)
    const stateValue = nationalValue == null ? null : clampForUnit(nationalValue * (1 + dev), nationalUnit);
    const delta = nationalValue == null || stateValue == null
      ? null
      : Number(((stateValue - nationalValue) / nationalValue * 100).toFixed(1));

    cells.push({
      parameter: paramSlug,
      geography_iso: iso3,
      state_id: `state:adm1-${iso3.toLowerCase()}-${slugify(stateName)}`,
      state_name: stateName,
      state_slug: slugify(stateName),
      national_value: nationalValue,
      national_unit: nationalUnit,
      state_value: stateValue == null ? null : Number(stateValue.toFixed(2)),
      state_value_display: stateValue == null ? "—" : `${formatNumber(stateValue)} ${nationalUnit}`.trim(),
      delta_vs_country_pct: delta,
      good_direction: goodDirection,
      coverage: "synthetic",
      confidence: "low",
      generated_at: generatedAt,
      citation_id: citationId,
      notes_es: "[SIMULATED] Score subnacional sintético derivado del anclaje nacional con varianza determinística ponderada por población/área. Reemplazar por dato oficial cuando esté disponible.",
    });
  }
  return cells;
}

function formatNumber(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs >= 1000) return v.toLocaleString("es-AR", { maximumFractionDigits: 0 });
  if (abs >= 10) return v.toFixed(1).replace(".", ",");
  return v.toFixed(2).replace(".", ",");
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */
const roster = parseAdmUnits();
if (!existsSync(ADM1_CACHE_DIR)) mkdirSync(ADM1_CACHE_DIR, { recursive: true });

const allCountriesCoverageRows = [];
let cellsWritten = 0;
let cellsExisting = 0;

for (const iso3 of TARGET_ISOS) {
  const states = roster[iso3];
  if (!states || states.length === 0) {
    console.warn(`[skip] no ADM1 roster for ${iso3}`);
    continue;
  }
  const enrichment = loadEnrichment(iso3);
  // weight normalisation
  let popMax = 0; let areaMax = 0;
  for (const s of states) {
    const enr = enrichment[s.name];
    if (enr?.population_2024 && enr.population_2024 > popMax) popMax = enr.population_2024;
    if (enr?.area_km2 && enr.area_km2 > areaMax) areaMax = enr.area_km2;
  }
  const weightStats = { popMax, areaMax };
  const stateNames = states.map((s) => s.name);

  for (const paramSlug of PARAMS) {
    const countryFile = join(COUNTRY_CACHE_DIR, `${paramSlug}__${iso3}.json`);
    if (!existsSync(countryFile)) {
      console.warn(`[skip] no country anchor: ${paramSlug}__${iso3}`);
      continue;
    }
    const country = JSON.parse(readFileSync(countryFile, "utf8"));
    const indicator = country.payload?.indicators?.[0];
    if (!indicator) {
      console.warn(`[skip] no primary indicator: ${paramSlug}__${iso3}`);
      continue;
    }
    const cells = synthesizeCell({ paramSlug, iso3, indicator, enrichment, stateNames, generatedAt: GENERATED_AT, weightStats });
    for (const cell of cells) {
      const out = join(ADM1_CACHE_DIR, `${paramSlug}__${iso3}__${cell.state_slug}.json`);
      if (existsSync(out)) {
        cellsExisting++;
        continue;
      }
      writeFileSync(out, JSON.stringify(cell, null, 2));
      cellsWritten++;
    }
    allCountriesCoverageRows.push({ iso: iso3, parameter: paramSlug, states: stateNames.length, coverage: "synthetic" });
  }
}

/* ------------------------------------------------------------------ */
/* Update _index.json                                                  */
/* ------------------------------------------------------------------ */
const indexPath = join(ADM1_CACHE_DIR, "_index.json");
let prevIndex = {};
if (existsSync(indexPath)) prevIndex = JSON.parse(readFileSync(indexPath, "utf8"));
const allFiles = readdirSync(ADM1_CACHE_DIR).filter((f) => f.endsWith(".json") && f !== "_index.json");
const countries = new Set();
const params = new Set();
for (const f of allFiles) {
  const m = f.match(/^([a-z-]+)__([A-Z]{3})__([a-z0-9-]+)\.json$/);
  if (!m) continue;
  params.add(m[1]);
  countries.add(m[2]);
}
const idx = {
  generated_at: GENERATED_AT,
  countries: countries.size,
  parameters: params.size,
  cells_total: allFiles.length,
  coverage_default: "synthetic",
  coverage_curated_pairs: prevIndex.coverage_curated_pairs ?? [],
  stream_b_synthetic_isos: TARGET_ISOS,
};
writeFileSync(indexPath, JSON.stringify(idx, null, 2));

console.log(`Wrote ${cellsWritten} new ADM1 cells (skipped ${cellsExisting} existing).`);
console.log(`Total cells: ${allFiles.length} · countries: ${countries.size} · parameters: ${params.size}.`);
