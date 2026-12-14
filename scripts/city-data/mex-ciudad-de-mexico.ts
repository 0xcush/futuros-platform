/**
 * Ciudad de México (entidad federativa 09 — la entidad ES la ciudad).
 *
 * All values probed and re-verified 2026-09-01 via the two keyless INEGI routes:
 * the GAIA geostatistical catalog (gaia.inegi.org.mx/wscatgeo, embeds Censo 2020
 * population) and the Censo 2020 ITER open-data CSV for entidad 09 (row
 * MUN=000 LOC=0000 «Total de la Entidad»). The Indicadores/BISE API (route to
 * ENOE unemployment, PIBE GDP) is token-gated — free but registration-required,
 * so those series are out of a keyless contract; the census-vintage cell states
 * this rather than imputing anything newer.
 *
 * Derived rates are transparent quotients of figures from the SAME ITER row
 * (verified: POBTOT 9209944, GRAPROES 11.48, P15YM_AN 107444, P_15YMAS 7547545,
 * PEA 5099957, PDESOCUP 114488, PSINDER 2502789).
 */

import type { CitySpec } from "../city-lib";

const ITER_ZIP =
  "https://www.inegi.org.mx/contenidos/programas/ccpv/2020/datosabiertos/iter/iter_09_cpv2020_csv.zip";

export const MEX_CIUDAD_DE_MEXICO: CitySpec = {
  iso3: "MEX",
  slug: "ciudad-de-mexico",
  source: "INEGI · Censo de Población y Vivienda 2020",
  coverage: "official",
  note_es:
    "La entidad federativa 09 ES la ciudad (grano entidad = grano ciudad). La API " +
    "de Indicadores/BISE de INEGI (ENOE, PIBE) exige token registrado, así que la " +
    "celda usa las vías keyless: el catálogo GAIA y el ITER del Censo 2020. Las " +
    "tasas derivadas son cocientes transparentes de la propia fila censal " +
    "(marzo 2020); la desocupación censal NO es comparable con la tasa ENOE. " +
    "Pobreza multidimensional es competencia de CONEVAL, no de INEGI; se omite.",
  indicators: [
    {
      key: "poblacion",
      label_es: "Población total (Censo 2020)",
      unit_es: "personas",
      year: 2020,
      value: 9209944,
      citation: {
        id: "inegi-pop-cdmx-2020",
        source: "INEGI · Censo de Población y Vivienda 2020",
        title: "Población total · Ciudad de México (GAIA wscatgeo, entidad 09)",
        url: "https://gaia.inegi.org.mx/wscatgeo/v2/mgee/09",
      },
      source_url: "https://gaia.inegi.org.mx/wscatgeo/v2/mgee/09",
      coverage: "official",
      notes_es:
        "Registro único (numReg=1) del catálogo geoestadístico GAIA; la respuesta " +
        "declara «INEGI. Censo de Población y Vivienda, 2020» como fuente.",
    },
    {
      key: "escolaridad_promedio",
      label_es: "Grado promedio de escolaridad, 15 años o más (Censo 2020)",
      unit_es: "años",
      year: 2020,
      value: 11.48,
      citation: {
        id: "inegi-escolaridad-cdmx-2020",
        source: "INEGI · Censo de Población y Vivienda 2020",
        title: "Grado promedio de escolaridad (GRAPROES) · CDMX, ITER Censo 2020",
        url: ITER_ZIP,
      },
      source_url: ITER_ZIP,
      coverage: "official",
      notes_es:
        "Campo GRAPROES de la fila «Total de la Entidad» (ENTIDAD=09, MUN=000, " +
        "LOC=0000) del ITER 2020. Mujeres 11,32 · hombres 11,67.",
    },
    {
      key: "desocupacion_censal",
      label_es: "Tasa de desocupación censal (marzo 2020)",
      unit_es: "%",
      year: 2020,
      derive: { numerator: 114488, denominator: 5099957, scale: 100 },
      round: 2,
      citation: {
        id: "inegi-desocupacion-censal-cdmx-2020",
        source: "INEGI · Censo de Población y Vivienda 2020",
        title: "PDESOCUP/PEA · CDMX, ITER Censo 2020 (fila Total de la Entidad)",
        url: ITER_ZIP,
      },
      source_url: ITER_ZIP,
      coverage: "official",
      notes_es:
        "Cociente transparente PDESOCUP (114.488) ÷ PEA (5.099.957) de la misma " +
        "fila censal. Concepto censal a marzo 2020 — NO comparable con la tasa " +
        "ENOE, cuya serie requiere token BISE.",
    },
    {
      key: "analfabetismo",
      label_es: "Tasa de analfabetismo, 15 años o más (Censo 2020)",
      unit_es: "%",
      year: 2020,
      derive: { numerator: 107444, denominator: 7547545, scale: 100 },
      round: 2,
      citation: {
        id: "inegi-analfabetismo-cdmx-2020",
        source: "INEGI · Censo de Población y Vivienda 2020",
        title: "P15YM_AN/P_15YMAS · CDMX, ITER Censo 2020 (fila Total de la Entidad)",
        url: ITER_ZIP,
      },
      source_url: ITER_ZIP,
      coverage: "official",
      notes_es:
        "Cociente transparente P15YM_AN (107.444) ÷ P_15YMAS (7.547.545) de la " +
        "misma fila censal del ITER 2020.",
    },
    {
      key: "sin_afiliacion_salud",
      label_es: "Población sin afiliación a servicios de salud (Censo 2020)",
      unit_es: "%",
      year: 2020,
      derive: { numerator: 2502789, denominator: 9209944, scale: 100 },
      round: 2,
      citation: {
        id: "inegi-sin-salud-cdmx-2020",
        source: "INEGI · Censo de Población y Vivienda 2020",
        title: "PSINDER/POBTOT · CDMX, ITER Censo 2020 (fila Total de la Entidad)",
        url: ITER_ZIP,
      },
      source_url: ITER_ZIP,
      coverage: "official",
      notes_es:
        "Cociente transparente PSINDER (2.502.789) ÷ POBTOT (9.209.944) de la " +
        "misma fila censal. Con afiliación (PDER_SS): 6.689.012.",
    },
  ],
};
