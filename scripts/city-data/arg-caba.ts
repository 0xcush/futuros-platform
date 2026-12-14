/**
 * Ciudad Autónoma de Buenos Aires (jurisdicción 02 — la jurisdicción ES la ciudad).
 *
 * All values probed and re-verified 2026-09-01. Deliberately narrow: INDEC's
 * modern EPH series are published only for aggregated aglomerados (GBA,
 * regiones, total urbano) — the CABA-aglomerado EPH series (341.1-344.1) died
 * in 2003 — and the other current CABA series on apis.datos.gob.ar belong to
 * agencies without a registered source alias (DEIS Argentina infant mortality,
 * Secretaría de Trabajo registered employment), so citing them under `indec-`
 * would misattribute. Two INDEC-proper indicators ship; the gap is stated.
 */

import type { CitySpec } from "../city-lib";

export const ARG_CABA: CitySpec = {
  iso3: "ARG",
  slug: "ciudad-autonoma-de-buenos-aires",
  source: "INDEC",
  coverage: "official",
  note_es:
    "La jurisdicción 02 ES la ciudad. Celda deliberadamente estrecha: las series " +
    "EPH modernas de INDEC solo se publican para aglomerados agregados (GBA, " +
    "regiones) — las del aglomerado CABA se discontinuaron en 2003 — y las demás " +
    "series actuales de CABA en datos.gob.ar pertenecen a organismos sin alias en " +
    "el registro de fuentes (mortalidad infantil de DEIS-AR, empleo registrado de " +
    "la Secretaría de Trabajo), así que se omiten antes que citarlas como INDEC.",
  indicators: [
    {
      key: "poblacion",
      label_es: "Población total (Censo 2022, resultados definitivos)",
      unit_es: "personas",
      year: 2022,
      value: 3121707,
      citation: {
        id: "indec-censo-pob-caba-2022",
        source: "INDEC · Censo Nacional de Población, Hogares y Viviendas 2022",
        title: "Población total · CABA, Censo 2022 definitivo (Cuadro 1, jurisdicción 02)",
        url: "https://censo.gob.ar/wp-content/uploads/2023/11/c2022_tp_est_c1.xlsx",
      },
      source_url: "https://censo.gob.ar/wp-content/uploads/2023/11/c2022_tp_est_c1.xlsx",
      coverage: "official",
      notes_es:
        "Fila «02 · Ciudad Autónoma de Buenos Aires» del Cuadro 1 de resultados " +
        "definitivos (XLSX oficial de censo.gob.ar). Variación 2010→2022: +8,0%. " +
        "Nota: la suma cartográfica de fracciones censales (3.095.454) difiere del " +
        "total definitivo publicado; esta celda usa el definitivo.",
    },
    {
      key: "exportaciones",
      label_es: "Exportaciones de origen provincial (OPEX)",
      unit_es: "millones USD",
      year: 2024,
      value: 363.04,
      citation: {
        id: "indec-exportaciones-caba-2024",
        source: "INDEC · Origen provincial de las exportaciones",
        title: "Exportaciones totales · CABA, 2024 (Series de Tiempo 350.1_CIUDAD_DE_RES__51)",
        url: "https://apis.datos.gob.ar/series/api/series/?ids=350.1_CIUDAD_DE_RES__51&limit=3&sort=desc&format=json",
      },
      source_url:
        "https://apis.datos.gob.ar/series/api/series/?ids=350.1_CIUDAD_DE_RES__51&limit=3&sort=desc&format=json",
      coverage: "official",
      notes_es:
        "Serie anual keyless de la API de Series de Tiempo (fuente declarada: " +
        "INDEC). Valor 2024: 363,04 MUSD (2023: 315,90; 2022: 311,16). Redondeo a " +
        "2 decimales del valor publicado 363,03782948.",
    },
  ],
};
