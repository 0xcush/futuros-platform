import { srcMeta, type SourceModule } from "./_shared";

/**
 * RICYT CyT comparative API — wired 2026-09-12 after Firecrawl proved the
 * SPA tables are real and the JSON endpoint
 * `/api/comparative/ALL/{start},{end}/{INDICATOR}` was identified from the
 * app's cmp.app.js. Deep links point at the comparative explorer URL for the
 * exact indicator code.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  RICYT: srcMeta({
    key: "RICYT",
    acronym: "RICYT",
    full: "Red de Indicadores de Ciencia y Tecnología Iberoamericana e Interamericana",
    agency: "RICYT / OCTS-OEI",
    jurisdiction: "Iberoamérica (subconjunto de los 25 países Futuros cuando hay serie)",
    url_root: "https://www.ricyt.org",
    cadence:
      "Anual. API JSON `app.ricyt.org/api/comparative/ALL/{inicio},{fin}/{código}` (descubierta 2026-09-12; el HTML del explorador es SPA).",
    cadence_en:
      "Annual. JSON API `app.ricyt.org/api/comparative/ALL/{start},{end}/{code}` (found 2026-09-12; the explorer HTML is a SPA).",
    cadence_pt:
      "Anual. API JSON `app.ricyt.org/api/comparative/ALL/{início},{fim}/{código}` (descoberta em 2026-09-12; o HTML do explorador é SPA).",
    methodology:
      "RICYT compila indicadores de ciencia y tecnología para Iberoamérica. Futuros ingiere tres series vía la API comparative (GERD % PIB, investigadoras % HC, investigadores por 1.000 PEA EJC). Los valores PERCENTAGE llegan como fracción y se escalan ×100 para alinearse con UIS/WB. Cada cifra cita el explorador comparative del código de indicador. La sonda Firecrawl del 12-sep-2026 confirmó las tablas renderizadas; el ingest de producción usa la API JSON (sin créditos Firecrawl). No se inventan celdas vacías.",
    methodology_en:
      "RICYT compiles science and technology indicators for Ibero-America. Futuros ingests three series via the comparative API (GERD % GDP, female researchers % HC, researchers per 1,000 labour force FTE). PERCENTAGE values arrive as fractions and are scaled ×100 to match UIS/WB. Each figure cites the comparative explorer for that indicator code. A Firecrawl probe on 12 Sep 2026 confirmed the rendered tables; production ingest uses the JSON API (no Firecrawl credits). Empty cells are never invented.",
    methodology_pt:
      "A RICYT compila indicadores de ciência e tecnologia para a Ibero-América. A Futuros ingere três séries via a API comparative (GERD % PIB, pesquisadoras % HC, pesquisadores por 1.000 PEA EJC). Valores PERCENTAGE chegam como fração e são escalados ×100 para alinhar com UIS/WB. Cada cifra cita o explorador comparative do código do indicador. Uma sonda Firecrawl em 12-set-2026 confirmou as tabelas renderizadas; o ingest de produção usa a API JSON (sem créditos Firecrawl). Células vazias nunca são inventadas.",
    tier: "secondary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["ricyt-", "RICYT"]];
