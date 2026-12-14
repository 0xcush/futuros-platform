import { srcMeta, type SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * UNESCO LLECE ERCE 2019 / TERCE 2013 (via the UIS Data API).
 *
 * Own key UIS_ERCE (not the wired `UIS`): the `uis-` built-in rule derives the
 * SDMX code from the prefix, which would turn `uis-erce-readmpl` into the
 * non-existent code "ERCE.READMPL". The gap prefix rules below run before the
 * built-ins, so `uis-erce-*` resolves here and deep-links via `url_template`.
 * Prefixes are non-overlapping (no one is a leading segment of another), so
 * ingest pruning never deletes a sibling indicator's citations.
 */
const PREFIX_TO_CODE: Record<string, string> = {
  "uis-erce-readmpl": "READ.PRIMARY",
  "uis-erce-mathmpl": "MATH.PRIMARY",
  "uis-erce-readlses": "READ.PRIMARY.LOWSES",
  "uis-erce-mathlses": "MATH.PRIMARY.LOWSES",
};

const URL_ROOT = "https://www.unesco.org/es/articles/erce-2019";

/** `uis-erce-readmpl-arg-2019` -> the UIS API record for READ.PRIMARY, ARG. */
export function erceDeepLink(citationId: string): string {
  const tokens = citationId.toLowerCase().split("-");
  if (/^\d{4}$/.test(tokens[tokens.length - 1] ?? "")) tokens.pop();
  const geo = tokens[tokens.length - 1] ?? "";
  let iso3 = "";
  if (geo === "latam") tokens.pop();
  else if (/^[a-z]{3}$/.test(geo) && geo !== "erce") { tokens.pop(); iso3 = geo.toUpperCase(); }
  const code = PREFIX_TO_CODE[tokens.join("-")];
  if (!code) return URL_ROOT;
  // The LATAM aggregate (and a bare prefix) gets the indicator-level record
  // across all geos, never the landing page.
  const geoParam = iso3 ? `&geoUnit=${iso3}` : "";
  return (
    `https://api.uis.unesco.org/api/public/data/indicators?indicator=${code}` +
    `${geoParam}&start=2013&footnotes=true&format=json`
  );
}

export const SOURCES: SourceModule["SOURCES"] = {
  UIS_ERCE: {
    ...srcMeta({
      key: "UIS_ERCE",
      acronym: "LLECE ERCE",
      full: "Estudio Regional Comparativo y Explicativo (ERCE 2019 / TERCE 2013), LLECE-UNESCO",
      agency: "UNESCO OREALC/Santiago · LLECE, publicado por el Instituto de Estadística de la UNESCO (UIS)",
      jurisdiction: "América Latina (17 de los 25 países Futuros con resultado comparable)",
      url_root: URL_ROOT,
      cadence: "Por edición (~6 años: TERCE 2013, ERCE 2019; próxima edición esperada 2026-2027 [ASSUMPTION]).",
      cadence_en: "By edition (~6 years: TERCE 2013, ERCE 2019; next edition expected 2026-2027 [ASSUMPTION]).",
      cadence_pt: "Por edição (~6 anos: TERCE 2013, ERCE 2019; próxima edição esperada 2026-2027 [ASSUMPTION]).",
      methodology:
        "El LLECE aplica pruebas estandarizadas de lectura y matemáticas a muestras representativas de estudiantes de 6º grado. Futuros toma de la API pública de UIS el porcentaje que alcanza el nivel mínimo de competencia (ODS 4.1.1b), total y del quintil socioeconómico más pobre. Solo se usan TERCE 2013 y ERCE 2019, que comparten escala; SERCE 2006 usa otro corte y se excluye. Se descartan los valores PIRLS (Trinidad y Tobago, Belice) y el diagnóstico nacional de Bolivia 2017, que UIS marca como no estrictamente comparable. Chile solo tiene TERCE 2013 en UIS. Nada se imputa.",
      methodology_en:
        "LLECE runs standardized reading and mathematics tests on representative samples of grade-6 students. Futuros takes from the public UIS API the share reaching the minimum proficiency level (SDG 4.1.1b), overall and for the poorest socioeconomic quintile. Only TERCE 2013 and ERCE 2019, which share a scale, are used; SERCE 2006 uses a different cut and is excluded. PIRLS values (Trinidad and Tobago, Belize) and Bolivia's 2017 national diagnostic, which UIS flags as not strictly comparable, are dropped. Chile has TERCE 2013 only in UIS. Nothing is imputed.",
      methodology_pt:
        "O LLECE aplica provas padronizadas de leitura e matemática a amostras representativas de estudantes do 6º ano. A Futuros extrai da API pública do UIS a porcentagem que atinge o nível mínimo de proficiência (ODS 4.1.1b), total e do quintil socioeconômico mais pobre. Só são usados TERCE 2013 e ERCE 2019, que compartilham escala; o SERCE 2006 usa outro corte e é excluído. Descartam-se os valores PIRLS (Trinidad e Tobago, Belize) e o diagnóstico nacional da Bolívia 2017, que o UIS marca como não estritamente comparável. O Chile só tem TERCE 2013 no UIS. Nada é imputado.",
      tier: "primary",
      license: "share-alike",
    }),
    url_template: erceDeepLink,
  },
};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["uis-erce-readmpl-", "UIS_ERCE"],
  ["uis-erce-mathmpl-", "UIS_ERCE"],
  ["uis-erce-readlses-", "UIS_ERCE"],
  ["uis-erce-mathlses-", "UIS_ERCE"],
  ["uis-erce-", "UIS_ERCE"],
];
