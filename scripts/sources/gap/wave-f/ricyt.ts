/**
 * RICYT — Red de Indicadores de Ciencia y Tecnología Iberoamericana.
 *
 * Discovery (2026-09-12): Firecrawl scrape of the comparative SPA rendered
 * full country×year tables; the underlying machine surface is
 *   GET https://app.ricyt.org/api/comparative/ALL/{start},{end}/{INDICATOR}
 * (JS-rendered HTML has no SSR table — curl of comparative.html is empty of
 * values; Firecrawl / a browser is required to *see* the table, but ingest
 * should hit the JSON API directly so CI stays keyless and cheap).
 *
 * Values with unit PERCENTAGE arrive as fractions (0.0060 = 0.60%) and are
 * multiplied by 100 so they match UNESCO UIS / WB GERD % GDP conventions.
 * CINVPEA* are already in "per 1 000 labour force" units — leave as-is.
 *
 * Deep-link per figure: the comparative URL with the indicator id (exact
 * record the explorer shows for that series).
 */
import {
  ISO3_COUNTRIES,
  ISO3_TO_ISO2,
  type Adapter,
  type IndicatorData,
  type IndicatorSpec,
  type SeriesPoint,
  fetchJson,
  toSeries,
} from "../../lib";

const ISO2_TO_ISO3: Record<string, string> = Object.fromEntries(
  Object.entries(ISO3_TO_ISO2).map(([iso3, iso2]) => [iso2, iso3]),
);

const THIS_YEAR = new Date().getUTCFullYear();
const START_YEAR = 2000;

type RicytRow = {
  id: string;
  name_en?: string;
  name_es?: string;
  values?: Record<string, string>;
};
type RicytCountry = {
  id: string;
  name_en?: string;
  is_region?: boolean;
  rows: RicytRow[];
};
type RicytIndicator = {
  name_en?: string;
  name_es?: string;
  unit?: string;
  countries: RicytCountry[];
};
type RicytPayload = {
  indicators: RicytIndicator[];
};

const PICKS: Array<{
  code: string;
  /** Prefer this row id when an indicator has multiple rows (e.g. gender). */
  rowId?: string;
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  citation_prefix: string;
  /** Multiply raw API value (fractions → percent). */
  scale?: number;
}> = [
  {
    code: "GASTOxPBI",
    rowId: "ID",
    id: "ricyt_gerd_pct_gdp",
    label_es: "Gasto en I+D (% PIB) · RICYT",
    label_en: "R&D expenditure (% of GDP) · RICYT",
    unit: "% PIB",
    good_direction: "up",
    citation_prefix: "ricyt-gerd-gdp",
    scale: 100,
  },
  {
    code: "CINVPEA_EJC",
    id: "ricyt_researchers_per_1000_fte",
    label_es: "Investigadores I+D por 1.000 PEA (EJC) · RICYT",
    label_en: "R&D researchers per 1,000 labour force (FTE) · RICYT",
    unit: "por 1.000 PEA (EJC)",
    good_direction: "up",
    citation_prefix: "ricyt-res-fte",
  },
  {
    code: "PERSOPFGENPER",
    rowId: "INVF",
    id: "ricyt_female_researchers_pct",
    label_es: "Investigadoras (% del personal I+D, personas físicas) · RICYT",
    label_en: "Female researchers (% of R&D personnel, HC) · RICYT",
    unit: "%",
    good_direction: "up",
    citation_prefix: "ricyt-female-res",
    scale: 100,
  },
];

function recordUrl(code: string): string {
  return (
    `https://app.ricyt.org/ui/v3/comparative.html?indicator=${encodeURIComponent(code)}` +
    `&start_year=${START_YEAR}&end_year=${THIS_YEAR}`
  );
}

function apiUrl(code: string): string {
  return `https://app.ricyt.org/api/comparative/ALL/${START_YEAR},${THIS_YEAR}/${encodeURIComponent(code)}`;
}

function parseValue(raw: string, scale: number): number | null {
  const n = Number(String(raw).replace(",", ".").trim());
  if (!Number.isFinite(n)) return null;
  return n * scale;
}

/** Pure: JSON → byCountry map. Exported for unit tests. */
export function seriesFromRicytPayload(
  payload: RicytPayload | null,
  opts: { rowId?: string; scale?: number },
): Map<string, SeriesPoint[]> {
  const out = new Map<string, SeriesPoint[]>();
  if (!payload?.indicators?.length) return out;
  const scale = opts.scale ?? 1;
  const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);

  for (const country of payload.indicators[0].countries ?? []) {
    if (country.is_region) continue;
    const iso3 = ISO2_TO_ISO3[country.id];
    if (!iso3 || !ours.has(iso3)) continue;
    const rows = country.rows ?? [];
    const row = opts.rowId
      ? rows.find((r) => r.id === opts.rowId) ?? rows[0]
      : rows[0];
    if (!row?.values) continue;
    const pts: Array<{ year: number; value: number | null }> = [];
    for (const [y, raw] of Object.entries(row.values)) {
      const year = Number(y);
      if (!Number.isFinite(year)) continue;
      pts.push({ year, value: parseValue(raw, scale) });
    }
    const series = toSeries(pts);
    if (series.length >= 2) out.set(iso3, series);
  }
  return out;
}

export const adapterRicyt: Adapter = {
  name: "RICYT CyT comparative API",
  run: async () => {
    const out: IndicatorData[] = [];
    for (const pick of PICKS) {
      const json = await fetchJson<RicytPayload>(apiUrl(pick.code), { timeoutMs: 45_000 });
      const byCountry = seriesFromRicytPayload(json, {
        rowId: pick.rowId,
        scale: pick.scale ?? 1,
      });
      if (byCountry.size < 8) {
        console.warn(
          `  [ricyt] ${pick.id}: only ${byCountry.size} Futuros geos with ≥2 points — skipped`,
        );
        continue;
      }
      const newest = Math.max(
        ...[...byCountry.values()].flatMap((s) => s.map((p) => p.year)),
      );
      console.warn(
        `  [ricyt] ${pick.id}: ${byCountry.size} countries, newest vintage ${newest}`,
      );
      const spec: IndicatorSpec = {
        id: pick.id,
        label_es: pick.label_es,
        label_en: pick.label_en,
        unit: pick.unit,
        good_direction: pick.good_direction,
        pillars: ["innovacion-soberania-tecnologica"],
        source_key: "RICYT",
        source_name: "RICYT · Red de Indicadores de Ciencia y Tecnología Iberoamericana",
        citation_prefix: pick.citation_prefix,
        source_url: () => recordUrl(pick.code),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
