import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";
import { ISO3_TO_ISO2_WB } from "../../../../src/lib/registry/helpers";

/**
 * OpenAlex facets (open-access share + SDG-tagged works).
 *
 * Own key OPENALEX_FACETS, not the built-in OPENALEX: that entry's
 * `url_template` always rebuilds the AI-concept (C154945302) filter, and
 * `deepLinkFor()` would then cite an AI link for a health or climate count.
 * This template rebuilds the exact openalex.org filter each citation id
 * stands for, from the id alone:
 *   openalex-oa-share-<iso3|latam>-<year>  → country + open_access.is_oa:true
 *   openalex-sdg<N>-<iso3|latam>-<year>    → country + SDG N
 */
const LATAM_ISO2 = (): string =>
  Object.entries(ISO3_TO_ISO2_WB)
    .filter(([iso]) => iso !== "USA" && iso !== "CAN")
    .map(([, iso2]) => iso2.toLowerCase())
    .join("|");

export function openAlexFacetLink(citationId: string): string {
  const m = /^openalex-(oa-share|sdg(\d{1,2}))-([a-z]{3}|latam)-\d{4}$/.exec(
    citationId.toLowerCase(),
  );
  if (!m) return "https://openalex.org/works";
  const geo = m[3];
  const codes =
    geo === "latam" ? LATAM_ISO2() : (ISO3_TO_ISO2_WB[geo.toUpperCase()]?.toLowerCase() ?? "");
  if (!codes) return "https://openalex.org/works";
  const facet =
    m[1] === "oa-share"
      ? "open_access.is_oa:true"
      : `sustainable_development_goals.id:sdgs/${m[2]}`;
  return `https://openalex.org/works?filter=authorships.institutions.country_code:${codes},${facet}`;
}

export const SOURCES: SourceModule["SOURCES"] = {
  OPENALEX_FACETS: {
    ...srcMeta({
      key: "OPENALEX_FACETS",
      acronym: "OpenAlex",
      full: "OpenAlex · acceso abierto y ODS por país",
      agency: "OurResearch (organización sin fines de lucro)",
      jurisdiction: "Global (25 países Futuros)",
      url_root: "https://openalex.org/works",
      cadence: "Continua; Futuros agrega por año de publicación y excluye el año en curso.",
      cadence_en: "Continuous; Futuros aggregates by publication year and excludes the current year.",
      cadence_pt: "Contínua; a Futuros agrega por ano de publicação e exclui o ano corrente.",
      methodology:
        "OpenAlex es un índice abierto (CC0) de la producción científica mundial. Futuros cuenta obras por año de publicación con al menos un autor afiliado a una institución del país. La proporción de acceso abierto divide las obras con is_oa verdadero entre el total del mismo año, y solo se publica si ese total alcanza 30 obras. Los conteos por ODS (3, 4, 7, 10, 13 y 16) usan la etiqueta que asigna el clasificador automático de OpenAlex, no una declaración del autor, y crecen con el tamaño del sistema científico: compárelos con la producción total. Como el etiquetado ODS llega con rezago, se descarta todo año final cuya tasa regional de etiquetado caiga por debajo del 80 % de la del año previo, o cuyo conteo ya sea superado por el año en curso parcial. Se excluyen el año en curso, los años sin respuesta y las series cuyo último año tenga más de dos años de antigüedad; nada se imputa.",
      methodology_en:
        "OpenAlex is an open (CC0) index of global scholarly output. Futuros counts works per publication year with at least one author affiliated to an institution in the country. The open-access share divides works flagged is_oa true by the total for the same year, and is only published when that total reaches 30 works. The SDG counts (3, 4, 7, 10, 13 and 16) use the tag assigned by OpenAlex's automated classifier, not an author declaration, and scale with the size of the research system: read them against total output. Because SDG tagging lags, any trailing year whose pooled regional tag rate falls below 80% of the prior year's, or whose count is already exceeded by the partial current year, is dropped. The current year, years with no response and series whose latest year is more than two years old are excluded; nothing is imputed.",
      methodology_pt:
        "O OpenAlex é um índice aberto (CC0) da produção científica mundial. A Futuros conta obras por ano de publicação com ao menos um autor afiliado a uma instituição do país. A proporção de acesso aberto divide as obras com is_oa verdadeiro pelo total do mesmo ano, e só é publicada quando esse total chega a 30 obras. As contagens por ODS (3, 4, 7, 10, 13 e 16) usam a etiqueta atribuída pelo classificador automático do OpenAlex, não uma declaração do autor, e crescem com o tamanho do sistema científico: leia-as frente à produção total. Como a etiquetagem ODS chega com atraso, descarta-se todo ano final cuja taxa regional de etiquetagem fique abaixo de 80% da do ano anterior, ou cuja contagem já seja superada pelo ano corrente parcial. O ano corrente, os anos sem resposta e as séries cujo último ano tenha mais de dois anos são excluídos; nada é imputado.",
      tier: "primary",
      license: "open",
    }),
    url_template: openAlexFacetLink,
  },
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["openalex-oa-share-", "OPENALEX_FACETS"],
  ["openalex-sdg3-", "OPENALEX_FACETS"],
  ["openalex-sdg4-", "OPENALEX_FACETS"],
  ["openalex-sdg7-", "OPENALEX_FACETS"],
  ["openalex-sdg10-", "OPENALEX_FACETS"],
  ["openalex-sdg13-", "OPENALEX_FACETS"],
  ["openalex-sdg16-", "OPENALEX_FACETS"],
];
