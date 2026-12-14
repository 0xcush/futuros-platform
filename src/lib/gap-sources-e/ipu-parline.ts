import { srcMeta, type SourceModule } from "./_shared";

/**
 * IPU Parline — the Inter-Parliamentary Union's open data platform on national
 * parliaments (api.data.ipu.org/v1, keyless). Licence is asserted by the API in
 * every response body: CC BY-NC-SA 4.0 (NonCommercial + ShareAlike), terms at
 * https://www.ipu.org/terms-use. Recorded as `non-commercial`, the strictest of
 * the two legs the registry vocabulary can express; the ShareAlike obligation is
 * stated in the methodology text so a human reading the citation drawer sees it.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  IPU_PARLINE: srcMeta({
    key: "IPU_PARLINE",
    acronym: "UIP Parline",
    full: "Unión Interparlamentaria · Parline, base de datos abierta sobre los parlamentos nacionales",
    agency: "Unión Interparlamentaria (UIP / IPU), Ginebra",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://data.ipu.org/",
    cadence:
      "Continua: cada cámara actualiza su ficha tras una renovación, una elección parcial o un cambio de mesa directiva; los datos de edad se recogen en rondas anuales.",
    cadence_en:
      "Continuous: each chamber's record is updated after a renewal, a by-election or a change of presiding officer; age data are collected in annual rounds.",
    cadence_pt:
      "Contínua: cada câmara atualiza sua ficha após uma renovação, uma eleição parcial ou uma mudança da mesa diretora; os dados de idade são coletados em rodadas anuais.",
    methodology:
      "La UIP recoge la composición de cada cámara directamente de su secretaría, por lo que Parline es la fuente original de la que derivan las series de mujeres en el parlamento que republican los ODS y CEPALSTAT. Los datos no son anuales sino intervalos con fecha: cada registro vale desde su date_from hasta su date_to, y un intervalo cerrado en el pasado significa que la cámara dejó de funcionar (Haití). Futuros toma el año de inicio de cada intervalo, conserva el último estado de cada año calendario y no extrapola hacia adelante. Ingiere el porcentaje de mujeres en la cámara única o baja y en la alta, el número de escaños, la proporción de parlamentarios menores de 30 años y la edad promedio. Las cuotas de género quedan fuera: están fechadas pero son casi constantes, un atributo y no una serie. Licencia CC BY-NC-SA 4.0: uso no comercial y con la misma licencia.",
    methodology_en:
      "The IPU collects each chamber's composition directly from its secretariat, which makes Parline the original source behind the women-in-parliament series republished by the SDG database and CEPALSTAT. The data are not annual but dated intervals: each record holds from its date_from to its date_to, and an interval closed in the past means the chamber ceased to function (Haiti). Futuros takes the start year of each interval, keeps the last state of each calendar year and does not forward-fill. It ingests the share of women in the single/lower and in the upper chamber, the number of seats, the share of MPs under 30 and the average age. Gender quotas are excluded: they are dated but near-constant, an attribute rather than a series. Licensed CC BY-NC-SA 4.0: non-commercial and share-alike.",
    methodology_pt:
      "A UIP recolhe a composição de cada câmara diretamente de sua secretaria, o que faz do Parline a fonte original das séries de mulheres no parlamento republicadas pelos ODS e pela CEPALSTAT. Os dados não são anuais e sim intervalos datados: cada registro vale de seu date_from até seu date_to, e um intervalo fechado no passado significa que a câmara deixou de funcionar (Haiti). A Futuros toma o ano de início de cada intervalo, conserva o último estado de cada ano calendário e não extrapola para a frente. Ingere a proporção de mulheres na câmara única ou baixa e na alta, o número de cadeiras, a proporção de parlamentares com menos de 30 anos e a idade média. As cotas de gênero ficam de fora: são datadas mas quase constantes, um atributo e não uma série. Licença CC BY-NC-SA 4.0: uso não comercial e compartilhamento pela mesma licença.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["ipuparl-", "IPU_PARLINE"]];
