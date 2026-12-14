import { srcMeta, type SourceModule } from "../gap-sources-e/_shared";

/**
 * NOAA NCEI IBTrACS v04r01 · tropical-cyclone best tracks.
 * Adapter: scripts/sources/gap/wave-h/ibtracs-storms.ts. Per-country citations
 * deep-link the basin CSV (NA / EP / SA) that carries most of that country's
 * storms, strictly more specific than the product landing below.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  IBTRACS: srcMeta({
    key: "IBTRACS",
    acronym: "IBTrACS",
    full: "International Best Track Archive for Climate Stewardship (IBTrACS) v04r01",
    agency: "NOAA National Centers for Environmental Information (NCEI) y centros meteorológicos regionales especializados de la OMM",
    jurisdiction: "Global (cuencas Atlántico Norte, Pacífico Este y Atlántico Sur para los 25 países Futuros)",
    url_root: "https://www.ncei.noaa.gov/products/international-best-track-archive",
    cadence: "Archivos de trayectorias actualizados aproximadamente cada semana; Futuros publica temporadas completas (1980 hasta el año anterior).",
    cadence_en: "Track files refreshed roughly weekly; Futuros publishes complete seasons only (1980 to the previous year).",
    cadence_pt: "Arquivos de trajetórias atualizados cerca de uma vez por semana; a Futuros publica apenas temporadas completas (1980 até o ano anterior).",
    methodology:
      "IBTrACS reúne las mejores trayectorias de ciclones tropicales de todas las agencias (posición y viento cada 3 horas). No trae país: Futuros asigna geografía con los polígonos Natural Earth 50m de los 25 países. Cuenta tormentas únicas (SID) por temporada: con viento de al menos 34 kt a menos de 100 km del territorio, huracanes con 64 kt o más a menos de 100 km, y ciclones cuyo centro tocó tierra en el país (tolerancia costera de 10 km). Se excluyen tramos extratropicales, perturbaciones y trayectorias secundarias. Serie 1980 en adelante (era satelital) y solo temporadas completas. Un cero es medición; los países sin exposición en todo el período no reciben serie. Indicador de amenaza, neutral en el índice compuesto. Cita: Knapp et al. (2010), DOI 10.25921/82ty-9e16.",
    methodology_en:
      "IBTrACS merges best tracks for tropical cyclones from every agency (position and wind every 3 hours). It carries no country: Futuros assigns geography with the Natural Earth 50m polygons of the 25 countries. It counts unique storms (SID) per season: wind of at least 34 kt within 100 km of the territory, hurricanes at 64 kt or more within 100 km, and cyclones whose centre made landfall in the country (10 km coastline tolerance). Extratropical segments, disturbances and spur tracks are excluded. Series from 1980 (satellite era), complete seasons only. A zero is a measurement; countries with no exposure over the whole period get no series. A hazard indicator, neutral in the composite. Citation: Knapp et al. (2010), DOI 10.25921/82ty-9e16.",
    methodology_pt:
      "O IBTrACS reúne as melhores trajetórias de ciclones tropicais de todas as agências (posição e vento a cada 3 horas). Não traz país: a Futuros atribui a geografia com os polígonos Natural Earth 50m dos 25 países. Conta tempestades únicas (SID) por temporada: vento de pelo menos 34 kt a menos de 100 km do território, furacões com 64 kt ou mais a menos de 100 km, e ciclones cujo centro tocou terra no país (tolerância costeira de 10 km). Trechos extratropicais, perturbações e trajetórias secundárias são excluídos. Série a partir de 1980 (era de satélites), apenas temporadas completas. Um zero é medição; países sem exposição em todo o período não recebem série. Indicador de ameaça, neutro no índice composto. Citação: Knapp et al. (2010), DOI 10.25921/82ty-9e16.",
    tier: "primary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["ibtracs-landfall-", "IBTRACS"],
  ["ibtracs-ts100-", "IBTRACS"],
  ["ibtracs-hu100-", "IBTRACS"],
  ["ibtracs-", "IBTRACS"],
];
