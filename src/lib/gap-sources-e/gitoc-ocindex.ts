import { srcMeta, type SourceModule } from "./_shared";

/**
 * GI-TOC Global Organized Crime Index — the Global Initiative Against
 * Transnational Organized Crime's biennial expert assessment of criminal
 * markets, criminal actors and state resilience for 193 countries, scored 1-10.
 * Ingested from the single keyless bulk workbook at
 * ocindex.net/assets/downloads/global_oc_index.xlsx (editions 2021, 2023, 2025);
 * citations point at the publisher's per-country profile page.
 *
 * Licence: no explicit or machine-readable licence is published on
 * ocindex.net (downloads, about, privacy and home page all checked live,
 * 2026-08-18). GI-TOC distributes the index freely and asks for attribution, so
 * it is recorded as `cite-only` rather than asserting a CC grant the publisher
 * has not made.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  GITOC_OCINDEX: srcMeta({
    key: "GITOC_OCINDEX",
    acronym: "GI-TOC OC Index",
    full: "Índice Global de Crimen Organizado (Global Organized Crime Index)",
    agency: "Global Initiative Against Transnational Organized Crime (GI-TOC), Ginebra — con apoyo del programa ENACT (Unión Europea, ISS e INTERPOL)",
    jurisdiction: "Global, 193 países (los 25 países Futuros incluidos)",
    url_root: "https://ocindex.net",
    cadence:
      "Bienal: ediciones 2019, 2021, 2023 y 2025. El archivo masivo publicado contiene únicamente 2021, 2023 y 2025.",
    cadence_en:
      "Biennial: 2019, 2021, 2023 and 2025 editions. The published bulk file contains only 2021, 2023 and 2025.",
    cadence_pt:
      "Bienal: edições 2019, 2021, 2023 e 2025. O arquivo em bloco publicado contém apenas 2021, 2023 e 2025.",
    methodology:
      "GI-TOC evalúa cada país con un panel de expertos y revisión regional, y asigna puntajes de 1 a 10 en dos ejes: criminalidad (mercados ilícitos y actores criminales, donde 10 es lo peor) y resiliencia (capacidad estatal y social de respuesta, donde 10 es lo mejor). No son conteos de delitos sino valoraciones expertas de prevalencia, valor e impacto, por lo que complementan —y no reemplazan— las tasas de homicidio y victimización ya presentes en el corpus. Futuros toma diecisiete series: los cuatro agregados, los mercados de cocaína, armas, trata de personas, extorsión, delitos financieros y cibernéticos, los delitos contra flora, fauna y recursos no renovables, los actores incrustados en el Estado y tres capacidades de resiliencia (antilavado, fuerzas del orden, sistema judicial). Solo hay tres observaciones por país (2021, 2023, 2025) y seis indicadores nacen en 2023, con dos observaciones. El archivo identifica países por nombre, no por código ISO. Sin licencia explícita publicada: uso con atribución.",
    methodology_en:
      "GI-TOC assesses every country through an expert panel with regional review, scoring 1 to 10 on two axes: criminality (illicit markets and criminal actors, where 10 is worst) and resilience (state and societal capacity to respond, where 10 is best). These are not crime counts but expert assessments of prevalence, value and impact, so they complement rather than replace the homicide and victimization rates already in the corpus. Futuros takes seventeen series: the four aggregates, the cocaine, arms, human-trafficking, extortion, financial-crime and cyber-dependent-crime markets, flora, fauna and non-renewable-resource crimes, state-embedded actors, and three resilience capacities (anti-money laundering, law enforcement, judicial system and detention). There are only three observations per country (2021, 2023, 2025) and six indicators begin in 2023, with two observations. The file identifies countries by name, not by ISO code. No explicit licence is published: use with attribution.",
    methodology_pt:
      "A GI-TOC avalia cada país por meio de um painel de especialistas com revisão regional e atribui notas de 1 a 10 em dois eixos: criminalidade (mercados ilícitos e atores criminosos, em que 10 é o pior) e resiliência (capacidade estatal e social de resposta, em que 10 é o melhor). Não são contagens de crimes, mas avaliações especializadas de prevalência, valor e impacto, de modo que complementam — e não substituem — as taxas de homicídio e vitimização já presentes no corpus. A Futuros toma dezessete séries: os quatro agregados, os mercados de cocaína, armas, tráfico de pessoas, extorsão, crimes financeiros e cibernéticos, os crimes contra flora, fauna e recursos não renováveis, os atores incrustados no Estado e três capacidades de resiliência (antilavagem, forças policiais, sistema judicial). Há apenas três observações por país (2021, 2023, 2025) e seis indicadores começam em 2023, com duas observações. O arquivo identifica países por nome, não por código ISO. Sem licença explícita publicada: uso com atribuição.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["gitoc-oc-", "GITOC_OCINDEX"]];
