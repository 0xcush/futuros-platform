import { srcMeta, type SourceModule } from "./_shared";

/**
 * ENDI Ecuador — documented gap. Landing was password-protected when last checked.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  ENDI: srcMeta({
    key: "ENDI",
    acronym: "ENDI",
    full: "Encuesta Nacional sobre Desnutrición Infantil (INEC, Ecuador)",
    agency: "Instituto Nacional de Estadística y Censos (INEC), Ecuador",
    jurisdiction: "Ecuador",
    url_root: "https://www.ecuadorencifras.gob.ec/endi/",
    cadence: "Por ronda ENDI. Esta ola no ingiere valores (landing protegido).",
    cadence_en: "By ENDI round. No values are ingested (landing protected).",
    cadence_pt: "Por rodada ENDI. Esta onda não ingere valores (landing protegido).",
    methodology:
      "La ENDI es la encuesta oficial de desnutrición crónica infantil (DCI) de Ecuador. El 22 de agosto de 2026 la landing de INEC estaba protegida por contraseña y la página alternativa no publicó un xlsx ni un boletín con cifras extraíbles. Futuros no transcribe un DCI inventado. El camino vivo es `cepal_desnutricion` en las celdas de salud y cohesión, más JME y DHS cuando esas fuentes publican Ecuador.",
    methodology_en:
      "ENDI is Ecuador's official chronic-child-malnutrition (DCI) survey. On 22 August 2026 INEC's landing was password-protected and the alternate page published no xlsx and no bulletin with extractable figures. Futuros does not transcribe an invented DCI. The live path is `cepal_desnutricion` in the health and cohesion cells, plus JME and DHS when those sources publish Ecuador.",
    methodology_pt:
      "A ENDI é a pesquisa oficial de desnutrição crônica infantil (DCI) do Equador. Em 22 de agosto de 2026 a landing do INEC estava protegida por senha e a página alternativa não publicou xlsx nem boletim com cifras extraíveis. A Futuros não transcreve um DCI inventado. O caminho vivo é `cepal_desnutricion` nas células de saúde e coesão, mais JME e DHS quando essas fontes publicam o Equador.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["endi-", "ENDI"]];
