/**
 * ILIA graduated 2026-09-12; Oxford GARI totals 2023–2024 graduated 2026-09-12;
 * GIRAI remains an honest gap.
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  ILIA: srcMeta({
    key: "ILIA",
    acronym: "ILIA",
    full: "Índice Latinoamericano de Inteligencia Artificial (CEPAL / CENIA)",
    agency: "CEPAL y Centro Nacional de Inteligencia Artificial (CENIA, Chile)",
    jurisdiction: "América Latina y el Caribe (19 países en la edición 2025)",
    url_root: "https://indicelatam.cl/",
    cadence:
      "Anual por edición (2023, 2024, 2025). Futuros ingiere los puntajes totales 2024 y 2025 publicados en las fichas país.",
    cadence_en:
      "Annual by edition (2023, 2024, 2025). Futuros ingests the 2024 and 2025 total scores published in the country fichas.",
    cadence_pt:
      "Anual por edição (2023, 2024, 2025). A Futuros ingere as pontuações totais de 2024 e 2025 publicadas nas fichas país.",
    methodology:
      "ILIA (CEPAL/CENIA) puntúa ecosistemas de IA en tres dimensiones (factores habilitantes; investigación, desarrollo y adopción; gobernanza) en escala 0–100. Futuros toma el «Puntaje total en ILIA» de cada ficha país en el PDF oficial de fichas y aspectos metodológicos 2025, que publica explícitamente las columnas 2024 y 2025. La extracción está versionada en `scripts/sources/gap/wave-f/ilia-scores.json` y cada cita apunta al PDF. No se leen gráficos ni se inventan celdas. GIRAI y Oxford Insights siguen fuera hasta existir ≥2 vintages en tabla máquina abierta.",
    methodology_en:
      "ILIA (CEPAL/CENIA) scores AI ecosystems across three dimensions (enabling factors; research, development and adoption; governance) on a 0–100 scale. Futuros takes the «Puntaje total en ILIA» from each country ficha in the official 2025 country-sheets PDF, which explicitly publishes 2024 and 2025 columns. The extraction is versioned in `scripts/sources/gap/wave-f/ilia-scores.json` and each citation points at that PDF. Charts are never read and cells are never invented. GIRAI and Oxford Insights stay out until ≥2 vintages exist in an open machine table.",
    methodology_pt:
      "O ILIA (CEPAL/CENIA) pontua ecossistemas de IA em três dimensões (fatores habilitantes; pesquisa, desenvolvimento e adoção; governança) na escala 0–100. A Futuros toma o «Puntaje total en ILIA» de cada ficha país no PDF oficial de fichas e aspectos metodológicos 2025, que publica explicitamente as colunas 2024 e 2025. A extração está versionada em `scripts/sources/gap/wave-f/ilia-scores.json` e cada citação aponta para esse PDF. Gráficos nunca são lidos e células nunca são inventadas. GIRAI e Oxford Insights ficam de fora até existirem ≥2 vintages em tabela máquina aberta.",
    tier: "primary",
    license: "cite-only",
  }),
  GIRAI: srcMeta({
    key: "GIRAI",
    acronym: "GIRAI",
    full: "Global Index on Responsible AI",
    agency: "Global Index on Responsible AI / Research ICT Africa y socios",
    jurisdiction: "Global (no ingerido)",
    url_root: "https://global-index.ai",
    cadence: "Por edición (no ingerido en esta ola).",
    cadence_en: "By edition (not ingested).",
    cadence_pt: "Por edição (não ingerido nesta onda).",
    methodology:
      "GIRAI mide la IA responsable por país. El sitio responde sin CSV/XLSX estable con ≥2 vintages comparables para los 25 geos Futuros. Futuros no transcribe puntajes de la página HTML.",
    methodology_en:
      "GIRAI measures responsible AI by country. The site has no stable CSV/XLSX with ≥2 comparable vintages for Futuros's 25 geos. Futuros does not transcribe scores from the HTML page.",
    methodology_pt:
      "O GIRAI mede a IA responsável por país. O site não tem CSV/XLSX estável com ≥2 vintages comparáveis para os 25 geos da Futuros. A Futuros não transcreve pontuações da página HTML.",
    tier: "secondary",
    license: "cite-only",
  }),
  GDB: srcMeta({
    key: "GDB",
    acronym: "Oxford GARI",
    full: "Oxford Insights · Government AI Readiness Index",
    agency: "Oxford Insights",
    jurisdiction: "Global (25/25 geos Futuros en totales 2023–2024)",
    url_root: "https://oxfordinsights.com/ai-readiness/government-ai-readiness-index-2025/",
    cadence:
      "Anual. Futuros ingiere los totales de las tablas Full rankings de los PDF 2023 y 2024. La edición 2025 publica pilares sin columna de total — no se inventa.",
    cadence_en:
      "Annual. Futuros ingests Full rankings totals from the 2023 and 2024 PDFs. The 2025 edition publishes pillars without an overall-total column — not invented.",
    cadence_pt:
      "Anual. A Futuros ingere totais das tabelas Full rankings dos PDF 2023 e 2024. A edição 2025 publica pilares sem coluna de total — não se inventa.",
    methodology:
      "Oxford Insights publica el Government AI Readiness Index en PDF. Futuros extrae el puntaje total de las tablas «Full rankings» de los PDF 2023 y 2024 (pdftotext), versionado en `scripts/sources/gap/wave-f/oxford-gair-scores.json`, con deep-link al PDF 2024. El dataset XLSX sigue detrás de formulario; la edición 2025 no aporta total inequívoco en la tabla de rankings. GIRAI permanece fuera.",
    methodology_en:
      "Oxford Insights publishes the Government AI Readiness Index as PDF. Futuros extracts the overall total from the «Full rankings» tables in the 2023 and 2024 PDFs (pdftotext), versioned in `scripts/sources/gap/wave-f/oxford-gair-scores.json`, with a deep-link to the 2024 PDF. The XLSX dataset remains behind a form; the 2025 edition has no unambiguous overall total in the rankings table. GIRAI stays out.",
    methodology_pt:
      "A Oxford Insights publica o Government AI Readiness Index em PDF. A Futuros extrai a pontuação total das tabelas «Full rankings» dos PDF 2023 e 2024 (pdftotext), versionada em `scripts/sources/gap/wave-f/oxford-gair-scores.json`, com deep-link para o PDF 2024. O dataset XLSX continua atrás de formulário; a edição 2025 não traz total inequívoco na tabela de rankings. O GIRAI permanece de fora.",
    tier: "secondary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["ilia-", "ILIA"],
  ["girai-", "GIRAI"],
  ["gdb-", "GDB"],
];
