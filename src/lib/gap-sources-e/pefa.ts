/**
 * PEFA — Public Expenditure and Financial Accountability (2016 framework).
 *
 * Zenodo CC BY compilation of 121 assessments (doi-adjacent record 19349259).
 * Letter grades → numeric mean of PI-01…PI-31. Sparse LAC multi-year coverage
 * (≥2 assessments): COL, CRI, DOM, JAM, PRY.
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  PEFA: srcMeta({
    key: "PEFA",
    acronym: "PEFA",
    full: "PEFA · Public Expenditure and Financial Accountability",
    agency: "PEFA Secretariat (World Bank / multi-donor) — ratings via Zenodo 2016-framework compilation",
    jurisdiction: "Global (5 Futuros geos with ≥2 assessments in the 2016-framework file)",
    url_root: "https://www.pefa.org/",
    cadence:
      "Por evaluación (no anual): cada país se evalúa cada 4–8 años; Futuros toma el promedio de PI-01–31 solo cuando hay ≥2 evaluaciones.",
    cadence_en:
      "By assessment (not annual): each country is assessed every 4–8 years; Futuros takes the PI-01–31 mean only when ≥2 assessments exist.",
    cadence_pt:
      "Por avaliação (não anual): cada país é avaliado a cada 4–8 anos; a Futuros usa a média PI-01–31 só quando há ≥2 avaliações.",
    methodology:
      "PEFA califica la gestión financiera pública en 31 indicadores (marco 2016) con notas A–D(+). Futuros descarga la compilación abierta de Zenodo (PEFA_2016_Assessments_Formatted.xlsx), convierte A=4…D=1 (+0,33 si hay '+'), promedia los PI principales con ≥10 notas válidas, y emite una serie por año de evaluación. No es un promedio oficial del Secretariado PEFA; es una transcripción reproducible del archivo publicado. No reemplaza BOOST (ejecución presupuestaria) — mide calidad institucional.",
    methodology_en:
      "PEFA rates public financial management on 31 indicators (2016 framework) with A–D(+) scores. Futuros downloads the open Zenodo compilation (PEFA_2016_Assessments_Formatted.xlsx), maps A=4…D=1 (+0.33 for '+'), averages main PIs with ≥10 valid scores, and emits one point per assessment year. This is not an official PEFA Secretariat aggregate; it is a reproducible transcription of the published workbook. It does not replace BOOST (budget execution) — it measures institutional quality.",
    methodology_pt:
      "O PEFA classifica a gestão financeira pública em 31 indicadores (marco 2016) com notas A–D(+). A Futuros baixa a compilação aberta do Zenodo (PEFA_2016_Assessments_Formatted.xlsx), mapeia A=4…D=1 (+0,33 com '+'), média os PIs principais com ≥10 notas válidas e emite um ponto por ano de avaliação. Não é um agregado oficial do Secretariado PEFA; é uma transcrição reprodutível da planilha publicada. Não substitui o BOOST (execução orçamentária) — mede qualidade institucional.",
    tier: "secondary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["pefa-", "PEFA"]];
