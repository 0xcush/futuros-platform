/**
 * International IDEA · Electoral System Design Database (themeId=307).
 *
 * Sibling of the already-registered IDEA_TURNOUT record. The IDEA Political
 * Finance Database (themeId=302) is deliberately NOT registered here: it carries
 * no year column and one undated row per country, so no series can be built from
 * it honestly — see the adapter's header comment for the full reasoning.
 */
import { srcMeta, type SourceModule } from "./_shared";

export const SOURCES: SourceModule["SOURCES"] = {
  IDEA_ESD: srcMeta({
    key: "IDEA_ESD",
    acronym: "IDEA ESD",
    full: "International IDEA · Electoral System Design Database",
    agency:
      "International Institute for Democracy and Electoral Assistance (International IDEA), Estocolmo",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://www.idea.int/data-tools/data/electoral-system-design-database",
    cadence:
      "Continua: cada país se actualiza tras la elección de su cámara baja, de modo que el registro avanza con el ciclo electoral y no con el año calendario.",
    cadence_en:
      "Continuous: each country is updated after its lower-house election, so the record advances with the electoral cycle rather than the calendar year.",
    cadence_pt:
      "Contínua: cada país é atualizado após a eleição de sua câmara baixa, de modo que o registro avança com o ciclo eleitoral e não com o ano civil.",
    methodology:
      "Registro comparativo del diseño institucional electoral: una fila por elección legislativa (cámara baja) desde 1991, con la familia de sistema electoral, el sistema de la legislatura y de la presidencia, el número de niveles y el tamaño de la cámara. Futuros ingiere únicamente las dos columnas numéricas que IDEA imprime — miembros con voto y escaños de elección directa — sin derivar ningún índice. Las columnas categóricas y el número de niveles no se ingieren: este último mezcla enteros con la letra «H» (híbrido) en Panamá. La serie es rala por diseño (un punto por elección, huecos de 4 a 5 años) y Haití 2021 aparece en blanco en ambas columnas. No se calculan escaños por habitante: exigiría un denominador poblacional ajeno a IDEA.",
    methodology_en:
      "A comparative record of electoral institutional design: one row per lower-house election since 1991, carrying the electoral system family, the systems used for the legislature and the presidency, the number of tiers, and the size of the chamber. Futuros ingests only the two numeric columns IDEA itself prints — voting members and directly elected seats — deriving no index. The categorical columns and the tier count are not ingested: the latter mixes integers with the letter \"H\" (hybrid) for Panama. The series is sparse by design (one point per election, 4–5 year gaps) and Haiti 2021 is blank in both columns. Seats per capita is not computed: it would need a population denominator external to IDEA.",
    methodology_pt:
      "Registro comparativo do desenho institucional eleitoral: uma linha por eleição legislativa (câmara baixa) desde 1991, com a família de sistema eleitoral, o sistema da legislatura e da presidência, o número de níveis e o tamanho da câmara. A Futuros ingere apenas as duas colunas numéricas que a própria IDEA publica — membros com voto e cadeiras de eleição direta — sem derivar nenhum índice. As colunas categóricas e a contagem de níveis não são ingeridas: esta última mistura inteiros com a letra «H» (híbrido) no Panamá. A série é esparsa por desenho (um ponto por eleição, intervalos de 4 a 5 anos) e o Haiti 2021 aparece em branco nas duas colunas. Não se calculam cadeiras por habitante: exigiria um denominador populacional alheio à IDEA.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["ideaesd-legsize", "IDEA_ESD"],
  ["ideaesd-elected", "IDEA_ESD"],
];
