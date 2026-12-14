/**
 * Oxford Insights Government AI Readiness Index — 2023+2024 totals.
 *
 * Graduated from honest-gap (2026-09-12): Full rankings tables in the public
 * 2023 and 2024 PDFs publish an explicit overall total column (≥2 vintages).
 * The 2025 PDF rankings list pillars only (no overall total column) — not
 * invented; re-probe when Oxford publishes a keyless multi-year machine table.
 *
 * Transport: committed extraction JSON citing the two PDF deep-links.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Adapter,
  type IndicatorData,
  toSeries,
} from "../../lib";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCORES_PATH = path.join(HERE, "oxford-gair-scores.json");

interface OxfordScoresFile {
  pdf_2023: string;
  pdf_2024: string;
  scores: Record<string, Record<string, number>>;
  note?: string;
}

export const adapterOxfordGair: Adapter = {
  name: "Oxford Insights · Government AI Readiness Index",
  run: async () => {
    const raw = JSON.parse(readFileSync(SCORES_PATH, "utf8")) as OxfordScoresFile;
    const byCountry = new Map<string, ReturnType<typeof toSeries>>();
    for (const [iso3, byYear] of Object.entries(raw.scores)) {
      const series = toSeries(
        Object.entries(byYear).map(([y, value]) => ({
          year: parseInt(y, 10),
          value,
        })),
      );
      if (series.length >= 2) byCountry.set(iso3, series);
    }
    if (byCountry.size < 8) {
      console.warn(`  [oxford-gair] only ${byCountry.size} geos — skip`);
      return [];
    }
    console.log(`  [oxford-gair] ${byCountry.size} geos · 2023–2024 totals`);
    const out: IndicatorData = {
      spec: {
        id: "oxford_gair_total",
        label_es: "Preparación gubernamental en IA (Oxford Insights, total)",
        label_en: "Government AI Readiness Index total (Oxford Insights)",
        unit: "índice 0–100",
        good_direction: "up",
        pillars: ["innovacion-soberania-tecnologica", "gobernanza-democratica"],
        source_key: "GDB",
        source_name: "Oxford Insights · Government AI Readiness Index",
        citation_prefix: "gdb-gair-total",
        // Deep-link to the newest vintage PDF that contributes the series.
        source_url: () => raw.pdf_2024,
      },
      byCountry,
    };
    return [out];
  },
};
