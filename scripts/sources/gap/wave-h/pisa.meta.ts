import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * OECD PISA mean scores (math, reading, science) from the PISA 2022 Results
 * (Volume I) trend StatLink. Key OECD_PISA; prefixes are `pisa-*`, never
 * `oecd-*`, so ingest pruning cannot touch the built-in OECD citations.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  OECD_PISA: srcMeta({
    key: "OECD_PISA",
    acronym: "PISA",
    full: "OECD Programme for International Student Assessment (PISA 2022 Results, Volume I)",
    agency: "OCDE · Dirección de Educación y Competencias",
    jurisdiction: "Internacional (14 de los 25 países Futuros participan en PISA)",
    url_root: "https://doi.org/10.1787/53f23881-en",
    cadence: "Trienal por ciclo (2015, 2018, 2022 tras la demora por COVID); PISA 2025 se publica hacia diciembre de 2026.",
    cadence_en: "Triennial by cycle (2015, 2018, 2022 after the COVID delay); PISA 2025 is due around December 2026.",
    cadence_pt: "Trienal por ciclo (2015, 2018, 2022 após o atraso da COVID); o PISA 2025 sai por volta de dezembro de 2026.",
    methodology:
      "PISA evalúa a estudiantes de 15 años escolarizados en matemáticas, lectura y ciencias con pruebas comparables entre países. Futuros toma el puntaje promedio por ciclo de las tablas de tendencia I.B1.5.4-6 del Volumen I de PISA 2022 (StatLink https://stat.link/wh9d4z, CC BY-NC-SA 3.0 IGO, uso no comercial). Solo 14 países de la región participan; los demás quedan sin dato y no se imputan. Jamaica y Panamá llevan la advertencia OCDE (*) por no cumplir todos los estándares de muestreo en 2022. Costa Rica rindió PISA 2009 en 2010 y Guatemala y Paraguay aparecen en 2017 (PISA para el Desarrollo), según las notas de la tabla. El enlace por país lleva al perfil PISA de Education GPS.",
    methodology_en:
      "PISA tests 15-year-old students in school on mathematics, reading and science with cross-country comparable assessments. Futuros takes the mean score per cycle from trend tables I.B1.5.4-6 of PISA 2022 Volume I (StatLink https://stat.link/wh9d4z, CC BY-NC-SA 3.0 IGO, non-commercial use). Only 14 countries in the region take part; the rest have no value and are never imputed. Jamaica and Panama carry the OECD caution (*) for not meeting every sampling standard in 2022. Costa Rica sat PISA 2009 in 2010, and Guatemala and Paraguay appear in 2017 (PISA for Development), per the table notes. The per-country link opens the Education GPS PISA profile.",
    methodology_pt:
      "O PISA avalia estudantes de 15 anos matriculados em matemática, leitura e ciências com provas comparáveis entre países. A Futuros usa a pontuação média por ciclo das tabelas de tendência I.B1.5.4-6 do Volume I do PISA 2022 (StatLink https://stat.link/wh9d4z, CC BY-NC-SA 3.0 IGO, uso não comercial). Apenas 14 países da região participam; os demais ficam sem dado e nunca são imputados. Jamaica e Panamá levam a advertência da OCDE (*) por não cumprirem todos os padrões de amostragem em 2022. A Costa Rica fez o PISA 2009 em 2010, e Guatemala e Paraguai aparecem em 2017 (PISA para o Desenvolvimento), conforme as notas da tabela. O link por país abre o perfil PISA do Education GPS.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["pisa-math-", "OECD_PISA"],
  ["pisa-read-", "OECD_PISA"],
  ["pisa-sci-", "OECD_PISA"],
];
