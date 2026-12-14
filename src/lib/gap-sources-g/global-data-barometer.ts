import { srcMeta, type SourceModule } from "./_shared";

/**
 * Global Data Barometer 2024 — distinct from Oxford Insights GDB/GARI (`GDB`).
 * Key MUST remain GDBAROMETER so the two never collide in inferSourceKey.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  GDBAROMETER: srcMeta({
    key: "GDBAROMETER",
    acronym: "GDB 2024",
    full: "Global Data Barometer (2nd edition, 2024)",
    agency: "Global Data Barometer / ILDA and partners",
    jurisdiction: "Global (19 de los 25 países Futuros con puntaje publicado)",
    url_root: "https://globaldatabarometer.org/open-data/",
    cadence: "Por edición (2ª edición = 2024; sin serie anual entre ediciones).",
    cadence_en: "By edition (2nd edition = 2024; no annual series between editions).",
    cadence_pt: "Por edição (2ª edição = 2024; sem série anual entre edições).",
    methodology:
      "Índice compuesto 0-100 sobre gobernanza, capacidad y disponibilidad de datos públicos, construido a partir de una encuesta de expertos y evidencia documental por país. Futuros ingiere el puntaje general (hierarchy_level 0) y los tres pilares (hierarchy_level 1: Governance, Capability, Availability) desde el CSV abierto de la 2ª edición (CC BY 4.0). Cuba, Guyana, Haití, Nicaragua, Surinam y Venezuela no publican fila en esa edición y se omiten — no se imputan. La cita apunta al CSV de encuesta por país en GCS (`gdb-2024-<Country>-country-survey-data.csv`), más específico que la página de datos abiertos. No confundir con el Government AI Readiness Index de Oxford Insights (clave `GDB`, hueco honesto).",
    methodology_en:
      "A 0-100 composite on public-data governance, capability and availability, built from an expert survey and documentary evidence per country. Futuros ingests the overall score (hierarchy_level 0) and the three pillars (hierarchy_level 1: Governance, Capability, Availability) from the 2nd-edition open CSV (CC BY 4.0). Cuba, Guyana, Haiti, Nicaragua, Suriname and Venezuela have no row in that edition and are omitted — never imputed. The citation points at the per-country survey CSV on GCS (`gdb-2024-<Country>-country-survey-data.csv`), which is more specific than the open-data landing. Not to be confused with Oxford Insights' Government AI Readiness Index (key `GDB`, honest gap).",
    methodology_pt:
      "Índice composto 0-100 sobre governança, capacidade e disponibilidade de dados públicos, construído a partir de pesquisa com especialistas e evidência documental por país. A Futuros ingere a pontuação geral (hierarchy_level 0) e os três pilares (hierarchy_level 1: Governance, Capability, Availability) do CSV aberto da 2ª edição (CC BY 4.0). Cuba, Guiana, Haiti, Nicarágua, Suriname e Venezuela não publicam linha nessa edição e são omitidos — nunca imputados. A citação aponta para o CSV de pesquisa por país no GCS (`gdb-2024-<Country>-country-survey-data.csv`), mais específico que a página de dados abertos. Não confundir com o Government AI Readiness Index da Oxford Insights (chave `GDB`, lacuna honesta).",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["gdbarometer-overall-", "GDBAROMETER"],
  ["gdbarometer-gov-", "GDBAROMETER"],
  ["gdbarometer-cap-", "GDBAROMETER"],
  ["gdbarometer-avail-", "GDBAROMETER"],
  ["gdbarometer-", "GDBAROMETER"],
];
