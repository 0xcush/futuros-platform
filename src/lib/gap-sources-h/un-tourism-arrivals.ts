import { srcMeta, type SourceModule } from "../gap-sources-e/_shared";

/**
 * UN Tourism Statistics Database (ex-UNWTO) · inbound tourism.
 * Adapter: scripts/sources/gap/wave-h/un-tourism-arrivals.ts.
 *
 * License posture: attribution only. No explicit open license (site footer
 * "all rights reserved"); each xlsx carries a suggested citation. Values are
 * republished as cited statistics, as WB WDI and OWID do with the same series.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  UNTOURISM: srcMeta({
    key: "UNTOURISM",
    acronym: "UN Tourism",
    full: "UN Tourism Statistics Database · Inbound Tourism (llegadas y gasto receptor)",
    agency: "ONU Turismo (Organización Mundial del Turismo, OMT/UNWTO), Madrid",
    jurisdiction: "Global (los 25 países Futuros reportan; cobertura por indicador varía)",
    url_root: "https://www.untourism.int/tourism-statistics/tourism-data-inbound-tourism",
    cadence:
      "Anual (publicación de diciembre; llegadas 1995-2024). El archivo xlsx cambia de ruta en cada edición.",
    cadence_en:
      "Annual (December release; arrivals 1995-2024). The xlsx file path changes with every edition.",
    cadence_pt:
      "Anual (publicação de dezembro; chegadas 1995-2024). O arquivo xlsx muda de caminho a cada edição.",
    methodology:
      "Estadísticas de turismo receptor que los puntos focales nacionales reportan a ONU Turismo según las Recomendaciones Internacionales para Estadísticas de Turismo 2008. Futuros toma cuatro series con socio Mundo (999): ingresos por viajes y gasto total de balanza de pagos (millones USD corrientes, muchas filas de fuente FMI) y llegadas de visitantes y de turistas con pernoctación (miles de viajes), desde 2000. Se omite el país cuyo último dato es anterior al umbral de vigencia de dos años; nunca se imputa. Valores provisionales (P) o con definición distinta (D) se publican tal cual. La cita apunta al xlsx de la edición con el código de indicador y el código M49. El cuestionario unificado está en transición y puede revisar cifras. Indicadores neutrales: niveles absolutos que escalan con el tamaño del país.",
    methodology_en:
      "Inbound tourism statistics reported to UN Tourism by national focal points under the International Recommendations for Tourism Statistics 2008. Futuros takes four series with partner World (999): travel receipts and total balance-of-payments expenditure (millions of current USD, many rows sourced from the IMF) and arrivals of visitors and of overnight tourists (thousands of trips), from 2000. A country whose latest point is older than the two-year freshness threshold is omitted; nothing is imputed. Provisional (P) or definition-differs (D) values are published as reported. The citation points at the edition's xlsx with the indicator code and M49 code. The unified questionnaire is in transition and figures may be revised. Neutral indicators: absolute levels that scale with country size.",
    methodology_pt:
      "Estatísticas de turismo receptivo que os pontos focais nacionais reportam à ONU Turismo segundo as Recomendações Internacionais para Estatísticas de Turismo 2008. A Futuros usa quatro séries com parceiro Mundo (999): receitas de viagens e gasto total do balanço de pagamentos (milhões de USD correntes, muitas linhas com fonte FMI) e chegadas de visitantes e de turistas com pernoite (milhares de viagens), desde 2000. O país cujo último dado é anterior ao limiar de vigência de dois anos é omitido; nada é imputado. Valores provisórios (P) ou com definição distinta (D) são publicados como reportados. A citação aponta para o xlsx da edição com o código do indicador e o código M49. O questionário unificado está em transição e pode revisar números. Indicadores neutros: níveis absolutos que crescem com o tamanho do país.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["untourism-rcpt-", "UNTOURISM"],
  ["untourism-bop-", "UNTOURISM"],
  ["untourism-vstr-", "UNTOURISM"],
  ["untourism-tour-", "UNTOURISM"],
  ["untourism-", "UNTOURISM"],
];
