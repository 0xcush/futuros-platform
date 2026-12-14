/**
 * OGDILAC → 32 cited series Futuros does not already ingest.
 *
 * Reads the pinned extract in public/data/ogdilac (no network). The country
 * sheet keeps every figure as OGDILAC prints it. These become pillar
 * indicators:
 *
 *   - DGI (code OCDE), native 0–1, gobernanza democrática.
 *   - GCI (code UIT), printed 0–1 restored ×100, gobernanza democrática.
 *   - NRI (code NRI), printed 0–1 restored ×100, infraestructura.
 *   - Five shares of enablers marked SI, one per checklist dimension.
 *     The single overall share is retired so the same list is not counted
 *     twice. Dated with the extract year.
 *   - 24 sub-scores of GAIR (6), ILIA (3), NRI (4), GCI (5) and DGI (6), each
 *     in the same pillars as its index and dated with its latest edition.
 *     GCI parts are 0–20 each and sum to the GCI total. GTMI and EGDI parts
 *     already have primary series and are not read here.
 *
 * The ×100 restore is the inverse of the radar OGDILAC prints. ILIA Uruguay
 * 2025 is the check: the sheet prints 0.6232 and CENIA publishes 62.32.
 * The same ficha says GCI, GAIR, NRI and ILIA share that treatment. This
 * adapter applies it to GCI and NRI only. GAIR, ILIA, EGDI and GTMI already
 * have a primary series, so their totals are not read here. Ranks, catalogue
 * counts, trust lists and IDB project counts do not become indicators.
 *
 * A printed value above 1.5 is dropped rather than scaled again. A country
 * with no row is omitted. Fewer than 8 geographies drops the indicator.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  ISO3_COUNTRIES, toSeries,
} from "../../lib";
import { fichaUrl, subindexLabel } from "../../../../src/lib/ogdilac-country";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const SHEET_DIR = path.join(ROOT, "public/data/ogdilac");

/** Same floor the composite uses before it falls back to min–max goalposts. */
export const OGDILAC_MIN_GEOS = 8;

/**
 * OGDILAC's radar prints publisher 0–100 scores divided by 100. A value above
 * this ceiling is already on the publisher scale (or garbage) and is dropped.
 */
export const OGDILAC_PRINT_CEILING = 1.5;

const ATLAS = new Set<string>(ISO3_COUNTRIES);

const SOURCE = "OGDILAC";

type Spec = Omit<IndicatorSpec, "source_url">;

const DGI: Spec = {
  id: "ogdilac_dgi",
  label_es: "Índice de Gobierno Digital OCDE-BID (DGI)",
  label_en: "OECD-IDB Digital Government Index (DGI)",
  unit: "índice 0–1",
  good_direction: "up",
  pillars: ["gobernanza-democratica"],
  source_key: "OGDILAC",
  source_name: SOURCE,
  citation_prefix: "ogdilac-dgi",
  minPoints: 1,
};

const GCI: Spec = {
  id: "ogdilac_gci",
  label_es: "Índice mundial de ciberseguridad UIT (GCI)",
  label_en: "ITU Global Cybersecurity Index (GCI)",
  unit: "índice 0–100",
  good_direction: "up",
  pillars: ["gobernanza-democratica"],
  source_key: "OGDILAC",
  source_name: SOURCE,
  citation_prefix: "ogdilac-gci",
  minPoints: 1,
};

const NRI: Spec = {
  id: "ogdilac_nri",
  label_es: "Índice de preparación para la red (NRI)",
  label_en: "Network Readiness Index (NRI)",
  unit: "índice 0–100",
  good_direction: "up",
  pillars: ["infraestructura"],
  source_key: "OGDILAC",
  source_name: SOURCE,
  citation_prefix: "ogdilac-nri",
  minPoints: 1,
};

/** Checklist dimensions, in catalog order. The overall share is not one of them. */
export const ENABLER_DIMENSIONS: Array<{
  id: number;
  spec: Spec;
}> = [
  {
    id: 1,
    spec: {
      id: "ogdilac_enabler_institucional",
      label_es: "Habilitadores en sí · gobernanza e institucionalidad (OGDILAC)",
      label_en: "Enablers marked yes · governance and institutions (OGDILAC)",
      unit: "%",
      good_direction: "up",
      pillars: ["gobernanza-democratica"],
      source_key: "OGDILAC",
      source_name: SOURCE,
      citation_prefix: "ogdilac-hab-inst",
      minPoints: 1,
    },
  },
  {
    id: 2,
    spec: {
      id: "ogdilac_enabler_norma",
      label_es: "Habilitadores en sí · marco normativo (OGDILAC)",
      label_en: "Enablers marked yes · legal framework (OGDILAC)",
      unit: "%",
      good_direction: "up",
      pillars: ["gobernanza-democratica"],
      source_key: "OGDILAC",
      source_name: SOURCE,
      citation_prefix: "ogdilac-hab-norma",
      minPoints: 1,
    },
  },
  {
    id: 3,
    spec: {
      id: "ogdilac_enabler_talento",
      label_es: "Habilitadores en sí · talento digital (OGDILAC)",
      label_en: "Enablers marked yes · digital talent (OGDILAC)",
      unit: "%",
      good_direction: "up",
      pillars: ["educacion"],
      source_key: "OGDILAC",
      source_name: SOURCE,
      citation_prefix: "ogdilac-hab-talento",
      minPoints: 1,
    },
  },
  {
    id: 4,
    spec: {
      id: "ogdilac_enabler_infra",
      label_es: "Habilitadores en sí · infraestructura digital (OGDILAC)",
      label_en: "Enablers marked yes · digital infrastructure (OGDILAC)",
      unit: "%",
      good_direction: "up",
      pillars: ["infraestructura"],
      source_key: "OGDILAC",
      source_name: SOURCE,
      citation_prefix: "ogdilac-hab-infra",
      minPoints: 1,
    },
  },
  {
    id: 5,
    spec: {
      id: "ogdilac_enabler_servicios",
      label_es: "Habilitadores en sí · servicios digitales (OGDILAC)",
      label_en: "Enablers marked yes · digital services (OGDILAC)",
      unit: "%",
      good_direction: "up",
      pillars: ["gobernanza-democratica"],
      source_key: "OGDILAC",
      source_name: SOURCE,
      citation_prefix: "ogdilac-hab-serv",
      minPoints: 1,
    },
  },
];

const GOB = "gobernanza-democratica";
const INNOV = "innovacion-soberania-tecnologica";

/** Index code on the sheet → how its sub-scores enter. Same pillars as the parent. */
const SUB_PARENTS: Record<string, {
  slug: string; short: string; times100: boolean; unit: string; pillars: string[]; columns: string[];
}> = {
  GAIR: {
    slug: "gair", short: "GAIR", times100: true, unit: "índice 0–100", pillars: [GOB, INNOV],
    columns: ["pub_adopt", "policy_cap", "dev_diff", "governance", "ai_infra", "resilience"],
  },
  ILIA: {
    slug: "ilia", short: "ILIA", times100: true, unit: "índice 0–100", pillars: [GOB, INNOV],
    columns: ["factores_habilitantes", "investigacion_desarrollo_adopcion", "gobernanza"],
  },
  NRI: {
    slug: "nri", short: "NRI", times100: true, unit: "índice 0–100", pillars: ["infraestructura"],
    columns: ["technology", "people", "governance", "impact"],
  },
  UIT: {
    slug: "gci", short: "GCI", times100: true, unit: "índice 0–20", pillars: [GOB],
    columns: ["legal_measures", "technical_measures", "organizational_measures", "capacity_development", "cooperation_measures"],
  },
  OCDE: {
    slug: "dgi", short: "DGI", times100: false, unit: "índice 0–1", pillars: [GOB],
    columns: ["digital_by_design", "data_driven_public_sector", "goverment_as_platform", "open_by_default", "user_driven", "proactiveness"],
  },
};

export interface SubScoreDef {
  code: string;
  column: string;
  times100: boolean;
  id: string;
  spec: Spec;
}

/** The 24 sub-scores that enter the pillars. An unlisted column is ignored. */
export const SUBSCORES: SubScoreDef[] = Object.entries(SUB_PARENTS).flatMap(([code, p]) =>
  p.columns.map((column) => {
    const id = `ogdilac_${p.slug}_${column}`;
    return {
      code,
      column,
      times100: p.times100,
      id,
      spec: {
        id,
        label_es: `${p.short} · ${subindexLabel(column, "es")} (OGDILAC)`,
        label_en: `${p.short} · ${subindexLabel(column, "en")} (OGDILAC)`,
        unit: p.unit,
        good_direction: "up",
        pillars: [...p.pillars],
        source_key: "OGDILAC",
        source_name: SOURCE,
        citation_prefix: `ogdilac-sub-${p.slug}-${column.replace(/_/g, "-")}`,
        minPoints: 1,
      },
    };
  }),
);

/** Kept only so a re-ingest drops the retired overall share from the cache. */
const RETIRED_OVERALL: Spec = {
  id: "ogdilac_enabler_yes_share",
  label_es: "Habilitadores digitales en sí (OGDILAC)",
  label_en: "Digital enablers marked yes (OGDILAC)",
  unit: "%",
  good_direction: "up",
  pillars: ["gobernanza-democratica"],
  source_key: "OGDILAC",
  source_name: SOURCE,
  citation_prefix: "ogdilac-habilitadores",
  minPoints: 1,
};

export interface OgdilacIndicatorSheet {
  iso3: string;
  retrieved_at?: string;
  indices?: {
    code: string;
    series?: { year: number; value: number }[];
    latest?: { year: number; subs?: { column: string; value: number }[] };
  }[];
  enablers?: { id?: number; status?: string }[];
}

export interface OgdilacDimensionCatalog {
  enablers: { id: number; dimension_id: number }[];
}

function printedPoint(year: number, value: number, times100: boolean): SeriesPoint | null {
  if (!Number.isFinite(year) || !Number.isFinite(value)) return null;
  if (value < 0 || value > OGDILAC_PRINT_CEILING) return null;
  return { year, value: times100 ? value * 100 : value };
}

function indexSeries(
  sheet: OgdilacIndicatorSheet,
  code: string,
  times100: boolean,
): SeriesPoint[] {
  const index = sheet.indices?.find((i) => i.code === code);
  if (!index?.series) return [];
  const points: SeriesPoint[] = [];
  for (const point of index.series) {
    const kept = printedPoint(point.year, point.value, times100);
    if (kept) points.push(kept);
  }
  return toSeries(points);
}

/** One point: the latest edition's sub-score. OGDILAC publishes no sub-score history. */
export function subscoreSeries(
  sheet: OgdilacIndicatorSheet,
  code: string,
  column: string,
  times100: boolean,
): SeriesPoint[] {
  const latest = sheet.indices?.find((i) => i.code === code)?.latest;
  const sub = latest?.subs?.find((s) => s.column === column);
  if (!latest || !sub) return [];
  const kept = printedPoint(latest.year, sub.value, times100);
  return kept ? [kept] : [];
}

function extractYear(retrievedAt: string | undefined): number | null {
  const match = /^(\d{4})-\d{2}-\d{2}$/.exec(retrievedAt ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  return Number.isFinite(year) ? year : null;
}

/**
 * SI / dimension length, as a percent. The denominator is the catalog size
 * of that dimension, so a missing cell is not a yes. Status vocabulary is exact.
 */
export function dimensionYesShare(
  sheet: OgdilacIndicatorSheet,
  enablerIds: number[],
): SeriesPoint[] {
  if (!enablerIds.length || !sheet.enablers) return [];
  const year = extractYear(sheet.retrieved_at);
  if (year == null) return [];
  const byId = new Map(sheet.enablers.map((cell) => [cell.id, cell.status]));
  const yes = enablerIds.filter((id) => byId.get(id) === "SI").length;
  return [{ year, value: (yes / enablerIds.length) * 100 }];
}

function withUrl(spec: Spec): IndicatorSpec {
  return { ...spec, source_url: fichaUrl };
}

/**
 * Pure parse. Emits an indicator only when at least OGDILAC_MIN_GEOS atlas
 * countries have a series. Reads GAIR and ILIA sub-scores only, never their
 * totals, and nothing from EGDI or GTMI.
 */
export function indicatorsFromSheets(
  sheets: OgdilacIndicatorSheet[],
  catalog: OgdilacDimensionCatalog,
): IndicatorData[] {
  const dimensionIds = ENABLER_DIMENSIONS.map((dim) =>
    catalog.enablers.filter((e) => e.dimension_id === dim.id).map((e) => e.id),
  );
  const buckets: { spec: Spec; byCountry: Map<string, SeriesPoint[]> }[] = [
    { spec: DGI, byCountry: new Map() },
    { spec: GCI, byCountry: new Map() },
    { spec: NRI, byCountry: new Map() },
    ...ENABLER_DIMENSIONS.map((dim) => ({ spec: dim.spec, byCountry: new Map<string, SeriesPoint[]>() })),
    ...SUBSCORES.map((d) => ({ spec: d.spec, byCountry: new Map<string, SeriesPoint[]>() })),
  ];

  for (const sheet of sheets) {
    const iso = (sheet.iso3 || "").trim().toUpperCase();
    if (!ATLAS.has(iso)) continue;
    const series = [
      indexSeries(sheet, "OCDE", false),
      indexSeries(sheet, "UIT", true),
      indexSeries(sheet, "NRI", true),
      ...dimensionIds.map((ids) => dimensionYesShare(sheet, ids)),
      ...SUBSCORES.map((d) => subscoreSeries(sheet, d.code, d.column, d.times100)),
    ];
    series.forEach((points, i) => {
      if (points.length) buckets[i].byCountry.set(iso, points);
    });
  }

  return buckets
    .filter((bucket) => bucket.byCountry.size >= OGDILAC_MIN_GEOS)
    .map((bucket) => ({ spec: withUrl(bucket.spec), byCountry: bucket.byCountry }));
}

async function loadSheets(): Promise<OgdilacIndicatorSheet[]> {
  let names: string[];
  try {
    names = await fs.readdir(SHEET_DIR);
  } catch {
    return [];
  }
  const sheets: OgdilacIndicatorSheet[] = [];
  for (const name of names.sort()) {
    if (!/^[A-Z]{3}\.json$/.test(name)) continue;
    const raw = JSON.parse(await fs.readFile(path.join(SHEET_DIR, name), "utf8"));
    sheets.push(raw as OgdilacIndicatorSheet);
  }
  return sheets;
}

async function loadCatalog(): Promise<OgdilacDimensionCatalog> {
  const raw = JSON.parse(await fs.readFile(path.join(SHEET_DIR, "_catalog.json"), "utf8"));
  return raw as OgdilacDimensionCatalog;
}

export const adapterOgdilacIndicators: Adapter = {
  name: "OGDILAC indices (DGI, GCI, NRI, enablers, sub-scores)",
  async run() {
    const live = indicatorsFromSheets(await loadSheets(), await loadCatalog());
    // Empty series: ingest drops the retired overall share wherever it still sits.
    const retired: IndicatorData = { spec: withUrl(RETIRED_OVERALL), byCountry: new Map() };
    return [...live, retired];
  },
};
