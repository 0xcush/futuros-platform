import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * WDPA · World Database on Protected Areas (UNEP-WCMC / IUCN), country
 * aggregates as republished CC BY 4.0 by World Bank WDI. New key WDPA; the
 * `wdpa-*` prefixes are unique (no other source id starts with `wdpa`).
 * url_template is omitted on purpose: ingest uses the adapter's per-country
 * WDI record link (…/indicator/<CODE>?locations=<ISO2>).
 */
export const SOURCES: SourceModule["SOURCES"] = {
  WDPA: srcMeta({
    key: "WDPA",
    acronym: "WDPA",
    full: "World Database on Protected Areas / Protected Planet (UNEP-WCMC, IUCN)",
    agency: "UNEP-WCMC e IUCN; agregados nacionales publicados por el Banco Mundial (WDI)",
    jurisdiction: "Global (25 países Futuros en áreas terrestres; 23 en marinas, BOL y PRY sin litoral)",
    url_root: "https://www.protectedplanet.net/en/thematic-areas/wdpa",
    cadence: "WDPA mensual; el Banco Mundial actualiza el agregado anual (última actualización 2026-07-13, dato 2025).",
    cadence_en: "WDPA monthly; the World Bank refreshes the annual aggregate (last updated 2026-07-13, data year 2025).",
    cadence_pt: "WDPA mensal; o Banco Mundial atualiza o agregado anual (última atualização 2026-07-13, dado 2025).",
    methodology:
      "Porcentaje de la superficie terrestre y de las aguas territoriales cubierto por áreas protegidas designadas, calculado por UNEP-WCMC e IUCN a partir de la World Database on Protected Areas (WDPA) y publicado por el Banco Mundial como ER.LND.PTLD.ZS y ER.MRN.PTMR.ZS (CC BY 4.0). Futuros ingiere la serie anual 2013-2025 sin clave, en lugar de la API de Protected Planet, que exige aprobación. Los países sin litoral no tienen dato marino y se omiten, nunca se imputan como cero. No se redistribuyen filas del WDPA a nivel de sitio: sus términos lo prohíben.",
    methodology_en:
      "Share of land area and territorial waters covered by designated protected areas, computed by UNEP-WCMC and IUCN from the World Database on Protected Areas (WDPA) and published by the World Bank as ER.LND.PTLD.ZS and ER.MRN.PTMR.ZS (CC BY 4.0). Futuros ingests the 2013-2025 annual series keylessly instead of the approval-gated Protected Planet API. Landlocked countries have no marine value and are omitted, never imputed as zero. Site-level WDPA rows are not redistributed: their terms forbid it.",
    methodology_pt:
      "Percentual da superfície terrestre e das águas territoriais coberto por áreas protegidas designadas, calculado pelo UNEP-WCMC e pela IUCN a partir da World Database on Protected Areas (WDPA) e publicado pelo Banco Mundial como ER.LND.PTLD.ZS e ER.MRN.PTMR.ZS (CC BY 4.0). A Futuros ingere a série anual 2013-2025 sem chave, em vez da API do Protected Planet, que exige aprovação. Países sem litoral não têm valor marinho e são omitidos, nunca imputados como zero. Linhas do WDPA por sítio não são redistribuídas: seus termos o proíbem.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["wdpa-terr-", "WDPA"],
  ["wdpa-marine-", "WDPA"],
  ["wdpa-", "WDPA"],
];
