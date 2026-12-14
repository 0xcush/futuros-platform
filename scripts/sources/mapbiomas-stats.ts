/**
 * mapbiomas-stats.ts · MapBiomas land cover / land use statistics per ADM1 unit.
 *
 * Source: the national MapBiomas initiatives publish their annual coverage
 * statistics as keyless static XLSX/ZIP uploads (CC BY 4.0, "uso público,
 * abierto y gratuito, sujeto a citación"). Each initiative uses a different
 * schema, so there is one parser per initiative:
 *
 *   BRA  Colección 11 · MAPBIOMAS_BRAZIL-COL.11-BIOME_STATE.xlsx, sheet COVERAGE_11
 *        long table: biome x state x class, class_level_0..4, y1985..y2025 (ha).
 *   CHL  Colección 2  · statistics_lulc_chile_col2_political_level_234.xlsx, sheet COVERAGE
 *        long table: region / province / commune x class, class_level_0..3, y1999..y2024 (ha).
 *   ARG  Colección 3  · Estadisticas_por_Provincia.zip -> xlsx, one "<Provincia> Hist"
 *        sheet per province (leaf class x 1985..2025, ha) plus a "<Provincia> Cob"
 *        sheet whose "Total" row we use to prove the Hist sheet is complete.
 *
 * Everything here is pure (grid in, aggregates out) except `downloadVerified`
 * and `loadInitiative`, which fetch. Tests exercise the pure half on committed
 * fixtures cut from the real files, with zero network.
 *
 * Indicators, all computed per state and per year as a share of the state's
 * total mapped area (every class, including water and "not observed"):
 *   native_share  natural forest + natural non-forest vegetation   (% territorio)
 *   forest_share  forest formations per the initiative's legend      (% territorio)
 *   forest_ha     forest formations                                   (ha)
 *   agro_share    farming: crops, pasture, silviculture, mosaic of uses (% territorio)
 *
 * National anchor = the same computation over the sum of every state in the
 * same file, so state-vs-country deltas are like-for-like.
 *
 * Honesty contract: a dead URL, truncated download or unexpected schema yields
 * null / an empty result plus a console.warn, never a throw from the fetch
 * layer and never a fabricated cell. Years missing from the file stay missing;
 * nothing is interpolated. A state whose name does not resolve to a canonical
 * ADM1 unit is dropped and reported, never guessed.
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ADM1_BY_ISO3 } from "../../src/data/adm1-units";
import { BROWSER_UA, sha1 } from "./lib";
import { unzipMemberToTemp, xlsxSheet, xlsxSheetNames, zipList } from "./xlsx";

// ── initiatives (pinned vintages) ────────────────────────────────────────────

export type MapbiomasIso3 = "BRA" | "CHL" | "ARG";

export interface MapbiomasInitiative {
  iso3: MapbiomasIso3;
  /** Human label used in source_name / titles, e.g. "MapBiomas Brasil". */
  initiative: string;
  collection: string;
  /** The exact file we parse (the deep link every citation points to). */
  fileUrl: string;
  /** Statistics download page (used only to detect a newer vintage). */
  landingUrl: string;
  /** Regex a newer file on the landing page would match (vintage drift check). */
  driftPattern: RegExp;
  /** Newest year expected in the pinned file. */
  lastYear: number;
  kind: "xlsx" | "zip";
}

export const MAPBIOMAS_INITIATIVES: Record<MapbiomasIso3, MapbiomasInitiative> = {
  BRA: {
    iso3: "BRA",
    initiative: "MapBiomas Brasil",
    collection: "Colección 11",
    fileUrl:
      "https://brasil.mapbiomas.org/wp-content/uploads/sites/3/2026/08/MAPBIOMAS_BRAZIL-COL.11-BIOME_STATE.xlsx",
    landingUrl: "https://brasil.mapbiomas.org/downloads/estatisticas/",
    driftPattern: /MAPBIOMAS_BRAZIL-COL\.(\d+)-BIOME_STATE\.xlsx/i,
    lastYear: 2025,
    kind: "xlsx",
  },
  CHL: {
    iso3: "CHL",
    initiative: "MapBiomas Chile",
    collection: "Colección 2",
    fileUrl:
      "https://chile.mapbiomas.org/wp-content/uploads/sites/7/2026/08/statistics_lulc_chile_col2_political_level_234.xlsx",
    landingUrl: "https://chile.mapbiomas.org/descargas/estadisticas/",
    driftPattern: /statistics_lulc_chile_col(\d+)_political_level_234\.xlsx/i,
    lastYear: 2024,
    kind: "xlsx",
  },
  ARG: {
    iso3: "ARG",
    initiative: "MapBiomas Argentina",
    collection: "Colección 3",
    fileUrl: "https://argentina.mapbiomas.org/wp-content/uploads/sites/8/2026/09/Estadisticas_por_Provincia.zip",
    landingUrl: "https://argentina.mapbiomas.org/descargas/estadisticas/",
    driftPattern: /\/(\d{4}\/\d{2})\/Estadisticas_por_Provincia\.zip/i,
    lastYear: 2025,
    kind: "zip",
  },
};

/** Collection number (or upload month for ARG) embedded in the pinned URL. */
export function pinnedDriftToken(ini: MapbiomasInitiative): string | null {
  return ini.fileUrl.match(ini.driftPattern)?.[1] ?? null;
}

/**
 * Given the landing-page HTML, return hrefs that match the initiative's file
 * pattern but carry a different collection/upload token than the pinned one.
 * Empty array = the pinned file is still the newest listed.
 */
export function newerVintageHrefs(ini: MapbiomasInitiative, html: string): string[] {
  const pinned = pinnedDriftToken(ini);
  const out: string[] = [];
  for (const m of html.matchAll(/href="([^"]+\.(?:xlsx|zip))"/gi)) {
    const tok = m[1].match(ini.driftPattern)?.[1];
    if (tok && tok !== pinned) out.push(m[1]);
  }
  return [...new Set(out)];
}

// ── unit identity ────────────────────────────────────────────────────────────

/** Same algorithm as slugifyState() in src/lib/state-adm1.ts (kept dependency-free for scripts). */
export function slugifyState(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Upstream spellings that differ from the geoBoundaries canonical name. */
export const MAPBIOMAS_NAME_ALIASES: Record<MapbiomasIso3, Record<string, string>> = {
  BRA: {},
  CHL: {
    "aysen-del-general-carlos-ibanez-del-campo": "aysen",
    "libertador-general-bernardo-ohiggins": "ohiggins",
    "magallanes-y-de-la-antartica-chilena": "magallanes",
    "metropolitana-de-santiago": "metropolitana",
  },
  ARG: {
    caba: "ciudad-autonoma-de-buenos-aires",
  },
};

/** Resolve an upstream state name to {slug, name} of a canonical ADM1 unit, or null. */
export function resolveAdm1(iso3: MapbiomasIso3, raw: string): { slug: string; name: string } | null {
  const units = ADM1_BY_ISO3[iso3] ?? [];
  let slug = slugifyState(raw);
  slug = MAPBIOMAS_NAME_ALIASES[iso3][slug] ?? slug;
  const unit = units.find((u) => slugifyState(u.name) === slug);
  return unit ? { slug, name: unit.name } : null;
}

// ── class grouping ───────────────────────────────────────────────────────────

export interface ClassFlags { native: boolean; forest: boolean; agro: boolean }
const NONE: ClassFlags = { native: false, forest: false, agro: false };

/** BRA Col.11 legend: class_level_0 Natural/Antropic, class_level_1 "1. Forest" ... */
export function classifyBra(level0: string, level1: string): ClassFlags {
  const l1 = level1.trim();
  const forest = /^1\.\s*Forest\b/i.test(l1);
  const nonForest = /^2\.\s*Herbaceous and Shrubby Vegetation\b/i.test(l1);
  const natural = level0.trim() === "Natural";
  return { native: natural && (forest || nonForest), forest: natural && forest, agro: /^3\.\s*Farming\b/i.test(l1) };
}

/** CHL Col.2 legend: class_level_1 "Forest formation" / "Natural non forest formation" / "Farming and silviculture". */
export function classifyChl(level0: string, level1: string): ClassFlags {
  const l1 = level1.trim().toLowerCase();
  const natural = level0.trim() === "Natural";
  const forest = l1 === "forest formation";
  const nonForest = l1 === "natural non forest formation";
  return { native: natural && (forest || nonForest), forest: natural && forest, agro: l1 === "farming and silviculture" };
}

/** ARG Col.3 leaf classes (Hist sheets). Unknown leaves count toward the total only. */
const ARG_FOREST = new Set(["bosques cerrados", "bosques abiertos", "bosques inundables"]);
const ARG_NONFOREST = new Set([
  "arbustales cerrados", "arbustales abiertos", "mosaicos de arbustos y herbaceas",
  "herbaceas", "herbaceas inundables", "turberas",
]);
const ARG_AGRO = new Set(["cultivos temporarios", "cultivos perennes", "pasturas", "silvicultura", "mosaico de usos"]);
/** Every leaf the Col.3 legend defines; anything else in a Hist sheet is a schema change. */
export const ARG_KNOWN_LEAVES = new Set([
  ...ARG_FOREST, ...ARG_NONFOREST, ...ARG_AGRO,
  "areas urbanas", "otras areas no vegetadas", "rios, lagunas, lagos y oceano",
  "hielo y nieve permanente", "no observado",
]);
export function normLeaf(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
}
export function classifyArg(leaf: string): ClassFlags {
  const k = normLeaf(leaf);
  if (ARG_FOREST.has(k)) return { native: true, forest: true, agro: false };
  if (ARG_NONFOREST.has(k)) return { native: true, forest: false, agro: false };
  if (ARG_AGRO.has(k)) return { native: false, forest: false, agro: true };
  return NONE;
}

// ── aggregation ──────────────────────────────────────────────────────────────

export interface YearAgg { total: number; native: number; forest: number; agro: number }
export interface StateAgg { slug: string; name: string; rawName: string; years: Map<number, YearAgg> }
export interface InitiativeAgg { iso3: MapbiomasIso3; states: Map<string, StateAgg>; unresolved: string[]; warnings: string[] }

function num(v: unknown): number | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function addTo(years: Map<number, YearAgg>, year: number, ha: number, f: ClassFlags): void {
  const a = years.get(year) ?? { total: 0, native: 0, forest: 0, agro: 0 };
  a.total += ha;
  if (f.native) a.native += ha;
  if (f.forest) a.forest += ha;
  if (f.agro) a.agro += ha;
  years.set(year, a);
}

/**
 * Aggregate a MapBiomas long "COVERAGE" table (BRA/CHL layout). Columns are
 * located by header name, so column reordering upstream is harmless; a missing
 * required column returns an empty aggregate with a warning.
 */
export function aggregateLongTable(
  iso3: MapbiomasIso3,
  grid: string[][],
  opts: { stateCol: string; classify: (l0: string, l1: string) => ClassFlags },
): InitiativeAgg {
  const out: InitiativeAgg = { iso3, states: new Map(), unresolved: [], warnings: [] };
  const header = (grid[0] ?? []).map((h) => String(h ?? "").trim());
  const si = header.indexOf(opts.stateCol);
  const l0 = header.indexOf("class_level_0");
  const l1 = header.indexOf("class_level_1");
  const yearCols: Array<[number, number]> = [];
  header.forEach((h, i) => { const m = h.match(/^y((?:19|20)\d{2})$/); if (m) yearCols.push([i, +m[1]]); });
  if (si < 0 || l0 < 0 || l1 < 0 || yearCols.length < 2) {
    out.warnings.push(`${iso3}: unexpected header (state=${si} l0=${l0} l1=${l1} years=${yearCols.length})`);
    return out;
  }
  const unresolved = new Set<string>();
  for (const row of grid.slice(1)) {
    if (!row) continue;
    const raw = String(row[si] ?? "").trim();
    if (!raw) continue; // sparse/blank rows in the CHL sheet
    const unit = resolveAdm1(iso3, raw);
    if (!unit) { unresolved.add(raw); continue; }
    const flags = opts.classify(String(row[l0] ?? ""), String(row[l1] ?? ""));
    let st = out.states.get(unit.slug);
    if (!st) { st = { slug: unit.slug, name: unit.name, rawName: raw, years: new Map() }; out.states.set(unit.slug, st); }
    for (const [ci, year] of yearCols) {
      const ha = num(row[ci]);
      if (ha == null || ha < 0) continue; // blank = no observation; never imputed
      addTo(st.years, year, ha, flags);
    }
  }
  out.unresolved = [...unresolved];
  return out;
}

/** Row value for the "Total" line of an ARG "<Provincia> Cob" sheet (ha), or null. */
export function argCobTotal(cob: string[][]): number | null {
  for (const r of cob) if (String(r?.[0] ?? "").trim().toLowerCase() === "total") return num(r?.[1]);
  return null;
}

/**
 * Aggregate the ARG per-province workbook. `sheets` maps each province display
 * name to its Hist grid (+ Cob grid for the completeness proof). A province
 * whose Hist rows do not sum to the Cob "Total" for the last year (0.5 %
 * tolerance), or that carries an unknown class leaf, is dropped with a warning:
 * a partial class list would silently bias every share.
 */
export function aggregateArgProvinces(
  sheets: Array<{ province: string; hist: string[][]; cob: string[][] }>,
): InitiativeAgg {
  const out: InitiativeAgg = { iso3: "ARG", states: new Map(), unresolved: [], warnings: [] };
  for (const { province, hist, cob } of sheets) {
    const unit = resolveAdm1("ARG", province);
    if (!unit) { out.unresolved.push(province); continue; }
    const header = hist[0] ?? [];
    const yearCols: Array<[number, number]> = [];
    header.forEach((h, i) => { const m = String(h ?? "").trim().match(/^((?:19|20)\d{2})$/); if (m) yearCols.push([i, +m[1]]); });
    if (yearCols.length < 2) { out.warnings.push(`ARG ${province}: Hist sheet has no year header`); continue; }
    const years = new Map<number, YearAgg>();
    let unknown = "";
    for (const row of hist.slice(1)) {
      const leaf = String(row?.[0] ?? "").trim();
      if (!leaf) continue;
      if (!ARG_KNOWN_LEAVES.has(normLeaf(leaf))) { unknown = leaf; break; }
      const flags = classifyArg(leaf);
      for (const [ci, year] of yearCols) {
        const ha = num(row[ci]);
        if (ha == null || ha < 0) continue;
        addTo(years, year, ha, flags);
      }
    }
    if (unknown) { out.warnings.push(`ARG ${province}: unknown class leaf "${unknown}", province dropped`); continue; }
    const lastYear = Math.max(...yearCols.map(([, y]) => y));
    const cobTotal = argCobTotal(cob);
    const histTotal = years.get(lastYear)?.total ?? 0;
    if (cobTotal == null || cobTotal <= 0 || Math.abs(histTotal - cobTotal) / cobTotal > 0.005) {
      out.warnings.push(`ARG ${province}: Hist ${lastYear} total ${Math.round(histTotal)} ha != Cob total ${cobTotal} ha, province dropped`);
      continue;
    }
    out.states.set(unit.slug, { slug: unit.slug, name: unit.name, rawName: province, years });
  }
  return out;
}

/** Sum every state of an aggregate into a national YearAgg series. */
export function nationalAgg(agg: InitiativeAgg): Map<number, YearAgg> {
  const nat = new Map<number, YearAgg>();
  for (const st of agg.states.values()) {
    for (const [y, a] of st.years) {
      const n = nat.get(y) ?? { total: 0, native: 0, forest: 0, agro: 0 };
      n.total += a.total; n.native += a.native; n.forest += a.forest; n.agro += a.agro;
      nat.set(y, n);
    }
  }
  return nat;
}

// ── series + cells ───────────────────────────────────────────────────────────

export interface Pt { year: number; value: number }
export type MetricKey = "native_share" | "forest_share" | "forest_ha" | "agro_share";

export const MAPBIOMAS_METRICS: Record<MetricKey, { label_es: string; label_en: string; unit: string }> = {
  native_share: { label_es: "Cobertura de vegetación nativa (% del territorio)", label_en: "Native vegetation cover (% of territory)", unit: "%" },
  forest_share: { label_es: "Cobertura forestal (% del territorio)", label_en: "Forest cover (% of territory)", unit: "%" },
  forest_ha: { label_es: "Superficie de bosque (hectáreas)", label_en: "Forest area (hectares)", unit: "ha" },
  agro_share: { label_es: "Uso agropecuario (% del territorio)", label_en: "Agricultural land use (% of territory)", unit: "%" },
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Year-sorted series for one metric. Years with total <= 0 are dropped, not zero-filled. */
export function metricSeries(years: Map<number, YearAgg>, metric: MetricKey): Pt[] {
  const out: Pt[] = [];
  for (const [year, a] of years) {
    if (!(a.total > 0)) continue;
    let v: number;
    switch (metric) {
      case "native_share": v = r2((a.native / a.total) * 100); break;
      case "forest_share": v = r2((a.forest / a.total) * 100); break;
      case "forest_ha": v = Math.round(a.forest); break;
      case "agro_share": v = r2((a.agro / a.total) * 100); break;
    }
    out.push({ year, value: v });
  }
  return out.sort((x, y) => x.year - y.year);
}

export function citationIdFor(iso3: MapbiomasIso3, slug: string, lastYear: number): string {
  return `mapbiomas-lulc-${iso3.toLowerCase()}-${slug}-${lastYear}`;
}

export function sourceNameFor(ini: MapbiomasInitiative): string {
  return `${ini.initiative} · ${ini.collection} (estadísticas de cobertura y uso del suelo)`;
}

/**
 * Disclosure when MapBiomas' own unit polygon differs from the geoBoundaries
 * unit the map draws by more than 20 % (e.g. ARG Tierra del Fuego, where the
 * MapBiomas province includes island territory the geoBoundaries polygon does
 * not). The shares stay MapBiomas' figures for its own delimitation.
 */
export function areaMismatchNote(totalHa: number, canonicalAreaKm2?: number): string {
  if (!canonicalAreaKm2 || !(totalHa > 0)) return "";
  const km2 = totalHa / 100;
  const ratio = km2 / canonicalAreaKm2;
  if (ratio >= 0.8 && ratio <= 1.2) return "";
  const fmt = (n: number) => Math.round(n).toLocaleString("es-419");
  return ` Nota de delimitación: la unidad de MapBiomas cubre ${fmt(km2)} km², frente a ${fmt(canonicalAreaKm2)} km² de la unidad dibujada en el mapa; los porcentajes corresponden a la delimitación de MapBiomas.`;
}

function cagr(a: number, b: number, yrs: number): number {
  if (yrs <= 0 || a <= 0) return 0;
  return r1((Math.pow(b / a, 1 / yrs) - 1) * 100);
}

export interface SeriesCell {
  parameter: "medio-ambiente-clima";
  geography_iso: MapbiomasIso3;
  state_slug: string;
  state_name: string;
  metric_label_es: string;
  metric_label_en: string;
  unit: string;
  source: string;
  source_url: string;
  citation_id: string;
  coverage: "primary";
  confidence: "high";
  first_year: number;
  last_year: number;
  state_first: number;
  state_last: number;
  state_cagr_pct: number;
  national_first: number | null;
  national_last: number | null;
  national_series: Pt[];
  state_series: Pt[];
  delta_series: Pt[];
  detail: Array<{ col: MetricKey; label_es: string; label_en: string; unit: string; series: Pt[] }>;
  notes_es: string;
  provenance: "cited";
  generated_at: string;
  vintage_year: number;
}

export interface CitationRecord {
  id: string;
  source: string;
  title: string;
  url: string;
  retrieved_at: string;
  year: number;
  note: string;
}

/**
 * Build one adm1-series cell (headline = native vegetation share; forest share,
 * forest ha and agro share ride in detail[]) plus its citation. Returns null
 * when the state has fewer than 2 observed years (no series to show).
 */
export function buildCell(
  ini: MapbiomasInitiative,
  st: StateAgg,
  national: Map<number, YearAgg>,
  now: string,
  canonicalAreaKm2?: number,
): { cell: SeriesCell; citation: CitationRecord } | null {
  const stateSeries = metricSeries(st.years, "native_share");
  if (stateSeries.length < 2) return null;
  const natSeriesAll = metricSeries(national, "native_share");
  const natByYear = new Map(natSeriesAll.map((p) => [p.year, p.value]));
  const nationalSeries: Pt[] = [];
  const deltaSeries: Pt[] = [];
  for (const p of stateSeries) {
    const nv = natByYear.get(p.year);
    if (nv == null || nv <= 0) continue;
    nationalSeries.push({ year: p.year, value: nv });
    deltaSeries.push({ year: p.year, value: r1(((p.value - nv) / nv) * 100) });
  }
  const first = stateSeries[0]!;
  const last = stateSeries[stateSeries.length - 1]!;
  const citationId = citationIdFor(ini.iso3, st.slug, last.year);
  const source = sourceNameFor(ini);
  const m = MAPBIOMAS_METRICS.native_share;
  const detail = (["forest_share", "forest_ha", "agro_share"] as MetricKey[]).map((col) => ({
    col, ...MAPBIOMAS_METRICS[col], series: metricSeries(st.years, col),
  }));
  const method =
    "Vegetación nativa = formaciones naturales boscosas y no boscosas; bosque = formaciones boscosas naturales; " +
    "agropecuario = cultivos, pasturas, silvicultura y mosaico de usos; denominador = superficie total mapeada de la unidad (todas las clases, incluida agua). " +
    "Suma de hectáreas del archivo oficial, sin interpolación.";
  const areaNote = areaMismatchNote(st.years.get(last.year)?.total ?? 0, canonicalAreaKm2);
  const cell: SeriesCell = {
    parameter: "medio-ambiente-clima",
    geography_iso: ini.iso3,
    state_slug: st.slug,
    state_name: st.name,
    metric_label_es: m.label_es,
    metric_label_en: m.label_en,
    unit: m.unit,
    source,
    source_url: ini.fileUrl,
    citation_id: citationId,
    coverage: "primary",
    confidence: "high",
    first_year: first.year,
    last_year: last.year,
    state_first: first.value,
    state_last: last.value,
    state_cagr_pct: cagr(first.value, last.value, last.year - first.year),
    national_first: nationalSeries[0]?.value ?? null,
    national_last: nationalSeries[nationalSeries.length - 1]?.value ?? null,
    national_series: nationalSeries,
    state_series: stateSeries,
    delta_series: deltaSeries,
    detail,
    notes_es: `${m.label_es}, ${st.name} (${ini.iso3}), serie ${first.year}·${last.year}. Fuente: ${source}. ${method}${areaNote}`,
    provenance: "cited",
    generated_at: now,
    vintage_year: last.year,
  };
  const citation: CitationRecord = {
    id: citationId,
    source,
    title: `Cobertura y uso del suelo · ${st.name} (${ini.iso3}), ${first.year}·${last.year} (${ini.initiative}, ${ini.collection})`,
    url: ini.fileUrl,
    retrieved_at: now,
    year: last.year,
    note:
      `Proyecto ${ini.initiative} · ${ini.collection} de la serie anual de mapas de cobertura y uso del suelo, ` +
      `accedido el ${now.slice(0, 10)} a través del enlace indicado. Unidad fuente: "${st.rawName}". ${method}${areaNote} Licencia CC BY 4.0.`,
  };
  return { cell, citation };
}

// ── fetch layer ──────────────────────────────────────────────────────────────

/**
 * Download to a temp file and prove the bytes are complete: the body length
 * must equal Content-Length (when sent) and the archive directory must list.
 * A truncated 48 MB CHL transfer was observed on 2026-09-30; downloadTemp()
 * alone would have accepted it. null on any failure, never throws.
 */
export async function downloadVerified(url: string, ext: string, timeoutMs = 300_000): Promise<string | null> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA }, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) { console.warn(`  mapbiomas: ${url} -> HTTP ${res.status}`); return null; }
      const buf = Buffer.from(await res.arrayBuffer());
      const expected = Number(res.headers.get("content-length") ?? "");
      if (Number.isFinite(expected) && expected > 0 && buf.byteLength !== expected) {
        console.warn(`  mapbiomas: truncated ${buf.byteLength}/${expected} bytes (attempt ${attempt})`);
        continue;
      }
      const p = path.join(tmpdir(), `futuros-mapbiomas-${sha1(url)}.${ext}`);
      writeFileSync(p, buf);
      if (zipList(p).length === 0) { console.warn(`  mapbiomas: not a readable archive (attempt ${attempt})`); continue; }
      return p;
    } catch (e) {
      console.warn(`  mapbiomas: fetch failed (attempt ${attempt}): ${(e as Error).message}`);
    }
  }
  return null;
}

/** Fetch the landing page and report any newer-vintage hrefs (empty = pin is current, null = page unreachable). */
export async function checkVintage(ini: MapbiomasInitiative): Promise<string[] | null> {
  try {
    const res = await fetch(ini.landingUrl, { headers: { "User-Agent": BROWSER_UA }, redirect: "follow", signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return null;
    return newerVintageHrefs(ini, await res.text());
  } catch { return null; }
}

/** Download + parse one initiative. Returns null when the file is unreachable or unreadable. */
export async function loadInitiative(iso3: MapbiomasIso3): Promise<InitiativeAgg | null> {
  const ini = MAPBIOMAS_INITIATIVES[iso3];
  const file = await downloadVerified(ini.fileUrl, ini.kind);
  if (!file) return null;
  if (iso3 === "BRA") {
    return aggregateLongTable("BRA", xlsxSheet(file, "COVERAGE_11"), { stateCol: "state", classify: classifyBra });
  }
  if (iso3 === "CHL") {
    return aggregateLongTable("CHL", xlsxSheet(file, "COVERAGE"), { stateCol: "territory_level_2", classify: classifyChl });
  }
  const member = zipList(file).find((m) => /\.xlsx$/i.test(m));
  const inner = member ? unzipMemberToTemp(file, member) : null;
  if (!inner) { console.warn("  mapbiomas ARG: no xlsx inside the zip"); return null; }
  const names = xlsxSheetNames(inner);
  const sheets = names
    .filter((n) => / Hist$/.test(n))
    .map((n) => {
      const province = n.replace(/ Hist$/, "");
      return { province, hist: xlsxSheet(inner, n), cob: names.includes(`${province} Cob`) ? xlsxSheet(inner, `${province} Cob`) : [] };
    });
  return aggregateArgProvinces(sheets);
}
