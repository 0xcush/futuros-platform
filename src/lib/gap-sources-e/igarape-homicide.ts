import { srcMeta, type SourceModule } from "./_shared";

/**
 * Igarapé Institute — Homicide Monitor. The LatAm-native compilation of lethal
 * violence: 219 countries since 2000, plus 900+ states and ~800 cities, built by
 * collecting figures directly from national police forces, judicial-medicine
 * institutes and statistics offices rather than from a multilateral aggregator.
 * Futuros ingests only the disaggregations it uniquely carries (victim sex,
 * victim age, weapon used); the headline rate is already in the corpus three
 * times over (UN SDG, CEPAL, PAHO) and is deliberately not re-ingested.
 *
 * Delivery is an ArcGIS Enterprise FeatureServer at geo.igarape.org.br — the
 * back end of the Experience Builder app that homicide.igarape.org.br embeds.
 * There is no bulk CSV and no documented API, so citations deep-link to the
 * per-country FeatureServer query that returns the exact rows.
 *
 * Licence: openly published but with NO machine-readable licence — the hosted
 * ArcGIS item exposes no `licenseInfo`, `copyrightText` is empty, and no
 * Creative Commons mark appears on the monitor or the institute's project page.
 * Recorded as `cite-only`, and the per-row national source (`source_1`) is named
 * in the methodology so attribution reaches Igarapé and the originating body.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  IGARAPE_HM: srcMeta({
    key: "IGARAPE_HM",
    acronym: "Igarapé HM",
    full: "Instituto Igarapé · Monitor de Homicidios (Homicide Monitor)",
    agency: "Instituto Igarapé, Río de Janeiro — programa de Seguridad Ciudadana",
    jurisdiction: "Global (219 países); los 25 países Futuros con fuente policial nacional",
    url_root: "https://homicide.igarape.org.br/",
    cadence:
      "Anual: el Instituto Igarapé actualiza el monitor cuando cada fuente nacional publica su cierre del año; la edición vigente llega a 2024 para 13 de los 25 países Futuros.",
    cadence_en:
      "Annual: Igarapé refreshes the monitor as each national source publishes its year-end figures; the current edition reaches 2024 for 13 of the 25 Futuros countries.",
    cadence_pt:
      "Anual: o Instituto Igarapé atualiza o monitor conforme cada fonte nacional publica o fechamento do ano; a edição vigente alcança 2024 em 13 dos 25 países Futuros.",
    methodology:
      "El Monitor de Homicidios compila cifras de homicidio doloso recogidas directamente de policías nacionales, institutos de medicina legal y oficinas de estadística — en los 25 países Futuros ninguna fila proviene de UNODC, sino de cuerpos como la Policía Nacional, la Jamaica Constabulary Force, el SESNSP mexicano o el SINESP brasileño, identificados fila por fila en el campo source_1. Futuros no reingiere la tasa ni el número de homicidios, ya presentes en el corpus vía UN SDG, CEPAL y OPS: toma solo los cortes que ninguna otra fuente aporta — la proporción de víctimas mujeres, la proporción de homicidios con arma de fuego y con arma blanca, y la proporción de víctimas de 15 a 29 años. Las proporciones se publican como fracción sobre el total del país-año y aquí se expresan en porcentaje. Los tramos de edad no están armonizados: solo se emiten los país-año que reportan el quinteto estándar 0-14/15-29/30-44/45-64/65+, por lo que Bolivia, Jamaica, Nicaragua, Paraguay, Surinam, Uruguay y México quedan fuera del corte etario. Venezuela tiene una sola observación (2024) y cae bajo el piso de dos puntos. Sin licencia declarada: cítese al Instituto Igarapé junto con la fuente nacional de cada fila.",
    methodology_en:
      "The Homicide Monitor compiles intentional-homicide figures collected directly from national police forces, forensic-medicine institutes and statistics offices — across the 25 Futuros countries no row comes from UNODC, but from bodies such as the Policía Nacional, the Jamaica Constabulary Force, Mexico's SESNSP or Brazil's SINESP, named row by row in the source_1 field. Futuros does not re-ingest the homicide rate or count, already in the corpus via UN SDG, ECLAC and PAHO: it takes only the cuts no other source provides — the share of female victims, the share of homicides committed with a firearm and with a sharp weapon, and the share of victims aged 15–29. Proportions are published as a fraction of the country-year total and are expressed here as percentages. Age bands are not harmonized: only country-years reporting the standard 0-14/15-29/30-44/45-64/65+ quintet are emitted, so Bolivia, Jamaica, Nicaragua, Paraguay, Suriname, Uruguay and Mexico have no age series. Venezuela has a single observation (2024) and falls below the two-point floor. No declared licence: cite the Igarapé Institute together with each row's national source.",
    methodology_pt:
      "O Monitor de Homicídios compila cifras de homicídio doloso coletadas diretamente de polícias nacionais, institutos de medicina legal e escritórios de estatística — nos 25 países Futuros nenhuma linha vem do UNODC, e sim de órgãos como a Policía Nacional, a Jamaica Constabulary Force, o SESNSP mexicano ou o SINESP brasileiro, identificados linha a linha no campo source_1. A Futuros não reingere a taxa nem o número de homicídios, já presentes no corpus via ODS/ONU, CEPAL e OPAS: toma apenas os recortes que nenhuma outra fonte oferece — a proporção de vítimas mulheres, a proporção de homicídios com arma de fogo e com arma branca, e a proporção de vítimas de 15 a 29 anos. As proporções são publicadas como fração do total do país-ano e aqui são expressas em porcentagem. As faixas etárias não são harmonizadas: só são emitidos os país-ano que reportam o quinteto padrão 0-14/15-29/30-44/45-64/65+, de modo que Bolívia, Jamaica, Nicarágua, Paraguai, Suriname, Uruguai e México ficam sem série etária. A Venezuela tem uma única observação (2024) e fica abaixo do piso de dois pontos. Sem licença declarada: cite o Instituto Igarapé junto com a fonte nacional de cada linha.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["igarape-hm-", "IGARAPE_HM"]];
