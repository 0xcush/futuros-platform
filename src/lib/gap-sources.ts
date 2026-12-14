/**
 * gap-sources.ts — citation/deep-link metadata for the source-gap program.
 *
 * Companion to `scripts/sources/gap/`. Every source key wired there registers
 * one entry in GAP_SOURCE_REGISTRY (agency + a SPECIFIC deep-link surface) and
 * one or more prefix rules in GAP_PREFIX_RULES, so `inferSourceKey` maps a
 * citation id back to its key. `source-registry.ts` merges both in (see
 * `inferSourceKey` / `sourceFor`). A key that already exists in SOURCE_REGISTRY
 * gets a prefix rule ONLY — never a duplicate entry.
 *
 * Why a separate module rather than 60 more entries inside the 4,700-line
 * source-registry.ts: that file is a merge hotspot: every new source appends to it and
 * three-way merges there are painful. Separate files per batch keep
 * contributors off each other's lines.
 *
 * The `check-source-links` build gate is FAIL-CLOSED: a citation whose url
 * equals its source's `url_root` fails the build. So `url_root` here is always
 * the provider's landing page, and every gap adapter emits a per-record
 * `source_url` that is strictly more specific — which is why no entry here
 * needs a `url_template`.
 */
import type { SourceMeta, SourceKey } from "./source-registry";
import { GAP_E_SOURCE_REGISTRY, GAP_E_PREFIX_RULES } from "./gap-sources-e";
import { GAP_F_SOURCE_REGISTRY, GAP_F_PREFIX_RULES } from "./gap-sources-f";
import { GAP_G_SOURCE_REGISTRY, GAP_G_PREFIX_RULES } from "./gap-sources-g";
import { GAP_H_SOURCE_REGISTRY, GAP_H_PREFIX_RULES } from "./gap-sources-h";
import { GAP_FRONTIER_SOURCE_REGISTRY, GAP_FRONTIER_PREFIX_RULES } from "./gap-sources-frontier";

/**
 * Shared shape for the Data360-transported sources. Each keeps the PUBLISHER's
 * own landing as `url_root` (Yale, ITU, the Bank's product page) while the
 * adapter stamps the exact per-country record — the Data360 CSV endpoint — as
 * the citation url. The two must differ or `check-source-links` fails the build.
 */
function d360(o: {
  key: string; acronym: string; full: string; agency: string; jurisdiction: string;
  url_root: string; cadence: string; cadence_en: string; cadence_pt: string;
  methodology: string; methodology_en: string; methodology_pt: string;
  tier?: SourceMeta["tier"]; license?: SourceMeta["license"];
}): SourceMeta {
  return { ...o, key: o.key as SourceKey, tier: o.tier ?? "primary", license: o.license ?? "cc-by" };
}

const D360_ES =
  "Los valores se recuperan del API abierto y sin clave Data360 del Banco Mundial " +
  "(data360api.worldbank.org), que republica la base en formato SDMX con código ISO3 por fila; " +
  "la cita de cada cifra apunta al registro exacto país-indicador descargable en CSV.";
const D360_EN =
  "Values are retrieved from the World Bank's keyless open Data360 API " +
  "(data360api.worldbank.org), which republishes the database in SDMX form with an ISO3 code on " +
  "every row; each figure's citation points at the exact country-indicator record as a CSV download.";
const D360_PT =
  "Os valores são obtidos da API aberta e sem chave Data360 do Banco Mundial " +
  "(data360api.worldbank.org), que republica a base em formato SDMX com código ISO3 por linha; " +
  "a citação de cada número aponta para o registro exato país-indicador baixável em CSV.";

const WAVE_D_SOURCES: Record<string, SourceMeta> = {
  ITU_DH: d360({
    key: "ITU_DH", acronym: "UIT DataHub",
    full: "Unión Internacional de Telecomunicaciones · ICT DataHub",
    agency: "Unión Internacional de Telecomunicaciones (UIT/ITU), organismo especializado de la ONU",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://datahub.itu.int",
    cadence: "Anual (cuestionario a administraciones y operadores).",
    cadence_en: "Annual (questionnaire to administrations and operators).",
    cadence_pt: "Anual (questionário a administrações e operadoras).",
    methodology:
      "Estadísticas oficiales de TIC de la UIT, recopiladas de los reguladores y operadores nacionales mediante un cuestionario armonizado. Futuros ingiere la parte que ninguna otra fuente del corpus cubre: cobertura poblacional de redes 3G/4G/5G, asequibilidad (precio de canastas de banda ancha fija y de datos móviles como porcentaje del INB per cápita, en PPA) y las brechas digitales por sexo y por área rural o urbana en el uso de internet. La penetración total de internet, las suscripciones móviles y la banda ancha fija ya provienen del Banco Mundial y de CEPALSTAT y no se duplican. " +
      D360_ES,
    methodology_en:
      "The ITU's official ICT statistics, collected from national regulators and operators through a harmonised questionnaire. Futuros ingests the part no other source in the corpus covers: population coverage by 3G/4G/5G networks, affordability (price of fixed-broadband and mobile-data baskets as a share of GNI per capita, PPP), and the sex and rural/urban gaps in internet use. Overall internet penetration, mobile subscriptions and fixed broadband already come from the World Bank and CEPALSTAT and are not duplicated. " +
      D360_EN,
    methodology_pt:
      "Estatísticas oficiais de TIC da UIT, coletadas de reguladores e operadoras nacionais por meio de questionário harmonizado. A Futuros ingere a parte que nenhuma outra fonte do corpus cobre: cobertura populacional de redes 3G/4G/5G, acessibilidade de preço (cestas de banda larga fixa e de dados móveis como percentual da RNB per capita, em PPC) e as lacunas por sexo e por área rural ou urbana no uso da internet. A penetração total de internet, as assinaturas móveis e a banda larga fixa já vêm do Banco Mundial e do CEPALSTAT e não são duplicadas. " +
      D360_PT,
    tier: "primary", license: "non-commercial",
  }),
  WB_GTMI: d360({
    key: "WB_GTMI", acronym: "GTMI",
    full: "Banco Mundial · GovTech Maturity Index",
    agency: "Grupo Banco Mundial (Práctica Global de Gobernanza)",
    jurisdiction: "Global (198 economías; los 25 países Futuros)",
    url_root: "https://www.worldbank.org/en/programs/govtech/gtmi",
    cadence: "Bienal (ediciones 2020, 2022 y 2025).",
    cadence_en: "Biennial (2020, 2022 and 2025 editions).",
    cadence_pt: "Bienal (edições 2020, 2022 e 2025).",
    methodology:
      "Índice compuesto que mide la madurez de la digitalización estatal en cuatro focos: sistemas centrales de gobierno, prestación de servicios públicos, participación ciudadana digital y facilitadores (estrategia, instituciones, marcos legales, capacidades y política de innovación). Se construye con 48 indicadores codificados por especialistas del Banco a partir de fuentes oficiales y verificación documental, normalizados a una escala 0-1. Futuros ingiere el índice general y sus cuatro subíndices. " +
      D360_ES,
    methodology_en:
      "A composite index of state digital maturity across four focus areas: core government systems, public service delivery, digital citizen engagement, and enablers (strategy, institutions, legal frameworks, skills and innovation policy). It is built from 48 indicators coded by Bank specialists from official sources and documentary verification, normalised to a 0-1 scale. Futuros ingests the headline index and its four sub-indices. " +
      D360_EN,
    methodology_pt:
      "Índice composto que mede a maturidade da digitalização estatal em quatro focos: sistemas centrais de governo, prestação de serviços públicos, participação cidadã digital e facilitadores (estratégia, instituições, marcos legais, competências e política de inovação). É construído a partir de 48 indicadores codificados por especialistas do Banco com base em fontes oficiais e verificação documental, normalizados em escala 0-1. A Futuros ingere o índice geral e seus quatro subíndices. " +
      D360_PT,
  }),
  WB_SPI: d360({
    key: "WB_SPI", acronym: "SPI",
    full: "Banco Mundial · Statistical Performance Indicators",
    agency: "Grupo Banco Mundial (Development Data Group)",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://www.worldbank.org/en/programs/statistical-performance-indicators",
    cadence: "Anual.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    methodology:
      "Marco de cinco pilares y 22 dimensiones que evalúa la madurez del sistema estadístico nacional: uso de los datos, servicios de datos, productos de datos, fuentes de datos e infraestructura de datos. Cada dimensión se puntúa con indicadores objetivos y verificables (existencia y periodicidad de censos y encuestas, apertura de microdatos, cumplimiento de estándares, calendario de difusión) y se agrega a un índice 0-100 comparable entre países y en el tiempo desde 2004. Es el indicador de capacidad estadística del Estado, no de sus resultados. " +
      D360_ES,
    methodology_en:
      "A five-pillar, 22-dimension framework assessing the maturity of a national statistical system: data use, data services, data products, data sources and data infrastructure. Each dimension is scored from objective, verifiable indicators (existence and frequency of censuses and surveys, microdata openness, standards compliance, release calendars) and aggregated into a 0-100 index comparable across countries and over time since 2004. It measures the state's statistical capacity, not its outcomes. " +
      D360_EN,
    methodology_pt:
      "Marco de cinco pilares e 22 dimensões que avalia a maturidade do sistema estatístico nacional: uso dos dados, serviços de dados, produtos de dados, fontes de dados e infraestrutura de dados. Cada dimensão é pontuada com indicadores objetivos e verificáveis (existência e periodicidade de censos e pesquisas, abertura de microdados, cumprimento de padrões, calendário de divulgação) e agregada em um índice 0-100 comparável entre países e ao longo do tempo desde 2004. Mede a capacidade estatística do Estado, não seus resultados. " +
      D360_PT,
  }),
  WB_ID4D: d360({
    key: "WB_ID4D", acronym: "ID4D",
    full: "Banco Mundial · ID4D Global Dataset (identificación para el desarrollo)",
    agency: "Grupo Banco Mundial (iniciativa ID4D)",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://id4d.worldbank.org",
    cadence: "Anual para registro civil; trienal para las preguntas de encuesta.",
    cadence_en: "Annual for civil registration; triennial for the survey questions.",
    cadence_pt: "Anual para registro civil; trienal para as perguntas de pesquisa.",
    methodology:
      "Conjunto de datos sobre identidad legal y registro civil que combina registros administrativos con módulos de encuestas de hogares (MICS, DHS, Global Findex). Futuros ingiere la cobertura de registro de nacimiento de menores de cinco años, la medida canónica de identidad legal reconocida en el ODS 16.9 y condición previa para acceder a servicios públicos, transferencias y titularidad. " +
      D360_ES,
    methodology_en:
      "A dataset on legal identity and civil registration combining administrative records with household-survey modules (MICS, DHS, Global Findex). Futuros ingests birth-registration coverage for children under five — the canonical legal-identity measure recognised under SDG 16.9 and a precondition for access to public services, transfers and title. " +
      D360_EN,
    methodology_pt:
      "Conjunto de dados sobre identidade legal e registro civil que combina registros administrativos com módulos de pesquisas domiciliares (MICS, DHS, Global Findex). A Futuros ingere a cobertura de registro de nascimento de menores de cinco anos, a medida canônica de identidade legal reconhecida no ODS 16.9 e condição prévia para acessar serviços públicos, transferências e titularidade. " +
      D360_PT,
    license: "non-commercial",
  }),
  WB_RISE: d360({
    key: "WB_RISE", acronym: "RISE",
    full: "Banco Mundial · RISE (Regulatory Indicators for Sustainable Energy)",
    agency: "Grupo Banco Mundial / ESMAP",
    jurisdiction: "Global (20 de los 25 países Futuros)",
    url_root: "https://rise.esmap.org",
    cadence: "Bienal.",
    cadence_en: "Biennial.",
    cadence_pt: "Bienal.",
    methodology:
      "RISE puntúa el marco de políticas y regulación energética de cada país, no sus resultados físicos: mide si existen y qué tan completas son las normas que habilitan el acceso a la energía, las renovables y la eficiencia energética. Cada pilar se construye con indicadores binarios y graduales codificados por consultores locales a partir de la legislación vigente, revisados por el equipo de ESMAP, y se normaliza a 0-100. Futuros ingiere los puntajes de renovables y de eficiencia energética. " +
      D360_ES,
    methodology_en:
      "RISE scores a country's energy policy and regulatory framework, not its physical outcomes: it measures whether the rules that enable energy access, renewables and energy efficiency exist and how complete they are. Each pillar is built from binary and graduated indicators coded by local consultants from the legislation in force, reviewed by the ESMAP team, and normalised to 0-100. Futuros ingests the renewable-energy and energy-efficiency scores. " +
      D360_EN,
    methodology_pt:
      "O RISE pontua o marco de políticas e regulação energética de cada país, não seus resultados físicos: mede se existem e quão completas são as normas que habilitam o acesso à energia, as renováveis e a eficiência energética. Cada pilar é construído com indicadores binários e graduais codificados por consultores locais a partir da legislação vigente, revisados pela equipe do ESMAP, e normalizado em 0-100. A Futuros ingere as pontuações de renováveis e de eficiência energética. " +
      D360_PT,
  }),
  WB_SE4ALL: d360({
    key: "WB_SE4ALL", acronym: "SE4ALL",
    full: "Banco Mundial · Sustainable Energy for All (marco de seguimiento del ODS 7)",
    agency: "Grupo Banco Mundial / ESMAP, con AIE, IRENA, ONU-DAES y OMS",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://trackingsdg7.esmap.org",
    cadence: "Anual.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    methodology:
      "Base de seguimiento del ODS 7 producida por el consorcio de custodios (Banco Mundial, AIE, IRENA, ONU-DAES y OMS). Futuros ingiere tres series que el corpus no tenía: el acceso rural a la electricidad — la brecha territorial que el promedio nacional oculta —, el acceso a combustibles y tecnologías limpias para cocinar (determinante de mortalidad por contaminación intradomiciliaria) y la intensidad energética de la energía primaria en megajulios por dólar PPA de 2017. " +
      D360_ES,
    methodology_en:
      "The SDG 7 tracking database produced by the custodian consortium (World Bank, IEA, IRENA, UN DESA and WHO). Futuros ingests three series the corpus lacked: rural access to electricity — the territorial gap the national average hides — access to clean fuels and technologies for cooking (a determinant of household air-pollution mortality), and the energy intensity of primary energy in megajoules per 2017 PPP dollar. " +
      D360_EN,
    methodology_pt:
      "Base de acompanhamento do ODS 7 produzida pelo consórcio de custodiantes (Banco Mundial, AIE, IRENA, ONU-DESA e OMS). A Futuros ingere três séries que o corpus não tinha: o acesso rural à eletricidade — a lacuna territorial que a média nacional esconde —, o acesso a combustíveis e tecnologias limpas para cozinhar (determinante de mortalidade por poluição intradomiciliar) e a intensidade energética da energia primária em megajoules por dólar PPC de 2017. " +
      D360_PT,
  }),
  WB_LPI: d360({
    key: "WB_LPI", acronym: "LPI",
    full: "Banco Mundial · Logistics Performance Index",
    agency: "Grupo Banco Mundial (Comercio e Integración Regional)",
    jurisdiction: "Global (23 de los 25 países Futuros)",
    url_root: "https://lpi.worldbank.org",
    cadence: "Bienal irregular (2007, 2010, 2012, 2014, 2016, 2018, 2023).",
    cadence_en: "Irregular biennial (2007, 2010, 2012, 2014, 2016, 2018, 2023).",
    cadence_pt: "Bienal irregular (2007, 2010, 2012, 2014, 2016, 2018, 2023).",
    methodology:
      "Encuesta mundial a operadores logísticos internacionales que califican de 1 a 5 los mercados con los que trabajan en seis dimensiones: aduanas, infraestructura, envíos internacionales, competencia logística, seguimiento y rastreo, y puntualidad. Futuros ingiere el puntaje general y las dimensiones de aduanas, infraestructura y puntualidad. La base publica también rangos y bandas de confianza bajo el mismo código de indicador; el adaptador filtra explícitamente el puntaje para no mezclar escalas. " +
      D360_ES,
    methodology_en:
      "A global survey of international logistics operators who rate the markets they work with from 1 to 5 across six dimensions: customs, infrastructure, international shipments, logistics competence, tracking and tracing, and timeliness. Futuros ingests the overall score plus the customs, infrastructure and timeliness dimensions. The database also publishes ranks and confidence bands under the same indicator code; the adapter explicitly filters to the score so the scales are never mixed. " +
      D360_EN,
    methodology_pt:
      "Pesquisa mundial com operadores logísticos internacionais que avaliam de 1 a 5 os mercados com que trabalham em seis dimensões: alfândega, infraestrutura, envios internacionais, competência logística, rastreamento e pontualidade. A Futuros ingere a pontuação geral e as dimensões de alfândega, infraestrutura e pontualidade. A base também publica posições e faixas de confiança sob o mesmo código de indicador; o adaptador filtra explicitamente a pontuação para não misturar escalas. " +
      D360_PT,
  }),
  WB_WITS: d360({
    key: "WB_WITS", acronym: "WITS",
    full: "Banco Mundial · WITS (World Integrated Trade Solution)",
    agency: "Grupo Banco Mundial, con UNCTAD, OMC, ONU y CCI",
    jurisdiction: "Global (24 de los 25 países Futuros)",
    url_root: "https://wits.worldbank.org",
    cadence: "Anual.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    methodology:
      "WITS integra los datos arancelarios de TRAINS (UNCTAD) y de la OMC con los flujos de comercio de Comtrade. Futuros ingiere tres indicadores de política y estructura comercial que el corpus no tenía: el arancel de nación más favorecida promedio ponderado por el comercio efectivo, el índice de penetración de mercados de exportación (en cuántos de los mercados que importan un producto está presente el país) y el índice Herfindahl-Hirschman de concentración de socios comerciales, la medida estándar de dependencia comercial. " +
      D360_ES,
    methodology_en:
      "WITS integrates tariff data from TRAINS (UNCTAD) and the WTO with Comtrade trade flows. Futuros ingests three trade-policy and trade-structure indicators the corpus lacked: the most-favoured-nation tariff weighted by actual trade, the index of export market penetration (in how many of the markets importing a product the country is present), and the Herfindahl-Hirschman index of trading-partner concentration, the standard measure of trade dependence. " +
      D360_EN,
    methodology_pt:
      "O WITS integra os dados tarifários do TRAINS (UNCTAD) e da OMC com os fluxos comerciais do Comtrade. A Futuros ingere três indicadores de política e estrutura comercial que o corpus não tinha: a tarifa de nação mais favorecida média ponderada pelo comércio efetivo, o índice de penetração de mercados de exportação (em quantos dos mercados que importam um produto o país está presente) e o índice Herfindahl-Hirschman de concentração de parceiros comerciais, a medida padrão de dependência comercial. " +
      D360_PT,
  }),
  WB_EDSTATS: d360({
    key: "WB_EDSTATS", acronym: "EdStats",
    full: "Banco Mundial · EdStats (estadísticas de educación)",
    agency: "Grupo Banco Mundial (Práctica Global de Educación)",
    jurisdiction: "Global (16 a 25 de los 25 países Futuros, según la serie)",
    url_root: "https://datatopics.worldbank.org/education/",
    cadence: "Anual, con actualizaciones ligadas a las rondas de evaluación de aprendizajes.",
    cadence_en: "Annual, with updates tied to learning-assessment rounds.",
    cadence_pt: "Anual, com atualizações vinculadas às rodadas de avaliação de aprendizagem.",
    methodology:
      "Futuros ingiere de EdStats la pobreza de aprendizajes: la proporción de niñas y niños de 10 años que no logran leer y comprender un texto sencillo, calculada combinando las evaluaciones internacionales y regionales de lectura con la proporción de niños fuera de la escuela — que se cuentan como no competentes. Se distingue de la privación de aprendizajes, que mide lo mismo solo entre los escolarizados. Es una estadística distinta de los resultados de aprendizaje armonizados que el corpus ya trae. " +
      D360_ES,
    methodology_en:
      "From EdStats, Futuros ingests learning poverty: the share of 10-year-olds who cannot read and understand a simple text, computed by combining international and regional reading assessments with the share of out-of-school children, who are counted as not proficient. It is distinct from learning deprivation, which measures the same thing among enrolled pupils only, and distinct from the harmonized learning outcomes the corpus already carries. " +
      D360_EN,
    methodology_pt:
      "Do EdStats, a Futuros ingere a pobreza de aprendizagem: a proporção de crianças de 10 anos que não conseguem ler e compreender um texto simples, calculada combinando as avaliações internacionais e regionais de leitura com a proporção de crianças fora da escola, contadas como não proficientes. Distingue-se da privação de aprendizagem, que mede o mesmo apenas entre os matriculados, e dos resultados de aprendizagem harmonizados que o corpus já traz. " +
      D360_PT,
  }),
  WB_ASPIRE: d360({
    key: "WB_ASPIRE", acronym: "ASPIRE",
    full: "Banco Mundial · ASPIRE (Atlas of Social Protection Indicators of Resilience and Equity)",
    agency: "Grupo Banco Mundial (Práctica Global de Protección Social y Empleo)",
    jurisdiction: "Global (20 de los 25 países Futuros)",
    url_root: "https://www.worldbank.org/en/data/datatopics/aspire",
    cadence: "Anual, según disponibilidad de encuestas de hogares.",
    cadence_en: "Annual, subject to household-survey availability.",
    cadence_pt: "Anual, conforme disponibilidade de pesquisas domiciliares.",
    methodology:
      "ASPIRE arma indicadores de cobertura, incidencia y adecuación de la protección social a partir de las encuestas de hogares nacionales armonizadas, identificando en cada una los programas de asistencia social, seguridad social y mercado laboral. Futuros ingiere la proporción de la población que no participa en ningún programa: el complemento de la cobertura total y la medida más directa de quién queda fuera del sistema de protección. " +
      D360_ES,
    methodology_en:
      "ASPIRE builds coverage, incidence and adequacy indicators for social protection from harmonised national household surveys, identifying the social-assistance, social-insurance and labour-market programmes in each. Futuros ingests the share of the population participating in no programme at all: the complement of total coverage and the most direct measure of who falls outside the protection system. " +
      D360_EN,
    methodology_pt:
      "O ASPIRE monta indicadores de cobertura, incidência e adequação da proteção social a partir das pesquisas domiciliares nacionais harmonizadas, identificando em cada uma os programas de assistência social, previdência e mercado de trabalho. A Futuros ingere a proporção da população que não participa de nenhum programa: o complemento da cobertura total e a medida mais direta de quem fica fora do sistema de proteção. " +
      D360_PT,
  }),
  WB_BOOST: d360({
    key: "WB_BOOST", acronym: "BOOST",
    full: "Banco Mundial · BOOST (gasto público desagregado)",
    agency: "Grupo Banco Mundial (Práctica Global de Gobernanza / Macroeconomía)",
    jurisdiction: "Global (21 de los 25 países Futuros)",
    url_root: "https://www.worldbank.org/en/programs/boost-portal",
    cadence: "Anual, con rezago de uno a dos años según el país.",
    cadence_en: "Annual, with a one-to-two-year lag depending on the country.",
    cadence_pt: "Anual, com defasagem de um a dois anos conforme o país.",
    methodology:
      "BOOST reconstruye el gasto público a partir de los sistemas de administración financiera de cada país — es decir, de los registros de ejecución presupuestaria línea por línea, no de agregados declarados — y los reclasifica a la nomenclatura funcional internacional COFOG para hacerlos comparables. Futuros ingiere el gasto EJECUTADO como porcentaje del gasto total por función (educación, salud, protección social, orden público, ambiente, servicios generales, vivienda) más el gasto de capital y los intereses de la deuda. La base publica también el presupuesto aprobado y los montos en moneda local; el adaptador fija explícitamente la etapa de ejecución y la unidad porcentual. " +
      D360_ES,
    methodology_en:
      "BOOST reconstructs public spending from each country's financial management information system — that is, from line-by-line budget execution records rather than reported aggregates — and reclassifies it to the international COFOG functional nomenclature so it can be compared. Futuros ingests EXECUTED spending as a share of total expenditure by function (education, health, social protection, public order, environment, general services, housing) plus capital expenditure and interest on debt. The database also publishes the approved budget and local-currency amounts; the adapter explicitly pins the execution stage and the percentage unit. " +
      D360_EN,
    methodology_pt:
      "O BOOST reconstrói o gasto público a partir dos sistemas de administração financeira de cada país — ou seja, dos registros de execução orçamentária linha a linha, não de agregados declarados — e os reclassifica na nomenclatura funcional internacional COFOG para torná-los comparáveis. A Futuros ingere o gasto EXECUTADO como percentual do gasto total por função (educação, saúde, proteção social, ordem pública, ambiente, serviços gerais, habitação) mais o gasto de capital e os juros da dívida. A base também publica o orçamento aprovado e os montantes em moeda local; o adaptador fixa explicitamente a etapa de execução e a unidade percentual. " +
      D360_PT,
  }),
  WB_FINDEX: d360({
    key: "WB_FINDEX", acronym: "Findex",
    full: "Banco Mundial · Global Findex Database",
    agency: "Grupo Banco Mundial (Development Research Group), con Gallup World Poll",
    jurisdiction: "Global (22 de los 25 países Futuros)",
    url_root: "https://www.worldbank.org/en/publication/globalfindex",
    cadence: "Trienal (2011, 2014, 2017, 2021, 2024).",
    cadence_en: "Triennial (2011, 2014, 2017, 2021, 2024).",
    cadence_pt: "Trienal (2011, 2014, 2017, 2021, 2024).",
    methodology:
      "Encuesta representativa a adultos de 15 años o más, levantada con el Gallup World Poll en unos 140 países con muestras nacionales de cerca de 1.000 personas. Mide inclusión financiera desde la demanda: titularidad de cuenta, ahorro, crédito, pagos y resiliencia financiera. Futuros ingiere el conjunto principal más los cortes de equidad que la encuesta permite y que ninguna estadística de oferta puede dar: titularidad de cuenta entre mujeres, entre el 40% más pobre y en zonas rurales. " +
      D360_ES,
    methodology_en:
      "A representative survey of adults aged 15 and over, fielded with the Gallup World Poll in roughly 140 countries with national samples of about 1,000 people. It measures financial inclusion from the demand side: account ownership, saving, borrowing, payments and financial resilience. Futuros ingests the headline set plus the equity cuts the survey allows and no supply-side statistic can give: account ownership among women, among the poorest 40%, and in rural areas. " +
      D360_EN,
    methodology_pt:
      "Pesquisa representativa com adultos de 15 anos ou mais, realizada com o Gallup World Poll em cerca de 140 países com amostras nacionais de aproximadamente 1.000 pessoas. Mede inclusão financeira pelo lado da demanda: titularidade de conta, poupança, crédito, pagamentos e resiliência financeira. A Futuros ingere o conjunto principal mais os recortes de equidade que a pesquisa permite e que nenhuma estatística de oferta pode dar: titularidade de conta entre mulheres, entre os 40% mais pobres e em áreas rurais. " +
      D360_PT,
  }),
  YALE_EPI: d360({
    key: "YALE_EPI", acronym: "EPI",
    full: "Yale · Environmental Performance Index",
    agency: "Yale Center for Environmental Law & Policy y Center for International Earth Science Information Network (Columbia University)",
    jurisdiction: "Global (180 países; los 25 países Futuros)",
    url_root: "https://epi.yale.edu",
    cadence: "Bienal, con series retrospectivas recalculadas desde 1995 en cada edición.",
    cadence_en: "Biennial, with back-series recalculated from 1995 in each edition.",
    cadence_pt: "Bienal, com séries retrospectivas recalculadas desde 1995 em cada edição.",
    methodology:
      "El EPI ordena a los países según 58 indicadores de desempeño ambiental agrupados en tres objetivos — salud ambiental, vitalidad de los ecosistemas y cambio climático — y once categorías temáticas (calidad del aire, saneamiento y agua potable, metales pesados, gestión de residuos, biodiversidad y hábitat, bosques, pesquerías, agricultura, recursos hídricos y mitigación climática). Cada indicador se normaliza a 0-100 contra la frontera de desempeño observada y se agrega con ponderaciones publicadas. La edición 2024 recalcula la serie completa desde 1995, de modo que los valores históricos son comparables dentro de una misma edición pero no entre ediciones. " +
      D360_ES,
    methodology_en:
      "The EPI ranks countries on 58 environmental performance indicators grouped into three objectives — environmental health, ecosystem vitality and climate change — and eleven issue categories (air quality, sanitation and drinking water, heavy metals, waste management, biodiversity and habitat, forests, fisheries, agriculture, water resources and climate mitigation). Each indicator is normalised to 0-100 against the observed performance frontier and aggregated with published weights. The 2024 edition recalculates the full series back to 1995, so historical values are comparable within an edition but not across editions. " +
      D360_EN,
    methodology_pt:
      "O EPI classifica os países em 58 indicadores de desempenho ambiental agrupados em três objetivos — saúde ambiental, vitalidade dos ecossistemas e mudança climática — e onze categorias temáticas (qualidade do ar, saneamento e água potável, metais pesados, gestão de resíduos, biodiversidade e habitat, florestas, pesca, agricultura, recursos hídricos e mitigação climática). Cada indicador é normalizado em 0-100 contra a fronteira de desempenho observada e agregado com pesos publicados. A edição 2024 recalcula a série completa desde 1995, de modo que os valores históricos são comparáveis dentro de uma mesma edição, mas não entre edições. " +
      D360_PT,
    tier: "secondary",
  }),
  IDEA_TURNOUT: {
    key: "IDEA_TURNOUT" as SourceKey,
    acronym: "IDEA Turnout",
    full: "International IDEA · Voter Turnout Database",
    agency: "International Institute for Democracy and Electoral Assistance (International IDEA), Estocolmo",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://www.idea.int/data-tools/data/voter-turnout-database",
    cadence: "Continua: cada elección nacional se agrega al publicarse los resultados oficiales.",
    cadence_en: "Continuous: each national election is added once official results are published.",
    cadence_pt: "Contínua: cada eleição nacional é adicionada quando os resultados oficiais são publicados.",
    methodology:
      "Base comparativa de participación electoral que registra cada elección nacional desde 1945 con datos de las autoridades electorales de cada país. Publica dos denominadores que responden preguntas distintas: la participación sobre el padrón (cuántos de los inscritos votaron) y la participación sobre la población en edad de votar, que incorpora a quienes no están inscritos y por eso es la medida comparable cuando los sistemas de registro difieren. Futuros ingiere ambas para elecciones presidenciales, la participación legislativa y la proporción de votos inválidos. Las elecciones a dos vueltas aparecen como dos registros del mismo año; se conserva la primera vuelta, que es la cifra que usa la literatura comparada.",
    methodology_en:
      "A comparative turnout database recording every national election since 1945 from each country's electoral authority. It publishes two denominators that answer different questions: turnout over the registered electorate (how many of those enrolled voted) and turnout over the voting-age population, which includes the unregistered and is therefore the comparable measure when registration systems differ. Futuros ingests both for presidential elections, parliamentary turnout, and the invalid-vote share. Two-round elections appear as two records in the same year; the first round is kept, which is the figure the comparative literature uses.",
    methodology_pt:
      "Base comparativa de participação eleitoral que registra cada eleição nacional desde 1945 com dados das autoridades eleitorais de cada país. Publica dois denominadores que respondem a perguntas distintas: a participação sobre o cadastro eleitoral (quantos dos inscritos votaram) e a participação sobre a população em idade de votar, que incorpora quem não está inscrito e por isso é a medida comparável quando os sistemas de registro diferem. A Futuros ingere ambas para eleições presidenciais, a participação legislativa e a proporção de votos inválidos. Eleições em dois turnos aparecem como dois registros do mesmo ano; conserva-se o primeiro turno, que é a cifra usada pela literatura comparada.",
    tier: "primary",
    license: "non-commercial",
  },
  JME: {
    key: "JME" as SourceKey,
    acronym: "JME",
    full: "UNICEF / OMS / Banco Mundial · Estimaciones Conjuntas de Malnutrición Infantil",
    agency: "Grupo interinstitucional UNICEF, Organización Mundial de la Salud y Banco Mundial",
    jurisdiction: "Global (los 25 países Futuros)",
    url_root: "https://data.unicef.org/resources/dataset/malnutrition-data/",
    cadence: "Anual (edición de marzo).",
    cadence_en: "Annual (March edition).",
    cadence_pt: "Anual (edição de março).",
    methodology:
      "Serie interinstitucional que las tres agencias acuerdan y contra la que se mide la meta 2.2 de los ODS. Combina todas las encuestas nacionales de antropometría infantil disponibles — DHS, MICS y encuestas nacionales de nutrición — bajo el patrón de crecimiento infantil de la OMS, y ajusta un modelo jerárquico bayesiano que produce una serie anual continua con intervalos de credibilidad incluso en los años sin encuesta. Futuros ingiere la estimación puntual para ambos sexos de la desnutrición crónica (talla para la edad por debajo de dos desviaciones estándar) y del sobrepeso en menores de cinco años: las dos caras de la transición nutricional latinoamericana.",
    methodology_en:
      "The inter-agency series the three agencies agree on and against which SDG target 2.2 is measured. It pools every available national child anthropometry survey — DHS, MICS and national nutrition surveys — under the WHO Child Growth Standards, and fits a Bayesian hierarchical model that yields a continuous annual series with credible intervals even in years without a survey. Futuros ingests the both-sexes point estimate for stunting (height-for-age more than two standard deviations below the standard) and for overweight among children under five: the two halves of the Latin American nutrition transition.",
    methodology_pt:
      "Série interinstitucional acordada pelas três agências e contra a qual se mede a meta 2.2 dos ODS. Combina todas as pesquisas nacionais de antropometria infantil disponíveis — DHS, MICS e pesquisas nacionais de nutrição — sob o padrão de crescimento infantil da OMS, e ajusta um modelo hierárquico bayesiano que produz uma série anual contínua com intervalos de credibilidade mesmo nos anos sem pesquisa. A Futuros ingere a estimativa pontual para ambos os sexos da desnutrição crônica (altura para a idade abaixo de dois desvios-padrão) e do sobrepeso em menores de cinco anos: as duas faces da transição nutricional latino-americana.",
    tier: "primary",
    license: "cc-by",
  },
  GCF: {
    key: "GCF" as SourceKey,
    acronym: "GCF",
    full: "Fondo Verde del Clima (Green Climate Fund)",
    agency: "Fondo Verde del Clima, mecanismo financiero de la CMNUCC",
    jurisdiction: "Global (24 de los 25 países Futuros; Venezuela sin proyectos aprobados)",
    url_root: "https://www.greenclimate.fund",
    cadence: "Continua: la cartera se actualiza a diario y crece en cada reunión de Junta.",
    cadence_en: "Continuous: the portfolio updates daily and grows at each Board meeting.",
    cadence_pt: "Contínua: a carteira é atualizada diariamente e cresce a cada reunião do Conselho.",
    methodology:
      "Cartera completa de proyectos aprobados por el Fondo Verde del Clima, obtenida de su API pública sin clave. Futuros la agrega a serie país-año por la fecha de aprobación de la Junta. Los programas regionales multipaís publican el financiamiento desglosado por país dentro del propio registro, de modo que la parte de cada país es la que declara el Fondo y no un reparto estimado por nosotros. La serie de montos cuenta el financiamiento del GCF (sin cofinanciamiento) en millones de dólares; la de proyectos cuenta operaciones aprobadas. Ambas se cortan en el último año calendario completo porque son flujos de aprobación.",
    methodology_en:
      "The Green Climate Fund's full approved-project portfolio, taken from its keyless public API. Futuros aggregates it into a country-year series by Board approval date. Multi-country regional programmes publish financing broken out per country inside the record itself, so each country's share is the Fund's own figure rather than an apportionment we estimated. The amount series counts GCF financing only (excluding co-financing) in millions of dollars; the project series counts approved operations. Both stop at the last complete calendar year because they are approval flows.",
    methodology_pt:
      "Carteira completa de projetos aprovados pelo Fundo Verde do Clima, obtida de sua API pública sem chave. A Futuros a agrega em série país-ano pela data de aprovação do Conselho. Os programas regionais multipaís publicam o financiamento desagregado por país dentro do próprio registro, de modo que a parte de cada país é a declarada pelo Fundo e não um rateio estimado por nós. A série de valores conta o financiamento do GCF (sem cofinanciamento) em milhões de dólares; a de projetos conta operações aprovadas. Ambas param no último ano-calendário completo porque são fluxos de aprovação.",
    tier: "primary",
    license: "open",
  },
  IFC: {
    key: "IFC" as SourceKey,
    acronym: "CFI",
    full: "Corporación Financiera Internacional · Investment Services Projects",
    agency: "Corporación Financiera Internacional (IFC), Grupo Banco Mundial",
    jurisdiction: "Global (22 de los 25 países Futuros con serie utilizable)",
    url_root: "https://disclosures.ifc.org",
    cadence: "Continua: el registro lleva una fecha de corte (as_of_date) y se refresca en días.",
    cadence_en: "Continuous: the register carries an as_of_date and refreshes within days.",
    cadence_pt: "Contínua: o registro traz uma data de corte (as_of_date) e é atualizado em dias.",
    methodology:
      "Registro de divulgación de las inversiones de la CFI, el brazo de sector privado del Grupo Banco Mundial, servido por la pasarela Finances One. Futuros descarga las 7.085 operaciones globales y agrega las de la región a serie país-año por el año calendario de aprobación del Directorio, sumando el monto total de inversión aprobada (ya publicado en millones de dólares) y contando operaciones. Es la contraparte privada del préstamo soberano: mide cuánto capital multilateral llega a empresas y bancos, no a gobiernos.",
    methodology_en:
      "The disclosure register of IFC investments, the World Bank Group's private-sector arm, served through the Finances One gateway. Futuros downloads all 7,085 global operations and aggregates the regional ones into a country-year series by Board approval calendar year, summing total investment approved (already published in millions of dollars) and counting operations. It is the private-sector counterpart to sovereign lending: it measures how much multilateral capital reaches firms and banks rather than governments.",
    methodology_pt:
      "Registro de divulgação dos investimentos da IFC, o braço de setor privado do Grupo Banco Mundial, servido pelo gateway Finances One. A Futuros baixa as 7.085 operações globais e agrega as da região em série país-ano pelo ano-calendário de aprovação da Diretoria, somando o valor total de investimento aprovado (já publicado em milhões de dólares) e contando operações. É a contraparte privada do empréstimo soberano: mede quanto capital multilateral chega a empresas e bancos, não a governos.",
    tier: "primary",
    license: "cc-by",
  },
  MIGA: {
    key: "MIGA" as SourceKey,
    acronym: "MIGA",
    full: "Organismo Multilateral de Garantía de Inversiones · garantías emitidas",
    agency: "MIGA, Grupo Banco Mundial",
    jurisdiction: "Global (14 países de la región con garantías emitidas)",
    url_root: "https://www.miga.org",
    cadence: "Anual, por ejercicio fiscal del Grupo Banco Mundial (julio a junio).",
    cadence_en: "Annual, on the World Bank Group fiscal year (July to June).",
    cadence_pt: "Anual, pelo exercício fiscal do Grupo Banco Mundial (julho a junho).",
    methodology:
      "MIGA emite garantías contra riesgo político — expropiación, inconvertibilidad de moneda, incumplimiento contractual del Estado, guerra y disturbios civiles — para inversión transfronteriza. El registro público de garantías emitidas, servido por la pasarela Finances One, es la única medida abierta de cuánta cobertura multilateral respalda la inversión extranjera en un país. Futuros suma el monto bruto emitido por país y ejercicio fiscal; el año se conserva como MIGA lo publica (ejercicio fiscal, no calendario) y no se re-fecha.",
    methodology_en:
      "MIGA issues political-risk guarantees — against expropriation, currency inconvertibility, breach of contract by the state, war and civil disturbance — for cross-border investment. The public register of issued guarantees, served through the Finances One gateway, is the only open measure of how much multilateral cover backs foreign investment in a country. Futuros sums gross issued amounts by country and fiscal year; the year is kept as MIGA publishes it (fiscal, not calendar) and is not re-dated.",
    methodology_pt:
      "A MIGA emite garantias contra risco político — expropriação, inconversibilidade cambial, quebra de contrato pelo Estado, guerra e distúrbios civis — para investimento transfronteiriço. O registro público de garantias emitidas, servido pelo gateway Finances One, é a única medida aberta de quanta cobertura multilateral respalda o investimento estrangeiro em um país. A Futuros soma o valor bruto emitido por país e exercício fiscal; o ano é mantido como a MIGA publica (fiscal, não calendário) e não é redatado.",
    tier: "primary",
    license: "cc-by",
  },
  WB_PROJECTS: {
    key: "WB_PROJECTS" as SourceKey,
    acronym: "BM Proyectos",
    full: "Banco Mundial · Proyectos y Operaciones (Projects & Operations)",
    agency: "Grupo Banco Mundial (BIRF/AIF)",
    jurisdiction: "Global (24 de los 25 países Futuros; Cuba no es miembro)",
    url_root: "https://projects.worldbank.org",
    cadence: "Continua (el registro se actualiza a medida que el Directorio aprueba operaciones).",
    cadence_en: "Continuous (the register updates as the Board approves operations).",
    cadence_pt: "Contínua (o registro é atualizado à medida que a Diretoria aprova operações).",
    methodology:
      "Registro oficial de operaciones del Banco Mundial, consultado por su API pública sin clave (search.worldbank.org/api/v3/projects). Futuros descarga las 5.246 operaciones de la región de América Latina y el Caribe y las agrega a serie país-año por la fecha de aprobación del Directorio. Se cuentan solo las operaciones aprobadas (estado Closed o Active): las descartadas nunca llegaron al Directorio y las de pipeline aún no. El monto es el compromiso BIRF/AIF (campo totalamt) convertido a millones de dólares; cerca de la mitad de los registros históricos no publican monto, por lo que la serie de compromisos cubre menos operaciones que la de conteo y cada indicador declara su población.",
    methodology_en:
      "The World Bank's official operations register, queried through its keyless public API (search.worldbank.org/api/v3/projects). Futuros downloads all 5,246 Latin America and Caribbean operations and aggregates them into a country-year series by Board approval date. Only approved operations are counted (status Closed or Active): dropped operations never reached the Board and pipeline ones have not yet. The amount is the IBRD/IDA commitment (totalamt field) converted to millions of dollars; roughly half of the historical records publish no amount, so the commitment series covers fewer operations than the count series and each indicator states its population.",
    methodology_pt:
      "Registro oficial de operações do Banco Mundial, consultado pela sua API pública sem chave (search.worldbank.org/api/v3/projects). A Futuros baixa as 5.246 operações da região da América Latina e Caribe e as agrega em série país-ano pela data de aprovação da Diretoria. Contam-se apenas as operações aprovadas (estado Closed ou Active): as descartadas nunca chegaram à Diretoria e as de pipeline ainda não. O valor é o compromisso BIRD/AID (campo totalamt) convertido em milhões de dólares; cerca de metade dos registros históricos não publica valor, de modo que a série de compromissos cobre menos operações que a de contagem e cada indicador declara sua população.",
    tier: "primary",
    license: "cc-by",
  },
};

/**
 * [citation-id prefix, source key] — consulted BEFORE the built-in prefix
 * ladder in `inferSourceKey`, so a gap source owns its own id namespace.
 * Longest prefixes first; the loop takes the first match.
 */
const WAVE_D_PREFIX_RULES: Array<[string, string]> = [
  ["itud-", "ITU_DH"],
  ["gtmi-", "WB_GTMI"],
  ["spi-", "WB_SPI"],
  ["id4d-", "WB_ID4D"],
  ["rise-", "WB_RISE"],
  ["se4all-", "WB_SE4ALL"],
  ["lpi-", "WB_LPI"],
  ["wits-", "WB_WITS"],
  ["edstat-", "WB_EDSTATS"],
  ["aspire-", "WB_ASPIRE"],
  ["boost-", "WB_BOOST"],
  ["findex-", "WB_FINDEX"],
  ["epi-", "YALE_EPI"],
  ["ideavt-", "IDEA_TURNOUT"],
  ["jme-", "JME"],
  ["gcf-", "GCF"],
  ["ifc-", "IFC"],
  ["miga-", "MIGA"],
  ["wbproj-", "WB_PROJECTS"],
];

/**
 * All batches, merged. gap-sources-e/f/g/h keep one file per source under
 * `gap-sources-e/` / `gap-sources-f/` / `gap-sources-g/` / `gap-sources-h/`; this module stays
 * the single import point that `source-registry.ts` reads, so adding a batch
 * never edits that 4,700-line file.
 */
export const GAP_SOURCE_REGISTRY: Record<string, SourceMeta> = {
  ...WAVE_D_SOURCES,
  ...GAP_E_SOURCE_REGISTRY,
  ...GAP_F_SOURCE_REGISTRY,
  ...GAP_G_SOURCE_REGISTRY,
  ...GAP_H_SOURCE_REGISTRY,
  ...GAP_FRONTIER_SOURCE_REGISTRY,
};

/** Longest prefixes first, so `hidr-ineq-` cannot be shadowed by `hidr-`. */
export const GAP_PREFIX_RULES: Array<[string, string]> = [
  ...WAVE_D_PREFIX_RULES,
  ...GAP_E_PREFIX_RULES,
  ...GAP_F_PREFIX_RULES,
  ...GAP_G_PREFIX_RULES,
  ...GAP_H_PREFIX_RULES,
  ...GAP_FRONTIER_PREFIX_RULES,
].sort((a, b) => b[0].length - a[0].length);

export type { SourceKey };
