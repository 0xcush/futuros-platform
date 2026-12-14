import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * Conab · Série histórica de grãos por Unidade da Federação (Brasil).
 * Written by scripts/bake-adm1-conab.ts into parameter-cache-adm1-series.
 * Citation ids: conab-graos-bra-<uf-slug>-<closing year>.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  CONAB: srcMeta({
    key: "CONAB",
    acronym: "Conab",
    full: "Companhia Nacional de Abastecimento · Série histórica de grãos por UF",
    agency: "Companhia Nacional de Abastecimento (Conab), Ministério do Desenvolvimento Agrário, Brasil",
    jurisdiction: "Brasil (27 Unidades da Federação)",
    url_root: "https://www.gov.br/conab/pt-br/atuacao/informacoes-agropecuarias/safras/series-historicas",
    cadence: "Mensual (boletín de levantamiento de granos); serie anual por zafra.",
    cadence_en: "Monthly (grain survey bulletin); annual series by crop year.",
    cadence_pt: "Mensal (boletim de levantamento de grãos); série anual por safra.",
    methodology:
      "Conab publica, para cada Unidade da Federação, el área sembrada (mil ha), el rendimiento medio (kg/ha) y la producción (mil t) del conjunto de granos, zafras 1976/77 en adelante, a partir de su levantamiento mensual con productores, cooperativas y agentes técnicos. Futuros toma el archivo brasilufseriehist.xls sin modificar las cifras, fecha cada zafra en su año de cierre (2024/25 = 2025) y descarta la última columna, que es una previsión y no un dato cerrado. La referencia nacional es la fila BRASIL de la misma hoja. No se derivan cocientes propios. Licencia del portal: CC BY-ND 3.0 BR, con atribución.",
    methodology_en:
      "Conab publishes, for each Brazilian state (UF), planted area (thousand ha), average yield (kg/ha) and production (thousand t) for all grains combined, crop years 1976/77 onward, from its monthly survey of producers, cooperatives and field technicians. Futuros takes the brasilufseriehist.xls file without altering figures, dates each crop year by its closing year (2024/25 = 2025) and drops the last column, which is a forecast rather than a closed figure. The national reference is the BRASIL row of the same sheet. No ratios of our own are derived. Portal licence: CC BY-ND 3.0 BR, with attribution.",
    methodology_pt:
      "A Conab publica, para cada Unidade da Federação, a área plantada (mil ha), a produtividade média (kg/ha) e a produção (mil t) do conjunto de grãos, safras 1976/77 em diante, a partir do seu levantamento mensal com produtores, cooperativas e agentes técnicos. A Futuros usa o arquivo brasilufseriehist.xls sem alterar os números, data cada safra pelo ano de encerramento (2024/25 = 2025) e descarta a última coluna, que é uma previsão e não um dado fechado. A referência nacional é a linha BRASIL da mesma planilha. Não derivamos razões próprias. Licença do portal: CC BY-ND 3.0 BR, com atribuição.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["conab-graos-bra-", "CONAB"],
  ["conab-", "CONAB"],
];
