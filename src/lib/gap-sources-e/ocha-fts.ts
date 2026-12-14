import { srcMeta, type SourceModule } from "./_shared";

/**
 * OCHA FTS — the UN's Financial Tracking Service, the global registry of
 * reported humanitarian contributions. Read keyless from api.hpc.tools: one
 * request per country-year for the pre-computed incoming/outgoing aggregates
 * (never the paginated `flows[]` list, which double-counts multi-year and
 * parent/child contributions), plus the v2 plan endpoint for appeal
 * requirements. Citations point at each country's own FTS summary page.
 *
 * Licence: FTS data is published for free reuse with attribution to FTS/OCHA;
 * no key, no account, no click-through gate. Recorded as `cc-by`.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  OCHA_FTS: srcMeta({
    key: "OCHA_FTS",
    acronym: "OCHA FTS",
    full: "Oficina de Coordinación de Asuntos Humanitarios de la ONU · Servicio de Seguimiento Financiero (Financial Tracking Service)",
    agency: "United Nations Office for the Coordination of Humanitarian Affairs (OCHA), Ginebra",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://fts.unocha.org",
    cadence:
      "Continua: los donantes y las agencias implementadoras reportan cada contribución y OCHA la cura; las cifras de años pasados siguen revisándose al alza a medida que llegan reportes tardíos.",
    cadence_en:
      "Continuous: donors and implementing agencies report each contribution and OCHA curates it; past-year figures keep being revised upward as late reports arrive.",
    cadence_pt:
      "Contínua: doadores e agências implementadoras reportam cada contribuição e o OCHA a cura; os números de anos anteriores continuam a ser revisados para cima à medida que chegam relatos tardios.",
    methodology:
      "FTS registra cada contribución humanitaria reportada voluntariamente por donantes y agencias, con país de origen, país de destino y año de uso. Futuros no suma la lista paginada de flujos —una contribución plurianual o con financiador intermediario aparece varias veces— sino los agregados que la propia API calcula: fundingTotal entrante (pagos y compromisos, sin promesas), su número de flujos y el fundingTotal saliente cuando el país actúa como donante. A eso se añaden el monto por habitante (denominador: población total del Banco Mundial, SP.POP.TOTL) y la cobertura del llamamiento —financiamiento recibido sobre requerimientos revisados— calculada solo para planes cuya única localización es un país Futuros: los planes regionales, como el RMRP para personas refugiadas y migrantes de Venezuela, no publican requerimientos por país y repartirlos sería inventar cifras. La serie va de 2000 a 2025; 2026 se excluye por estar dominado por compromisos a futuro. Un año sin registro se omite: significa que nada fue reportado a FTS, no que no haya llegado ayuda. Las promesas (pledges) se descartaron por dispersión. Datos de uso libre con atribución a FTS/OCHA.",
    methodology_en:
      "FTS records every humanitarian contribution voluntarily reported by donors and agencies, with source country, destination country and usage year. Futuros does not sum the paginated flow list — a multi-year contribution, or one passing through an intermediary, appears several times — but the aggregates the API itself computes: incoming fundingTotal (paid and committed, pledges excluded), its flow count, and outgoing fundingTotal when the country acts as a donor. Added to these are the per-capita amount (denominator: World Bank total population, SP.POP.TOTL) and appeal coverage — funding received over revised requirements — computed only for plans whose single location is a Futuros country: regional plans such as the RMRP for refugees and migrants from Venezuela publish no per-country requirement, and splitting one would be inventing figures. The series runs 2000-2025; 2026 is excluded as dominated by forward commitments. A year with no record is omitted: it means nothing was reported to FTS, not that no aid arrived. Pledges were dropped as too sparse. Data free to reuse with attribution to FTS/OCHA.",
    methodology_pt:
      "O FTS registra cada contribuição humanitária reportada voluntariamente por doadores e agências, com país de origem, país de destino e ano de uso. A Futuros não soma a lista paginada de fluxos — uma contribuição plurianual, ou que passa por um intermediário, aparece várias vezes — mas sim os agregados que a própria API calcula: fundingTotal de entrada (pagamentos e compromissos, sem promessas), sua contagem de fluxos e o fundingTotal de saída quando o país atua como doador. A isso somam-se o montante por habitante (denominador: população total do Banco Mundial, SP.POP.TOTL) e a cobertura do apelo — financiamento recebido sobre requisitos revisados — calculada apenas para planos cuja única localização é um país Futuros: planos regionais, como o RMRP para refugiados e migrantes da Venezuela, não publicam requisitos por país, e reparti-los seria inventar cifras. A série vai de 2000 a 2025; 2026 é excluído por ser dominado por compromissos futuros. Um ano sem registro é omitido: significa que nada foi reportado ao FTS, não que não tenha chegado ajuda. As promessas foram descartadas por dispersão. Dados de uso livre com atribuição ao FTS/OCHA.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["ochafts-", "OCHA_FTS"]];
