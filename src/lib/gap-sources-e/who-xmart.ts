import { srcMeta, type SourceModule } from "./_shared";

/**
 * WHO xMart public OData (`xmart-api-public.who.int`) — a DIFFERENT endpoint and
 * a different epistemics from the `WHO` registry key, which points at GHO
 * (`ghoapi.azureedge.net`) and carries modelled estimates. xMart's NCD Country
 * Capacity Survey and MPOWER tables are ministry SELF-REPORTS audited by WHO:
 * policy and institutional capacity, not modelled prevalence. Separating the two
 * keys is exactly what the provenance surface is for, so a reader can see that a
 * "does this country have an SSB tax" answer came from a national questionnaire.
 *
 * `url_root` is WHO's data-collections landing rather than the API host: the bare
 * service root `https://xmart-api-public.who.int/` answers 400 (OData needs a
 * mart segment), so it is not a page a reader can open from the citation drawer.
 *
 * Licence: WHO's publishing policy (https://www.who.int/about/policies/publishing/copyright,
 * fetched live 2026-08-18) sets CC BY-NC-SA 3.0 IGO as the default for WHO
 * content — attribution, non-commercial, share-alike. Recorded as
 * `non-commercial`, the strictest leg the registry vocabulary expresses; the
 * share-alike obligation is stated in the methodology text.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  WHO_XMART: srcMeta({
    key: "WHO_XMART",
    acronym: "OMS xMart",
    full: "Organización Mundial de la Salud · xMart OData público (Encuesta de Capacidad de País para ENT e informe MPOWER)",
    agency: "Organización Mundial de la Salud (OMS / WHO), Ginebra",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://www.who.int/data/collections",
    cadence:
      "Bienal en ambas colecciones: la Encuesta de Capacidad de País para ENT se levantó en 2013, 2015, 2017, 2019, 2021 y 2023; el informe MPOWER se publica cada dos años desde 2008 (más una ronda inicial en 2007).",
    cadence_en:
      "Biennial in both collections: the NCD Country Capacity Survey ran in 2013, 2015, 2017, 2019, 2021 and 2023; the MPOWER report is published every two years since 2008 (plus an initial 2007 round).",
    cadence_pt:
      "Bienal em ambas as coleções: a Pesquisa de Capacidade de País para DCNT foi aplicada em 2013, 2015, 2017, 2019, 2021 e 2023; o relatório MPOWER é publicado a cada dois anos desde 2008 (mais uma rodada inicial em 2007).",
    methodology:
      "xMart es el servicio OData abierto de la OMS. Futuros toma dos tablas de política y capacidad, no de prevalencia. La Encuesta de Capacidad de País para ENT la responden los ministerios de salud y la audita la OMS: sus respuestas son texto (Yes/No/Don't know/No response), así que solo se codifican Sí=1 y No=0 y se descarta todo lo demás — un 'no sabe' no es ausencia de política. Se exige el estado PUBLISHED, lo que elimina la ronda 2021 completa (embargada); quedan 2013, 2015, 2017, 2019 y 2023. Los dos índices compuestos (planes operativos, medicamentos esenciales) solo se calculan cuando el país respondió todos los ítems de la lista fija, para que el denominador no cambie entre rondas. De MPOWER se toman los puntajes 1-5 que publica la propia OMS y las series de impuestos, precio y asequibilidad; se excluye la prevalencia de consumo, ya cubierta por GHO y OPS. Licencia CC BY-NC-SA 3.0 IGO: atribución, uso no comercial y misma licencia.",
    methodology_en:
      "xMart is WHO's open OData service. Futuros takes two policy-and-capacity tables from it, not prevalence. The NCD Country Capacity Survey is answered by ministries of health and audited by WHO; its answers are text (Yes/No/Don't know/No response), so only Yes=1 and No=0 are encoded and everything else is dropped — a 'don't know' is not the absence of a policy. PUBLISHED state is required, which removes the entire embargoed 2021 round; 2013, 2015, 2017, 2019 and 2023 remain. The two composite counts (operational plans, essential medicines) are computed only where the country answered every item of the fixed list, so the denominator cannot shift between rounds. From MPOWER, Futuros takes the 1-5 achievement scores WHO itself publishes plus the tax, price and affordability series; tobacco-use prevalence is excluded, being already covered by GHO and PAHO. Licensed CC BY-NC-SA 3.0 IGO: attribution, non-commercial, share-alike.",
    methodology_pt:
      "O xMart é o serviço OData aberto da OMS. A Futuros toma dele duas tabelas de política e capacidade, não de prevalência. A Pesquisa de Capacidade de País para DCNT é respondida pelos ministérios da saúde e auditada pela OMS; suas respostas são texto (Yes/No/Don't know/No response), portanto só se codificam Sim=1 e Não=0 e o resto é descartado — um 'não sei' não é ausência de política. Exige-se o estado PUBLISHED, o que elimina toda a rodada 2021 (embargada); restam 2013, 2015, 2017, 2019 e 2023. Os dois índices compostos (planos operacionais, medicamentos essenciais) só são calculados quando o país respondeu a todos os itens da lista fixa, para que o denominador não mude entre rodadas. Do MPOWER tomam-se os escores 1-5 publicados pela própria OMS e as séries de impostos, preço e acessibilidade; a prevalência de consumo fica de fora, já coberta pelo GHO e pela OPAS. Licença CC BY-NC-SA 3.0 IGO: atribuição, uso não comercial e mesma licença.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["whoxmart-", "WHO_XMART"]];
