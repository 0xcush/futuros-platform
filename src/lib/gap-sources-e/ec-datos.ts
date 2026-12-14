/**
 * Ecuador · Portal de Datos Abiertos — Homicidios Intencionales (MDI).
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  EC_DATOS: srcMeta({
    key: "EC_DATOS",
    acronym: "EC datos",
    full: "Ecuador · Datos Abiertos · Homicidios Intencionales (MDI)",
    agency: "Ministerio del Interior · República del Ecuador",
    jurisdiction: "Ecuador (serie nacional agregada desde microdato)",
    url_root: "https://www.datosabiertos.gob.ec/",
    cadence:
      "Actualización periódica del XLSX 2014–presente; Futuros agrega filas por año de fecha_infracción y descarta el año calendario en curso.",
    cadence_en:
      "Periodic XLSX updates 2014–present; Futuros aggregates rows by year of fecha_infraccion and drops the current calendar year.",
    cadence_pt:
      "Atualizações periódicas do XLSX 2014–presente; a Futuros agrega linhas por ano de fecha_infraccion e descarta o ano civil em curso.",
    methodology:
      "El recurso mdi_homicidiosintencionales_pm_2014_2025.xlsx lista cada víctima. Futuros convierte fecha_infraccion (serial Excel) a año calendario, cuenta filas por año y no imputa provincias. La cita apunta al XLSX (deep-link CKAN).",
    methodology_en:
      "Resource mdi_homicidiosintencionales_pm_2014_2025.xlsx lists each victim. Futuros converts fecha_infraccion (Excel serial) to calendar year, counts rows per year, and does not impute provinces. Citation points at the XLSX (CKAN deep-link).",
    methodology_pt:
      "O recurso mdi_homicidiosintencionales_pm_2014_2025.xlsx lista cada vítima. A Futuros converte fecha_infraccion (serial Excel) em ano civil, conta linhas por ano e não imputa províncias. A citação aponta para o XLSX (deep-link CKAN).",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["ec-datos-homicidio-", "EC_DATOS"],
  ["ec-datos-", "EC_DATOS"],
];
