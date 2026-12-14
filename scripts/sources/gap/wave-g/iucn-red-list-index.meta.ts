import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * IUCN Red List Index (SDG 15.5.1), read keyless from the UN SDG Global
 * Database (series ER_RSK_LST). Distinct from ECOLEX (IUCN/FAO/UNEP law
 * gateway). Aggregates only: IUCN Red List Terms of Use are non-commercial.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  IUCNRLI: srcMeta({
    key: "IUCNRLI",
    acronym: "UICN-RLI",
    full: "IUCN Red List Index (SDG 15.5.1) via UN SDG Global Database",
    agency: "UICN y BirdLife International (custodios) · División de Estadística de la ONU",
    jurisdiction: "Global (25 de 25 países Futuros)",
    url_root: "https://unstats.un.org/sdgs/metadata/?Text=&Goal=15&Target=15.5",
    cadence: "Anual (versión de la Base de Datos ODS; serie recalculada con cada edición de la Lista Roja).",
    cadence_en: "Annual (SDG Database release; series recalculated with each Red List edition).",
    cadence_pt: "Anual (versão da Base de Dados ODS; série recalculada a cada edição da Lista Vermelha).",
    methodology:
      "El Índice de la Lista Roja mide el riesgo agregado de extinción de mamíferos, aves, anfibios, corales y cícadas, a partir de las categorías de la Lista Roja de la UICN, desagregado a escala nacional y ponderado por la fracción de la distribución de cada especie en el país. Va de 0 (todas extintas) a 1 (todas en Preocupación Menor). Futuros lo lee sin clave desde la serie ER_RSK_LST de la Base de Datos Global ODS (desde 2000) y no usa la API de la UICN. Solo agregados nacionales: los Términos de Uso de la UICN prohíben el uso comercial. Cita: UICN, Lista Roja de Especies Amenazadas.",
    methodology_en:
      "The Red List Index tracks aggregate extinction risk for mammals, birds, amphibians, corals and cycads, based on IUCN Red List categories, disaggregated to the national scale and weighted by the share of each species' range inside the country. It runs from 0 (all extinct) to 1 (all Least Concern). Futuros reads it keyless from series ER_RSK_LST of the Global SDG Database (from 2000) and does not use the IUCN API. National aggregates only: the IUCN Terms of Use forbid commercial use. Citation: IUCN Red List of Threatened Species.",
    methodology_pt:
      "O Índice da Lista Vermelha mede o risco agregado de extinção de mamíferos, aves, anfíbios, corais e cicadáceas, com base nas categorias da Lista Vermelha da UICN, desagregado em escala nacional e ponderado pela fração da distribuição de cada espécie no país. Vai de 0 (todas extintas) a 1 (todas em Pouco Preocupante). A Futuros o lê sem chave da série ER_RSK_LST da Base de Dados Global dos ODS (desde 2000) e não usa a API da UICN. Somente agregados nacionais: os Termos de Uso da UICN proíbem uso comercial. Citação: UICN, Lista Vermelha de Espécies Ameaçadas.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["iucn-rli-", "IUCNRLI"]];
