/**
 * Instability Nowcast — a relative event-pressure index (0–100) per country.
 *
 * A clean-room reimplementation of the *idea* behind WorldMonitor's Composite
 * Instability Index (event-pressure, not structural resilience), built ONLY from
 * our own cited parameter-cache indicators. It is deliberately NON-duplicative of
 * the structural composite (scores.json) and the democratic-resilience index
 * (/governance/observatorio): those measure standing capacity; this measures the
 * *recent shock load* a country is absorbing.
 *
 * Method (fully relative + honest):
 *   • 3 components, each a mean of cited sub-indicators (recent = mean of the last
 *     3 available years, to smooth event noise):
 *       conflict_violence   (0.40) — UCDP organized-violence deaths + homicide rate
 *       natural_hazards     (0.35) — GDACS severe disasters + USGS M≥4.5 quakes + disaster deaths
 *       institutional_stress(0.25) — bribery prevalence + unsentenced detainees
 *   • Each sub-indicator is normalized across the 25 countries via min-max on a
 *     log1p scale (robust to the heavy right-skew of counts) → 0–100 "pressure",
 *     where higher = more instability (every sub is already "higher = worse").
 *   • A country's component score = mean of its available sub-pressures; the
 *     nowcast = weight-normalized blend of its available components.
 *   • A coverage-confidence flag (high/medium/low) records how many of the 3
 *     components had data — the index never fabricates a missing component.
 *
 * Output: public/data/instability-nowcast/<ISO>.json (one per country)
 *       + public/data/instability-nowcast/_index.json (ranked roll-up).
 * Reuses the underlying indicators' existing citation_ids (creates no new
 * citation records — the numbers are all already cited in citations.json).
 */

import fs from "node:fs/promises";
import fss from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PC_DIR = path.join(ROOT, "public", "data", "parameter-cache");
const CITATIONS_PATH = path.join(ROOT, "public", "data", "citations.json");
const OUT_DIR = path.join(ROOT, "public", "data", "instability-nowcast");

const COUNTRIES = [
  { iso3: "ARG", iso2: "AR", name_es: "Argentina" }, { iso3: "BLZ", iso2: "BZ", name_es: "Belice" },
  { iso3: "BOL", iso2: "BO", name_es: "Bolivia" }, { iso3: "BRA", iso2: "BR", name_es: "Brasil" },
  { iso3: "CHL", iso2: "CL", name_es: "Chile" }, { iso3: "COL", iso2: "CO", name_es: "Colombia" },
  { iso3: "CRI", iso2: "CR", name_es: "Costa Rica" }, { iso3: "CUB", iso2: "CU", name_es: "Cuba" },
  { iso3: "DOM", iso2: "DO", name_es: "República Dominicana" }, { iso3: "ECU", iso2: "EC", name_es: "Ecuador" },
  { iso3: "SLV", iso2: "SV", name_es: "El Salvador" }, { iso3: "GTM", iso2: "GT", name_es: "Guatemala" },
  { iso3: "GUY", iso2: "GY", name_es: "Guyana" }, { iso3: "HTI", iso2: "HT", name_es: "Haití" },
  { iso3: "HND", iso2: "HN", name_es: "Honduras" }, { iso3: "JAM", iso2: "JM", name_es: "Jamaica" },
  { iso3: "MEX", iso2: "MX", name_es: "México" }, { iso3: "NIC", iso2: "NI", name_es: "Nicaragua" },
  { iso3: "PAN", iso2: "PA", name_es: "Panamá" }, { iso3: "PRY", iso2: "PY", name_es: "Paraguay" },
  { iso3: "PER", iso2: "PE", name_es: "Perú" }, { iso3: "SUR", iso2: "SR", name_es: "Surinam" },
  { iso3: "TTO", iso2: "TT", name_es: "Trinidad y Tobago" }, { iso3: "URY", iso2: "UY", name_es: "Uruguay" },
  { iso3: "VEN", iso2: "VE", name_es: "Venezuela" },
];
const ISO_SET = new Set(COUNTRIES.map((c) => c.iso3));

interface SubDef { id: string; label_es: string }
interface CompDef { key: string; label_es: string; label_en: string; weight: number; subs: SubDef[] }
const COMPONENTS: CompDef[] = [
  {
    key: "conflict_violence", label_es: "Conflicto y violencia", label_en: "Conflict & violence", weight: 0.40,
    subs: [
      { id: "ucdp_organized_violence_deaths", label_es: "Muertes por violencia organizada (UCDP)" },
      { id: "unsdg_homicide", label_es: "Homicidios intencionales" },
    ],
  },
  {
    key: "natural_hazards", label_es: "Choques de origen natural", label_en: "Natural-hazard shocks", weight: 0.35,
    subs: [
      { id: "gdacs_severe_disaster_events", label_es: "Desastres severos (GDACS)" },
      { id: "usgs_significant_earthquakes", label_es: "Sismos significativos (M≥4,5)" },
      { id: "unsdg_disaster_deaths", label_es: "Muertes por desastres" },
    ],
  },
  {
    key: "institutional_stress", label_es: "Estrés institucional", label_en: "Institutional stress", weight: 0.25,
    subs: [
      { id: "unsdg_bribery_prevalence", label_es: "Prevalencia de soborno" },
      { id: "unsdg_unsentenced_detainees", label_es: "Reclusos sin condena" },
    ],
  },
];

interface IndRec {
  value: number; unit: string; label: string; citation_id: string;
  source: string; source_url: string; year: number;
  /** Input cell's own citation retrieval time — never the bake clock. */
  retrieved_at: string;
}
// map[iso][id] = recent record (mean of last ≤3 years + metadata)
type CacheMap = Record<string, Record<string, IndRec>>;

function recentMean(series: Array<{ year: number; value: number }>): { v: number; year: number } | null {
  const s = (series ?? []).filter((p) => Number.isFinite(p?.value)).sort((a, b) => a.year - b.year);
  if (!s.length) return null;
  const last = s.slice(-3);
  const v = last.reduce((acc, p) => acc + p.value, 0) / last.length;
  return { v, year: s[s.length - 1].year };
}

/**
 * Resolve a nowcast citation's `retrieved_at` from the input cell / registry.
 * Prefer the parameter-cache cell's own citation slot, then the global registry.
 * Never invent bake-time — that is the timestamp-without-refetch defect.
 */
export function resolveInputRetrievedAt(
  citationId: string,
  cellCitations: Map<string, { retrieved_at?: string }>,
  globalCitations: Map<string, { retrieved_at?: string }>,
): string {
  if (!citationId) return "";
  const fromCell = cellCitations.get(citationId)?.retrieved_at;
  if (fromCell) return fromCell;
  const fromGlobal = globalCitations.get(citationId)?.retrieved_at;
  return fromGlobal ?? "";
}

export function loadCitationsIndex(citationsPath: string = CITATIONS_PATH): Map<string, { retrieved_at?: string }> {
  const out = new Map<string, { retrieved_at?: string }>();
  try {
    const raw = JSON.parse(fss.readFileSync(citationsPath, "utf8"));
    const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.citations) ? raw.citations : [];
    for (const c of list) {
      if (c?.id) out.set(String(c.id), { retrieved_at: c.retrieved_at });
    }
  } catch { /* empty index → callers leave retrieved_at blank rather than invent */ }
  return out;
}

function loadCache(
  pcDir: string = PC_DIR,
  globalCitations: Map<string, { retrieved_at?: string }> = loadCitationsIndex(),
): CacheMap {
  const wanted = new Set(COMPONENTS.flatMap((c) => c.subs.map((s) => s.id)));
  const map: CacheMap = {};
  for (const file of fss.readdirSync(pcDir)) {
    if (!file.endsWith(".json")) continue;
    const iso = file.split("__").pop()!.replace(".json", "");
    if (!ISO_SET.has(iso)) continue;
    let d: any;
    try { d = JSON.parse(fss.readFileSync(path.join(pcDir, file), "utf8")); } catch { continue; }
    const cellCites = new Map<string, { retrieved_at?: string }>();
    for (const c of (d?.payload?.citations ?? []) as any[]) {
      if (c?.id) cellCites.set(String(c.id), { retrieved_at: c.retrieved_at });
    }
    const inds = (d?.payload?.indicators ?? []) as any[];
    for (const ind of inds) {
      if (!wanted.has(ind?.id)) continue;
      const rm = recentMean(ind?.series);
      if (!rm) continue;
      const citation_id = ind.citation_id ?? "";
      (map[iso] ??= {})[ind.id] = {
        value: rm.v, unit: ind.unit ?? "", label: ind.label ?? ind.id,
        citation_id, source: ind.source ?? "",
        source_url: ind.source_url ?? "", year: rm.year,
        retrieved_at: resolveInputRetrievedAt(citation_id, cellCites, globalCitations),
      };
    }
  }
  return map;
}

/** min-max on log1p across the countries that have the value → 0..100 pressure. */
function pressureMap(values: Map<string, number>): Map<string, number> {
  const logs = new Map<string, number>();
  for (const [iso, v] of values) logs.set(iso, Math.log1p(Math.max(0, v)));
  const arr = [...logs.values()];
  const min = Math.min(...arr), max = Math.max(...arr);
  const out = new Map<string, number>();
  for (const [iso, lv] of logs) out.set(iso, max === min ? 0 : (100 * (lv - min)) / (max - min));
  return out;
}

async function main(opts?: { pcDir?: string; citationsPath?: string; outDir?: string }) {
  const pcDir = opts?.pcDir ?? PC_DIR;
  const outDir = opts?.outDir ?? OUT_DIR;
  const globalCitations = loadCitationsIndex(opts?.citationsPath ?? CITATIONS_PATH);
  const cache = loadCache(pcDir, globalCitations);

  // Pre-compute per-sub-indicator pressure maps across all countries.
  const subPressure: Record<string, Map<string, number>> = {};
  for (const comp of COMPONENTS) {
    for (const sub of comp.subs) {
      const vals = new Map<string, number>();
      for (const c of COUNTRIES) {
        const rec = cache[c.iso3]?.[sub.id];
        if (rec) vals.set(c.iso3, rec.value);
      }
      if (vals.size >= 2) subPressure[sub.id] = pressureMap(vals);
    }
  }

  const generated_at = new Date().toISOString();
  const rows: Array<{ iso3: string; name_es: string; score: number; confidence: string; top_driver_es: string }> = [];

  for (const c of COUNTRIES) {
    const components: any[] = [];
    const citations = new Map<string, any>();
    for (const comp of COMPONENTS) {
      const indicators: any[] = [];
      const pressures: number[] = [];
      for (const sub of comp.subs) {
        const rec = cache[c.iso3]?.[sub.id];
        const pmap = subPressure[sub.id];
        if (!rec || !pmap || !pmap.has(c.iso3)) continue;
        const pressure = Math.round(pmap.get(c.iso3)! * 10) / 10;
        pressures.push(pressure);
        indicators.push({
          id: sub.id, label_es: sub.label_es, value: Math.round(rec.value * 100) / 100,
          unit: rec.unit, pressure, year: rec.year, citation_id: rec.citation_id,
          source: rec.source, source_url: rec.source_url,
        });
        if (rec.citation_id) citations.set(rec.citation_id, {
          id: rec.citation_id, source: rec.source, title: rec.label,
          url: rec.source_url, year: rec.year,
          // Propagate the input cell's retrieval time — never bake-time.
          retrieved_at: rec.retrieved_at,
        });
      }
      if (!indicators.length) continue;
      const score = Math.round((pressures.reduce((a, b) => a + b, 0) / pressures.length) * 10) / 10;
      components.push({ key: comp.key, label_es: comp.label_es, label_en: comp.label_en, weight: comp.weight, score, indicators });
    }

    if (!components.length) continue;
    const wsum = components.reduce((a, comp) => a + comp.weight, 0);
    const score = Math.round((components.reduce((a, comp) => a + comp.score * comp.weight, 0) / wsum) * 10) / 10;
    const confidence = components.length === 3 ? "high" : components.length === 2 ? "medium" : "low";
    const topComp = [...components].sort((a, b) => b.score * b.weight - a.score * a.weight)[0];

    const doc = {
      iso3: c.iso3, iso2: c.iso2, name_es: c.name_es, generated_at,
      score, confidence, components,
      methodology_es:
        "Presión de eventos relativa (0–100) entre los 25 países: media ponderada de 3 componentes (conflicto y violencia 40%, choques naturales 35%, estrés institucional 25%), cada uno normalizado por min-max en escala logarítmica sobre el promedio de los últimos 3 años. Mide la carga reciente de choques, no la capacidad estructural. La confianza refleja cuántos componentes tenían datos.",
      citations: [...citations.values()],
    };
    await fs.writeFile(path.join(outDir, `${c.iso3}.json`), JSON.stringify(doc, null, 2));
    rows.push({ iso3: c.iso3, name_es: c.name_es, score, confidence, top_driver_es: topComp.label_es });
  }

  rows.sort((a, b) => b.score - a.score);
  const index = {
    generated_at, count: rows.length,
    methodology_es:
      "Nowcast de inestabilidad: presión de eventos reciente (0–100, mayor = más presión), relativa entre los 25 países de la región. Reimplementación limpia del enfoque event-pressure — distinta del índice de resiliencia estructural y del Observatorio democrático. Todas las cifras subyacentes están citadas.",
    entries: rows.map((r, i) => ({ ...r, rank: i + 1 })),
  };
  await fs.writeFile(path.join(outDir, "_index.json"), JSON.stringify(index, null, 2));
  console.log(`[instability-nowcast] wrote ${rows.length} countries → ${path.relative(ROOT, outDir)}`);
  console.log(`  top-5 pressure: ${rows.slice(0, 5).map((r) => `${r.iso3} ${r.score}`).join(", ")}`);
  return { generated_at, count: rows.length };
}

export async function bakeInstabilityNowcast(opts?: {
  pcDir?: string; citationsPath?: string; outDir?: string;
}) {
  const outDir = opts?.outDir ?? OUT_DIR;
  await fs.mkdir(outDir, { recursive: true });
  return main(opts);
}

if (import.meta.main) {
  await fs.mkdir(OUT_DIR, { recursive: true });
  await main();
}
