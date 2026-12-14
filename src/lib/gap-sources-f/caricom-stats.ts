import { srcMeta, type SourceModule } from "./_shared";

/**
 * CARICOM Regional Statistics Programme — education Excel packs
 * (primary/secondary enrolment + GPI). Discovered 2026-09-12 via direct
 * curl of statistics.caricom.org/data_categories/education/ (no Firecrawl).
 */
export const SOURCES: SourceModule["SOURCES"] = {
  CARICOM_STATS: srcMeta({
    key: "CARICOM_STATS",
    acronym: "CARICOM-RSP",
    full: "CARICOM Regional Statistics Programme",
    agency: "CARICOM Secretariat · Regional Statistics Programme",
    jurisdiction: "CARICOM (subconjunto de geographies Futuros: BLZ, GUY, JAM, …)",
    url_root: "https://statistics.caricom.org",
    cadence:
      "Anual / por año lectivo. Excel en statistics.caricom.org/data_categories/education/ (p. ej. PRIMARY-SCHOOL-ENROLLMENT.xlsx, actualizado ago-2026).",
    cadence_en:
      "Annual / school-year. Excel packs under statistics.caricom.org/data_categories/education/ (e.g. PRIMARY-SCHOOL-ENROLLMENT.xlsx, posted Aug 2026).",
    cadence_pt:
      "Anual / ano letivo. Pacotes Excel em statistics.caricom.org/data_categories/education/ (p.ex. PRIMARY-SCHOOL-ENROLLMENT.xlsx, ago-2026).",
    methodology:
      "El Programa Regional de Estadísticas de CARICOM compila matrícula (ambos sexos) e índices de paridad de género a partir de envíos de estados miembros. Futuros descarga los Excel oficiales, mapea '2017-18'→año calendario 2018 (fin del año lectivo), y emite series solo cuando hay ≥2 observaciones numéricas por país. Cada cifra cita el archivo Excel concreto. No se imputan celdas '…'.",
    methodology_en:
      "CARICOM's Regional Statistics Programme compiles enrolment (both sexes) and gender-parity indices from member-state submissions. Futuros downloads the official Excel packs, maps '2017-18'→calendar year 2018 (end of school year), and emits series only when a country has ≥2 numeric observations. Each figure cites the exact Excel file. Ellipsis cells are never imputed.",
    methodology_pt:
      "O Programa Regional de Estatísticas da CARICOM compila matrícula (ambos os sexos) e índices de paridade de gênero a partir de envios dos estados-membros. A Futuros baixa os Excel oficiais, mapeia '2017-18'→ano civil 2018 (fim do ano letivo) e emite séries só com ≥2 observações numéricas por país. Cada cifra cita o arquivo Excel concreto. Células '…' nunca são imputadas.",
    tier: "secondary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["caricom-", "CARICOM_STATS"]];
