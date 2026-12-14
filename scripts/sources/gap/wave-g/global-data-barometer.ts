/**
 * Global Data Barometer 2024 (2nd edition) — NOT Oxford Insights GDB/GARI.
 *
 * Keyless open CSV (CC BY 4.0), verified 2026-09-11:
 *   https://storage.googleapis.com/gdb-2024-analysis/open_data_2nd_edition/gdb-2024-full-data.csv
 * Landing: https://globaldatabarometer.org/open-data/
 *
 * Contract (measured):
 *   - hierarchy_level "0" → one overall country score (`score`, 0–100).
 *   - hierarchy_level "1" → pillar rollups Governance / Capability / Availability
 *     (column `pillar`).
 *   - LAC coverage: 19 of 25 Futuros geos (missing CUB, GUY, HTI, NIC, SUR, VEN
 *     and any other absent rows). No imputation.
 *   - Single edition year → series [{ year: 2024, value }] with `minPoints: 1`
 *     (ingest default is 2; inventing a prior year is not allowed). Floor: ≥8 geos.
 *
 * Country pages on globaldatabarometer.org/country/<slug>/ 404 (2026-09-11).
 * Per-country survey CSVs exist under country_open_data/ with spaces→underscores
 * in the English country name (Argentina, Bolivia_(Plurinational_State_of), …).
 * Those URLs are strictly more specific than the open-data landing (`url_root`).
 *
 * source_key MUST be GDBAROMETER — `GDB` is already Oxford AI Readiness (honest gap).
 */
import {
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, parseCsv, toSeries,
} from "../../lib";

const ISO3 = new Set([
  "ARG", "BLZ", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU",
  "GTM", "GUY", "HND", "HTI", "JAM", "MEX", "NIC", "PAN", "PER", "PRY",
  "SLV", "SUR", "TTO", "URY", "VEN",
]);

const FULL_CSV =
  "https://storage.googleapis.com/gdb-2024-analysis/open_data_2nd_edition/gdb-2024-full-data.csv";

const COUNTRY_CSV_ROOT =
  "https://storage.googleapis.com/gdb-2024-analysis/open_data_2nd_edition/country_open_data";

/** English country names as published in the GDB 2024 full CSV `country` column. */
export const GDB_ISO3_TO_EN: Record<string, string> = {
  ARG: "Argentina",
  BLZ: "Belize",
  BOL: "Bolivia (Plurinational State of)",
  BRA: "Brazil",
  CHL: "Chile",
  COL: "Colombia",
  CRI: "Costa Rica",
  CUB: "Cuba",
  DOM: "Dominican Republic",
  ECU: "Ecuador",
  GTM: "Guatemala",
  GUY: "Guyana",
  HND: "Honduras",
  HTI: "Haiti",
  JAM: "Jamaica",
  MEX: "Mexico",
  NIC: "Nicaragua",
  PAN: "Panama",
  PER: "Peru",
  PRY: "Paraguay",
  SLV: "El Salvador",
  SUR: "Suriname",
  TTO: "Trinidad and Tobago",
  URY: "Uruguay",
  VEN: "Venezuela (Bolivarian Republic of)",
};

const VINTAGE_YEAR = 2024;

/** Spaces → underscores; parentheses kept (matches GCS object names). */
export function gdbCountrySurveyFile(englishName: string): string {
  return `gdb-2024-${englishName.replace(/ /g, "_")}-country-survey-data.csv`;
}

export function gdbCountryUrl(iso3: string): string {
  const name = GDB_ISO3_TO_EN[iso3];
  if (!name) return FULL_CSV;
  return `${COUNTRY_CSV_ROOT}/${gdbCountrySurveyFile(name)}`;
}

interface Pick {
  /** hierarchy_level filter. */
  level: "0" | "1";
  /** When level is "1", match this pillar name exactly. */
  pillar?: "Governance" | "Capability" | "Availability";
  spec: Omit<IndicatorSpec, "source_url">;
}

const PICKS: Pick[] = [
  {
    level: "0",
    spec: {
      id: "gdbarometer_overall",
      label_es: "Índice Global Data Barometer",
      label_en: "Global Data Barometer overall score",
      unit: "puntaje 0-100",
      good_direction: "up",
      pillars: ["gobernanza-democratica", "innovacion-soberania-tecnologica"],
      source_key: "GDBAROMETER",
      source_name: "Global Data Barometer 2024 (2nd edition)",
      citation_prefix: "gdbarometer-overall",
      minPoints: 1,
    },
  },
  {
    level: "1",
    pillar: "Governance",
    spec: {
      id: "gdbarometer_governance",
      label_es: "Global Data Barometer · gobernanza de datos",
      label_en: "Global Data Barometer · Governance pillar",
      unit: "puntaje 0-100",
      good_direction: "up",
      pillars: ["gobernanza-democratica"],
      source_key: "GDBAROMETER",
      source_name: "Global Data Barometer 2024 (2nd edition)",
      citation_prefix: "gdbarometer-gov",
      minPoints: 1,
    },
  },
  {
    level: "1",
    pillar: "Capability",
    spec: {
      id: "gdbarometer_capability",
      label_es: "Global Data Barometer · capacidad",
      label_en: "Global Data Barometer · Capability pillar",
      unit: "puntaje 0-100",
      good_direction: "up",
      pillars: ["innovacion-soberania-tecnologica", "gobernanza-democratica"],
      source_key: "GDBAROMETER",
      source_name: "Global Data Barometer 2024 (2nd edition)",
      citation_prefix: "gdbarometer-cap",
      minPoints: 1,
    },
  },
  {
    level: "1",
    pillar: "Availability",
    spec: {
      id: "gdbarometer_availability",
      label_es: "Global Data Barometer · disponibilidad",
      label_en: "Global Data Barometer · Availability pillar",
      unit: "puntaje 0-100",
      good_direction: "up",
      pillars: ["gobernanza-democratica", "infraestructura"],
      source_key: "GDBAROMETER",
      source_name: "Global Data Barometer 2024 (2nd edition)",
      citation_prefix: "gdbarometer-avail",
      minPoints: 1,
    },
  },
];

/** Pure parse helper for contract tests (no network). */
export function scoresFromGdbRows(
  rows: Array<Record<string, string>>,
  level: "0" | "1",
  pillar?: "Governance" | "Capability" | "Availability",
): Map<string, number> {
  // Pillar rows (level 1) are indicator-level scores. Last-row-wins keeps
  // whichever indicator the CSV listed last. When `wib` is present, roll the
  // pillar up as sum(score × wib) / sum(wib). Level 0 is already one row.
  const acc = new Map<string, { last: number; sw: number; w: number }>();
  for (const r of rows) {
    const iso = (r.iso3 || "").trim().toUpperCase();
    if (!ISO3.has(iso)) continue;
    if ((r.hierarchy_level || "").trim() !== level) continue;
    if (pillar && (r.pillar || "").trim() !== pillar) continue;
    const raw = (r.score || "").trim();
    if (raw === "" || raw === "NA" || raw === "na") continue;
    const score = Number(raw);
    if (!Number.isFinite(score)) continue;
    const wibRaw = (r.wib || "").trim();
    const wib = wibRaw === "" ? NaN : Number(wibRaw);
    const prev = acc.get(iso) ?? { last: score, sw: 0, w: 0 };
    prev.last = score;
    if (level === "1" && Number.isFinite(wib) && wib > 0) {
      prev.sw += score * wib;
      prev.w += wib;
    }
    acc.set(iso, prev);
  }
  const out = new Map<string, number>();
  for (const [iso, a] of acc) out.set(iso, a.w > 0 ? a.sw / a.w : a.last);
  return out;
}

export const adapterGlobalDataBarometer: Adapter = {
  name: "Global Data Barometer 2024",
  run: async () => {
    const buf = await fetchBuffer(FULL_CSV, { timeoutMs: 120_000 });
    if (!buf) {
      console.warn("  [gdbarometer] full CSV unreachable — honest empty");
      return [];
    }
    const rows = parseCsv(Buffer.from(buf).toString("utf8"));
    const out: IndicatorData[] = [];
    for (const pick of PICKS) {
      const scores = scoresFromGdbRows(rows, pick.level, pick.pillar);
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso, value] of scores) {
        const series = toSeries([{ year: VINTAGE_YEAR, value }]);
        if (series.length >= 1) byCountry.set(iso, series);
      }
      if (byCountry.size < 8) {
        console.warn(
          `  [gdbarometer] ${pick.spec.id}: only ${byCountry.size} countries — skipped`,
        );
        continue;
      }
      out.push({
        spec: { ...pick.spec, source_url: (iso3) => gdbCountryUrl(iso3) },
        byCountry,
      });
    }
    return out;
  },
};
