/**
 * Bogotá D.C. (distrito capital, código DANE 11001 — el distrito ES el municipio).
 *
 * All values probed and re-verified 2026-09-01 on the datos.gov.co Socrata SODA
 * API (keyless), dataset nudc-7mev: MEN «Estadísticas en Educación por
 * municipio», filtered to c_digo_municipio=11001, latest year 2024.
 *
 * Why only education: DANE-proper city-grain feeds are blocked for automated
 * access — every direct anexo on www.dane.gov.co/files/** (pobreza monetaria
 * por dominio, GEIH por ciudad, proyecciones municipales) returns a WAF 403,
 * and DANE's GEIH/pobreza entries on datos.gov.co are non-tabular microdata
 * stubs with no row access. Stated, not imputed. The `mineduc-` prefix resolves
 * to the multi-country «Ministerios de Educación nacionales» registry entry.
 */

import type { CitySpec } from "../city-lib";

const SODA_URL =
  "https://www.datos.gov.co/resource/nudc-7mev.json?c_digo_municipio=11001&$order=a_o%20DESC&$limit=3";

export const COL_BOGOTA: CitySpec = {
  iso3: "COL",
  slug: "bogota-d-c",
  source: "MEN · Estadísticas en Educación por municipio (datos.gov.co)",
  coverage: "official",
  note_es:
    "Única fuente oficial keyless a grano municipio hallada: la estadística " +
    "educativa del Ministerio de Educación Nacional en datos.gov.co (SODA). Los " +
    "anexos de DANE (pobreza monetaria por dominio, GEIH por ciudad, proyecciones " +
    "municipales) devuelven 403 tras un WAF para clientes automatizados, y sus " +
    "datasets en datos.gov.co son microdatos no tabulares sin acceso por filas; " +
    "esos indicadores se omiten, nunca se imputan.",
  indicators: [
    {
      key: "cobertura_neta",
      label_es: "Cobertura neta en educación (preescolar, básica y media)",
      unit_es: "%",
      year: 2024,
      value: 90.6,
      citation: {
        id: "mineduc-col-cobertura-neta-bogota-2024",
        source: "Ministerio de Educación Nacional (Colombia) · datos.gov.co",
        title: "Cobertura neta · Bogotá D.C. (municipio 11001), 2024 (SODA nudc-7mev)",
        url: SODA_URL,
      },
      source_url: SODA_URL,
      coverage: "official",
      notes_es: "Fila a_o=2024, municipio «Bogotá, D.C.» (2023: 92,4).",
    },
    {
      key: "matriculacion_5_16",
      label_es: "Tasa de matriculación, 5-16 años",
      unit_es: "%",
      year: 2024,
      value: 91.02,
      citation: {
        id: "mineduc-col-matriculacion-bogota-2024",
        source: "Ministerio de Educación Nacional (Colombia) · datos.gov.co",
        title: "Tasa de matriculación 5-16 · Bogotá D.C. (municipio 11001), 2024 (SODA nudc-7mev)",
        url: SODA_URL,
      },
      source_url: SODA_URL,
      coverage: "official",
      notes_es: "Fila a_o=2024 (2023: 92,9).",
    },
    {
      key: "desercion",
      label_es: "Deserción escolar (preescolar, básica y media)",
      unit_es: "%",
      year: 2024,
      value: 2.49,
      citation: {
        id: "mineduc-col-desercion-bogota-2024",
        source: "Ministerio de Educación Nacional (Colombia) · datos.gov.co",
        title: "Deserción · Bogotá D.C. (municipio 11001), 2024 (SODA nudc-7mev)",
        url: SODA_URL,
      },
      source_url: SODA_URL,
      coverage: "official",
      notes_es: "Fila a_o=2024 (2023: 2,82).",
    },
    {
      key: "poblacion_escolar_5_16",
      label_es: "Población en edad escolar (5-16 años)",
      unit_es: "personas",
      year: 2024,
      value: 1132915,
      citation: {
        id: "mineduc-col-pob-escolar-bogota-2024",
        source: "Ministerio de Educación Nacional (Colombia) · datos.gov.co",
        title: "Población 5-16 · Bogotá D.C. (municipio 11001), 2024 (SODA nudc-7mev)",
        url: SODA_URL,
      },
      source_url: SODA_URL,
      coverage: "official",
      notes_es:
        "Denominador poblacional publicado por el MEN, derivado de proyecciones " +
        "DANE (2023: 1.141.573). No es la población total del distrito.",
    },
  ],
};
