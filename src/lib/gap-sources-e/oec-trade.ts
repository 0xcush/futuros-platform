import { srcMeta, type SourceModule } from "./_shared";

/**
 * OEC — the Observatory of Economic Complexity, the MIT-Media-Lab-born (now
 * Datawheel) publisher of the Economic Complexity Index and of the bilateral
 * trade cubes built on CEPII BACI. Read through its keyless Tesseract API
 * (`api.oec.world` for trade, `api-v2.oec.world` for the complexity cubes).
 *
 * Licence: the OEC Terms & Conditions grant "a limited license to access and
 * use the Site" and require attribution to the Observatory of Economic
 * Complexity; there is no explicit redistribution grant, and the trade values
 * underneath are CEPII BACI. Recorded as `cite-only`: Futuros publishes
 * derived aggregates (indices, shares, a concentration index) with attribution
 * and a per-country deep link back to the API record — never a copy of the
 * bilateral matrix.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  OEC: srcMeta({
    key: "OEC",
    acronym: "OEC",
    full: "Observatory of Economic Complexity — índices de complejidad y comercio bilateral (BACI)",
    agency: "Datawheel LLC (proyecto originado en el MIT Media Lab); datos de comercio de CEPII BACI a partir de UN COMTRADE",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://oec.world",
    cadence:
      "Anual: BACI publica el año de referencia con unos 18 meses de rezago (la edición vigente llega a 2024) y los índices de complejidad se recalculan con cada actualización de la matriz; el ECI de software se actualiza con la actividad de repositorios y ya cubre 2025.",
    cadence_en:
      "Annual: BACI publishes each reference year with roughly an 18-month lag (the current edition reaches 2024) and the complexity indices are recomputed with every update of the matrix; the software ECI tracks repository activity and already covers 2025.",
    cadence_pt:
      "Anual: o BACI publica cada ano de referência com cerca de 18 meses de defasagem (a edição vigente chega a 2024) e os índices de complexidade são recalculados a cada atualização da matriz; o ECI de software acompanha a atividade de repositórios e já cobre 2025.",
    methodology:
      "El OEC calcula el Índice de Complejidad Económica (ECI) a partir de la matriz de comercio bilateral BACI del CEPII, que reconcilia las declaraciones de exportador e importador de UN COMTRADE en dólares corrientes y solo bienes: mide cuán diversificada es la canasta exportadora de un país y cuán poco frecuentes son los productos que la componen, expresado en desviaciones estándar respecto del promedio mundial. Futuros toma el ECI comercial (HS92 a 4 dígitos, 1995-2024, 20 de 25 países: faltan Belice, Guyana, Haití, Surinam y Trinidad y Tobago) y los tres ECI no comerciales construidos igual sobre publicaciones científicas (21 países, 1999-2024), patentes (18 países, la serie termina en 2021 por el rezago de las oficinas de patentes) y software (23 países, 2020-2025). Del cubo bilateral deriva además la estructura de socios — concentración de destinos (Herfindahl-Hirschman), peso del principal destino, de China, de Estados Unidos y de la propia región — calculada sobre el total de bienes de cada país-año y descartando los años con menos de cinco socios. No se reingieren los totales de exportación e importación, ya presentes en el corpus vía la OMC. Fuente citada con enlace por país; licencia OEC de solo atribución, sin redistribución.",
    methodology_en:
      "The OEC computes the Economic Complexity Index (ECI) from CEPII's BACI bilateral trade matrix, which reconciles exporter and importer declarations from UN COMTRADE in current dollars and goods only: it measures how diversified a country's export basket is and how rarely its products are made elsewhere, expressed in standard deviations from the world mean. Futuros takes the trade ECI (HS92 4-digit, 1995-2024, 20 of 25 countries — Belize, Guyana, Haiti, Suriname and Trinidad and Tobago are absent) and the three non-trade ECIs built the same way on scientific publications (21 countries, 1999-2024), patents (18 countries; the series ends in 2021 because of patent-office lag) and software (23 countries, 2020-2025). From the bilateral cube it also derives partner structure — destination concentration (Herfindahl-Hirschman), the share of the largest destination, of China, of the United States and of the region itself — computed over each country-year's total goods trade, discarding years with fewer than five partners. Export and import totals are not re-ingested: the corpus already carries them from the WTO. Cited with a per-country deep link; OEC licence is attribution-only, with no redistribution grant.",
    methodology_pt:
      "O OEC calcula o Índice de Complexidade Econômica (ECI) a partir da matriz de comércio bilateral BACI do CEPII, que reconcilia as declarações de exportador e importador do UN COMTRADE em dólares correntes e apenas bens: mede quão diversificada é a cesta exportadora de um país e quão raros são os produtos que a compõem, em desvios-padrão em relação à média mundial. A Futuros toma o ECI comercial (HS92 a 4 dígitos, 1995-2024, 20 de 25 países — faltam Belize, Guiana, Haiti, Suriname e Trinidad e Tobago) e os três ECI não comerciais construídos do mesmo modo sobre publicações científicas (21 países, 1999-2024), patentes (18 países; a série termina em 2021 pela defasagem dos escritórios de patentes) e software (23 países, 2020-2025). Do cubo bilateral deriva ainda a estrutura de parceiros — concentração de destinos (Herfindahl-Hirschman), peso do principal destino, da China, dos Estados Unidos e da própria região — calculada sobre o total de bens de cada país-ano e descartando anos com menos de cinco parceiros. Os totais de exportação e importação não são reingeridos: o corpus já os traz da OMC. Citado com link por país; a licença do OEC é apenas de atribuição, sem concessão de redistribuição.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["oec-", "OEC"]];
