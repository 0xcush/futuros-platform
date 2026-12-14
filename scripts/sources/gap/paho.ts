/**
 * PAHO/WHO Core Indicators — the LATAM-native health source Futuros was missing.
 *
 * The corpus reached health through global compilers (WHO GHO, UNICEF, OWID) but
 * never through the Pan American Health Organization, the regional authority
 * whose Core Indicators dataset is the one ministries in the Americas actually
 * cite. It carries 344,019 country-year observations, 199,496 of them for our 25
 * geos, over ~700 indicators — health workforce density, cause-specific
 * age-adjusted mortality, health financing splits, surveillance case counts and
 * NCD risk factors, none of which the corpus had.
 *
 * Access (keyless, verified live 2026-08-17):
 *   landing  https://opendata.paho.org/en/core-indicators/download-dataset
 *            → exactly one <a href="…/paho-core-indicators-YYYY-YYYYMMDD.zip">
 *   file     5.9 MB zip → one 162 MB CSV, 27 columns, UTF-8 with a BOM
 *
 * Why the href is DISCOVERED rather than pinned: the filename carries the release
 * date (…-2026-20260413.zip) and rotates each April, so a hardcoded URL 404s on a
 * schedule. The adapter reads the landing page, takes the .zip it advertises, and
 * cites that exact versioned file — PAHO publishes no per-indicator permalink, so
 * the dated dataset that literally contains the row is the honest citation target.
 *
 * Parsing gotchas, all hit for real while building this:
 *   - `indicator_name` values for ids 11, 66, 81, 82 contain EMBEDDED NEWLINES,
 *     so records must be reassembled by quote parity, not split on "\n".
 *   - Labels are bilingual in the file itself (`indicator_name` /
 *     `nombre_indicador`), so no label is invented here — only the unit string
 *     and the good/bad direction are ours, and both are stated per indicator.
 *   - `spatial_dim_type` also carries SUBREGION and REGION rows; only COUNTRY is
 *     taken (the platform derives its own LATAM mean).
 *   - Missing values arrive as the literal string "NULL".
 *
 * Licence: CC BY-NC 3.0 IGO — redistributable with attribution, non-commercial.
 *
 * Registry: reuses the EXISTING `PAHO` source key (src/lib/source-registry.ts),
 * whose `paho-` citation prefix rule and PLISA methodology already describe this
 * publisher — a second key for the same institution would fragment the chip.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, fetchText, toSeries, unzipFindCsv,
} from "../lib";

const LANDING = "https://opendata.paho.org/en/core-indicators/download-dataset";
const FALLBACK_ZIP =
  "https://opendata.paho.org/sites/default/files/data/2026-10/paho-core-indicators-2026-20261001.zip";

/** UN DESA modelled series whose tip year in the PAHO file is a projection. */
const PAHO_UN_DESA_PROJECTION_SLUGS = new Set([
  "paho_family_planning_satisfied",
  "paho_modern_contraceptive_prevalence",
]);

/** One curated PAHO indicator: its id in the file plus the framing we add. */
interface PahoPick {
  /** `paho_indicator_id` — the file's own key. */
  id: string;
  /** Futuros indicator id (snake_case, `paho_` prefixed). */
  slug: string;
  unit: string;
  good_direction: "up" | "down" | "neutral";
  pillars: string[];
  /**
   * When the release ships a single observation year (e.g. air-pollution
   * mortality 2021-only in 20261001), lower the default ≥2-point gate so the
   * tip still lands. Passed through to IndicatorSpec.minPoints.
   */
  minPoints?: number;
}

/**
 * Curated slice: 35 indicators the corpus does NOT already carry. Deliberately
 * excluded because another wired source already provides them — DTP3 and measles
 * immunization (UNICEF DW), infant/under-five/maternal mortality (OWID via UN
 * IGME and MMEIG), life expectancy (World Bank), urban population and
 * unemployment (World Bank / ILO), median age, fertility and population growth
 * (CEPALSTAT/CELADE), clean cooking fuels (SE4ALL), and every `; female` /
 * `; male` split, which would double the corpus without adding a distinct fact.
 */
const PICKS: PahoPick[] = [
  // Health workforce and capacity — the whole family is new to the corpus.
  { id: "1314", slug: "paho_doctors_density", unit: "por 10.000 hab.", good_direction: "up", pillars: ["salud"] },
  { id: "1321", slug: "paho_nurses_density", unit: "por 10.000 hab.", good_direction: "up", pillars: ["salud"] },
  { id: "1315", slug: "paho_dentists_density", unit: "por 10.000 hab.", good_direction: "up", pillars: ["salud"] },
  { id: "110", slug: "paho_hospital_beds", unit: "por 1.000 hab.", good_direction: "up", pillars: ["salud", "infraestructura"] },
  // Health financing — the public/private/out-of-pocket split.
  { id: "226", slug: "paho_public_health_expenditure_gdp", unit: "% del PIB", good_direction: "up", pillars: ["salud", "trabajo-economia"] },
  { id: "225", slug: "paho_private_health_expenditure_gdp", unit: "% del PIB", good_direction: "neutral", pillars: ["salud", "trabajo-economia"] },
  { id: "246", slug: "paho_out_of_pocket_expenditure", unit: "% del gasto sanitario", good_direction: "down", pillars: ["salud", "cohesion-social-inclusion"] },
  // Cause-specific age-adjusted mortality.
  { id: "233", slug: "paho_ncd_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "261", slug: "paho_communicable_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "166", slug: "paho_cancer_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "372", slug: "paho_lung_cancer_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "294", slug: "paho_colorectal_cancer_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "172", slug: "paho_ischemic_heart_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "27", slug: "paho_diabetes_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "191", slug: "paho_cirrhosis_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "197", slug: "paho_lower_respiratory_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "310", slug: "paho_tuberculosis_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "304", slug: "paho_suicide_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "182", slug: "paho_road_injury_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud", "infraestructura"] },
  { id: "102", slug: "paho_homicide_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["seguridad", "salud"] },
  // 20261001 ships a single year (2021) for all 25 geos — prior releases had a
  // multi-year panel through 2019. minPoints:1 so the tip advances to 2021.
  { id: "379", slug: "paho_air_pollution_mortality", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud", "medio-ambiente-clima"], minPoints: 1 },
  // Behavioural and metabolic risk factors.
  { id: "252", slug: "paho_adult_overweight_obesity", unit: "% de adultos", good_direction: "down", pillars: ["salud"] },
  { id: "243", slug: "paho_adolescent_obesity", unit: "% de 10-19 años", good_direction: "down", pillars: ["salud"] },
  { id: "142", slug: "paho_raised_blood_pressure", unit: "% de adultos", good_direction: "down", pillars: ["salud"] },
  { id: "163", slug: "paho_insufficient_physical_activity", unit: "% de adultos", good_direction: "down", pillars: ["salud"] },
  { id: "389", slug: "paho_alcohol_consumption", unit: "litros per cápita (15+)", good_direction: "down", pillars: ["salud"] },
  { id: "323", slug: "paho_adolescent_tobacco_use", unit: "% de adolescentes", good_direction: "down", pillars: ["salud"] },
  // Communicable-disease surveillance.
  { id: "316", slug: "paho_tuberculosis_incidence", unit: "por 100.000 hab.", good_direction: "down", pillars: ["salud"] },
  { id: "1076", slug: "paho_hiv_art_coverage", unit: "% de personas con VIH", good_direction: "up", pillars: ["salud"] },
  { id: "24", slug: "paho_dengue_cases", unit: "casos", good_direction: "down", pillars: ["salud", "medio-ambiente-clima"] },
  { id: "205", slug: "paho_malaria_cases", unit: "casos", good_direction: "down", pillars: ["salud"] },
  { id: "10", slug: "paho_congenital_syphilis", unit: "por 1.000 nacidos vivos", good_direction: "down", pillars: ["salud"] },
  // Maternal and reproductive health.
  { id: "284", slug: "paho_first_trimester_prenatal_care", unit: "% de mujeres", good_direction: "up", pillars: ["salud", "cohesion-social-inclusion"] },
  { id: "1083", slug: "paho_family_planning_satisfied", unit: "%", good_direction: "up", pillars: ["salud", "cohesion-social-inclusion"] },
  { id: "11", slug: "paho_modern_contraceptive_prevalence", unit: "%", good_direction: "up", pillars: ["salud"] },
];

/** Quote-aware CSV field split (the file quotes any field containing , or "). */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { out.push(field); field = ""; }
    else field += c;
  }
  out.push(field);
  return out;
}

/** Resolve the current dated zip from the landing page; fall back to the last known one. */
async function resolveZipUrl(): Promise<string> {
  const html = await fetchText(LANDING, { timeoutMs: 45_000 });
  const href = html?.match(/https:\/\/opendata\.paho\.org\/[^"']+?\.zip/)?.[0];
  return href ?? FALLBACK_ZIP;
}

export const adapterPAHOCoreIndicators: Adapter = {
  name: "PAHO Core Indicators (PLISA)",
  run: async () => {
    const zipUrl = await resolveZipUrl();
    const buf = await fetchBuffer(zipUrl, { timeoutMs: 300_000 });
    if (!buf) {
      console.warn(`  [paho] download failed: ${zipUrl}`);
      return [];
    }
    let csv: Buffer | null = null;
    try { csv = unzipFindCsv(Buffer.from(buf)); } catch { csv = null; }
    if (!csv) {
      console.warn("  [paho] could not inflate the CSV member");
      return [];
    }

    // Several PAHO series are UN-model based and run to 2030 (modern
    // contraceptive prevalence, demand for family planning). A projection sitting
    // at the end of the series would be shown as the country's current value, so
    // observations beyond the running year are dropped — the same posture the
    // CEPALSTAT adapter takes with CELADE projections. For the two UN DESA
    // modelled series the file's tip year equals the calendar year and is itself
    // a projection — cap those at prior calendar year (e.g. 2025 when run in 2026).
    const maxYear = new Date().getUTCFullYear();
    const wanted = new Map(PICKS.map((p) => [p.id, p] as const));
    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const points = new Map<string, Map<string, Map<number, number>>>(); // id → iso3 → year → value
    const labels = new Map<string, { en: string; es: string }>();

    // Reassemble records by quote parity: four indicator names carry embedded
    // newlines, so a naive per-line loop silently mangles those rows.
    let record = "";
    let header = true;
    for (const line of csv.toString("utf8").split("\n")) {
      record += record ? `\n${line}` : line;
      if (((record.match(/"/g) ?? []).length) % 2 !== 0) continue;
      const cols = splitCsvLine(record);
      record = "";
      if (header) { header = false; continue; }
      if (cols[3] !== "COUNTRY") continue;
      const iso3 = cols[4];
      if (!ours.has(iso3)) continue;
      const pick = wanted.get(cols[0].replace(/^﻿/, ""));
      if (!pick) continue;
      const year = Number(cols[8]);
      const raw = cols[9]; // numeric_value (not value_as_string, which carries CIs)
      const yearCap = PAHO_UN_DESA_PROJECTION_SLUGS.has(pick.slug) ? maxYear - 1 : maxYear;
      if (!Number.isFinite(year) || year > yearCap || raw === "NULL" || raw === "") continue;
      const value = Number(raw);
      if (!Number.isFinite(value)) continue;
      if (!labels.has(pick.id)) labels.set(pick.id, { en: cols[1].trim(), es: cols[2].trim() });
      let byIso = points.get(pick.id);
      if (!byIso) { byIso = new Map(); points.set(pick.id, byIso); }
      let byYear = byIso.get(iso3);
      if (!byYear) { byYear = new Map(); byIso.set(iso3, byYear); }
      byYear.set(year, value);
    }

    const out: IndicatorData[] = [];
    for (const pick of PICKS) {
      const byIso = points.get(pick.id);
      const label = labels.get(pick.id);
      if (!byIso || !label) {
        console.warn(`  [paho] indicator ${pick.id} absent from this release — skipped`);
        continue;
      }
      const minPoints = pick.minPoints ?? 2;
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of byIso) {
        const series = toSeries([...byYear].map(([year, value]) => ({ year, value })));
        if (series.length >= minPoints) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [paho] ${pick.slug}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      const spec: IndicatorSpec = {
        id: pick.slug,
        // The publisher ships both languages in the file; neither is invented here.
        label_es: label.es,
        label_en: label.en,
        unit: pick.unit,
        good_direction: pick.good_direction,
        pillars: pick.pillars,
        source_key: "PAHO",
        source_name: "OPS/PAHO · Indicadores Básicos (PLISA)",
        citation_prefix: `paho-${pick.slug.replace(/^paho_/, "").replace(/_/g, "-")}`,
        source_url: () => zipUrl,
        ...(pick.minPoints != null ? { minPoints: pick.minPoints } : {}),
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
