/**
 * Perú · INEI / CEIC homicide statistics.
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  PE_INEI: srcMeta({
    key: "PE_INEI",
    acronym: "INEI PE",
    full: "Perú · INEI / CEIC · tasa de homicidios nacional",
    agency: "Instituto Nacional de Estadística e Informática · CEIC",
    jurisdiction: "Perú (serie nacional)",
    url_root: "https://www.gob.pe/inei",
    cadence:
      "Informes técnicos periódicos; Futuros usa el PDF 2022–2025 (serie 2019–2024) con deep-link CDN y descarta la proyección 2025.",
    cadence_en:
      "Periodic technical reports; Futuros uses the 2022–2025 PDF (2019–2024 series) via CDN deep-link and drops the 2025 projection.",
    cadence_pt:
      "Relatórios técnicos periódicos; a Futuros usa o PDF 2022–2025 (série 2019–2024) via deep-link CDN e descarta a projeção de 2025.",
    methodology:
      "La tasa es muertes violentas asociadas a hechos delictivos dolosos / población × 100000 (definición CEIC). Las cifras del cuadro/gráfico del PDF se extrajeron con Firecrawl parse (la capa de texto no incluye los valores del gráfico) y se fijaron en snapshot versionado. Cita = PDF oficial. No se imputan departamentos.",
    methodology_en:
      "Rate = intentional violent deaths associated with criminal offences / population × 100000 (CEIC definition). Chart/table figures from the PDF were extracted with Firecrawl parse (text layer omits chart glyphs) and pinned in a versioned snapshot. Citation = official PDF. Departments are not imputed.",
    methodology_pt:
      "Taxa = mortes violentas associadas a delitos dolosos / população × 100000 (definição CEIC). Os valores do gráfico/tabela do PDF foram extraídos com Firecrawl parse (a camada de texto omite os glifos do gráfico) e fixados em snapshot versionado. Citação = PDF oficial. Departamentos não são imputados.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["pe-inei-homicide-rate-", "PE_INEI"],
  ["pe-inei-homicide-count-", "PE_INEI"],
  ["pe-inei-", "PE_INEI"],
];
