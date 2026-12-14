import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * GBIF · Global Biodiversity Information Facility. Aggregate occurrence counts
 * only (API facet counts), attributed to GBIF.org. New key; no collision with
 * any key in source-registry.ts or the E/F/G gap registries (checked 2026-09-30).
 */
export const SOURCES: SourceModule["SOURCES"] = {
  GBIF: srcMeta({
    key: "GBIF",
    acronym: "GBIF",
    full: "Global Biodiversity Information Facility (GBIF.org)",
    agency: "GBIF Secretariat (red intergubernamental de países participantes)",
    jurisdiction: "Global (25 de los 25 países Futuros con registros)",
    url_root: "https://www.gbif.org",
    cadence: "Índice continuo (rastreo semanal de conjuntos de datos); Futuros publica totales anuales hasta el año t-2.",
    cadence_en: "Continuous index (weekly dataset crawls); Futuros publishes yearly totals up to year t-2.",
    cadence_pt: "Índice contínuo (rastreamento semanal de conjuntos de dados); a Futuros publica totais anuais até o ano t-2.",
    methodology:
      "GBIF agrega registros de ocurrencia de especies publicados por museos, herbarios, agencias y plataformas de ciencia ciudadana. Futuros consulta la API de búsqueda de ocurrencias por país (código ISO2) con la faceta `year` y guarda solo conteos agregados: registros totales por año de observación, registros publicados por instituciones del mismo país (`publishingCountry`) y la proporción entre ambos, calculada solo si el año suma al menos 100 registros. Se omiten el año en curso y el anterior porque aún se están cargando. Los conteos miden esfuerzo de movilización de datos y ciencia ciudadana, no biodiversidad, por eso son neutrales. Los datos originales son CC0, CC BY o CC BY-NC según el conjunto.",
    methodology_en:
      "GBIF aggregates species occurrence records published by museums, herbaria, agencies and citizen-science platforms. Futuros queries the occurrence search API per country (ISO2 code) with the `year` facet and stores aggregate counts only: total records per year of observation, records published by institutions of the same country (`publishingCountry`), and the share between them, computed only when the year totals at least 100 records. The current and previous years are omitted because they are still loading. Counts measure data-mobilization effort and citizen science, not biodiversity, so they are neutral. Underlying data are CC0, CC BY or CC BY-NC per dataset.",
    methodology_pt:
      "O GBIF agrega registros de ocorrência de espécies publicados por museus, herbários, agências e plataformas de ciência cidadã. A Futuros consulta a API de busca de ocorrências por país (código ISO2) com a faceta `year` e guarda apenas contagens agregadas: registros totais por ano de observação, registros publicados por instituições do próprio país (`publishingCountry`) e a proporção entre eles, calculada só quando o ano soma pelo menos 100 registros. O ano corrente e o anterior são omitidos porque ainda estão sendo carregados. As contagens medem esforço de mobilização de dados e ciência cidadã, não biodiversidade, por isso são neutras. Os dados originais são CC0, CC BY ou CC BY-NC conforme o conjunto.",
    tier: "primary",
    license: "cc-by",
  }),
};

/** Longest-first; `gbif-pubshare-` must precede `gbif-pub-`. */
export const PREFIXES: SourceModule["PREFIXES"] = [
  ["gbif-pubshare-", "GBIF"],
  ["gbif-occ-", "GBIF"],
  ["gbif-pub-", "GBIF"],
];
