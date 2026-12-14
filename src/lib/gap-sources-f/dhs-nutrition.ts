import { srcMeta, type SourceModule } from "./_shared";

/**
 * DHS STATCompiler — first-party survey-round child nutrition. Thirteen of
 * the 25 Futuros geos have a country code; the rest are a named gap.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  DHS: srcMeta({
    key: "DHS",
    acronym: "DHS STATCompiler",
    full: "The DHS Program · STATcompiler (antropometría infantil)",
    agency: "The DHS Program (ICF / USAID) — STATcompiler API",
    jurisdiction: "13 de los 25 países Futuros con encuesta DHS/AIS/MIS de antropometría (BO, BR, CO, DR, ES, GU, GY, HT, HN, MX, NC, PY, PE)",
    url_root: "https://www.statcompiler.com/",
    cadence:
      "Por ronda de encuesta (DHS, AIS, MIS). No es una serie anual: solo hay valor en los años con módulo antropométrico.",
    cadence_en:
      "By survey round (DHS, AIS, MIS). Not an annual series: a value exists only in years with an anthropometry module.",
    cadence_pt:
      "Por rodada de pesquisa (DHS, AIS, MIS). Não é uma série anual: só há valor nos anos com módulo antropométrico.",
    methodology:
      "STATcompiler republica los indicadores de antropometría infantil de cada ronda DHS: desnutrición crónica (talla para la edad < −2 DE, CN_NUTS_C_HA2), emaciación (peso para la talla < −2 DE, CN_NUTS_C_WH2) y sobrepeso (CN_NUTS_C_WHP), ambos sexos, menores de cinco años. Futuros toma la fila nacional (CharacteristicCategory=Total) y, en un script aparte, las filas de Región que coinciden con un ADM1 ya existente — nunca crea una unidad que el mapa no tiene. Se omiten los agregados «Región natural:*». El Perú posterior a 2012 no está en STATcompiler a nivel departamental (ENDES posterior no entra); el vintage se declara. Doce países Futuros no tienen código DHS: esa ausencia es un hueco, no un cero. Licencia: uso con atribución del DHS Program.",
    methodology_en:
      "STATcompiler republishes each DHS round's child-anthropometry indicators: stunting (height-for-age < −2 SD, CN_NUTS_C_HA2), wasting (weight-for-height < −2 SD, CN_NUTS_C_WH2) and overweight (CN_NUTS_C_WHP), both sexes, under five. Futuros takes the national row (CharacteristicCategory=Total) and, in a companion script, Region rows that match an already-existing ADM1 unit — it never creates a unit the map does not have. «Región natural:*» aggregates are dropped. Peru after 2012 is not in STATcompiler at department level (later ENDES is absent); the vintage is stated. Twelve Futuros countries have no DHS code: that absence is a gap, not a zero. Licence: DHS Program attribution.",
    methodology_pt:
      "O STATcompiler republica os indicadores de antropometria infantil de cada rodada DHS: desnutrição crônica (altura para idade < −2 DP, CN_NUTS_C_HA2), emaciação (peso para altura < −2 DP, CN_NUTS_C_WH2) e sobrepeso (CN_NUTS_C_WHP), ambos os sexos, menores de cinco anos. A Futuros toma a linha nacional (CharacteristicCategory=Total) e, num script à parte, as linhas de Região que coincidem com um ADM1 já existente — nunca cria uma unidade que o mapa não tem. Os agregados «Región natural:*» são omitidos. O Peru posterior a 2012 não está no STATcompiler a nível departamental (ENDES posterior não entra); o vintage é declarado. Doze países Futuros não têm código DHS: essa ausência é um buraco, não um zero. Licença: atribuição do DHS Program.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["dhs-stunting-", "DHS"],
  ["dhs-wasting-", "DHS"],
  ["dhs-overweight-", "DHS"],
];
