/**
 * Perú · INEI/CEIC national homicide rate (per 100k), 2019–2024.
 *
 * Deep-link: official gob.pe CDN PDF (Informe Técnico 2022–2025). Chart figures
 * are not in the PDF text layer; Firecrawl `parse` extracted them (2026-09-12)
 * and values match the published INEI/CEIC national series synthesis.
 * Snapshot baked beside this adapter so ingest never depends on Firecrawl.
 *
 * 2025 publisher projection is excluded. Counts shipped as a second series.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Adapter,
  type IndicatorData,
  toSeries,
} from "../../lib";

const PDF_URL =
  "https://cdn.www.gob.pe/uploads/document/file/7648859/informe-tecnico-evolucion-de-la-tasa-de-homicidios-e-indicadores-de-seguridad-ciudadana-2022-2025.pdf";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SNAP_PATH = path.join(HERE, "data/pe-inei-homicide-rate-2019-2024.json");

interface Snap {
  series: Array<{ year: number; rate: number; count: number }>;
  source_pdf?: string;
}

export const adapterPeIneiHomicide: Adapter = {
  name: "Perú INEI/CEIC homicide rate (national)",
  run: async () => {
    if (!existsSync(SNAP_PATH)) {
      console.warn("  [pe-inei-homicide] snapshot missing");
      return [];
    }
    let snap: Snap;
    try {
      snap = JSON.parse(readFileSync(SNAP_PATH, "utf8")) as Snap;
    } catch (e) {
      console.warn(`  [pe-inei-homicide] bad snapshot: ${e}`);
      return [];
    }
    const rates = toSeries(
      snap.series.map((p) => ({ year: p.year, value: p.rate })),
    );
    const counts = toSeries(
      snap.series.map((p) => ({ year: p.year, value: p.count })),
    );
    if (rates.length < 2) {
      console.warn(`  [pe-inei-homicide] only ${rates.length} years`);
      return [];
    }
    console.log(
      `  [pe-inei-homicide] ${rates.length} years · ${rates[0]!.year}-${rates.at(-1)!.year}`,
    );
    const pdf = snap.source_pdf ?? PDF_URL;
    const out: IndicatorData[] = [
      {
        spec: {
          id: "pe_inei_homicide_rate",
          label_es: "Tasa de homicidios (INEI/CEIC Perú)",
          label_en: "Homicide rate (INEI/CEIC Peru)",
          unit: "por 100 000",
          good_direction: "down",
          pillars: ["seguridad"],
          source_key: "PE_INEI",
          source_name: "Perú · INEI/CEIC · tasa de homicidios nacional",
          citation_prefix: "pe-inei-homicide-rate",
          source_url: () => pdf,
        },
        byCountry: new Map([["PER", rates]]),
      },
      {
        spec: {
          id: "pe_inei_homicide_count",
          label_es: "Muertes violentas dolosas (INEI/CEIC Perú)",
          label_en: "Intentional violent deaths (INEI/CEIC Peru)",
          unit: "víctimas",
          good_direction: "down",
          pillars: ["seguridad"],
          source_key: "PE_INEI",
          source_name: "Perú · INEI/CEIC · muertes violentas dolosas",
          citation_prefix: "pe-inei-homicide-count",
          source_url: () => pdf,
        },
        byCountry: new Map([["PER", counts]]),
      },
    ];
    return out;
  },
};
