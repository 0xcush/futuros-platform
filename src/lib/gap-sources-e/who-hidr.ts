import { srcMeta, type SourceModule } from "./_shared";

/**
 * WHO Health Inequality Data Repository (HIDR) — the global repository of
 * DISAGGREGATED health and health-determinant estimates (wealth quintile,
 * urban/rural, sex, education) drawn from DHS, MICS, UN IGME, the SDG database
 * and the GHO.
 *
 * Two facts a reader of the citation drawer needs:
 *   1. HIDR publishes only subgroup estimates — no difference, ratio or PAF
 *      column exists in its files (WHO computes those inside its HEAT tool), so
 *      every Futuros series from this source is DERIVED from two published
 *      estimates. The methodology says so explicitly.
 *   2. The licence is CC BY-NC-SA 3.0 IGO. The NonCommercial leg is real and
 *      stricter than CC BY; recorded as `non-commercial`, with the ShareAlike
 *      obligation stated in the methodology text.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  WHO_HIDR: srcMeta({
    key: "WHO_HIDR",
    acronym: "OMS HIDR",
    full: "Organización Mundial de la Salud · Repositorio de Datos sobre Desigualdades en Salud (Health Inequality Data Repository)",
    agency: "Organización Mundial de la Salud (OMS), Ginebra — Unidad de Monitoreo de Desigualdades en Salud",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://www.who.int/data/inequality-monitor",
    cadence:
      "Continua por conjunto de datos: cada uno de los 62 conjuntos se reversiona cuando su fuente original publica (encuestas DHS/MICS al procesarse, IGME y ODS en su ronda anual). La versión más reciente observada es 2025-12-12.",
    cadence_en:
      "Continuous per dataset: each of the 62 datasets is re-versioned when its upstream source publishes (DHS/MICS surveys as they are processed, IGME and the SDG database in their annual round). Latest version observed: 2025-12-12.",
    cadence_pt:
      "Contínua por conjunto de dados: cada um dos 62 conjuntos é reversionado quando sua fonte original publica (pesquisas DHS/MICS ao serem processadas, IGME e ODS em sua rodada anual). A versão mais recente observada é 2025-12-12.",
    methodology:
      "La OMS reúne en el HIDR estimaciones desagregadas por subgrupo (quintil de riqueza, urbano/rural, sexo, educación) de encuestas de hogares y de bases modeladas, sin recalcular las cifras originales: cada fila conserva su fuente (UN IGME, DHS, MICS, JMP, ODS, GHO). Punto clave: el repositorio NO publica medidas resumen de desigualdad —no hay columna de diferencia ni de razón, la OMS las calcula en su herramienta HEAT—, así que Futuros las deriva de dos estimaciones publicadas: diferencia absoluta y razón entre el quintil más pobre y el más rico, entre rural y urbano, o entre hombres y mujeres. El signo se orienta con el indicador favourable_indicator del propio archivo para que un valor positivo signifique siempre desventaja del grupo peor situado; en sexo, sin polo aventajado que afirmar, se reporta la magnitud (mayor menos menor), la convención de HEAT. Las series por quintil de riqueza provienen de encuestas y por eso son irregulares y faltan en países sin DHS/MICS reciente (Chile, Costa Rica, Uruguay, Trinidad y Tobago, Jamaica); se excluye la dimensión subnacional y se exige un mínimo de dos años por país. Licencia CC BY-NC-SA 3.0 IGO: uso no comercial y con la misma licencia.",
    methodology_en:
      "WHO's HIDR assembles subgroup-disaggregated estimates (wealth quintile, urban/rural, sex, education) from household surveys and modelled databases without recomputing the original figures: every row keeps its upstream source (UN IGME, DHS, MICS, JMP, the SDG database, the GHO). Key point: the repository publishes NO summary measures of inequality — there is no difference or ratio column, WHO computes those inside its HEAT tool — so Futuros derives them from two published estimates: the absolute difference and the ratio between the poorest and richest wealth quintile, between rural and urban, or between men and women. The sign is oriented using the file's own favourable_indicator so a positive value always means the worse-off group is behind; for sex, with no advantaged pole to assert, the magnitude (higher minus lower) is reported, which is HEAT's convention. Wealth-quintile series are survey-driven, hence irregular and absent for countries with no recent DHS/MICS (Chile, Costa Rica, Uruguay, Trinidad and Tobago, Jamaica); the subnational dimension is excluded and a minimum of two years per country is required. Licensed CC BY-NC-SA 3.0 IGO: non-commercial and share-alike.",
    methodology_pt:
      "A OMS reúne no HIDR estimativas desagregadas por subgrupo (quintil de riqueza, urbano/rural, sexo, educação) de pesquisas domiciliares e de bases modeladas, sem recalcular os números originais: cada linha conserva sua fonte (UN IGME, DHS, MICS, JMP, ODS, GHO). Ponto central: o repositório NÃO publica medidas-resumo de desigualdade — não há coluna de diferença nem de razão, a OMS as calcula em sua ferramenta HEAT —, de modo que a Futuros as deriva de duas estimativas publicadas: a diferença absoluta e a razão entre o quintil mais pobre e o mais rico, entre rural e urbano, ou entre homens e mulheres. O sinal é orientado pelo próprio favourable_indicator do arquivo para que um valor positivo signifique sempre desvantagem do grupo pior situado; em sexo, sem polo privilegiado a afirmar, reporta-se a magnitude (maior menos menor), a convenção do HEAT. As séries por quintil de riqueza vêm de pesquisas e por isso são irregulares e faltam em países sem DHS/MICS recente (Chile, Costa Rica, Uruguai, Trinidad e Tobago, Jamaica); a dimensão subnacional é excluída e exige-se um mínimo de dois anos por país. Licença CC BY-NC-SA 3.0 IGO: uso não comercial e compartilhamento pela mesma licença.",
    tier: "primary",
    license: "non-commercial",
  }),
};

export const PREFIXES: SourceModule["PREFIXES"] = [["hidr-", "WHO_HIDR"]];
