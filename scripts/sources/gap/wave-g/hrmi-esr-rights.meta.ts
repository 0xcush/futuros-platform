import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * HRMI Rights Tracker · economic and social rights (ESR), 2022 release.
 * Keyless mirror: HRMI's own GitHub org (hrmi-dataportal-data, pinned commit).
 * License CC BY-NC 4.0 → `non-commercial`, aggregates only.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  HRMI: srcMeta({
    key: "HRMI",
    acronym: "HRMI",
    full: "Human Rights Measurement Initiative · Rights Tracker (economic and social rights)",
    agency: "Human Rights Measurement Initiative (HRMI)",
    jurisdiction: "Global (23 de los 25 países Futuros con puntaje ESR; sin Cuba ni Venezuela)",
    url_root: "https://rightstracker.org/",
    cadence: "Anual por edición; la réplica abierta es la edición 2022 (datos hasta 2019).",
    cadence_en: "Annual by release; the open mirror is the 2022 release (data through 2019).",
    cadence_pt: "Anual por edição; a réplica aberta é a edição 2022 (dados até 2019).",
    methodology:
      "HRMI mide el cumplimiento de los derechos a la educación, alimentación, salud, vivienda y trabajo con la metodología SERF: compara el resultado observado de cada país con lo que sería factible dado su ingreso per cápita, en una escala 0-100. Futuros ingiere el puntaje frente al deber inmediato (score_wrt_immediate_duty), estándar Core, grupo All, desde el CSV esr-scores_2022_final.csv que HRMI publica en su repositorio GitHub (commit fijado). Cuba y Venezuela no tienen filas y se omiten, sin imputación. Los derechos civiles y políticos (CPR) cubren solo 3 países de la región y no se ingieren. Licencia CC BY-NC 4.0.",
    methodology_en:
      "HRMI measures fulfilment of the rights to education, food, health, housing and work with the SERF method: it compares each country's observed outcome with what is feasible given its per-capita income, on a 0-100 scale. Futuros ingests the score against the immediate duty (score_wrt_immediate_duty), Core standard, group All, from the esr-scores_2022_final.csv file HRMI publishes in its GitHub repository (pinned commit). Cuba and Venezuela have no rows and are omitted, never imputed. Civil and political rights (CPR) cover only 3 countries in the region and are not ingested. License CC BY-NC 4.0.",
    methodology_pt:
      "A HRMI mede o cumprimento dos direitos à educação, alimentação, saúde, moradia e trabalho com a metodologia SERF: compara o resultado observado de cada país com o que seria factível dada sua renda per capita, numa escala 0-100. A Futuros ingere a pontuação frente ao dever imediato (score_wrt_immediate_duty), padrão Core, grupo All, a partir do CSV esr-scores_2022_final.csv que a HRMI publica em seu repositório GitHub (commit fixado). Cuba e Venezuela não têm linhas e são omitidos, sem imputação. Os direitos civis e políticos (CPR) cobrem só 3 países da região e não são ingeridos. Licença CC BY-NC 4.0.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["hrmi-esr-", "HRMI"],
  ["hrmi-", "HRMI"],
];
