/**
 * Universidad de los Andes · Sistemas de Algoritmos Públicos —
 * AI regulation & bill repository for Latin America & the Caribbean.
 *
 * Machine-downloadable XLSX (≈40 variables × instruments). Futuros counts
 * **national-scope** instruments by start year per country — a structured
 * substitute for CELE's click-to-download matrix (no stable deep-link CSV).
 *
 * Honesty: values are published instrument rows, not invented; ≥2 complete
 * years required; current calendar year dropped as partial; territories
 * outside the 25-country roster skipped.
 */
import {
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  ISO3_COUNTRIES,
  toSeries,
} from "../../lib";
import { downloadTemp, xlsxSheet } from "../../xlsx";

const XLSX_URL =
  "https://algoritmos.uniandes.edu.co/wp-content/uploads/BD_Regulacio%CC%81n_IA_LAC-V.3.2_11-08-26-EN-PLATAFORMA.xlsx";

const NAME_TO_ISO3: Record<string, string> = {
  Argentina: "ARG",
  Bahamas: "BHS",
  Barbados: "BRB",
  Bolivia: "BOL",
  Brasil: "BRA",
  Chile: "CHL",
  Colombia: "COL",
  "Costa Rica": "CRI",
  Cuba: "CUB",
  Ecuador: "ECU",
  "El Salvador": "SLV",
  Guatemala: "GTM",
  Honduras: "HND",
  México: "MEX",
  Mexico: "MEX",
  Panamá: "PAN",
  Panama: "PAN",
  Paraguay: "PRY",
  Perú: "PER",
  Peru: "PER",
  "República Dominicana": "DOM",
  "Trinidad y Tobago": "TTO",
  Uruguay: "URY",
  Venezuela: "VEN",
};

export const adapterUniandesAiRegulation: Adapter = {
  name: "Uniandes · AI regulation instruments (LAC)",
  run: async () => {
    const file = await downloadTemp(XLSX_URL, "xlsx");
    if (!file) {
      console.warn("  [uniandes-ai] xlsx download failed");
      return [];
    }
    const rows = xlsxSheet(file, "Inst_IA_LAC") as unknown[][];
    if (!rows?.length) {
      console.warn("  [uniandes-ai] empty sheet");
      return [];
    }
    const hdr = rows[0]!.map((h) => String(h ?? ""));
    const iCountry = hdr.indexOf("País o Territorio");
    const iYear = hdr.indexOf("Año de Inicio del Proceso Legislativo o Regulatorio");
    const iAmbito = hdr.findIndex((h) => h.trim().startsWith("Ámbito"));
    if (iCountry < 0 || iYear < 0 || iAmbito < 0) {
      console.warn("  [uniandes-ai] unexpected columns", { iCountry, iYear, iAmbito });
      return [];
    }

    const nowY = new Date().getFullYear();
    const counts = new Map<string, Map<number, number>>();
    for (const raw of rows.slice(1)) {
      const r = raw as unknown[];
      const iso = NAME_TO_ISO3[String(r[iCountry] ?? "").trim()];
      if (!iso || !(ISO3_COUNTRIES as readonly string[]).includes(iso)) continue;
      if (String(r[iAmbito] ?? "").trim() !== "Nacional") continue;
      const year = parseInt(String(r[iYear] ?? ""), 10);
      if (!Number.isFinite(year) || year < 2000 || year >= nowY) continue;
      let m = counts.get(iso);
      if (!m) {
        m = new Map();
        counts.set(iso, m);
      }
      m.set(year, (m.get(year) ?? 0) + 1);
    }

    const byCountry = new Map<string, SeriesPoint[]>();
    for (const [iso, m] of counts) {
      const series = toSeries(
        [...m.entries()].map(([year, value]) => ({ year, value })),
      );
      if (series.length >= 2) byCountry.set(iso, series);
    }
    if (byCountry.size === 0) {
      console.warn("  [uniandes-ai] no country with ≥2 years");
      return [];
    }
    console.log(
      `  [uniandes-ai] ${byCountry.size} geos · national instruments/year`,
    );
    const out: IndicatorData = {
      spec: {
        id: "uniandes_ai_nat_instruments",
        label_es: "Instrumentos nacionales de regulación de IA (inicio/año)",
        label_en: "National AI regulatory instruments (starts per year)",
        unit: "instrumentos",
        good_direction: "neutral",
        pillars: ["innovacion-soberania-tecnologica", "gobernanza-democratica"],
        source_key: "UNIANDES_AI_REG",
        source_name:
          "Universidad de los Andes · Sistemas de Algoritmos Públicos (BD Regulación IA LAC)",
        citation_prefix: "uniandes-ai-reg",
        source_url: () => XLSX_URL,
      },
      byCountry,
    };
    return [out];
  },
};
