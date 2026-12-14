/**
 * Child malnutrition — UNICEF / WHO / World Bank Joint Malnutrition Estimates.
 *
 * The JME is the inter-agency series that the three agencies agree on and that
 * SDG 2.2 is measured against. Futuros carried no child-nutrition indicator at
 * all: stunting is the single best summary of early-life deprivation, and
 * overweight in the same age group is the other half of the double burden that
 * defines the Latin American nutrition transition.
 *
 * Access (keyless, verified live 2026-08-17):
 *   https://data.unicef.org/wp-content/uploads/2026/04/JME_Country_Estimates_March_2026.xlsx
 *   → 1.5 MB workbook, six sheets. The DATA sheets are "Stunting Prevalence",
 *   "Stunting Numbers Affected", "Overweight Prevalence", "Overweight Numbers
 *   Affected"; sheet index 0 is an all-null cover page, so it must be selected
 *   BY NAME. Columns: Indicator, Measure, ISO Code, Country or Area, Year, then
 *   Point/Lower/Upper triplets for both sexes, male and female.
 *
 * The file URL is dated by release month (…March_2026.xlsx), so the current href
 * is discovered from UNICEF's dataset page and the pinned URL is only a fallback.
 *
 * Wasting is deliberately absent: the JME publishes it in a separate "expanded"
 * workbook on a different cadence, so it belongs to its own pass rather than
 * being half-wired here.
 */
import {
  ISO3_COUNTRIES, type Adapter, type IndicatorData, type IndicatorSpec, type SeriesPoint,
  fetchBuffer, fetchText, toSeries,
} from "../lib";
import * as XLSX from "xlsx";

const LANDING = "https://data.unicef.org/resources/dataset/malnutrition-data/";
const FALLBACK_XLSX =
  "https://data.unicef.org/wp-content/uploads/2026/04/JME_Country_Estimates_March_2026.xlsx";

interface JmePick {
  sheet: string;
  id: string;
  label_es: string;
  label_en: string;
  unit: string;
  good_direction: "up" | "down";
  pillars: string[];
  citation_prefix: string;
}

const PICKS: JmePick[] = [
  {
    sheet: "Stunting Prevalence", id: "jme_stunting_prevalence",
    label_es: "Desnutrición crónica (retraso del crecimiento) en menores de 5 años",
    label_en: "Stunting prevalence among children under 5", unit: "% de menores de 5 años",
    good_direction: "down", pillars: ["salud", "cohesion-social-inclusion"],
    citation_prefix: "jme-stunting",
  },
  {
    sheet: "Overweight Prevalence", id: "jme_overweight_prevalence",
    label_es: "Sobrepeso en menores de 5 años",
    label_en: "Overweight prevalence among children under 5", unit: "% de menores de 5 años",
    good_direction: "down", pillars: ["salud"],
    citation_prefix: "jme-overweight",
  },
];

async function resolveWorkbookUrl(): Promise<string> {
  const html = await fetchText(LANDING, { timeoutMs: 45_000 });
  const href = html?.match(/https:\/\/data\.unicef\.org\/wp-content\/uploads\/[^"']*JME_Country_Estimates[^"']*\.xlsx/i)?.[0];
  return href ?? FALLBACK_XLSX;
}

export const adapterJointMalnutritionEstimates: Adapter = {
  name: "UNICEF/WHO/World Bank Joint Malnutrition Estimates",
  run: async () => {
    const url = await resolveWorkbookUrl();
    const buf = await fetchBuffer(url, { timeoutMs: 120_000 });
    if (!buf) {
      console.warn(`  [jme] download failed: ${url}`);
      return [];
    }
    let wb: XLSX.WorkBook;
    try {
      wb = XLSX.read(Buffer.from(buf), { type: "buffer" });
    } catch (e) {
      console.warn(`  [jme] workbook unreadable: ${(e as Error).message}`);
      return [];
    }

    const ours = new Set<string>(ISO3_COUNTRIES as readonly string[]);
    const out: IndicatorData[] = [];
    for (const pick of PICKS) {
      const sheet = wb.Sheets[pick.sheet];
      if (!sheet) {
        console.warn(`  [jme] sheet "${pick.sheet}" absent from this release — skipped`);
        continue;
      }
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
      const byIso = new Map<string, Map<number, number>>();
      for (const r of rows) {
        const iso3 = String(r["ISO Code"] ?? "").trim();
        if (!ours.has(iso3)) continue;
        const year = Number(r.Year);
        const value = Number(r["Both Sexes - Point Estimates"]);
        if (!Number.isFinite(year) || !Number.isFinite(value)) continue;
        let byYear = byIso.get(iso3);
        if (!byYear) { byYear = new Map(); byIso.set(iso3, byYear); }
        byYear.set(year, value);
      }
      const byCountry = new Map<string, SeriesPoint[]>();
      for (const [iso3, byYear] of byIso) {
        const series = toSeries([...byYear].map(([year, value]) => ({ year, value })));
        if (series.length >= 2) byCountry.set(iso3, series);
      }
      if (byCountry.size < 8) {
        console.warn(`  [jme] ${pick.id}: only ${byCountry.size} countries — skipped`);
        continue;
      }
      const spec: IndicatorSpec = {
        id: pick.id, label_es: pick.label_es, label_en: pick.label_en, unit: pick.unit,
        good_direction: pick.good_direction, pillars: pick.pillars,
        source_key: "JME",
        source_name: "UNICEF/OMS/Banco Mundial · Estimaciones Conjuntas de Malnutrición",
        citation_prefix: pick.citation_prefix,
        source_url: () => url,
      };
      out.push({ spec, byCountry });
    }
    return out;
  },
};
