import { srcMeta, type SourceModule } from "./_shared";

/**
 * Freedom House · Freedom in the World (FIW).
 * Annual country scores 2013-2024 from the All_data_FIW workbook. Open for
 * non-commercial attribution use; Futuros cites the per-country Freedom World
 * page, never the generic report landing page.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  FIW: srcMeta({
    key: "FIW",
    acronym: "FIW",
    full: "Freedom House · Freedom in the World",
    agency: "Freedom House",
    jurisdiction: "25 geografias Futuros (cobertura completa 2013-2024 en el libro de trabajo publicado)",
    url_root: "https://freedomhouse.org/report/freedom-world",
    cadence:
      "Anual por edicion (FIW2013-FIW2024 en el libro publicado; ediciones posteriores requieren solicitud).",
    cadence_en:
      "Annual by edition (FIW2013-FIW2024 in the published workbook; later editions require a request).",
    cadence_pt:
      "Anual por edicao (FIW2013-FIW2024 no livro publicado; edicoes posteriores exigem solicitacao).",
    methodology:
      "Freedom in the World puntua derechos politicos (0-40) y libertades civiles (0-60) a partir de un cuestionario de expertos; el Total (0-100) es la suma. Futuros lee el libro All_data_FIW_2013-2024.xlsx (hoja FIW13-24), conserva solo filas de pais (C/T=c) para las 25 geografias Futuros, y toma Edition como anio de la serie. No se imputan territorios ni ediciones ausentes. Cada cita enlaza a la ficha Freedom World del pais para la edicion mas reciente del libro.",
    methodology_en:
      "Freedom in the World scores political rights (0-40) and civil liberties (0-60) from an expert questionnaire; Total (0-100) is their sum. Futuros reads All_data_FIW_2013-2024.xlsx (sheet FIW13-24), keeps only country rows (C/T=c) for the 25 Futuros geographies, and uses Edition as the series year. Territories and missing editions are never imputed. Each citation links to the country's Freedom World page for the workbook's latest edition.",
    methodology_pt:
      "Freedom in the World pontua direitos politicos (0-40) e liberdades civis (0-60) a partir de um questionario de especialistas; o Total (0-100) e a soma. A Futuros le o livro All_data_FIW_2013-2024.xlsx (aba FIW13-24), mantem apenas linhas de pais (C/T=c) para as 25 geografias Futuros, e usa Edition como ano da serie. Territorios e edicoes ausentes nunca sao imputados. Cada citacao aponta para a ficha Freedom World do pais na edicao mais recente do livro.",
    tier: "primary",
    license: "open",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["fiw-total-", "FIW"],
  ["fiw-pr-", "FIW"],
  ["fiw-cl-", "FIW"],
];
