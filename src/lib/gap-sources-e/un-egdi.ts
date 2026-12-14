import { srcMeta, type SourceModule } from "./_shared";

/**
 * UN DESA E-Government Knowledgebase (eGovKB) — the publication surface of the
 * biennial United Nations E-Government Survey. Keyless, server-rendered country
 * pages; no API, no bulk export. No Creative Commons banner anywhere on the
 * site: the footer asserts "Copyright by United Nations", i.e. the UN terms of
 * use (reuse with attribution, commercial reuse by permission), so the licence
 * is recorded as `non-commercial` — the conservative reading.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  UN_EGOVKB: srcMeta({
    key: "UN_EGOVKB",
    acronym: "ONU DESA · EGDI",
    full: "Encuesta de Gobierno Electrónico de las Naciones Unidas · Base de conocimiento sobre gobierno electrónico (eGovKB)",
    agency: "Departamento de Asuntos Económicos y Sociales de las Naciones Unidas (UN DESA), División de Instituciones Públicas y Gobierno Digital",
    jurisdiction: "Global · 193 Estados miembros (los 25 países Futuros)",
    url_root: "https://publicadministration.un.org/egovkb/",
    cadence:
      "Bienal: doce ediciones desde 2003 (2003, 2004, 2005, 2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2024); anual en las tres primeras y bienal desde 2008.",
    cadence_en:
      "Biennial: twelve editions since 2003 (2003, 2004, 2005, 2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2024); annual for the first three and biennial from 2008.",
    cadence_pt:
      "Bienal: doze edições desde 2003 (2003, 2004, 2005, 2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2024); anual nas três primeiras e bienal a partir de 2008.",
    methodology:
      "UN DESA evalúa en cada edición los portales nacionales de los 193 Estados miembros y construye el EGDI como promedio de tres subíndices: servicios en línea (cuestionario aplicado por evaluadores sobre lo que un ciudadano puede efectivamente hacer en el sitio del Estado), infraestructura de telecomunicaciones (indicadores UIT) y capital humano (alfabetización y matrícula). El Índice de Participación Electrónica mide por separado información, consulta y decisión en línea. Futuros ingiere los cinco valores 0-1 de las doce ediciones desde las páginas país de eGovKB, que son la única forma legible por máquina que publica la fuente. No ingiere los puestos del ranking: el denominador cambió de 173 a 193 países entre 2003 y 2024. Los ceros del EGDI y de servicios en línea señalan país no evaluado en esa edición y se descartan; un cero en participación electrónica sí es una puntuación real. Cada subíndice se normaliza dentro de su propia edición, de modo que los niveles son comparables entre países dentro de un año y solo indicativos entre ediciones. Licencia: términos de uso de la ONU, atribución y uso no comercial.",
    methodology_en:
      "In each edition UN DESA assesses the national portals of all 193 member states and builds the EGDI as the average of three sub-indices: online service (a questionnaire applied by assessors on what a citizen can actually do on the state's site), telecommunication infrastructure (ITU indicators) and human capital (literacy and enrolment). The E-Participation Index separately measures online information, consultation and decision-making. Futuros ingests the five 0-1 values for all twelve editions from the eGovKB country pages, the only machine-readable form the source publishes. It does not ingest the ranks: the denominator moved from 173 to 193 countries between 2003 and 2024. Zeros in the EGDI and online-service tables flag a country not assessed in that edition and are dropped; a zero in the E-Participation Index is a real score. Each sub-index is normalised within its own edition, so levels compare across countries within a year and are only indicative across editions. Licence: UN terms of use, attribution and non-commercial.",
    methodology_pt:
      "Em cada edição o UN DESA avalia os portais nacionais dos 193 Estados membros e constrói o EGDI como média de três subíndices: serviços on-line (questionário aplicado por avaliadores sobre o que um cidadão consegue de fato fazer no site do Estado), infraestrutura de telecomunicações (indicadores UIT) e capital humano (alfabetização e matrícula). O Índice de Participação Eletrônica mede separadamente informação, consulta e decisão on-line. A Futuros ingere os cinco valores 0-1 das doze edições a partir das páginas de país do eGovKB, a única forma legível por máquina que a fonte publica. Não ingere as posições do ranking: o denominador passou de 173 para 193 países entre 2003 e 2024. Os zeros do EGDI e de serviços on-line indicam país não avaliado naquela edição e são descartados; um zero na participação eletrônica é uma pontuação real. Cada subíndice é normalizado dentro da própria edição, de modo que os níveis são comparáveis entre países dentro de um ano e apenas indicativos entre edições. Licença: termos de uso da ONU, atribuição e uso não comercial.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["unegov-egdi", "UN_EGOVKB"],
  ["unegov-epart", "UN_EGOVKB"],
  ["unegov-osi", "UN_EGOVKB"],
  ["unegov-tii", "UN_EGOVKB"],
  ["unegov-hci", "UN_EGOVKB"],
];
