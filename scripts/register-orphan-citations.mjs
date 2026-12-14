#!/usr/bin/env node
/**
 * Register orphan citation_ids — referenced from parameter-cache and trends/
 * but missing from public/data/citations.json — by appending one entry per
 * orphan. Idempotent: re-running adds no duplicates.
 *
 * Scope (per DATA_AUDIT_2026-05-21.md):
 *   - 188 orphan WB ids in parameter-cache (regional aggregates +
 *     2025-vintage country indicators).
 *   - 50 orphan WB trend-series ids (full series, no year).
 *   - SKIP: 10 mislabeled `wb-<sector-slug>-<ISO>` ids (e.g.
 *     wb-gobernanza-democratica-bra) — being repaired by a separate bake-fix
 *     agent.
 *
 * Each new entry:
 *   id           : the orphan citation_id
 *   source       : "World Bank Open Data" | "World Bank Aggregate" | "World Bank · series"
 *   title        : the citation_id (improved later by a titling pass)
 *   url          : deeplink computed by the WB extractor below
 *   retrieved_at : 2026-05-21
 *   year         : 4-digit year if present in the id, else null
 */

import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// The six Worldwide Governance Indicators are ARCHIVED on the legacy
// data.worldbank.org indicator path (the page soft-200s; the API refuses the
// code). Mirrors liveWbIndicatorCode() in src/lib/source-registry.ts — kept
// inline because this is a standalone .mjs with no TS import. Re-running this
// script without the remap would reintroduce ~2.4k dead deep-links.
const WGI_ARCHIVED = new Set(["CC.EST", "GE.EST", "PV.EST", "RL.EST", "RQ.EST", "VA.EST"]);
const liveWbIndicatorCode = (code) =>
  WGI_ARCHIVED.has(code.toUpperCase()) ? `GOV_WGI_${code.toUpperCase()}` : code;


const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CITATIONS_FILE = path.join(ROOT, "public", "data", "citations.json");
const PARAM_CACHE_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const TRENDS_DIR = path.join(ROOT, "public", "data", "trends");
const TODAY = "2026-05-21";

const ISO3_TO_ISO2_WB = {
  ARG: "AR", BLZ: "BZ", BOL: "BO", BRA: "BR", CHL: "CL", COL: "CO",
  CRI: "CR", CUB: "CU", DOM: "DO", ECU: "EC", SLV: "SV", GTM: "GT",
  GUY: "GY", HTI: "HT", HND: "HN", JAM: "JM", MEX: "MX", NIC: "NI",
  PAN: "PA", PRY: "PY", PER: "PE", SUR: "SR", TTO: "TT", URY: "UY",
  VEN: "VE", USA: "US", CAN: "CA",
};

// Canonical 10 sector slugs (per public/data/parameters.json) — these must not
// be treated as WB indicator codes; ids of shape `wb-<slug>-<iso>` are
// mislabels handled by the bake-fix agent.
const SECTOR_SLUGS = new Set([
  "salud", "educacion", "trabajo-economia", "seguridad",
  "justicia-estado-derecho", "medio-ambiente-clima", "infraestructura",
  "innovacion-soberania-tecnologica", "cohesion-social-inclusion",
  "gobernanza-democratica",
]);
// First token of each slug — used to early-detect mislabels.
const SECTOR_FIRST_TOKENS = new Set(
  Array.from(SECTOR_SLUGS).map((s) => s.split("-")[0])
);

// Detects whether the body after "wb-" starts with a known sector slug.
function isSectorSlugMislabel(id) {
  const body = id.replace(/^wb-/, "");
  // For multi-token slugs, prefix-match (longest first)
  for (const slug of [...SECTOR_SLUGS].sort((a, b) => b.length - a.length)) {
    if (body === slug || body.startsWith(slug + "-")) return true;
  }
  // First-token guard as cheap pre-check (catches both slug-form and partials)
  const t0 = body.split("-")[0];
  return SECTOR_FIRST_TOKENS.has(t0);
}

const SUBREGIONS = new Set([
  "andina", "caribe", "centroamerica", "cono-sur", "norteamerica",
]);

/**
 * Parse a wb-<indicator>-<geo>[-<year>] id.
 * geo can be: ISO3 | "latam" | "latam-mean" | "subregion-<name>" | "oecd" | "world"
 * Returns: { indicator, geo, geoLabel, year, kind }
 *   kind ∈ "country" | "latam" | "latam-mean" | "subregion" | "oecd" | "world" | "series"
 */
function parseWbId(id) {
  const stripped = id.replace(/^wb-/, "");
  const tokens = stripped.split("-");
  if (tokens.length === 0) return null;

  let year;
  if (/^\d{4}$/.test(tokens[tokens.length - 1])) {
    year = Number(tokens.pop());
  }

  let kind = "series";
  let geo;
  let geoLabel;
  let iso3;

  if (tokens.length >= 2 && tokens[tokens.length - 1] === "mean" && tokens[tokens.length - 2] === "latam") {
    tokens.pop(); tokens.pop();
    kind = "latam-mean";
    geo = "LATAM-MEAN";
    geoLabel = "LATAM (mean)";
  } else if (tokens.length >= 3 && tokens[tokens.length - 3] === "subregion" && SUBREGIONS.has(tokens[tokens.length - 2] + "-" + tokens[tokens.length - 1])) {
    // two-word subregion (e.g. "cono-sur")
    const sub = tokens.pop() ; const sub0 = tokens.pop(); tokens.pop();
    const full = `${sub0}-${sub}`;
    kind = "subregion";
    geo = `SUBREGION-${full.toUpperCase()}`;
    geoLabel = `Subregión ${full}`;
  } else if (tokens.length >= 2 && tokens[tokens.length - 2] === "subregion" && SUBREGIONS.has(tokens[tokens.length - 1])) {
    const sub = tokens.pop(); tokens.pop();
    kind = "subregion";
    geo = `SUBREGION-${sub.toUpperCase()}`;
    geoLabel = `Subregión ${sub}`;
  } else if (tokens.length >= 1 && tokens[tokens.length - 1] === "latam") {
    tokens.pop();
    kind = "latam";
    geo = "LATAM";
    geoLabel = "América Latina y el Caribe";
  } else if (tokens.length >= 1 && tokens[tokens.length - 1] === "oecd") {
    tokens.pop();
    kind = "oecd";
    geo = "OECD";
    geoLabel = "OECD";
  } else if (tokens.length >= 1 && tokens[tokens.length - 1] === "world") {
    tokens.pop();
    kind = "world";
    geo = "WORLD";
    geoLabel = "World";
  } else if (tokens.length >= 1 && /^[a-z]{3}$/.test(tokens[tokens.length - 1])) {
    iso3 = tokens.pop().toUpperCase();
    kind = "country";
    geo = iso3;
    geoLabel = iso3;
  }

  const indicator = tokens.join(".").toUpperCase();
  const looksLikeIndicator = /^[A-Z0-9]{2,8}(?:\.[A-Z0-9]{1,8}){1,5}$/.test(indicator);
  if (!looksLikeIndicator) return null;

  // If no geography and no year was detected, this is a malformed id; bail
  if (!geo && year === undefined) return { indicator, geo: null, geoLabel: null, year: null, kind: "series", iso3: null };

  return { indicator, geo, geoLabel, year: year ?? null, kind, iso3: iso3 ?? null };
}

function urlForParsed(parsed) {
  if (!parsed) return "https://data.worldbank.org/indicator";
  const { indicator, iso3 } = parsed;
  const iso2 = iso3 ? ISO3_TO_ISO2_WB[iso3] : undefined;
  return iso2
    ? `https://data.worldbank.org/indicator/${liveWbIndicatorCode(indicator)}?locations=${iso2}`
    : `https://data.worldbank.org/indicator/${liveWbIndicatorCode(indicator)}`;
}

function sourceLabelFor(parsed, hasYear) {
  if (!parsed) return "World Bank Open Data";
  const { kind } = parsed;
  if (kind === "country") return "World Bank Open Data";
  if (kind === "latam" || kind === "latam-mean" || kind === "subregion" || kind === "oecd" || kind === "world") {
    return "World Bank Aggregate";
  }
  // series (no year, full timeseries)
  if (!hasYear) return "World Bank · series";
  return "World Bank Open Data";
}

function titleFor(id, parsed) {
  // Lightweight human-ish title; the rich titling pass runs later.
  if (!parsed) return id;
  const geo = parsed.geoLabel || "—";
  const yr = parsed.year ? ` (${parsed.year})` : " · serie";
  return `${parsed.indicator} — ${geo}${yr}`;
}

// 1. Load existing citations + index
const existing = JSON.parse(readFileSync(CITATIONS_FILE, "utf8"));
const existingIds = new Set(existing.map((row) => row.id));

// 2. Gather citation_ids referenced anywhere in parameter-cache and trends
function collectIds(dir) {
  const out = new Set();
  if (!safeExists(dir)) return out;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try { entries = readdirSync(cur); } catch { continue; }
    for (const e of entries) {
      const full = path.join(cur, e);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) { stack.push(full); continue; }
      if (!e.endsWith(".json")) continue;
      let json;
      try { json = JSON.parse(readFileSync(full, "utf8")); } catch { continue; }
      walkCollect(json, out);
    }
  }
  return out;
}
function safeExists(p) { try { statSync(p); return true; } catch { return false; } }
function walkCollect(node, out) {
  if (node === null || node === undefined) return;
  if (Array.isArray(node)) { for (const it of node) walkCollect(it, out); return; }
  if (typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (k === "citation_id" && typeof v === "string" && v.length > 0) out.add(v);
      else walkCollect(v, out);
    }
  }
}

const paramRefs = collectIds(PARAM_CACHE_DIR);
const trendRefs = collectIds(TRENDS_DIR);
const allRefs = new Set([...paramRefs, ...trendRefs]);

// 3. Filter to WB orphans, excluding sector-slug mislabels
const orphans = [];
let skippedMislabel = 0;
let skippedNonWb = 0;
let alreadyExists = 0;
for (const id of allRefs) {
  if (existingIds.has(id)) { alreadyExists++; continue; }
  if (!id.startsWith("wb-")) { skippedNonWb++; continue; }
  if (isSectorSlugMislabel(id)) { skippedMislabel++; continue; }
  orphans.push(id);
}

// 4. Build entries
const added = [];
for (const id of orphans.sort()) {
  const parsed = parseWbId(id);
  if (!parsed) continue;
  const hasYear = parsed.year !== null && parsed.year !== undefined;
  const entry = {
    id,
    source: sourceLabelFor(parsed, hasYear),
    title: titleFor(id, parsed),
    url: urlForParsed(parsed),
    retrieved_at: TODAY,
    year: hasYear ? parsed.year : null,
  };
  added.push(entry);
}

// 5. Idempotent merge — keep originals, append only new
const newRows = added.filter((row) => !existingIds.has(row.id));
const out = [...existing, ...newRows];

writeFileSync(CITATIONS_FILE, JSON.stringify(out, null, 2) + "\n");

console.log("register-orphan-citations — done");
console.log(`  citation_ids referenced in cache+trends : ${allRefs.size}`);
console.log(`  already present in citations.json       : ${alreadyExists}`);
console.log(`  skipped (non-wb)                        : ${skippedNonWb}`);
console.log(`  skipped (wb-<sector>-<iso> mislabel)    : ${skippedMislabel}`);
console.log(`  new wb orphans considered               : ${orphans.length}`);
console.log(`  new rows appended to citations.json     : ${newRows.length}`);
