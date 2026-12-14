import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * Overture Maps Foundation · Places theme (CC0 1.0). New key OVERTURE.
 * Counts are a mapping-density proxy, never a business census.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  OVERTURE: srcMeta({
    key: "OVERTURE",
    acronym: "Overture Places",
    full: "Overture Maps Foundation · Places theme (monthly GeoParquet release)",
    agency: "Overture Maps Foundation (Linux Foundation; datos de Meta, Microsoft, Foursquare y otros)",
    jurisdiction: "Global (25 países Futuros)",
    url_root: "https://docs.overturemaps.org/guides/places/",
    cadence: "Mensual (cada release es una foto del presente; sin historia hacia atrás).",
    cadence_en: "Monthly (each release is a snapshot of the present; no back history).",
    cadence_pt: "Mensal (cada release é uma foto do presente; sem histórico retroativo).",
    methodology:
      "Overture publica cada mes un conjunto abierto de lugares (POI) con categoría jerárquica, derivado de fuentes como Meta, Microsoft y Foursquare. Futuros cuenta, por país, los lugares cuya primera dirección lleva el código ISO2 del país, dentro de una caja LAC, y agrupa por categoría de primer nivel (taxonomy.hierarchy[1]): salud, educación, comunidad y gobierno. Divide por la población WDI SP.POP.TOTL más reciente. Son lugares registrados, no un censo de empresas: la cobertura cartográfica varía por país, los lugares sin código de país no se cuentan y no hay filtro de abierto o cerrado. Por eso todos los indicadores son neutrales y no entran al índice compuesto. Cálculo fuera de línea con DuckDB; se guardan solo agregados.",
    methodology_en:
      "Overture publishes a monthly open set of places (POI) with a hierarchical category, drawn from sources such as Meta, Microsoft and Foursquare. Per country, Futuros counts places whose first address carries the country's ISO2 code, inside a LAC bounding box, grouped by top-level category (taxonomy.hierarchy[1]): health care, education, community and government. It divides by the latest WDI SP.POP.TOTL population. These are mapped places, not a business census: mapping coverage varies by country, places with no country code are not counted, and there is no open/closed filter. All indicators are therefore neutral and stay out of the composite index. Computed offline with DuckDB; only aggregates are stored.",
    methodology_pt:
      "A Overture publica mensalmente um conjunto aberto de lugares (POI) com categoria hierárquica, derivado de fontes como Meta, Microsoft e Foursquare. Por país, a Futuros conta os lugares cujo primeiro endereço traz o código ISO2 do país, dentro de uma caixa LAC, agrupados pela categoria de primeiro nível (taxonomy.hierarchy[1]): saúde, educação, comunidade e governo. Divide pela população WDI SP.POP.TOTL mais recente. São lugares mapeados, não um censo de empresas: a cobertura cartográfica varia por país, lugares sem código de país não são contados e não há filtro de aberto ou fechado. Por isso todos os indicadores são neutros e ficam fora do índice composto. Cálculo offline com DuckDB; apenas agregados são guardados.",
    tier: "secondary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["overture-places-total-", "OVERTURE"],
  ["overture-places-health-", "OVERTURE"],
  ["overture-places-edu-", "OVERTURE"],
  ["overture-places-gov-", "OVERTURE"],
  ["overture-places-web-", "OVERTURE"],
  ["overture-places-", "OVERTURE"],
];
