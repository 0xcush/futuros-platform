/**
 * ILIA 2024–2025 total scores — CEPAL/CENIA Latin American AI Index.
 *
 * Graduated from honest-gap (2026-09-12): country fichas PDF publishes an
 * explicit «Puntaje ILIA por dimensiones, 2024 y 2025» table per country with
 * numeric totals — enough for ≥2 vintages without inventing chart pixels.
 *
 * Transport: committed extraction JSON (`ilia-scores.json`) citing the public
 * PDF URL. Re-extract with pdftotext on the same PDF to refresh; never invent.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Adapter,
  type IndicatorData,
  type SeriesPoint,
  toSeries,
} from "../../lib";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCORES_PATH = path.join(HERE, "ilia-scores.json");
const PDF_URL =
  "https://indicelatam.cl/wp-content/uploads/2026/03/ILIA-2025.-Fichas-de-pais-y-aspectos-metodologicos.pdf";

interface IliaScoresFile {
  pdf_url: string;
  scores: Record<string, Record<string, number>>;
}

export function seriesFromIliaScores(
  scores: Record<string, Record<string, number>>,
): Map<string, SeriesPoint[]> {
  const byCountry = new Map<string, SeriesPoint[]>();
  for (const [iso3, byYear] of Object.entries(scores)) {
    const pts = Object.entries(byYear).map(([y, value]) => ({
      year: parseInt(y, 10),
      value,
    }));
    const series = toSeries(pts);
    if (series.length >= 2) byCountry.set(iso3, series);
  }
  return byCountry;
}

export const adapterIlia: Adapter = {
  name: "ILIA CEPAL/CENIA AI index",
  run: async () => {
    const raw = JSON.parse(readFileSync(SCORES_PATH, "utf8")) as IliaScoresFile;
    const byCountry = seriesFromIliaScores(raw.scores);
    if (byCountry.size < 8) {
      console.warn(`  [ilia] only ${byCountry.size} geos with ≥2 years — skip`);
      return [];
    }
    console.log(`  [ilia] ${byCountry.size} geos · vintages 2024–2025`);
    const out: IndicatorData = {
      spec: {
        id: "ilia_total_score",
        label_es: "Puntaje total ILIA (índice regional de IA)",
        label_en: "ILIA total score (Latin American AI index)",
        unit: "índice (0–100)",
        good_direction: "up",
        pillars: ["innovacion-soberania-tecnologica", "gobernanza-democratica"],
        source_key: "ILIA",
        source_name: "ILIA · CEPAL / CENIA",
        citation_prefix: "ilia-total",
        source_url: () => raw.pdf_url || PDF_URL,
      },
      byCountry,
    };
    return [out];
  },
};
