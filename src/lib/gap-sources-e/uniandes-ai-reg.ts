/**
 * Universidad de los Andes · Sistemas de Algoritmos Públicos — AI regulation LAC DB.
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  UNIANDES_AI_REG: srcMeta({
    key: "UNIANDES_AI_REG",
    acronym: "Uniandes AI Reg",
    full: "Universidad de los Andes · Regulación sobre IA en América Latina y el Caribe",
    agency: "Sistemas de Algoritmos Públicos · Universidad de los Andes",
    jurisdiction: "América Latina y el Caribe (multi-país)",
    url_root: "https://algoritmos.uniandes.edu.co/regulacion-sobre-ia-en-america-latina/",
    cadence:
      "Actualización continua del repositorio XLSX; Futuros cuenta instrumentos de ámbito nacional por año de inicio y descarta el año calendario en curso.",
    cadence_en:
      "Continuous XLSX repository updates; Futuros counts national-scope instruments by start year and drops the current calendar year.",
    cadence_pt:
      "Atualização contínua do repositório XLSX; a Futuros conta instrumentos de âmbito nacional por ano de início e descarta o ano civil em curso.",
    methodology:
      "Futuros descarga la base plana publicada (hoja Inst_IA_LAC) y agrega el número de instrumentos con Ámbito=Nacional por (país × año de inicio del proceso). No se imputan huecos; se exigen ≥2 años completos. La cita apunta a la página del repositorio (deep-link del XLSX en el adaptador). Sustituye la matriz CELE cuando esta no ofrece CSV estable con deep-link.",
    methodology_en:
      "Futuros downloads the published flat database (Inst_IA_LAC sheet) and aggregates national-scope instruments by (country × process start year). Gaps are never imputed; ≥2 complete years are required. The citation points at the repository page (XLSX deep-link in the adapter). Substitutes for the CELE matrix when that matrix lacks a stable deep-linked CSV.",
    methodology_pt:
      "A Futuros baixa a base plana publicada (folha Inst_IA_LAC) e agrega instrumentos de âmbito nacional por (país × ano de início do processo). Lacunas nunca são imputadas; exigem-se ≥2 anos completos. A citação aponta para a página do repositório (deep-link do XLSX no adaptador). Substitui a matriz CELE quando esta não oferece CSV estável com deep-link.",
    tier: "secondary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["uniandes-ai-reg-", "UNIANDES_AI_REG"]];
