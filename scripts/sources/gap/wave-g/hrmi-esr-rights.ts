/**
 * HRMI Rights Tracker · Economic and Social Rights (ESR) scores.
 * Keyless mirror of the form-gated HRMI dataset (env HRMI_ACCESS is NOT a key).
 *
 * The current Rights Tracker download sits behind a one-time affiliation form
 * (humanrightsmeasurement.org/dataset-download). HRMI's own GitHub org publishes
 * the 2022 release as raw CSV, keyless:
 *   https://raw.githubusercontent.com/HumanRightsMeasurementInitiative/hrmi-dataportal-data/<sha>/data/esr-scores_2022_final.csv
 * Pinned to commit dfdb7187 (last push 2022-12-08) so a silent upstream rewrite
 * can never change what we cite.
 *
 * Contract (measured 2026-09-30, 26,585 rows):
 *   country_code,year,metric_code,group,standard,
 *   score_wrt_immediate_duty,score_wrt_global_best,average_immediate_duty_wrt_global_best
 *   - metric_code: QoL (overall ESR), Education, Food, Health, Housing, Work
 *     (+ PISA_Average, HiY only; not ingested).
 *   - standard: Core (low/middle-income assessment standard) or HiY (high-income
 *     OECD standard). Futuros ingests Core only: it is the only standard with
 *     >= 8 LAC geos for every metric, and mixing standards across countries
 *     would make the series non-comparable.
 *   - group: All / Female / Male. Futuros ingests All (aggregate only).
 *   - value: score_wrt_immediate_duty, HRMI's headline "% of what is feasible
 *     given the country's income" (0-100, higher is better).
 *
 * Coverage (Core, All): 21-23 of 25 Futuros geos, 2007-2019. CUB and VEN have
 * no ESR rows. Gaps are dropped, never imputed.
 *
 * SKIPPED · CPR (civil and political rights, cpr-scores_v5-1.csv): only BRA,
 * MEX and VEN in LAC for 2017-2021, under the 8-country floor.
 *
 * VINTAGE WARNING: latest year is 2019 (2022 release). Every cell is stale
 * under check-vintage (< currentYear - 2). Ingesting this requires either a
 * newer release (the form-gated Rights Tracker 2025 data) or a justified
 * RATCHET bump in scripts/check-vintage.ts.
 *
 * License: CC BY-NC 4.0 (HRMI). Attribution to HRMI + rightstracker.org is
 * carried by source_name and the per-country deep link. Registry posture is
 * `non-commercial`, aggregates only.
 *
 * Undocumented raw CSV: `assertHrmiEsrShape` fails loudly if the header drifts.
 */
import {
  ISO3_COUNTRIES,
  type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchText, parseCsv, toSeries,
} from "../../lib";

export const HRMI_COMMIT = "dfdb7187323d3a077dcbb7e09a9f190595012550";
export const HRMI_ESR_CSV_URL =
  `https://raw.githubusercontent.com/HumanRightsMeasurementInitiative/hrmi-dataportal-data/${HRMI_COMMIT}/data/esr-scores_2022_final.csv`;

export const HRMI_ESR_COLUMNS = [
  "country_code", "year", "metric_code", "group", "standard",
  "score_wrt_immediate_duty", "score_wrt_global_best",
  "average_immediate_duty_wrt_global_best",
] as const;

const MIN_COUNTRIES = 8;
const LAC = new Set<string>(ISO3_COUNTRIES);

/** Per-country Rights Tracker page (route `/:locale/country/:country` in hrmi-dataportal). */
export function hrmiCountryUrl(iso3: string): string {
  return `https://rightstracker.org/en/country/${iso3}`;
}

export type HrmiMetric = "QoL" | "Education" | "Food" | "Health" | "Housing" | "Work";

const SOURCE_NAME = "HRMI Rights Tracker · derechos económicos y sociales (edición 2022, CC BY-NC 4.0)";

function spec(
  metric: HrmiMetric, idSuffix: string, label_es: string, label_en: string, pillars: string[],
): { metric: HrmiMetric; spec: Omit<IndicatorSpec, "source_url"> } {
  return {
    metric,
    spec: {
      id: `hrmi_esr_${idSuffix}`,
      label_es,
      label_en,
      unit: "% de lo factible según ingreso (0-100)",
      good_direction: "up",
      pillars,
      source_key: "HRMI",
      source_name: SOURCE_NAME,
      citation_prefix: `hrmi-esr-${idSuffix}`,
    },
  };
}

export const HRMI_PICKS = [
  spec("QoL", "overall", "HRMI · índice de derechos económicos y sociales",
    "HRMI · economic and social rights overall score", ["cohesion-social-inclusion"]),
  spec("Education", "educ", "HRMI · derecho a la educación",
    "HRMI · right to education", ["educacion"]),
  spec("Food", "food", "HRMI · derecho a la alimentación",
    "HRMI · right to food", ["cohesion-social-inclusion", "salud"]),
  spec("Health", "health", "HRMI · derecho a la salud",
    "HRMI · right to health", ["salud"]),
  spec("Housing", "housing", "HRMI · derecho a la vivienda",
    "HRMI · right to housing", ["cohesion-social-inclusion", "infraestructura"]),
  spec("Work", "work", "HRMI · derecho al trabajo",
    "HRMI · right to work", ["trabajo-economia"]),
];

/** Fails loudly if the undocumented CSV drifts (header or empty body). */
export function assertHrmiEsrShape(rows: Record<string, string>[]): Record<string, string>[] {
  if (!rows.length) throw new Error("HRMI ESR CSV: no rows (upstream shape changed?)");
  const cols = Object.keys(rows[0]);
  const missing = HRMI_ESR_COLUMNS.filter((c) => !cols.includes(c));
  if (missing.length) throw new Error(`HRMI ESR CSV: missing columns ${missing.join(",")}`);
  return rows;
}

/** Core standard, group All, score_wrt_immediate_duty; LAC only; nulls dropped. */
export function hrmiByCountry(
  rows: Record<string, string>[], metric: HrmiMetric,
): Map<string, SeriesPoint[]> {
  const acc = new Map<string, Array<{ year: number; value: number | null }>>();
  for (const r of rows) {
    if (r.metric_code !== metric || r.group !== "All" || r.standard !== "Core") continue;
    const iso = (r.country_code ?? "").trim().toUpperCase();
    if (!LAC.has(iso)) continue;
    const raw = (r.score_wrt_immediate_duty ?? "").trim();
    const value = raw === "" || raw === "NA" ? null : Number(raw);
    const year = Number(r.year);
    if (!acc.has(iso)) acc.set(iso, []);
    acc.get(iso)!.push({ year, value });
  }
  const out = new Map<string, SeriesPoint[]>();
  for (const [iso, pts] of acc) {
    const s = toSeries(pts);
    if (s.length) out.set(iso, s);
  }
  return out;
}

export function hrmiIndicatorsFromRows(rows: Record<string, string>[]): IndicatorData[] {
  const out: IndicatorData[] = [];
  for (const pick of HRMI_PICKS) {
    const byCountry = hrmiByCountry(rows, pick.metric);
    if (byCountry.size < MIN_COUNTRIES) {
      console.warn(`[hrmi] ${pick.spec.id}: ${byCountry.size} geos < ${MIN_COUNTRIES}, skipped`);
      continue;
    }
    out.push({ spec: { ...pick.spec, source_url: hrmiCountryUrl }, byCountry });
  }
  return out;
}

export const adapterHrmiEsrRights: Adapter = {
  name: "HRMI Rights Tracker ESR (keyless GitHub mirror)",
  run: async () => {
    const text = await fetchText(HRMI_ESR_CSV_URL, { retries: 2, timeoutMs: 60_000 });
    if (!text) {
      console.warn("[hrmi] ESR CSV fetch failed; returning []");
      return [];
    }
    // Shape drift on an undocumented endpoint must fail loudly (console.error),
    // but never throw into ingest-multisource, which runs every adapter in turn.
    try {
      return hrmiIndicatorsFromRows(assertHrmiEsrShape(parseCsv(text)));
    } catch (e) {
      console.error(`[hrmi] CONTRACT BROKEN · ${(e as Error).message}`);
      return [];
    }
  },
};
