import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * Banco Central do Brasil · Pix open data (Olinda OData `Pix_DadosAbertos`).
 * Distinct key from `BCB` (SGS time-series system): the `bcb-pix-` prefix rule
 * below is checked before the built-in `bcb-` rule in inferSourceKey, so Pix
 * citations resolve here and never to the SGS methodology.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  BCB_PIX: srcMeta({
    key: "BCB_PIX",
    acronym: "BCB Pix",
    full: "Banco Central do Brasil · Estatísticas do Pix (dados abertos, Olinda OData)",
    agency: "Banco Central do Brasil",
    jurisdiction: "Brasil (27 UF; microdato municipal agregado por Futuros)",
    url_root: "https://dadosabertos.bcb.gov.br/dataset/pix",
    cadence: "Mensual (desde nov-2020); Futuros publica años calendario completos.",
    cadence_en: "Monthly (since Nov 2020); Futuros publishes complete calendar years.",
    cadence_pt: "Mensal (desde nov-2020); a Futuros publica anos-calendário completos.",
    methodology:
      "El BCB publica, por mes y municipio, valores, cantidades y personas distintas que pagan o reciben por Pix, separando personas físicas (PF) y jurídicas (PJ). Futuros suma los municipios de cada UF y calcula transacciones iniciadas por pagador PF al mes: suma anual de transacciones dividida por la suma de los conteos mensuales de pagadores distintos. El ancla nacional aplica el mismo cociente a la suma de las 27 UF; las filas sin UF se excluyen. Solo se publican años con 12 meses (2020 y el año en curso no se anualizan). Supuesto: cada pagador se asigna a un único municipio. Licencia ODbL.",
    methodology_en:
      "The BCB publishes, per month and municipality, the values, counts and distinct persons paying or receiving through Pix, split into individuals (PF) and firms (PJ). Futuros sums each UF's municipalities and computes transactions initiated per individual payer per month: the annual sum of transactions divided by the sum of monthly distinct-payer counts. The national anchor applies the same ratio to the sum of the 27 UFs; rows without a UF are excluded. Only years with all 12 months are published (2020 and the current year are never annualised). Assumption: each payer is assigned to a single municipality. ODbL licence.",
    methodology_pt:
      "O BCB publica, por mês e município, valores, quantidades e pessoas distintas que pagam ou recebem via Pix, separando pessoas físicas (PF) e jurídicas (PJ). A Futuros soma os municípios de cada UF e calcula transações iniciadas por pagador PF ao mês: soma anual de transações dividida pela soma das contagens mensais de pagadores distintos. A âncora nacional aplica o mesmo quociente à soma das 27 UF; linhas sem UF são excluídas. Só são publicados anos com 12 meses (2020 e o ano corrente não são anualizados). Premissa: cada pagador é atribuído a um único município. Licença ODbL.",
    tier: "primary",
    license: "share-alike",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["bcb-pix-", "BCB_PIX"]];
