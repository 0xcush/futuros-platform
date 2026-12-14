import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * TSE (Tribunal Superior Eleitoral, Brasil) · open electoral data portal.
 * Feeds adm1_series `gobernanza-democratica__BRA__<uf-slug>` via
 * scripts/bake-adm1-tse.ts. Citation ids: `tse-br-turnout-bra-<slug>-<year>`.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  TSE: srcMeta({
    key: "TSE",
    acronym: "TSE",
    full: "Tribunal Superior Eleitoral · Portal de Dados Abertos",
    agency: "Tribunal Superior Eleitoral (Justiça Eleitoral do Brasil)",
    jurisdiction: "Brasil (27 unidades federativas)",
    url_root: "https://dadosabertos.tse.jus.br/",
    cadence: "Bienal (elecciones generales y municipales alternadas); archivos regenerados de forma continua.",
    cadence_en: "Biennial (general and municipal elections alternate); files regenerated continuously.",
    cadence_pt: "Bienal (eleições gerais e municipais alternadas); arquivos regenerados continuamente.",
    methodology:
      "El TSE publica bajo CC-BY el detalle de la apuración por municipio y zona electoral (detalhe_votacao_munzona) de cada elección. Futuros suma las filas de la 1ª vuelta presidencial (2002-2022) por unidad federativa y calcula la participación como comparecimiento sobre electores aptos, y los votos blancos más nulos como porcentaje de los votantes. La participación municipal (prefecto, 2012-2024) se publica aparte porque el cargo es distinto; el Distrito Federal no elige alcalde y queda sin esa serie. El voto en el exterior (ZZ) entra solo en el total nacional, como en la cifra oficial. No se imputa ningún año.",
    methodology_en:
      "The TSE publishes, under CC-BY, the per-municipality and per-electoral-zone tally detail (detalhe_votacao_munzona) of every election. Futuros sums the presidential first-round rows (2002-2022) by federative unit and computes turnout as attendance over eligible voters, and blank plus null votes as a share of voters. Municipal turnout (mayor, 2012-2024) is published separately because the office differs; the Federal District elects no mayor and has no such series. Votes cast abroad (ZZ) enter only the national total, as in the official figure. No year is imputed.",
    methodology_pt:
      "O TSE publica sob CC-BY o detalhe da apuração por município e zona eleitoral (detalhe_votacao_munzona) de cada eleição. A Futuros soma as linhas do 1º turno presidencial (2002-2022) por unidade federativa e calcula o comparecimento sobre eleitores aptos, e os votos brancos mais nulos como porcentagem dos votantes. O comparecimento municipal (prefeito, 2012-2024) é publicado à parte porque o cargo é outro; o Distrito Federal não elege prefeito e fica sem essa série. O voto no exterior (ZZ) entra apenas no total nacional, como na cifra oficial. Nenhum ano é imputado.",
    tier: "primary",
    license: "cc-by",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["tse-br-turnout-", "TSE"],
  ["tse-br-", "TSE"],
];
