import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * Latinobarómetro, read keyless from the provider's open bulk microdata
 * (waves 2016-2024). Futuros publishes only weighted country-year shares,
 * never respondent rows. No formal open license: free download with
 * attribution, so the posture is cite-only.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  LATINOBAROMETRO: srcMeta({
    key: "LATINOBAROMETRO",
    acronym: "Latinobarómetro",
    full: "Encuesta Latinobarómetro (Corporación Latinobarómetro)",
    agency: "Corporación Latinobarómetro (Santiago de Chile)",
    jurisdiction: "Regional (17 de 25 países Futuros; sin Caribe anglófono, Cuba, Haití ni Nicaragua desde 2023)",
    url_root: "https://www.latinobarometro.org/latContents.jsp",
    cadence: "Anual en principio; oleadas 2016, 2017, 2018, 2020, 2023 y 2024 en la serie usada.",
    cadence_en: "Annual in principle; waves 2016, 2017, 2018, 2020, 2023 and 2024 in the series used.",
    cadence_pt: "Anual em princípio; ondas 2016, 2017, 2018, 2020, 2023 e 2024 na série utilizada.",
    methodology:
      "Encuesta de opinión cara a cara con muestras nacionales representativas de unas 1.000 a 1.200 personas por país. Futuros descarga los microdatos abiertos de cada oleada y calcula, ponderando por el factor wt del proveedor, dos proporciones por país y año: quienes prefieren la democracia a cualquier otra forma de gobierno, y quienes están muy o más bien satisfechos con su funcionamiento. La base incluye a quienes no saben o no responden, como en los informes del proveedor. El código de cada pregunta cambia entre oleadas y se toma de la serie de tiempo oficial. Solo se publican agregados.",
    methodology_en:
      "Face-to-face opinion survey with nationally representative samples of about 1,000 to 1,200 people per country. Futuros downloads each wave's open microdata and computes, weighted by the provider's wt factor, two shares per country and year: people who prefer democracy to any other form of government, and people very or fairly satisfied with how it works. The base includes don't-know and no-answer, as in the provider's reports. Each question's code changes between waves and is taken from the official time-series crosswalk. Only aggregates are published.",
    methodology_pt:
      "Pesquisa de opinião presencial com amostras nacionais representativas de cerca de 1.000 a 1.200 pessoas por país. A Futuros baixa os microdados abertos de cada onda e calcula, ponderando pelo fator wt do provedor, duas proporções por país e ano: quem prefere a democracia a qualquer outra forma de governo, e quem está muito ou razoavelmente satisfeito com seu funcionamento. A base inclui quem não sabe ou não responde, como nos relatórios do provedor. O código de cada pergunta muda entre ondas e vem da série temporal oficial. Somente agregados são publicados.",
    tier: "primary",
    license: "cite-only",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["latinobarometro-apoyo-", "LATINOBAROMETRO"],
  ["latinobarometro-satisf-", "LATINOBAROMETRO"],
];
