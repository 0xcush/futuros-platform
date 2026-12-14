/**
 * CELE · Centro de Estudios en Libertad de Expresión — Observatorio Legislativo.
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  CELE: srcMeta({
    key: "CELE",
    acronym: "CELE",
    full: "CELE · Observatorio Legislativo (libertad de expresión / IA)",
    agency: "Centro de Estudios en Libertad de Expresión y Acceso a la Información (UP)",
    jurisdiction: "América Latina (multi-país)",
    url_root: "https://celeup.org/es/observatorio-legislativo/",
    cadence:
      "CSV actualizado en celeup.org/data/; Futuros cuenta filas de ai_clean.csv por (país × año) y descarta el año calendario en curso.",
    cadence_en:
      "CSV updated at celeup.org/data/; Futuros counts ai_clean.csv rows by (country × year) and drops the current calendar year.",
    cadence_pt:
      "CSV atualizado em celeup.org/data/; a Futuros conta linhas de ai_clean.csv por (país × ano) e descarta o ano civil em curso.",
    methodology:
      "El CSV abierto ai_clean.csv lista proyectos y leyes vinculados a IA con País y Año. Futuros agrega el número de filas por (ISO3 × año), exige ≥2 años completos y no imputa huecos. La cita apunta al CSV (deep-link estable). Complementa Uniandes (inicio de proceso nacional) con el monitor legislativo CELE.",
    methodology_en:
      "The open ai_clean.csv lists AI-linked bills and laws with Country and Year. Futuros aggregates row counts by (ISO3 × year), requires ≥2 complete years, and never imputes gaps. The citation points at the CSV (stable deep-link). Complements Uniandes (national process starts) with CELE's legislative monitor.",
    methodology_pt:
      "O CSV aberto ai_clean.csv lista projetos e leis vinculados à IA com País e Ano. A Futuros agrega o número de linhas por (ISO3 × ano), exige ≥2 anos completos e nunca imputa lacunas. A citação aponta para o CSV (deep-link estável). Complementa Uniandes (inícios de processo nacional) com o monitor legislativo do CELE.",
    tier: "secondary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["cele-ai-", "CELE"],
  ["cele-", "CELE"],
];
