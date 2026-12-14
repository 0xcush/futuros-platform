/**
 * Chile · Prevención de Homicidios — Base VHC (víctimas de homicidios consumados).
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  CL_VHC: srcMeta({
    key: "CL_VHC",
    acronym: "CL VHC",
    full: "Chile · Base de Datos VHC (víctimas de homicidios consumados)",
    agency: "Prevención de Homicidios / Subsecretaría (informe unificado)",
    jurisdiction: "Chile (serie nacional agregada desde microdato)",
    url_root: "https://prevenciondehomicidios.cl/",
    cadence:
      "Actualización periódica del XLSX VHC; Futuros agrega filas por ID_ANO y descarta el año calendario en curso (p. ej. primer semestre 2026).",
    cadence_en:
      "Periodic VHC XLSX updates; Futuros aggregates rows by ID_ANO and drops the current calendar year (e.g. 2026 first semester).",
    cadence_pt:
      "Atualizações periódicas do XLSX VHC; a Futuros agrega linhas por ID_ANO e descarta o ano civil em curso (p.ex. 1º semestre 2026).",
    methodology:
      "El workbook Base_de_Datos_VHC lista cada víctima. Futuros cuenta filas por ID_ANO y lee la tasa nacional publicada por año (columna «Tasa Nacional Proy 2024», cuyo valor varía por año). No se imputan comunas. Cita = deep-link XLSX.",
    methodology_en:
      "The Base_de_Datos_VHC workbook lists each victim. Futuros counts rows by ID_ANO and reads the published national rate by year (column «Tasa Nacional Proy 2024», whose value varies by year). Communes are not imputed. Citation = XLSX deep-link.",
    methodology_pt:
      "O workbook Base_de_Datos_VHC lista cada vítima. A Futuros conta linhas por ID_ANO e lê a taxa nacional publicada por ano (coluna «Tasa Nacional Proy 2024», cujo valor varia por ano). Comunas não são imputadas. Citação = deep-link XLSX.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["cl-vhc-victims-", "CL_VHC"],
  ["cl-vhc-rate-", "CL_VHC"],
  ["cl-vhc-", "CL_VHC"],
];
