import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * OpenStreetMap amenity density via Geofabrik taginfo (wave H).
 * Key OSM_GEOFABRIK · prefixes `osm-amenity-*` (never a bare `osm-`, so a
 * future OSM-derived source can own its own namespace).
 */
export const SOURCES: SourceModule["SOURCES"] = {
  OSM_GEOFABRIK: srcMeta({
    key: "OSM_GEOFABRIK",
    acronym: "OSM",
    full: "OpenStreetMap · estadísticas de etiquetas (Geofabrik taginfo)",
    agency: "Colaboradores de OpenStreetMap / OpenStreetMap Foundation; extractos y taginfo de Geofabrik GmbH",
    jurisdiction: "Global (22 de los 25 países Futuros; HTI y DOM comparten extracto, TTO sin extracto)",
    url_root: "https://taginfo.geofabrik.de/",
    cadence: "Continua (ediciones por minuto); taginfo de Geofabrik se recalcula a diario. Futuros publica el valor al 31 de diciembre de cada año cerrado.",
    cadence_en: "Continuous (minutely edits); Geofabrik taginfo is recomputed daily. Futuros publishes the December 31 value of each closed year.",
    cadence_pt: "Contínua (edições por minuto); o taginfo da Geofabrik é recalculado diariamente. A Futuros publica o valor de 31 de dezembro de cada ano fechado.",
    methodology:
      "Cuenta los objetos de OpenStreetMap (nodos, vías y relaciones) etiquetados amenity=hospital, clinic, school o bank dentro del extracto nacional de Geofabrik. La cronología diaria de taginfo (altas menos bajas) se acumula hasta el 31 de diciembre de cada año y se divide por la población del mismo año del Banco Mundial (SP.POP.TOTL); el total acumulado debe coincidir con el conteo actual (±2% o ±3 objetos) o el país se omite. Mide cobertura de mapeo tanto como instalaciones reales: no es un censo y queda fuera del índice compuesto. Haití y República Dominicana comparten extracto y Trinidad y Tobago no tiene uno; se omiten, sin imputar. Datos © colaboradores de OpenStreetMap, licencia ODbL 1.0 (compartir igual).",
    methodology_en:
      "Counts OpenStreetMap objects (nodes, ways and relations) tagged amenity=hospital, clinic, school or bank inside each Geofabrik national extract. Taginfo's daily chronology (additions minus removals) is accumulated to December 31 of each year and divided by the same-year World Bank population (SP.POP.TOTL); the cumulative total must match the current count (±2% or ±3 objects) or the country is dropped. It measures mapping coverage as much as real facilities: it is not a census and stays out of the composite index. Haiti and the Dominican Republic share one extract and Trinidad and Tobago has none; they are omitted, never imputed. Data © OpenStreetMap contributors, ODbL 1.0 (share-alike).",
    methodology_pt:
      "Conta os objetos do OpenStreetMap (nós, vias e relações) marcados amenity=hospital, clinic, school ou bank dentro de cada extrato nacional da Geofabrik. A cronologia diária do taginfo (inclusões menos remoções) é acumulada até 31 de dezembro de cada ano e dividida pela população do mesmo ano do Banco Mundial (SP.POP.TOTL); o total acumulado deve coincidir com a contagem atual (±2% ou ±3 objetos) ou o país é omitido. Mede cobertura de mapeamento tanto quanto instalações reais: não é um censo e fica fora do índice composto. Haiti e República Dominicana compartilham um extrato e Trinidad e Tobago não tem nenhum; são omitidos, nunca imputados. Dados © colaboradores do OpenStreetMap, ODbL 1.0 (compartilhamento pela mesma licença).",
    tier: "secondary",
    license: "share-alike",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["osm-amenity-hospital-", "OSM_GEOFABRIK"],
  ["osm-amenity-clinic-", "OSM_GEOFABRIK"],
  ["osm-amenity-school-", "OSM_GEOFABRIK"],
  ["osm-amenity-bank-", "OSM_GEOFABRIK"],
  ["osm-amenity-", "OSM_GEOFABRIK"],
];
