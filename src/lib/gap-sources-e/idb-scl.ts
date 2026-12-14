import { srcMeta, type SourceModule } from "./_shared";

/**
 * BID SCL Data — "Social Indicators of Latin America and the Caribbean", the
 * Inter-American Development Bank's harmonisation of the region's national
 * household surveys (EPH, PNADC, CASEN, GEIH, ENAHO, ENEMDU, LFS, ECVMAS …)
 * into one comparable variable dictionary, published as 531 per-indicator CKAN
 * resources at data.iadb.org.
 *
 * Why this key and not the older `IDB` registry entry: `IDB` covers "IDB
 * Numbers" (a consolidated indicator portal). SCL Data is a distinct product
 * with its own package, its own licence statement and its own citable
 * per-resource records, and Futuros cites the resource rows directly.
 *
 * Licence: CC BY 4.0 — `package_show` returns `license_id: "cc-by"`,
 * `license_title: "Creative Commons Attribution 4.0 International"`.
 * Attribution only. This is deliberately NOT the IDB SIMS database
 * (CC BY-NC-ND 3.0 IGO), whose labour variables are the same harmonisation
 * under a non-commercial + no-derivatives licence.
 */
export const SOURCES: SourceModule["SOURCES"] = {
  IDB_SCL: srcMeta({
    key: "IDB_SCL",
    acronym: "BID SCL",
    full: "Banco Interamericano de Desarrollo · SCL Data — Indicadores Sociales de América Latina y el Caribe",
    agency: "Banco Interamericano de Desarrollo (BID / IDB), Washington D.C. — Sector Social (SCL), Unidad de Datos",
    jurisdiction: "América Latina y el Caribe (24 de los 25 países Futuros; Cuba ausente)",
    url_root: "https://data.iadb.org",
    cadence:
      "Continua: cada indicador se reprocesa cuando el país publica una nueva ronda de su encuesta de hogares; el año más reciente en la edición vigente es 2023.",
    cadence_en:
      "Continuous: each indicator is reprocessed when a country releases a new household-survey round; the most recent year in the current edition is 2023.",
    cadence_pt:
      "Contínua: cada indicador é reprocessado quando o país divulga uma nova rodada da sua pesquisa domiciliar; o ano mais recente na edição vigente é 2023.",
    methodology:
      "El BID rearma las encuestas de hogares nacionales bajo un diccionario único de variables, de modo que una misma definición se pueda comparar entre países y a lo largo del tiempo. Futuros no reingiere pobreza, Gini, desempleo, NINI ni escolaridad promedio, que ya están en el corpus por CEPALSTAT, el Banco Mundial, la OIT y las oficinas nacionales: toma lo que ninguna otra fuente aporta de forma comparable — cotización a la seguridad social sobre la PEA y sobre los asalariados, cobertura de pensiones a los 65 años y más, subempleo, empleo público, autoempleo, ocupados sin remuneración o por debajo del salario mínimo, población vulnerable y de clase media, hogares con piso de tierra o hacinamiento, y la mezcla de fuentes de agua y saneamiento (red, camión cisterna, agua superficial, cloaca, séptico). Solo se toma la celda nacional total: hay que fijar doce dimensiones (área, sexo, edad, quintil, educación, etnicidad, discapacidad, migración, lengua, gestión, financiamiento y nivel geográfico) porque fijar menos duplica el país-año. Los valores llegan como proporción (0-1) y se reescalan a porcentaje según el `valuetype` del diccionario. Las etiquetas son las del BID. Cobertura desigual: Guyana solo 2017-2021, Haití una sola ronda (2012), Jamaica hasta 2016, Cuba ausente. Licencia CC BY 4.0.",
    methodology_en:
      "The IDB rebuilds the national household surveys under a single variable dictionary so that one definition can be compared across countries and over time. Futuros does not re-ingest poverty, Gini, unemployment, NEET or mean years of schooling, which the corpus already carries from CEPALSTAT, the World Bank, the ILO and national offices: it takes what no other source provides comparably — social-security contribution over the labour force and over salaried workers, pension coverage at 65 and over, underemployment, public employment, self-employment, workers unpaid or earning at or below the minimum wage, the vulnerable and middle-income population, households with dirt floors or overcrowding, and the water and sanitation source mix (piped network, tanker truck, surface water, sewer, septic). Only the national total cell is taken: twelve dimensions must be pinned (area, sex, age, quintile, education, ethnicity, disability, migration, language, management, funding and geographic level) because pinning fewer duplicates the country-year. Values arrive as proportions (0-1) and are rescaled to percentages according to the dictionary's `valuetype`. Labels are the IDB's own. Coverage is uneven: Guyana only 2017-2021, Haiti a single round (2012), Jamaica through 2016, Cuba absent. Licensed CC BY 4.0.",
    methodology_pt:
      "O BID reconstrói as pesquisas domiciliares nacionais sob um dicionário único de variáveis, de modo que uma mesma definição possa ser comparada entre países e ao longo do tempo. A Futuros não reingere pobreza, Gini, desemprego, nem-nem ou escolaridade média, já presentes no corpus via CEPALSTAT, Banco Mundial, OIT e institutos nacionais: toma o que nenhuma outra fonte oferece de forma comparável — contribuição à previdência sobre a PEA e sobre os assalariados, cobertura previdenciária aos 65 anos ou mais, subemprego, emprego público, trabalho por conta própria, ocupados sem remuneração ou abaixo do salário mínimo, população vulnerável e de classe média, domicílios com piso de terra ou adensamento excessivo, e a composição das fontes de água e esgotamento (rede, caminhão-pipa, água superficial, rede coletora, fossa séptica). Apenas a célula nacional total é usada: é preciso fixar doze dimensões (área, sexo, idade, quintil, educação, etnia, deficiência, migração, língua, gestão, financiamento e nível geográfico), pois fixar menos duplica o país-ano. Os valores chegam como proporção (0-1) e são reescalados para percentual conforme o `valuetype` do dicionário. Os rótulos são os do próprio BID. Cobertura desigual: Guiana apenas 2017-2021, Haiti uma única rodada (2012), Jamaica até 2016, Cuba ausente. Licença CC BY 4.0.",
    tier: "primary",
    license: "cc-by",
  }),
};

/**
 * One rule covers the namespace: every citation this adapter emits is
 * `idbscl-<variable>-<iso3>-<year>`. It cannot collide with the built-in
 * `idb-` rule (which resolves to the older IDB Numbers entry) because
 * "idbscl-" does not start with "idb-".
 */
export const PREFIXES: SourceModule["PREFIXES"] = [["idbscl-", "IDB_SCL"]];
