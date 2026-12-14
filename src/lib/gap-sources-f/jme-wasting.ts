import { srcMeta, type SourceModule } from "./_shared";

/**
 * JME wasting — the expanded Joint Malnutrition Estimates wasting series,
 * ingested via the WHO GHO OData republication (`NUTRITION_WH_2`) because
 * UNICEF's expanded workbook is Cloudflare-gated from the ingest hosts.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  JME_WASTING: srcMeta({
    key: "JME_WASTING",
    acronym: "JME emaciación",
    full: "UNICEF / OMS / Banco Mundial · Estimaciones Conjuntas de Malnutrición Infantil (emaciación)",
    agency: "Grupo interinstitucional UNICEF, Organización Mundial de la Salud y Banco Mundial — serie republicada en el Observatorio Mundial de la Salud (GHO)",
    jurisdiction: "Global (los 25 países Futuros con al menos dos encuestas)",
    url_root: "https://www.who.int/data/gho/data/indicators/indicator-details/GHO/gho-jme-country-children-aged-5-years-wasted-pct",
    cadence:
      "Por ronda de encuesta (DHS, MICS, encuestas nacionales de nutrición). No es una serie anual modelada: solo hay valor en los años con encuesta antropométrica.",
    cadence_en:
      "By survey round (DHS, MICS, national nutrition surveys). Not a modelled annual series: a value exists only in years with an anthropometric survey.",
    cadence_pt:
      "Por rodada de pesquisa (DHS, MICS, pesquisas nacionais de nutrição). Não é uma série anual modelada: só há valor nos anos com pesquisa antropométrica.",
    methodology:
      "La emaciación (peso para la talla por debajo de dos desviaciones estándar del patrón OMS) es el tercer indicador de la meta 2.2 de los ODS y vive en el libro expandido del JME, no en las estimaciones de país que Futuros ya ingiere para talla y sobrepeso. El libro de UNICEF está detrás de Cloudflare desde los hosts de ingesta (HTTP 403). Futuros toma la republicación de la OMS en GHO, código NUTRITION_WH_2, restringida a la fila nacional de ambos sexos (Dim1 y Dim2 nulos) — el mismo concepto JME, el registro por país que un lector puede reconsultar. Los años son años de encuesta, no un relleno anual; un país con una sola encuesta no entra. Licencia CC BY-NC-SA 3.0 IGO de la OMS.",
    methodology_en:
      "Wasting (weight-for-height more than two standard deviations below the WHO standard) is the third SDG 2.2 indicator and lives in the JME expanded workbook, not in the country-estimates file Futuros already ingests for stunting and overweight. UNICEF's workbook is Cloudflare-gated from the ingest hosts (HTTP 403). Futuros takes WHO's GHO republication, code NUTRITION_WH_2, restricted to the national both-sexes row (Dim1 and Dim2 null) — the same JME concept, the per-country record a reader can re-query. Years are survey years, not an annual fill; a country with a single survey is dropped. WHO CC BY-NC-SA 3.0 IGO.",
    methodology_pt:
      "A emaciação (peso para altura abaixo de dois desvios-padrão do padrão OMS) é o terceiro indicador da meta 2.2 dos ODS e vive no livro expandido do JME, não nas estimativas de país que a Futuros já ingere para altura e sobrepeso. O livro da UNICEF está atrás do Cloudflare nos hosts de ingestão (HTTP 403). A Futuros toma a republicação da OMS no GHO, código NUTRITION_WH_2, restrita à linha nacional de ambos os sexos (Dim1 e Dim2 nulos) — o mesmo conceito JME, o registro por país que um leitor pode reconsultar. Os anos são anos de pesquisa, não um preenchimento anual; um país com uma só pesquisa não entra. Licença CC BY-NC-SA 3.0 IGO da OMS.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["jme-wasting-", "JME_WASTING"]];
