/**
 * Entorno de negocios e informalidad — tres registros del Banco Mundial.
 *
 * Los tres viven en un solo módulo porque el adaptador `wb-business.ts` los
 * descarga en una sola corrida, pero son publicaciones distintas, con equipos,
 * cadencias y transportes distintos, y por eso son tres `SourceMeta`:
 *
 *   WB_ENTREPRENEURSHIP — Entrepreneurship Database (registro de sociedades de
 *     responsabilidad limitada creadas cada año), servida por la API v2 clásica.
 *   WB_ES — Enterprise Surveys (encuesta a firmas), servida por Data360.
 *   WB_INFORMALITY — Informal Economy Database (Elgin/Kose/Ohnsorge/Yu 2021),
 *     un único libro XLSX estático que termina en 2020.
 *
 * Ninguna de las tres estaba registrada: las 12 bases Data360 ya cableadas
 * (ITU, GovTech, SPI, RISE, SE4ALL, LPI, WITS, EdStats, ASPIRE, BOOST, Findex,
 * EPI) no incluyen WB_ES, y ningún adaptador previo toca IC.BUS.* ni el libro
 * de informalidad.
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  WB_ENTREPRENEURSHIP: srcMeta({
    key: "WB_ENTREPRENEURSHIP",
    acronym: "WB Entrepreneurship DB",
    full: "Banco Mundial · Entrepreneurship Database (IC.BUS.*)",
    agency: "Grupo Banco Mundial, Development Economics Data Group (DECDG), Washington D. C.",
    jurisdiction: "Global (22 de los 25 países Futuros)",
    url_root: "https://www.worldbank.org/en/programs/entrepreneurship",
    cadence:
      "Anual, con rezago de un a dos años; la serie consultada declara «lastupdated» 2026-07-13 y llega hasta 2024.",
    cadence_en:
      "Annual, with a one-to-two-year lag; the series consulted declares lastupdated 2026-07-13 and runs through 2024.",
    cadence_pt:
      "Anual, com defasagem de um a dois anos; a série consultada declara lastupdated 2026-07-13 e vai até 2024.",
    methodology:
      "El Banco Mundial pide a los registros mercantiles nacionales el número de sociedades de responsabilidad limitada (o su equivalente local) inscritas cada año calendario, y publica dos series: el conteo absoluto y su densidad por cada 1.000 personas de 15 a 64 años. Futuros ingiere ambas desde la API v2 (indicadores IC.BUS.NREG e IC.BUS.NDNS.ZS), de 2006 a 2024. Cuba, Nicaragua y Venezuela no reportan y quedan fuera. Se trata de creación formal de empresas, no de firmas activas ni de supervivencia: un pico puede reflejar una reforma registral y no más actividad económica. Los indicadores vecinos IC.REG.DURS e IC.FRM.INFM.ZS están archivados y la API los rechaza; no se ingieren.",
    methodology_en:
      "The World Bank asks national business registries for the number of limited-liability companies (or the local equivalent) newly registered each calendar year, and publishes two series: the absolute count and its density per 1,000 people aged 15-64. Futuros ingests both from the v2 API (indicators IC.BUS.NREG and IC.BUS.NDNS.ZS), 2006 to 2024. Cuba, Nicaragua and Venezuela do not report and are excluded. This measures formal company creation, not active firms or firm survival: a spike can reflect a registry reform rather than more economic activity. The neighbouring indicators IC.REG.DURS and IC.FRM.INFM.ZS are archived and rejected by the API; they are not ingested.",
    methodology_pt:
      "O Banco Mundial solicita aos registros mercantis nacionais o número de sociedades de responsabilidade limitada (ou equivalente local) inscritas a cada ano civil e publica duas séries: a contagem absoluta e sua densidade por 1.000 pessoas de 15 a 64 anos. A Futuros ingere ambas pela API v2 (indicadores IC.BUS.NREG e IC.BUS.NDNS.ZS), de 2006 a 2024. Cuba, Nicarágua e Venezuela não reportam e ficam de fora. Mede-se a criação formal de empresas, não firmas ativas nem sobrevivência: um pico pode refletir uma reforma registral e não mais atividade econômica. Os indicadores vizinhos IC.REG.DURS e IC.FRM.INFM.ZS estão arquivados e são rejeitados pela API; não são ingeridos.",
    tier: "primary",
    license: "cc-by",
  }),

  WB_ES: srcMeta({
    key: "WB_ES",
    acronym: "WB Enterprise Surveys",
    full: "Banco Mundial · Enterprise Surveys (vía Data360)",
    agency: "Grupo Banco Mundial, Enterprise Analysis Unit, Washington D. C.",
    jurisdiction: "Global (21 a 22 de los 25 países Futuros)",
    url_root: "https://www.enterprisesurveys.org/en/enterprisesurveys",
    cadence:
      "Por olas de encuesta, no anual: cada país se releva cada 4 a 8 años (Argentina 2006, 2010, 2017 y 2026; Brasil 2009 y 2025), de modo que la serie tiene entre 2 y 4 puntos por país.",
    cadence_en:
      "By survey wave, not annual: each country is fielded every 4-8 years (Argentina 2006, 2010, 2017 and 2026; Brazil 2009 and 2025), so the series carries 2 to 4 points per country.",
    cadence_pt:
      "Por ondas de pesquisa, não anual: cada país é pesquisado a cada 4 a 8 anos (Argentina 2006, 2010, 2017 e 2026; Brasil 2009 e 2025), de modo que a série tem de 2 a 4 pontos por país.",
    methodology:
      "Encuesta presencial a una muestra estratificada de empresas formales de manufactura y servicios (excluye agricultura, sector público y microempresas de menos de cinco empleados), con ponderadores que la hacen representativa del sector privado formal no agrícola. Futuros toma seis indicadores del corte «todas las firmas» (códigos WB_ES_T_*, frente a los cortes de manufactura WB_ES_M_* y servicios WB_ES_S_*) y sólo las filas totales: cada indicador viene además desagregado por sector, tamaño de firma, exportación y propiedad, y mezclar esos cortes concatenaría series incompatibles. El año es el de relevamiento, no de publicación. Cuba y Haití nunca fueron encuestados; Guyana tiene una sola ola y se descarta.",
    methodology_en:
      "A face-to-face survey of a stratified sample of formal manufacturing and services firms (excluding agriculture, the public sector and micro firms under five employees), weighted to represent the formal non-agricultural private sector. Futuros takes six indicators from the all-firms cut (codes WB_ES_T_*, as opposed to the manufacturing WB_ES_M_* and services WB_ES_S_* cuts) and only the total rows: each indicator also ships broken down by sector, firm size, exporter status and ownership, and mixing those cuts would concatenate incompatible series. The year is the fieldwork year, not the publication year. Cuba and Haiti have never been surveyed; Guyana has a single wave and is dropped.",
    methodology_pt:
      "Pesquisa presencial com amostra estratificada de empresas formais da indústria e de serviços (exclui agricultura, setor público e microempresas com menos de cinco empregados), ponderada para representar o setor privado formal não agrícola. A Futuros toma seis indicadores do recorte «todas as firmas» (códigos WB_ES_T_*, e não os recortes de indústria WB_ES_M_* e serviços WB_ES_S_*) e apenas as linhas totais: cada indicador também é publicado desagregado por setor, porte, exportação e propriedade, e misturar esses recortes concatenaria séries incompatíveis. O ano é o de campo, não o de publicação. Cuba e Haiti nunca foram pesquisados; a Guiana tem uma única onda e é descartada.",
    tier: "primary",
    license: "cc-by",
  }),

  WB_INFORMALITY: srcMeta({
    key: "WB_INFORMALITY",
    acronym: "WB Informal Economy DB",
    full: "Banco Mundial · Informal Economy Database (Elgin, Kose, Ohnsorge y Yu)",
    agency: "Grupo Banco Mundial, Prospects Group, Washington D. C.",
    jurisdiction: "Global (22 a 25 de los 25 países Futuros)",
    url_root: "https://www.worldbank.org/en/research/brief/informal-economy-database",
    cadence:
      "Estática: un único libro XLSX publicado junto al documento de 2021 y sin actualizaciones posteriores. La serie termina en 2020 y es una capa histórica, no una fuente viva.",
    cadence_en:
      "Static: a single XLSX workbook published alongside the 2021 paper, with no later updates. The series ends in 2020 and is a historical layer, not a live feed.",
    cadence_pt:
      "Estática: uma única planilha XLSX publicada junto ao artigo de 2021 e sem atualizações posteriores. A série termina em 2020 e é uma camada histórica, não uma fonte viva.",
    methodology:
      "Panel comparable de informalidad construido por Elgin, Kose, Ohnsorge y Yu (2021) para 150 y pico de economías. Futuros ingiere tres de sus hojas: DGE_p y MIMIC_p, dos estimaciones del producto informal como porcentaje del PIB oficial obtenidas con métodos distintos —un modelo de equilibrio general dinámico y un modelo de indicadores y causas múltiples—, y SEMP_p, el empleo por cuenta propia como porcentaje del empleo total. Son estimaciones de modelo, no observaciones de encuesta: DGE y MIMIC pueden diferir en más de diez puntos para el mismo país-año y deben leerse como un rango. Cuba falta en todas salvo SEMP_p; Guyana y Haití faltan en DGE_p. No se ingieren las hojas Infemp_p e Infsize_p, que reproducen la serie armonizada de la OIT que Futuros ya toma directamente de ILOSTAT, ni Pension_p, cuya última observación es de 2008. El Banco Mundial no publica una página por país para esta base: la cita apunta al libro Excel exacto y versionado que contiene la fila, que es el objetivo verificable disponible.",
    methodology_en:
      "A comparable informality panel built by Elgin, Kose, Ohnsorge and Yu (2021) for some 150 economies. Futuros ingests three of its sheets: DGE_p and MIMIC_p, two estimates of informal output as a share of official GDP produced by different methods — a dynamic general equilibrium model and a multiple-indicators-multiple-causes model — and SEMP_p, self-employment as a share of total employment. These are model estimates, not survey observations: DGE and MIMIC can differ by more than ten points for the same country-year and should be read as a range. Cuba is missing from all but SEMP_p; Guyana and Haiti are missing from DGE_p. The Infemp_p and Infsize_p sheets are not ingested — they reproduce the harmonized ILO series Futuros already takes directly from ILOSTAT — nor is Pension_p, whose last observation is 2008. The World Bank publishes no per-country page for this database: the citation points at the exact versioned Excel workbook containing the row, which is the verifiable target available.",
    methodology_pt:
      "Painel comparável de informalidade construído por Elgin, Kose, Ohnsorge e Yu (2021) para cerca de 150 economias. A Futuros ingere três de suas abas: DGE_p e MIMIC_p, duas estimativas do produto informal como porcentagem do PIB oficial obtidas por métodos distintos — um modelo de equilíbrio geral dinâmico e um modelo de múltiplos indicadores e múltiplas causas — e SEMP_p, o trabalho por conta própria como porcentagem do emprego total. São estimativas de modelo, não observações de pesquisa: DGE e MIMIC podem diferir em mais de dez pontos para o mesmo país-ano e devem ser lidas como um intervalo. Cuba falta em todas menos SEMP_p; Guiana e Haiti faltam em DGE_p. Não se ingerem as abas Infemp_p e Infsize_p, que reproduzem a série harmonizada da OIT que a Futuros já toma diretamente do ILOSTAT, nem Pension_p, cuja última observação é de 2008. O Banco Mundial não publica uma página por país para esta base: a citação aponta para a planilha Excel exata e versionada que contém a linha, que é o alvo verificável disponível.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["wbentre-ndns", "WB_ENTREPRENEURSHIP"],
  ["wbentre-nreg", "WB_ENTREPRENEURSHIP"],
  ["wbes-infor1", "WB_ES"],
  ["wbes-infor2", "WB_ES"],
  ["wbes-corr1", "WB_ES"],
  ["wbes-fin15", "WB_ES"],
  ["wbes-gend4", "WB_ES"],
  ["wbes-obst9", "WB_ES"],
  ["wbinfl-dge", "WB_INFORMALITY"],
  ["wbinfl-mimic", "WB_INFORMALITY"],
  ["wbinfl-semp", "WB_INFORMALITY"],
];
