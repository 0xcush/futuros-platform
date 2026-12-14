import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * SIAP · Servicio de Información Agroalimentaria y Pesquera, now the Dirección
 * General del SIAP (DGSIAP) inside SADER. Citations resolve by the
 * `siap-agricola-` prefix; each points at the exact per-year keyless CSV
 * (`index.php?view=...&ANIO=YYYY`), never at the landing page below.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  SIAP: srcMeta({
    key: "SIAP",
    acronym: "SIAP",
    full: "Servicio de Información Agroalimentaria y Pesquera · Cierre de la producción agrícola",
    agency: "Secretaría de Agricultura y Desarrollo Rural (SADER), Dirección General del SIAP, México",
    jurisdiction: "MEX",
    url_root: "https://nube.agricultura.gob.mx/datosAbiertos/Agricola.php",
    cadence: "Anual (cierre definitivo del año agrícola)",
    cadence_en: "Annual (definitive close of the agricultural year)",
    cadence_pt: "Anual (fechamento definitivo do ano agrícola)",
    methodology:
      "El SIAP publica cada año el cierre definitivo de la producción agrícola por municipio, cultivo, ciclo " +
      "(otoño-invierno, primavera-verano, perennes) y modalidad (riego, temporal): superficie sembrada, cosechada " +
      "y siniestrada, volumen, rendimiento, precio medio rural y valor. Futuros descarga el CSV anual sin clave y " +
      "suma las filas municipales por clave de entidad. Hectáreas y valor se suman entre cultivos; el volumen solo " +
      "dentro de un cultivo y unidad (maíz grano, toneladas). El valor está en pesos corrientes, sin deflactar. La " +
      "siniestralidad es superficie siniestrada entre sembrada. El dato nacional es la suma de las 32 entidades. " +
      "Los archivos 2020 y 2021 traen menos filas y superficie que el resto de la serie; no se corrigen.",
    methodology_en:
      "SIAP publishes the definitive annual close of agricultural production by municipality, crop, cycle " +
      "(autumn-winter, spring-summer, perennial) and water regime (irrigated, rain-fed): planted, harvested and " +
      "damaged area, volume, yield, average farm-gate price and value. Futuros downloads the keyless annual CSV and " +
      "sums municipal rows by state code. Hectares and value are summed across crops; volume only within one crop " +
      "and unit (grain maize, tonnes). Value is in current pesos, not deflated. The loss rate is damaged over planted " +
      "area. The national figure is the sum of the 32 states. The 2020 and 2021 files carry fewer rows and less area " +
      "than the rest of the series; they are not corrected.",
    methodology_pt:
      "O SIAP publica anualmente o fechamento definitivo da produção agrícola por município, cultura, ciclo " +
      "(outono-inverno, primavera-verão, perenes) e modalidade (irrigado, sequeiro): área plantada, colhida e " +
      "sinistrada, volume, rendimento, preço médio ao produtor e valor. A Futuros baixa o CSV anual sem chave e " +
      "soma as linhas municipais por código de estado. Hectares e valor somam-se entre culturas; o volume só dentro " +
      "de uma cultura e unidade (milho grão, toneladas). O valor está em pesos correntes, sem deflacionar. A " +
      "sinistralidade é a área sinistrada sobre a plantada. O dado nacional é a soma dos 32 estados. Os arquivos de " +
      "2020 e 2021 trazem menos linhas e área que o resto da série; não são corrigidos.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["siap-agricola-", "SIAP"]];
