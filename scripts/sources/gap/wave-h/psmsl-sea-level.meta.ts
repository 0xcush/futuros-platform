import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * PSMSL · Permanent Service for Mean Sea Level (National Oceanography Centre,
 * IOC GLOSS). Revised Local Reference (RLR) annual tide-gauge means.
 * Key PSMSL is new (no collision in SOURCE_REGISTRY or GAP_SOURCE_REGISTRY).
 * No url_template: deepLinkFor() falls back to url_root, so ingest uses the
 * adapter's per-station deep link (stations/<id>.php) for every citation.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  PSMSL: srcMeta({
    key: "PSMSL",
    acronym: "PSMSL",
    full: "Permanent Service for Mean Sea Level · Revised Local Reference (RLR) annual data",
    agency: "National Oceanography Centre (NOC, Reino Unido) / IOC GLOSS",
    jurisdiction: "Global (mareógrafo de referencia pinneado en 11 países Futuros; 9 con datos 2024+)",
    url_root: "https://psmsl.org/data/obtaining/",
    cadence: "Anual (medias anuales RLR; nuevos años se publican cada diciembre/enero).",
    cadence_en: "Annual (RLR annual means; new years released each December/January).",
    cadence_pt: "Anual (médias anuais RLR; novos anos publicados a cada dezembro/janeiro).",
    methodology:
      "Nivel medio anual del mar relativo en un mareógrafo de referencia por país (el registro RLR más largo con datos 2024+), descargado sin clave desde psmsl.org. El dato RLR está en milímetros sobre un datum arbitrario de cada estación, por eso Futuros publica la anomalía respecto de la media 2015-2024 de la propia estación y, cuando hay al menos 20 años válidos desde 1995, la tendencia lineal en mm/año. Los años faltantes (-99999) o marcados por PSMSL se descartan, nunca se imputan. No se corrige el movimiento vertical del terreno ni ENSO (Callao muestra levantamiento), así que la dirección es neutral y no entra al índice compuesto.",
    methodology_en:
      "Annual relative mean sea level at one reference tide gauge per country (the longest RLR record with 2024+ data), fetched keyless from psmsl.org. RLR values are millimetres above an arbitrary per-station datum, so Futuros publishes the anomaly against the station's own 2015-2024 mean and, when at least 20 valid years exist since 1995, the linear trend in mm/yr. Missing (-99999) or PSMSL-flagged years are dropped, never imputed. Vertical land motion and ENSO are not corrected (Callao shows uplift), so the direction is neutral and the indicator stays out of the composite index.",
    methodology_pt:
      "Nível médio anual do mar relativo em um marégrafo de referência por país (o registro RLR mais longo com dados 2024+), baixado sem chave de psmsl.org. O valor RLR está em milímetros sobre um datum arbitrário de cada estação, por isso a Futuros publica a anomalia em relação à média 2015-2024 da própria estação e, quando há pelo menos 20 anos válidos desde 1995, a tendência linear em mm/ano. Anos ausentes (-99999) ou sinalizados pelo PSMSL são descartados, nunca imputados. Movimento vertical do terreno e ENSO não são corrigidos (Callao mostra soerguimento), então a direção é neutra e o indicador fica fora do índice composto.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["psmsl-rlr-anom-", "PSMSL"],
  ["psmsl-rlr-trend-", "PSMSL"],
  ["psmsl-rlr-", "PSMSL"],
];
