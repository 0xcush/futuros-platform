import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * LAPOP AmericasBarometer (Vanderbilt CGD). Keyless path: LAPOP's own Data
 * Playground backend on Hugging Face, pinned by commit. Aggregates only; the
 * LAPOP Datasets Usage Agreement forbids redistributing the microdata.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  LAPOP: srcMeta({
    key: "LAPOP",
    acronym: "LAPOP",
    full: "AmericasBarometer · LAPOP Lab (Vanderbilt Center for Global Democracy)",
    agency: "LAPOP Lab, Vanderbilt University",
    jurisdiction: "Américas (24 de los 25 países Futuros; Venezuela sin ronda en el archivo)",
    url_root: "https://www.vanderbilt.edu/cgd/americasbarometer/",
    cadence:
      "Por ronda, cada 2-3 años (2004-2023; ronda 2025/26 con trabajo de campo en ambos años).",
    cadence_en:
      "Per wave, every 2-3 years (2004-2023; 2025/26 wave fielded across both years).",
    cadence_pt:
      "Por rodada, a cada 2-3 anos (2004-2023; rodada 2025/26 com campo nos dois anos).",
    methodology:
      "Encuesta nacional probabilística de opinión pública (unas 1.500 entrevistas por país y ronda). Futuros lee el archivo que alimenta el Data Playground oficial de LAPOP en Hugging Face (fijado por commit) y calcula, por país y ronda, el porcentaje ponderado con weight1500 de respuestas válidas en el rango indicado (p. ej. ing4 de 5 a 7). Se excluyen no respuestas y preguntas no aplicadas; se descartan rondas con menos de 300 respuestas válidas; el año es el año modal de trabajo de campo. Solo se publican agregados, nunca microdatos. Estos datos fueron provistos por LAPOP Lab de la Universidad de Vanderbilt, que no se responsabiliza por ninguna interpretación de los mismos.",
    methodology_en:
      "Nationally representative probability survey of public opinion (about 1,500 interviews per country and wave). Futuros reads the file behind LAPOP's official Data Playground on Hugging Face (pinned by commit) and computes, per country and wave, the weight1500-weighted share of valid answers in the stated range (e.g. ing4 5 to 7). Non-responses and items not asked are excluded; waves with fewer than 300 valid answers are dropped; the year is the modal fieldwork year. Only aggregates are published, never microdata. These data were supplied by LAPOP Lab at Vanderbilt University, which takes no responsibility for any interpretation of the data.",
    methodology_pt:
      "Pesquisa probabilística nacional de opinião pública (cerca de 1.500 entrevistas por país e rodada). A Futuros lê o arquivo por trás do Data Playground oficial do LAPOP no Hugging Face (fixado por commit) e calcula, por país e rodada, a proporção ponderada por weight1500 de respostas válidas na faixa indicada (p. ex. ing4 de 5 a 7). Não respostas e perguntas não aplicadas são excluídas; rodadas com menos de 300 respostas válidas são descartadas; o ano é o ano modal do trabalho de campo. Só se publicam agregados, nunca microdados. Estes dados foram fornecidos pelo LAPOP Lab da Universidade Vanderbilt, que não se responsabiliza por nenhuma interpretação dos mesmos.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["lapop-ing4-", "LAPOP"],
  ["lapop-pn4-", "LAPOP"],
  ["lapop-b47a-", "LAPOP"],
  ["lapop-b18-", "LAPOP"],
  ["lapop-vic1ext-", "LAPOP"],
  ["lapop-aoj11-", "LAPOP"],
  ["lapop-exc6-", "LAPOP"],
  ["lapop-it1-", "LAPOP"],
  ["lapop-fs2-", "LAPOP"],
  ["lapop-", "LAPOP"],
];
