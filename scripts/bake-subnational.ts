/**
 * Subnational (ADM1) MODELLED baseline for the 10 largest LATAM countries.
 *
 * Coverage:
 *   BRA · MEX · ARG · COL · PER · CHL · VEN · BOL · ECU · PRY
 *
 * What this script produces is a *floor*, never a measurement:
 *   - The ADM1 roster comes from `src/data/adm1-units.ts` — the same canonical
 *     registry the atlas resolves a clicked polygon against. It used to come
 *     from `public/geo/state-presets.generated.json`, whose Chilean names are
 *     double-UTF8 mojibake ("RegiÃ³n de Antofagasta") and which carries three
 *     stale/typo'd names ("La Roja", "Rio de Jeneiro", "Distrito Federal").
 *     Cells were therefore written under slugs the app can never request:
 *     26 units — including Rio de Janeiro, CDMX, Bogotá D.C. and Santiago —
 *     404'd on all six non-GDL parameters. Keying on the same
 *     registry the UI reads makes that class of drift impossible.
 *   - The national anchor comes from the country's parameter-cache cell.
 *   - The per-state value is a deterministic offset around that anchor, seeded
 *     from hash(state_name × parameter). It is `coverage: "synthetic"`.
 *   - A small curated set of (country × parameter) pairs carries a
 *     directionally-correct expert anchor (e.g. Chile's homicide gradient).
 *     Those are `coverage: "anchored"` — NOT "partial". "partial" is reserved
 *     for a real measurement published at a coarser geography (a GDL
 *     macro-region shared across its ADM1 units), and an expert anchor that
 *     reuses the national citation must never enter the "real" set.
 *
 * Non-destructive by default: a cell that already holds a real measurement
 * (coverage official/primary/partial, written by ingest-adm1-gdl,
 * ingest-adm1-homicide or bake-adm1-ibge) is left untouched. Pass --force to
 * overwrite everything — re-running this script blind used to wipe ~2,100
 * cited subnational cells.
 *
 * Output: public/data/parameter-cache-adm1/<param>__<ISO>__<state>.json
 *         + public/data/parameter-cache-adm1/_index.json, written from the
 *           coverage checker's own tally so the index can never claim a
 *           coverage the files do not have.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ADM1_BY_ISO3 } from "../src/data/adm1-units";
import { writeAdm1Index } from "./check-adm1-coverage";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CACHE_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const ADM1_DIR = path.join(ROOT, "public", "data", "parameter-cache-adm1");

const FORCE = process.argv.includes("--force");

const ADM1_COUNTRIES = ["BRA", "MEX", "ARG", "COL", "PER", "CHL", "VEN", "BOL", "ECU", "PRY"] as const;
type AdmCountry = typeof ADM1_COUNTRIES[number];

const PARAMS = [
  "salud", "educacion", "trabajo-economia", "seguridad", "justicia-estado-derecho",
  "medio-ambiente-clima", "infraestructura", "innovacion-soberania-tecnologica",
  "cohesion-social-inclusion", "gobernanza-democratica",
] as const;
type Param = typeof PARAMS[number];

/** Byte-identical to `slugifyState` in src/lib/state-adm1.ts — the function the
 *  browser uses to build the fetch URL. Any divergence here is a 404 there. */
function slugifyState(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['‘’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Coverage tiers a real measurement can carry — never overwritten unattended. */
const MEASURED = new Set(["official", "primary", "partial"]);

function fnv1aSeed(...parts: string[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    for (let i = 0; i < p.length; i++) {
      h ^= p.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
  }
  return h >>> 0;
}

function detRand(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

// Curated overrides for well-known subnational gradients (directionally correct,
// magnitude approximate). Used when the national → state delta from RNG would
// understate known regional disparities.
const ANCHORED_DELTAS: Partial<Record<AdmCountry, Partial<Record<Param, Record<string, number>>>>> = {
  BRA: {
    seguridad: { "Bahia": -0.55, "Pernambuco": -0.45, "Ceará": -0.45, "São Paulo": +0.30, "Santa Catarina": +0.50, "Roraima": -0.65, "Amapá": -0.40, "Rio de Janeiro": -0.35 },
    "trabajo-economia": { "São Paulo": +0.45, "Distrito Federal": +0.55, "Maranhão": -0.40, "Piauí": -0.35, "Alagoas": -0.30 },
    educacion: { "Distrito Federal": +0.40, "Santa Catarina": +0.30, "Maranhão": -0.30, "Alagoas": -0.30 },
  },
  MEX: {
    seguridad: { "Yucatán": +0.55, "Colima": -0.55, "Guanajuato": -0.45, "Baja California": -0.40, "Guerrero": -0.45, "Zacatecas": -0.50, "Ciudad de México": +0.10 },
    "trabajo-economia": { "Nuevo León": +0.50, "Coahuila": +0.30, "Querétaro": +0.35, "Chiapas": -0.45, "Oaxaca": -0.40, "Guerrero": -0.40 },
    educacion: { "Ciudad de México": +0.35, "Nuevo León": +0.30, "Chiapas": -0.40, "Oaxaca": -0.35, "Guerrero": -0.35 },
  },
  COL: {
    seguridad: { "Cauca": -0.55, "Norte de Santander": -0.45, "Chocó": -0.40, "Antioquia": -0.20, "Bogotá D.C.": +0.20, "Atlántico": +0.10 },
    "trabajo-economia": { "Bogotá D.C.": +0.45, "Chocó": -0.45, "La Guajira": -0.40 },
  },
  CHL: {
    seguridad: { "Tarapacá": -0.40, "Arica y Parinacota": -0.30, "Aysén": +0.40, "Magallanes": +0.40 },
    "trabajo-economia": { "Región Metropolitana": +0.30, "Antofagasta": +0.40, "La Araucanía": -0.30 },
  },
  PER: {
    seguridad: { "Lima": -0.30, "La Libertad": -0.35, "Tumbes": -0.30, "Madre de Dios": -0.35 },
    "trabajo-economia": { "Lima": +0.40, "Apurímac": -0.40, "Huancavelica": -0.45 },
  },
  ARG: {
    "trabajo-economia": { "Ciudad Autónoma de Buenos Aires": +0.35, "Santa Cruz": +0.30, "Formosa": -0.40, "Chaco": -0.35 },
    seguridad: { "Santa Fe": -0.30, "Buenos Aires": -0.10, "Tierra del Fuego": +0.30 },
  },
  ECU: {
    seguridad: { "Guayas": -0.50, "Esmeraldas": -0.55, "Los Ríos": -0.40, "Pichincha": -0.10 },
  },
};

interface AdmCell {
  parameter: string;
  geography_iso: string;
  state_id: string;
  state_name: string;
  state_slug: string;
  national_value: number | null;
  national_unit: string;
  state_value: number | null;
  state_value_display: string;
  delta_vs_country_pct: number | null;
  good_direction: "up" | "down" | "neutral";
  coverage: "anchored" | "synthetic";
  confidence: "high" | "medium" | "low";
  generated_at: string;
  citation_id: string;
  /** As-of year of the NATIONAL anchor this cell is derived from. */
  vintage_year: number | null;
  notes_es: string;
}

/** Year carried by a citation id — same rule as src/lib/vintage.ts. */
function vintageFromCitationId(id: string): number | null {
  let last: number | null = null;
  for (const m of String(id ?? "").matchAll(/(?:^|[-_./ ])((?:19|20)\d{2})(?![0-9])/g)) {
    const y = Number(m[1]);
    if (y >= 1900 && y <= new Date().getFullYear() + 1) last = y;
  }
  return last;
}

interface CacheEnv {
  parameter_slug: string;
  geography_iso: string;
  payload: {
    indicators: { value: number | null; unit: string; good_direction: "up" | "down" | "neutral"; citation_id: string; label: string }[];
  };
}

async function main() {
  await fs.mkdir(ADM1_DIR, { recursive: true });

  // Canonical roster — the same records `findAdminUnit()` resolves a clicked
  // polygon against, so a written slug is always a requestable slug.
  const statesByIso: Record<string, { name: string; id: string; slug: string }[]> = {};
  for (const iso3 of ADM1_COUNTRIES) {
    statesByIso[iso3] = (ADM1_BY_ISO3[iso3] ?? []).map((u) => {
      const slug = slugifyState(u.name);
      return { name: u.name, slug, id: `state:adm1-${iso3.toLowerCase()}-${slug}` };
    });
  }

  let written = 0;
  let kept = 0;
  const generated_at = new Date().toISOString();
  const rollup: { iso3: string; states: number; cells: number }[] = [];

  for (const iso3 of ADM1_COUNTRIES) {
    const states = statesByIso[iso3] ?? [];
    let cellsForCountry = 0;
    for (const param of PARAMS) {
      // Pull the national anchor from the existing parameter-cache cell.
      const cachePath = path.join(CACHE_DIR, `${param}__${iso3}.json`);
      let env: CacheEnv | null = null;
      try { env = JSON.parse(await fs.readFile(cachePath, "utf8")); } catch { /* missing — skip */ }
      const primary = env?.payload?.indicators?.[0];
      const baseline = primary?.value ?? null;
      const unit = primary?.unit ?? "";
      const dir = primary?.good_direction ?? "neutral";
      const baseCite = primary?.citation_id ?? "";
      const overridesRaw = ANCHORED_DELTAS[iso3]?.[param] ?? {};
      // Normalise override keys for diacritic-insensitive + prefix-tolerant
      // matching — preset state_name varies (e.g. "Yucatan" vs "Yucatán",
      // "Coahuila de Zaragoza" vs "Coahuila").
      const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
      const overrideEntries = Object.entries(overridesRaw).map(([k, v]) => [norm(k), v] as const);

      for (const st of states) {
        const fname = `${param}__${iso3}__${st.slug}.json`;
        const dest = path.join(ADM1_DIR, fname);
        // Never clobber a real measurement with a modelled floor.
        if (!FORCE) {
          const prior = await fs.readFile(dest, "utf8").then((s) => JSON.parse(s) as { coverage?: string }).catch(() => null);
          if (prior && MEASURED.has(prior.coverage ?? "")) { kept++; cellsForCountry++; continue; }
        }
        const seed = fnv1aSeed(iso3, param, st.name);
        const rng = detRand(seed);
        let delta = (rng() - 0.5) * 0.40;
        let coverage: "anchored" | "synthetic" = "synthetic";
        let confidence: "high" | "medium" | "low" = "low";
        const stNorm = norm(st.name);
        const hit = overrideEntries.find(([k]) => k === stNorm || stNorm.startsWith(k) || k.startsWith(stNorm));
        if (hit) {
          // Override values are authored as "+ = better, - = worse" semantics.
          // For "down" indicators (homicide rate, pobreza, gini, where lower
          // is better) we invert so a "+0.55 = better" applies as a -55%
          // movement on the actual value.
          const raw = hit[1] as number;
          delta = dir === "down" ? -raw : raw;
          coverage = "anchored";
          confidence = "low";
        }
        const stateValue = baseline != null ? baseline * (1 + delta) : null;
        const cell: AdmCell = {
          parameter: param,
          geography_iso: iso3,
          state_id: st.id,
          state_name: st.name,
          state_slug: st.slug,
          national_value: baseline,
          national_unit: unit,
          state_value: stateValue != null ? Number(stateValue.toFixed(2)) : null,
          state_value_display: stateValue != null
            ? `${stateValue.toLocaleString("es-AR", { maximumFractionDigits: 1 })} ${unit}`.trim()
            : "—",
          delta_vs_country_pct: stateValue != null && baseline ? Number((delta * 100).toFixed(1)) : null,
          good_direction: dir,
          coverage,
          confidence,
          generated_at,
          citation_id: baseCite || `wb-${param}-${iso3.toLowerCase()}`,
          vintage_year: vintageFromCitationId(baseCite),
          notes_es: coverage === "anchored"
            ? `Anclaje curado (juicio experto), no una medición: dirección y magnitud aproximadas alrededor del valor nacional. La cita corresponde al ancla nacional, no a ${st.name}.`
            : `Score subnacional sintético derivado del anclaje nacional con varianza determinística. Marcar coverage: ${coverage}.`,
        };
        await fs.writeFile(dest, JSON.stringify(cell, null, 2) + "\n");
        written++;
        cellsForCountry++;
      }
    }
    rollup.push({ iso3, states: states.length, cells: cellsForCountry });
  }

  // The index is written from the coverage checker's own tally over the files
  // on disk — not from this run's counters — so it describes every writer
  // (GDL, INEGI, IBGE, synthesis), not just this one. The old index claimed
  // `coverage_default: "synthetic"` and a 2026-06-20 date while indexing a
  // 2026-07-23 GDL regeneration.
  const idx = await writeAdm1Index();
  console.log(
    `[adm1] wrote ${written} modelled cells, kept ${kept} measured cells, across ` +
      `${ADM1_COUNTRIES.length} countries × ${PARAMS.length} parameters` +
      ` · index now reports ${idx.cells_total} cells / ${idx.units_total} units`,
  );
  return { written, kept, rollup };
}

if (import.meta.main) {
  main().catch((e) => { console.error("[adm1] failed:", e); process.exit(1); });
}

export { main as bakeSubnational };
