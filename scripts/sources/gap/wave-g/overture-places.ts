/**
 * Overture Maps · Places counts per country (density proxy, NOT a firm census).
 *
 * Source: Overture Maps Foundation, Places theme, monthly GeoParquet releases on
 * anonymous S3 (s3://overturemaps-us-west-2/release/<id>/theme=places/type=place/).
 * License: CC0 1.0 for the Places theme (docs.overturemaps.org/attribution,
 * checked 2026-09-30). Redistribution of aggregates is unrestricted.
 *
 * The scan is too heavy for the prebuild (DuckDB + httpfs over tens of GB), so it
 * is baked OFFLINE by `python3 scripts/sources/gap/wave-g/bake-overture-places.py` into the committed
 * aggregate `data/overture-places.json` (SESNSP / VIIRS pattern). This adapter
 * only reads that JSON: zero network, safe in tests.
 *
 * Honesty contract:
 *   - Values are counts of places mapped by the source's contributors (Meta,
 *     Microsoft, Foursquare, ...) whose first address carries the country ISO2.
 *     Mapping coverage varies a lot by country, so every indicator is
 *     good_direction "neutral" (never enters the composite) and labelled
 *     "registrados en Overture".
 *   - Each release is a snapshot of the present, no back history exists. One
 *     point per calendar year (latest release of that year), `minPoints: 1`.
 *     Monthly re-bakes append snapshots; nothing is interpolated.
 *   - Per-capita uses the WDI SP.POP.TOTL value stored IN the snapshot (year kept),
 *     never a value fetched at ingest time. A country without a population row or
 *     with a zero count is dropped, not imputed.
 *   - "Digital presence" (website OR social link) was probed and rejected: ~99% of
 *     records carry a social link by construction of the Meta feed, so the share
 *     measures the source mix, not firms. Only the website-only share is kept.
 *   - Coverage floor: indicator skipped below 8 countries.
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  ISO3_COUNTRIES,
  toSeries,
} from "../../lib";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const OVERTURE_SNAPSHOT_PATH = path.join(HERE, "data/overture-places.json");

export const OVERTURE_URL_ROOT = "https://docs.overturemaps.org/guides/places/";

/** Country centroid-ish view (national capital) for the Overture Explorer deep link. */
const VIEW: Record<string, [number, number, number]> = {
  ARG: [5, -34.6, -58.38], BLZ: [8, 17.25, -88.77], BOL: [6, -16.5, -68.15],
  BRA: [5, -15.79, -47.88], CHL: [5, -33.45, -70.67], COL: [6, 4.71, -74.07],
  CRI: [8, 9.93, -84.09], CUB: [7, 23.13, -82.38], DOM: [8, 18.49, -69.93],
  ECU: [7, -0.18, -78.47], GTM: [8, 14.63, -90.51], GUY: [7, 6.8, -58.16],
  HND: [8, 14.08, -87.21], HTI: [8, 18.54, -72.34], JAM: [9, 17.97, -76.79],
  MEX: [5, 19.43, -99.13], NIC: [8, 12.14, -86.25], PAN: [8, 8.98, -79.52],
  PER: [6, -12.05, -77.04], PRY: [7, -25.28, -57.64], SLV: [9, 13.69, -89.19],
  SUR: [7, 5.85, -55.2], TTO: [9, 10.65, -61.52], URY: [7, -34.9, -56.16],
  VEN: [6, 10.49, -66.88],
};

/** Per-country Overture Explorer view (places layer), strictly more specific than url_root. */
export function overtureCountryUrl(iso3: string): string {
  const v = VIEW[iso3];
  if (!v) return "https://explore.overturemaps.org/";
  return `https://explore.overturemaps.org/#${v[0]}/${v[1]}/${v[2]}`;
}

export interface OvertureCounts {
  total: number;
  with_website?: number;
  health_care?: number;
  education?: number;
  community_and_government?: number;
  [k: string]: number | undefined;
}

export interface OvertureSnapshot {
  release: string;
  year: number;
  population: Record<string, { value: number; year: number }>;
  counts: Record<string, OvertureCounts>;
}

export interface OvertureDoc {
  snapshots: OvertureSnapshot[];
}

type Metric =
  | { kind: "per_capita"; field: keyof OvertureCounts; per: number }
  | { kind: "share"; field: keyof OvertureCounts };

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** Pure: one metric value for one country in one snapshot, or null (never imputed). */
export function metricValue(snap: OvertureSnapshot, iso3: string, m: Metric): number | null {
  const c = snap.counts[iso3];
  if (!c || !(c.total > 0)) return null;
  const num = c[m.field as string];
  if (typeof num !== "number" || !Number.isFinite(num) || num < 0) return null;
  if (m.kind === "share") return round((100 * num) / c.total, 2);
  const pop = snap.population[iso3]?.value;
  if (!pop || !(pop > 0)) return null;
  if (num === 0) return null; // zero mapped places = coverage gap, not a measured zero
  return round((m.per * num) / pop, 2);
}

/**
 * Pure: series per country for one metric. Keeps the LATEST release of each
 * calendar year; drops non-Futuros ISO3 codes; enforces minPoints.
 */
export function seriesFromSnapshots(
  doc: OvertureDoc,
  m: Metric,
  minPoints = 1,
): Map<string, SeriesPoint[]> {
  const byYear = new Map<number, OvertureSnapshot>();
  for (const s of [...(doc.snapshots ?? [])].sort((a, b) => a.release.localeCompare(b.release))) {
    if (Number.isInteger(s.year)) byYear.set(s.year, s);
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const iso of ISO3_COUNTRIES) {
    const pts: Array<{ year: number; value: number | null }> = [];
    for (const [year, snap] of byYear) pts.push({ year, value: metricValue(snap, iso, m) });
    const series = toSeries(pts);
    if (series.length >= minPoints) out.set(iso, series);
  }
  return out;
}

const BASE: Omit<IndicatorSpec, "id" | "label_es" | "label_en" | "unit" | "pillars" | "citation_prefix"> = {
  good_direction: "neutral",
  source_key: "OVERTURE",
  source_name: "Overture Maps Foundation · Places",
  source_url: overtureCountryUrl,
  minPoints: 1,
};

const PICKS: Array<{ metric: Metric; spec: IndicatorSpec }> = [
  {
    metric: { kind: "per_capita", field: "total", per: 1_000 },
    spec: {
      ...BASE,
      id: "overture_places_per_1k",
      label_es: "Establecimientos (POI) registrados en Overture por 1.000 habitantes",
      label_en: "Places (POI) mapped in Overture per 1,000 inhabitants",
      unit: "lugares por 1.000 hab.",
      pillars: ["trabajo-economia"],
      citation_prefix: "overture-places-total",
    },
  },
  {
    metric: { kind: "per_capita", field: "health_care", per: 100_000 },
    spec: {
      ...BASE,
      id: "overture_health_places_per_100k",
      label_es: "Establecimientos de salud registrados en Overture por 100.000 habitantes",
      label_en: "Health-care places mapped in Overture per 100,000 inhabitants",
      unit: "lugares por 100.000 hab.",
      pillars: ["salud"],
      citation_prefix: "overture-places-health",
    },
  },
  {
    metric: { kind: "per_capita", field: "education", per: 100_000 },
    spec: {
      ...BASE,
      id: "overture_education_places_per_100k",
      label_es: "Establecimientos educativos registrados en Overture por 100.000 habitantes",
      label_en: "Education places mapped in Overture per 100,000 inhabitants",
      unit: "lugares por 100.000 hab.",
      pillars: ["educacion"],
      citation_prefix: "overture-places-edu",
    },
  },
  {
    metric: { kind: "per_capita", field: "community_and_government", per: 100_000 },
    spec: {
      ...BASE,
      id: "overture_gov_places_per_100k",
      label_es: "Oficinas comunitarias y de gobierno registradas en Overture por 100.000 habitantes",
      label_en: "Community and government places mapped in Overture per 100,000 inhabitants",
      unit: "lugares por 100.000 hab.",
      pillars: ["gobernanza-democratica"],
      citation_prefix: "overture-places-gov",
    },
  },
  {
    metric: { kind: "share", field: "with_website" },
    spec: {
      ...BASE,
      id: "overture_places_website_pct",
      label_es: "Porcentaje de establecimientos registrados en Overture con sitio web",
      label_en: "Share of Overture-mapped places with a website",
      unit: "%",
      pillars: ["innovacion-soberania-tecnologica"],
      citation_prefix: "overture-places-web",
    },
  },
];

export const OVERTURE_INDICATOR_IDS = PICKS.map((p) => p.spec.id);
export const OVERTURE_CITATION_PREFIXES = PICKS.map((p) => p.spec.citation_prefix);

/** Pure: all indicators from a parsed doc (applies the 8-country floor). */
export function indicatorsFromDoc(doc: OvertureDoc): IndicatorData[] {
  const out: IndicatorData[] = [];
  for (const p of PICKS) {
    const byCountry = seriesFromSnapshots(doc, p.metric, p.spec.minPoints ?? 1);
    if (byCountry.size < 8) {
      console.warn(`  [overture-places] ${p.spec.id}: only ${byCountry.size} countries · skipped`);
      continue;
    }
    out.push({ spec: p.spec, byCountry });
  }
  return out;
}

export const adapterOverturePlaces: Adapter = {
  name: "Overture Maps Places (country counts)",
  run: async () => {
    if (!existsSync(OVERTURE_SNAPSHOT_PATH)) {
      console.warn("  [overture-places] missing snapshot JSON · run scripts/sources/gap/wave-g/bake-overture-places.py");
      return [];
    }
    let doc: OvertureDoc;
    try {
      doc = JSON.parse(readFileSync(OVERTURE_SNAPSHOT_PATH, "utf8")) as OvertureDoc;
    } catch (e) {
      console.warn(`  [overture-places] unreadable snapshot: ${(e as Error).message}`);
      return [];
    }
    const out = indicatorsFromDoc(doc);
    const latest = [...(doc.snapshots ?? [])].sort((a, b) => a.release.localeCompare(b.release)).at(-1);
    console.log(
      `  [overture-places] release ${latest?.release ?? "?"} · ${out.length} indicators · ` +
        `${out[0]?.byCountry.size ?? 0} geos`,
    );
    return out;
  },
};
