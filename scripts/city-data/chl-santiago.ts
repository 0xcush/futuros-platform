/**
 * Santiago (Región Metropolitana, INE código 13; ADM1 «RM»).
 *
 * All values probed and re-verified 2026-09-01. The honest grain per the INE
 * probe: current labour indicators exist machine-readable ONLY at región grain
 * (SDMX ENE_TD, keyless) — the «Gran Santiago» ciudad code (CL13101_AGR) is
 * real but its series died ~2019, and Provincia de Santiago is absent from the
 * SDMX codelist entirely. Comuna-grain population comes from INE's official
 * base-2017 estimates/projections workbook (direct keyless XLSX); its values
 * are sums over the workbook's own sex×age rows (transparent aggregation of
 * the official file). Censo 2024 comuna results are not yet published
 * machine-readable. The `ine-` prefix is the registry's sanctioned
 * multi-country NSO umbrella (CHL listed explicitly).
 */

import type { CitySpec } from "../city-lib";

const ENE_SDMX_URL =
  "https://stat.ine.cl/SDMX-JSON/data/ENE_TD/ENE_TD+ENE_TD_P2017.2024-V03+2024-V04.CHL13+_T+_Z._T+_Z._T+_Z._T+_Z.CL13101_AGR+_T+_Z._T+_Z+URB/all";
const PROY_XLSX_URL =
  "https://www.ine.gob.cl/docs/default-source/proyecciones-de-poblacion/cuadros-estadisticos/base-2017/estimaciones-y-proyecciones-2002-2035-comunas.xlsx?sfvrsn=8c87fc3f_3";

export const CHL_SANTIAGO: CitySpec = {
  iso3: "CHL",
  slug: "santiago",
  source: "INE Chile · ENE / Proyecciones de población base 2017",
  coverage: "official",
  note_es:
    "INE sirve indicadores laborales actuales machine-readable solo a grano " +
    "región (RM): la serie ciudad «Gran Santiago» del SDMX está discontinuada " +
    "(~2019) y la provincia de Santiago no existe en el codelist. La población " +
    "comunal proviene de las proyecciones oficiales base 2017 (previas al Censo " +
    "2024, cuyos resultados comunales aún no se publican machine-readable). " +
    "Los granos se declaran por indicador; nada se imputa.",
  indicators: [
    {
      key: "desocupacion_rm",
      label_es: "Tasa de desocupación (ENE, trimestre móvil mar-may 2024)",
      unit_es: "%",
      year: 2024,
      value: 8.58,
      citation: {
        id: "ine-chl-desocupacion-rm-santiago-2024",
        source: "INE Chile · Encuesta Nacional de Empleo (SDMX)",
        title: "Tasa de desocupación · Región Metropolitana de Santiago, 2024-V04 (ENE_TD, base 2017)",
        url: ENE_SDMX_URL,
      },
      source_url: ENE_SDMX_URL,
      coverage: "official",
      notes_es:
        "Grano región (CHL13). Valor publicado 8,57584 (redondeado a 2 decimales); " +
        "comparador nacional del mismo período: 8,31. 2024-V04 es el último código " +
        "del codelist SDMX de stat.ine.cl.",
    },
    {
      key: "poblacion_rm",
      label_es: "Población proyectada, Región Metropolitana (2024, base 2017)",
      unit_es: "personas",
      year: 2024,
      value: 8420729,
      citation: {
        id: "ine-chl-pob-proy-rm-santiago-2024",
        source: "INE Chile · Estimaciones y proyecciones de población comunal, base 2017",
        title: "Población proyectada 2024 · Región Metropolitana (región 13, suma comunal)",
        url: PROY_XLSX_URL,
      },
      source_url: PROY_XLSX_URL,
      coverage: "official",
      notes_es:
        "Suma de las filas región=13 (sexo × edad) de la columna «Poblacion 2024» " +
        "del cuadro oficial INE. Proyección base 2017, previa al Censo 2024. " +
        "Nacional del mismo cuadro: 20.086.377.",
    },
    {
      key: "poblacion_comuna",
      label_es: "Población proyectada, comuna de Santiago (2024, base 2017)",
      unit_es: "personas",
      year: 2024,
      value: 544388,
      citation: {
        id: "ine-chl-pob-proy-comuna-santiago-2024",
        source: "INE Chile · Estimaciones y proyecciones de población comunal, base 2017",
        title: "Población proyectada 2024 · comuna de Santiago (comuna 13101)",
        url: PROY_XLSX_URL,
      },
      source_url: PROY_XLSX_URL,
      coverage: "official",
      notes_es:
        "Grano comuna (13101) — más fino que el grano región de la celda; la " +
        "comuna de Santiago es el núcleo histórico, no el área metropolitana. " +
        "Suma de filas sexo × edad del mismo cuadro oficial.",
    },
  ],
};
