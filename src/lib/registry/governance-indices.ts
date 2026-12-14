/**
 * Democracy, rule-of-law, and governance index sources (WJP through PTS).
 */
import type { SourceKey, SourceMeta } from "../source-registry";
import { parseMultiId, RSF_COUNTRY_SLUGS, wjpCountryPath } from "./helpers";

// Heritage Index of Economic Freedom country-page slugs (name_web column).
const HERITAGE_COUNTRY_SLUGS: Record<string, string> = {
  ARG: "argentina", BLZ: "belize", BOL: "bolivia", BRA: "brazil", CHL: "chile",
  COL: "colombia", CRI: "costa-rica", CUB: "cuba", DOM: "dominican-rep", ECU: "ecuador",
  GTM: "guatemala", GUY: "guyana", HND: "honduras", HTI: "haiti", JAM: "jamaica",
  MEX: "mexico", NIC: "nicaragua", PAN: "panama", PER: "peru", PRY: "paraguay",
  SLV: "el-salvador", SUR: "suriname", TTO: "trinidad-tobago", URY: "uruguay", VEN: "venezuela",
};

const OGP_COUNTRY_SLUGS: Record<string, string> = {
  ARG: "argentina", BRA: "brazil", CHL: "chile", COL: "colombia",
  CRI: "costa-rica", DOM: "dominican-republic", ECU: "ecuador", SLV: "el-salvador",
  GTM: "guatemala", HND: "honduras", JAM: "jamaica", MEX: "mexico",
  PAN: "panama", PRY: "paraguay", PER: "peru", URY: "uruguay",
};

const IBP_COUNTRY_SLUGS: Record<string, string> = {
  ARG: "argentina", BOL: "bolivia", BRA: "brazil", CHL: "chile", COL: "colombia",
  CRI: "costa-rica", DOM: "dominican-republic", ECU: "ecuador", GTM: "guatemala",
  HND: "honduras", JAM: "jamaica", MEX: "mexico", NIC: "nicaragua", PER: "peru",
  PRY: "paraguay", SLV: "el-salvador", TTO: "trinidad-and-tobago", VEN: "venezuela",
};

export const GOVERNANCE_INDICES_SOURCES = {
  WJP: {
    key: "WJP",
    methodology_en: "The World Justice Project's Rule of Law Index is the leading independent measure of the rule of law as experienced by the population, built from surveys of more than 200,000 households and 4,000 legal experts across 142 countries. It scores from 0 to 1 (higher = stronger) eight factors: constraints on government powers, absence of corruption, open government, fundamental rights, order and security, regulatory enforcement, civil justice and criminal justice. Futuros ingests the overall score plus Factor 8 (Criminal justice, key to citizen trust in the region) and Factor 1 (Constraints on power, an indicator of democratic checks and balances). Unlike indices based solely on expert judgments, it integrates the population's direct experience. Coverage of 24 of the 25 countries (Cuba is not assessed). Non-commercial use license with attribution.",
    methodology_pt: "O Rule of Law Index do World Justice Project é a medição independente líder do estado de direito conforme vivenciado pela população, construída a partir de pesquisas com mais de 200.000 domicílios e 4.000 especialistas jurídicos em 142 países. Pontua de 0 a 1 (maior = mais forte) oito fatores: limites ao poder governamental, ausência de corrupção, governo aberto, direitos fundamentais, ordem e segurança, cumprimento regulatório, justiça civil e justiça penal. A Futuros ingere a pontuação geral mais o Fator 8 (Justiça penal, fundamental para a confiança cidadã na região) e o Fator 1 (Limites ao poder, indicador de contrapesos democráticos). Diferentemente de índices baseados apenas em julgamentos de especialistas, integra a experiência direta da população. Cobertura de 24 dos 25 países (Cuba não é avaliada). Licença de uso não comercial com atribuição.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "WJP",
    full: "World Justice Project · Rule of Law Index",
    agency: "World Justice Project",
    jurisdiction: "Global",
    url_root: "https://worldjusticeproject.org/rule-of-law-index/",
    // Per-country Rule of Law profile (the scored record we cite).
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const name = iso3 ? wjpCountryPath(iso3) : undefined;
      return name
        ? `https://worldjusticeproject.org/rule-of-law-index/country/${name}`
        : "https://worldjusticeproject.org/rule-of-law-index/";
    },
    cadence: "Anual.",
    methodology:
      "El Índice de Estado de Derecho del World Justice Project es la medición independiente líder del estado de derecho experimentado por la población, construida con encuestas a más de 200.000 hogares y 4.000 expertos legales en 142 países. Puntúa de 0 a 1 (mayor = más fuerte) ocho factores: límites al poder gubernamental, ausencia de corrupción, gobierno abierto, derechos fundamentales, orden y seguridad, cumplimiento regulatorio, justicia civil y justicia penal. Futuros ingiere la puntuación general más el Factor 8 (Justicia penal, clave para la confianza ciudadana en la región) y el Factor 1 (Límites al poder, indicador de contrapesos democráticos). A diferencia de índices basados solo en juicios de expertos, integra la experiencia directa de la población. Cobertura de 24 de los 25 países (Cuba no es evaluada). Licencia de uso no comercial con atribución.",
    tier: "primary",
    license: "non-commercial",
  },
  IBP: {
    key: "IBP",
    methodology_en: "The International Budget Partnership's Open Budget Survey is the world's only independent, comparable, evidence-based (not perception-based) assessment of fiscal transparency. With 228 questions, ~145 scored, it verifies the public availability, timeliness and detail of eight key budget documents. It produces three 0–100 scores: the Open Budget Index (transparency), budget oversight (legislature + supreme audit institution) and public participation. Futuros ingests all three via the World Bank data mirror (Data360, IBP_OBS). Coverage of 18 of the region's 25 countries (not assessed: Belize, Cuba, Guyana, Haiti, Panama, Suriname, Uruguay). Open license with attribution.",
    methodology_pt: "A Open Budget Survey do International Budget Partnership é a única avaliação independente, comparável e baseada em evidências (não em percepção) da transparência fiscal no mundo. Com 228 perguntas, ~145 pontuadas, verifica a disponibilidade pública, a oportunidade e o detalhamento de oito documentos orçamentários fundamentais. Produz três pontuações de 0 a 100: o Open Budget Index (transparência), a fiscalização orçamentária (legislativo + entidade fiscalizadora superior) e a participação pública. A Futuros ingere as três via o espelho de dados do Banco Mundial (Data360, IBP_OBS). Cobertura de 18 dos 25 países da região (não avaliados: Belize, Cuba, Guiana, Haiti, Panamá, Suriname, Uruguai). Licença aberta com atribuição.",
    cadence_en: "Biennial (2006–2023).",
    cadence_pt: "Bienal (2006–2023).",
    acronym: "IBP",
    full: "International Budget Partnership · Open Budget Survey",
    agency: "International Budget Partnership",
    jurisdiction: "Global",
    url_root: "https://internationalbudget.org/open-budget-survey/",
    // Per-country, per-round Open Budget Survey results page (deep-linked).
    url_template: (id) => {
      const { iso3, year } = parseMultiId(id);
      const slug = iso3 ? IBP_COUNTRY_SLUGS[iso3] : undefined;
      const round = year && year >= 2006 ? year : 2023;
      return slug
        ? `https://internationalbudget.org/open-budget-survey/country-results/${round}/${slug}`
        : "https://internationalbudget.org/open-budget-survey/rankings";
    },
    cadence: "Bienal (2006–2023).",
    methodology:
      "La Open Budget Survey del International Budget Partnership es la única evaluación independiente, comparable y basada en evidencia (no percepción) de la transparencia fiscal en el mundo. 228 preguntas, ~145 puntuadas, verifican la disponibilidad pública, oportunidad y detalle de ocho documentos presupuestarios clave. Produce tres puntuaciones 0–100: Open Budget Index (transparencia), fiscalización presupuestaria (legislativo + entidad fiscalizadora superior) y participación pública. Futuros ingiere las tres vía el espejo de datos del Banco Mundial (Data360, IBP_OBS). Cobertura de 18 de los 25 países de la región (no evaluados: Belice, Cuba, Guyana, Haití, Panamá, Surinam, Uruguay). Licencia abierta con atribución.",
    tier: "primary",
    license: "open",
  },
  OGP: {
    key: "OGP",
    methodology_en: "The Open Government Partnership (OGP) brings together governments and civil society around action plans with verifiable commitments on transparency, anti-corruption, civic space, digital governance and fiscal openness. Futuros calculates, from the OGP National Commitments Database (open export, CC BY 4.0): number of commitments, breakdown across OGP's ten policy areas, number of action plans, year of the most recent plan and Independent Reporting Mechanism (IRM) completion status. Coverage of 16 of the 25 countries (the region's OGP members); the 9 non-members are shown as such.",
    methodology_pt: "A Open Government Partnership (OGP) reúne governos e sociedade civil em torno de planos de ação com compromissos verificáveis de transparência, anticorrupção, espaço cívico, governança digital e abertura fiscal. A Futuros calcula, a partir da Base de Compromissos Nacionais da OGP (exportação aberta, CC BY 4.0): número de compromissos, desdobramento pelos dez temas de política da OGP, número de planos de ação, ano do plano mais recente e status de cumprimento do Independent Reporting Mechanism (IRM). Cobertura de 16 dos 25 países (os membros da OGP na região); os 9 não membros são exibidos como tais.",
    cadence_en: "Per action-plan cycle (biennial).",
    cadence_pt: "Por ciclo de plano de ação (bienal).",
    acronym: "OGP",
    full: "Open Government Partnership · Base de Compromisos Nacionales",
    agency: "Open Government Partnership",
    jurisdiction: "Global (multilateral)",
    url_root: "https://www.opengovpartnership.org/",
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const slug = iso3 ? OGP_COUNTRY_SLUGS[iso3] : undefined;
      return slug
        ? `https://www.opengovpartnership.org/members/${slug}/`
        : "https://www.opengovpartnership.org/members/";
    },
    cadence: "Por ciclo de plan de acción (bienal).",
    methodology:
      "La Alianza para el Gobierno Abierto (OGP) reúne a gobiernos y sociedad civil en torno a planes de acción con compromisos verificables de transparencia, anticorrupción, espacio cívico, gobernanza digital y apertura fiscal. Futuros calcula, a partir de la Base de Compromisos Nacionales de OGP (exportación abierta, CC BY 4.0): número de compromisos, desglose por los diez temas de política de OGP, número de planes de acción, año del plan más reciente y estado de cumplimiento del Mecanismo de Revisión Independiente (IRM). Cobertura de 16 de los 25 países (los miembros de OGP en la región); los 9 no miembros se muestran como tales.",
    tier: "primary",
    license: "cc-by",
  },
  HFI: {
    key: "HFI",
    methodology_en: "The Human Freedom Index (Cato Institute and Fraser Institute) is the flagship measure of freedom in its classical-liberal sense: it combines a personal-freedom subindex (rule of law, security, movement, religion, association, expression, identity) and an economic-freedom subindex (size of government, legal system and property rights, sound money, freedom to trade, regulation) into a composite index from 0 to 10. Futuros displays the human-freedom composite, its two subindices and the 'sound money' axis (relevant to monetary freedom). Coverage of 24 of the 25 countries (does not include Cuba). Data from the 2025 edition (reference year 2023). Cited use with attribution; no per-country link, citing the original report.",
    methodology_pt: "O Human Freedom Index (Cato Institute e Fraser Institute) é a medição de referência da liberdade em sua acepção liberal-clássica: combina um subíndice de liberdade pessoal (estado de direito, segurança, movimento, religião, associação, expressão, identidade) e um de liberdade econômica (tamanho do governo, sistema legal e direitos de propriedade, dinheiro sólido, liberdade de comércio, regulação) em um índice composto de 0 a 10. A Futuros exibe o composto de liberdade humana, seus dois subíndices e o eixo de 'dinheiro sólido' (relevante para a liberdade monetária). Cobertura de 24 dos 25 países (não inclui Cuba). Dados da edição 2025 (ano de referência 2023). Uso citado com atribuição; sem link por país, citando o relatório original.",
    cadence_en: "Annual (2025 edition, 2023 data).",
    cadence_pt: "Anual (edição 2025, dados 2023).",
    acronym: "HFI",
    full: "Human Freedom Index (Cato Institute & Fraser Institute)",
    agency: "Cato Institute & Fraser Institute",
    jurisdiction: "Global",
    url_root: "https://www.cato.org/human-freedom-index",
    url_template: () =>
      "https://www.cato.org/sites/cato.org/files/2025-12/2025-human-freedom-index.pdf",
    cadence: "Anual (edición 2025, datos 2023).",
    methodology:
      "El Índice de Libertad Humana (Cato Institute y Fraser Institute) es la medición insignia de la libertad en su acepción liberal-clásica: combina un subíndice de libertad personal (estado de derecho, seguridad, movimiento, religión, asociación, expresión, identidad) y uno de libertad económica (tamaño del gobierno, sistema legal y derechos de propiedad, dinero sano, libertad de comercio, regulación) en un índice compuesto de 0 a 10. Futuros muestra el compuesto de libertad humana, sus dos subíndices y el eje de 'dinero sano' (relevante para la libertad monetaria). Cobertura de 24 de los 25 países (no incluye a Cuba). Datos de la edición 2025 (año de referencia 2023). Uso citado con atribución; sin enlace por país, cita al informe original.",
    tier: "primary",
    license: "cite-only",
  },
  RSF: {
    key: "RSF",
    methodology_en: "RSF's World Press Freedom Index scores 180 countries from 0 to 100 (higher = freer), combining a quantitative questionnaire on abuses against journalists with a qualitative survey of hundreds of experts (journalists, academics, rights defenders). Since 2022 it breaks the score down into five contextual indicators: political, economic, legal, sociocultural and security. It is the global reference on press and expression freedom, a central dimension of individual liberties. Futuros displays RSF's official scores for the region's 25 economies (full coverage), with a direct link to the country page. CC BY-ND license (attribution, no derivative works).",
    methodology_pt: "A Classificação Mundial da Liberdade de Imprensa da RSF pontua 180 países de 0 a 100 (maior = mais livre), combinando um questionário quantitativo de abusos contra jornalistas com uma pesquisa qualitativa com centenas de especialistas (jornalistas, acadêmicos, defensores de direitos). Desde 2022 decompõe a pontuação em cinco indicadores contextuais: político, econômico, legal, sociocultural e de segurança. É a referência global sobre liberdade de imprensa e de expressão, dimensão central das liberdades individuais. A Futuros exibe as pontuações oficiais da RSF para as 25 economias da região (cobertura completa), com link direto para a ficha do país. Licença CC BY-ND (atribuição, sem obra derivada).",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "RSF",
    full: "RSF · Clasificación Mundial de la Libertad de Prensa",
    agency: "Reporteros Sin Fronteras (Reporters Without Borders)",
    jurisdiction: "Global",
    url_root: "https://rsf.org/en/index",
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const slug = iso3 ? RSF_COUNTRY_SLUGS[iso3] : undefined;
      return slug ? `https://rsf.org/en/country/${slug}` : "https://rsf.org/en/index";
    },
    cadence: "Anual.",
    methodology:
      "La Clasificación Mundial de la Libertad de Prensa de RSF puntúa 180 países de 0 a 100 (mayor = más libre) combinando un cuestionario cuantitativo de abusos contra periodistas con una encuesta cualitativa a cientos de expertos (periodistas, académicos, defensores de derechos). Desde 2022 descompone el puntaje en cinco indicadores contextuales: político, económico, legal, sociocultural y de seguridad. Es la referencia global sobre libertad de prensa y expresión, dimensión central de las libertades individuales. Futuros muestra las puntuaciones oficiales de RSF para las 25 economías de la región (cobertura completa), con enlace directo a la ficha país. Licencia CC BY-ND (atribución, sin obra derivada).",
    tier: "primary",
    license: "cite-only",
  },
  HERITAGE: {
    key: "HERITAGE",
    methodology_en: "The Heritage Foundation's Index of Economic Freedom scores 184 economies from 0 to 100 (higher = freer) across 12 factors grouped into four pillars: rule of law (property rights, judicial effectiveness, government integrity), size of government (tax burden, public spending, fiscal health), regulatory efficiency (business, labor and monetary freedom) and open markets (trade, investment and financial freedom). It is the reference measure of the classical-liberal tradition on economic freedom, complementary to, and methodologically distinct from, the governance indices (WGI) and rule-of-law indices (WJP). Futuros displays the official scores published by Heritage for the region's 25 economies (full coverage, including Cuba), highlighting the monetary and financial axis, with a direct link to each figure's country page.",
    methodology_pt: "O Index of Economic Freedom da Heritage Foundation pontua 184 economias de 0 a 100 (maior = mais livre) em 12 fatores agrupados em quatro pilares: estado de direito (direitos de propriedade, eficácia judicial, integridade do governo), tamanho do governo (carga tributária, gasto público, saúde fiscal), eficiência regulatória (liberdade de empresa, trabalhista e monetária) e abertura de mercados (liberdade de comércio, investimento e financeira). É a medição de referência da tradição liberal-clássica sobre liberdade econômica, complementar, e metodologicamente distinta, aos índices de governança (WGI) e de estado de direito (WJP). A Futuros exibe as pontuações oficiais publicadas pela Heritage para as 25 economias da região (cobertura completa, incluída Cuba), destacando o eixo monetário e financeiro, com link direto para a ficha do país de cada cifra.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "IEF",
    full: "The Heritage Foundation · Index of Economic Freedom",
    agency: "The Heritage Foundation",
    jurisdiction: "Global",
    url_root: "https://www.heritage.org/index/",
    // Per-country Index of Economic Freedom page (deep-linked).
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const slug = iso3 ? HERITAGE_COUNTRY_SLUGS[iso3] : undefined;
      return slug
        ? `https://economicfreedom.heritage.org/pages/country-pages/${slug}.html`
        : "https://www.heritage.org/index/pages/all-country-scores";
    },
    cadence: "Anual.",
    methodology:
      "El Índice de Libertad Económica de la Heritage Foundation puntúa 184 economías de 0 a 100 (mayor = más libre) en 12 factores agrupados en cuatro pilares: Estado de derecho (derechos de propiedad, eficacia judicial, integridad del gobierno), tamaño del gobierno (carga fiscal, gasto público, salud fiscal), eficiencia regulatoria (libertad de empresa, laboral y monetaria) y apertura de mercados (libertad de comercio, inversión y financiera). Es la medición de referencia de la tradición liberal-clásica sobre libertad económica, complementaria, y metodológicamente distinta, a los índices de gobernanza (WGI) y estado de derecho (WJP). Futuros muestra las puntuaciones oficiales publicadas por Heritage para las 25 economías de la región (cobertura completa, incluida Cuba), destacando el eje monetario y financiero, con enlace directo a la ficha país de cada cifra.",
    tier: "primary",
    license: "cite-only",
  },
  BTI: {
    key: "BTI",
    methodology_en: "The Bertelsmann Transformation Index (BTI) assesses, every two years, the quality of democracy, the market economy and governance across 137 developing and transition countries, through country-by-country expert assessments calibrated regionally. It scores from 1 to 10 (higher = better). Futuros ingests the Democracy Status (electoral process, political participation, rule of law, institutional stability, political and social integration) and the Governance Index (steering capability, resource efficiency, consensus-building). A series is built from three biennial editions (2022, 2024, 2026). It complements the annual indices (V-Dem, IDEA) with a structured qualitative assessment. Coverage of 22 of the 25 countries (BTI does not assess Belize, Guyana or Suriname). Data under CC BY 4.0.",
    methodology_pt: "O Bertelsmann Transformation Index (BTI) avalia, a cada dois anos, a qualidade da democracia, da economia de mercado e da governança em 137 países em desenvolvimento e em transição, mediante avaliações de especialistas país por país calibradas regionalmente. Pontua de 1 a 10 (maior = melhor). A Futuros ingere o Status de Democracia (processo eleitoral, participação política, estado de direito, estabilidade institucional, integração política e social) e o Índice de Governança (capacidade de condução, gestão de recursos, formação de consensos). Constrói-se uma série com três edições bienais (2022, 2024, 2026). Complementa os índices anuais (V-Dem, IDEA) com uma avaliação qualitativa estruturada. Cobertura de 22 dos 25 países (o BTI não avalia Belize, Guiana nem Suriname). Dados sob licença CC BY 4.0.",
    cadence_en: "Biennial.",
    cadence_pt: "Bienal.",
    acronym: "BTI",
    full: "Bertelsmann Transformation Index",
    agency: "Fundación Bertelsmann (Bertelsmann Stiftung)",
    jurisdiction: "Global",
    url_root: "https://bti-project.org/en/data",
    // Per-country BTI report (ISO3-keyed, the scored country record).
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      return iso3
        ? `https://bti-project.org/en/reports/country-report/${iso3}`
        : "https://bti-project.org/en/data";
    },
    cadence: "Bienal.",
    methodology:
      "El Índice de Transformación de Bertelsmann (BTI) evalúa cada dos años la calidad de la democracia, la economía de mercado y la gobernanza en 137 países en desarrollo y en transición, mediante evaluaciones de expertos país por país calibradas regionalmente. Puntúa de 1 a 10 (mayor = mejor). Futuros ingiere el Estatus de Democracia (proceso electoral, participación política, estado de derecho, estabilidad institucional, integración política y social) y el Índice de Gobernanza (capacidad de conducción, gestión de recursos, formación de consensos). Se construye una serie con tres ediciones bienales (2022, 2024, 2026). Complementa los índices anuales (V-Dem, IDEA) con una evaluación cualitativa estructurada. Cobertura de 22 de los 25 países (BTI no evalúa Belice, Guyana ni Surinam). Datos bajo licencia CC BY 4.0.",
    tier: "primary",
    license: "cc-by",
  },
  VDEM: {
    key: "VDEM",
    methodology_en: "V-Dem (Varieties of Democracy) is the most detailed academic project for measuring democracy in the world: more than 4,000 experts code hundreds of indicators that are aggregated into indices ranging from 0 to 1 through a Bayesian measurement model that quantifies uncertainty. Futuros ingests three high-level indices: electoral democracy (polyarchy, v2x_polyarchy), liberal democracy (v2x_libdem, which adds checks and balances and minority protection) and rule of law (v2x_rule). They are the standard reference for comparing democratic quality over time; the long series (from 1900 for the region) make it possible to situate the current moment within each country's historical trajectory. Coverage of 24 of the 25 countries (V-Dem does not code Belize). Data for academic/non-commercial use with attribution.",
    methodology_pt: "O V-Dem (Varieties of Democracy) é o projeto acadêmico de medição da democracia mais detalhado do mundo: mais de 4.000 especialistas codificam centenas de indicadores que são agregados em índices de 0 a 1 por meio de um modelo de medição bayesiano que quantifica a incerteza. O Futuros ingere três índices de alto nível: democracia eleitoral (poliarquia, v2x_polyarchy), democracia liberal (v2x_libdem, que acrescenta contrapesos e proteção de minorias) e Estado de direito (v2x_rule). São a referência padrão para comparar a qualidade democrática ao longo do tempo; as séries longas (desde 1900 para a região) permitem situar o momento atual na trajetória histórica de cada país. Cobertura de 24 dos 25 países (o V-Dem não codifica Belize). Dados de uso acadêmico/não comercial com atribuição.",
    cadence_en: "Annual (version v16, data 1789–2024).",
    cadence_pt: "Anual (versão v16, dados 1789–2024).",
    acronym: "V-Dem",
    full: "V-Dem · Varieties of Democracy (Country-Year Core)",
    agency: "V-Dem Institute (Universidad de Gotemburgo)",
    jurisdiction: "Global",
    url_root: "https://www.v-dem.net/data/the-v-dem-dataset/",
    cadence: "Anual (versión v16, datos 1789–2024).",
    methodology:
      "V-Dem (Varieties of Democracy) es el proyecto académico de medición de la democracia más detallado del mundo: más de 4.000 expertos codifican cientos de indicadores que se agregan en índices de 0 a 1 mediante un modelo de medición bayesiano que cuantifica la incertidumbre. Futuros ingiere tres índices de alto nivel: democracia electoral (poliarquía, v2x_polyarchy), democracia liberal (v2x_libdem, que añade contrapesos y protección de minorías) y estado de derecho (v2x_rule). Son la referencia estándar para comparar la calidad democrática a lo largo del tiempo; las series largas (desde 1900 para la región) permiten ubicar el momento actual en la trayectoria histórica de cada país. Cobertura de 24 de los 25 países (V-Dem no codifica Belice). Datos de uso académico/no comercial con atribución.",
    tier: "primary",
    license: "non-commercial",
  },
  IDEA: {
    key: "IDEA",
    methodology_en: "The Global State of Democracy Indices from International IDEA measure four attributes (Representation, Rights, Rule of Law and Participation) based on more than 150 indicators from dozens of sources, with point estimates on a 0–1 scale (higher = better) and confidence bands, for 174 countries since 1975. Unlike single-brand indices, they are a multi-source composite with explicit credibility intervals. Futuros uses the point estimate (column *_est) of each attribute. Coverage of 24 of the 25 countries (Belize is not assessed). Data under CC BY 4.0.",
    methodology_pt: "Os Índices do Estado Global da Democracia da IDEA Internacional medem quatro atributos (Representação, Direitos, Estado de Direito e Participação) com base em mais de 150 indicadores de dezenas de fontes, com estimativas pontuais em escala 0–1 (maior = melhor) e bandas de confiança, para 174 países desde 1975. Ao contrário dos índices de marca única, são um composto multifonte com intervalos de credibilidade explícitos. O Futuros usa a estimativa pontual (coluna *_est) de cada atributo. Cobertura de 24 dos 25 países (Belize não é avaliado). Dados sob CC BY 4.0.",
    cadence_en: "Annual (published in June).",
    cadence_pt: "Anual (publicação em junho).",
    acronym: "International IDEA",
    full: "International IDEA · Global State of Democracy Indices",
    agency: "Instituto Internacional para la Democracia y la Asistencia Electoral (IDEA Internacional)",
    jurisdiction: "Global",
    url_root: "https://www.idea.int/gsod-indices/",
    cadence: "Anual (publicación en junio).",
    methodology:
      "Los Índices del Estado Global de la Democracia de IDEA Internacional miden cuatro atributos (Representación, Derechos, Estado de Derecho y Participación) a partir de más de 150 indicadores de decenas de fuentes, con estimaciones puntuales en escala 0–1 (mayor = mejor) y bandas de confianza, para 174 países desde 1975. A diferencia de los índices de marca única, son un compuesto multifuente con intervalos de credibilidad explícitos. Futuros usa la estimación puntual (columna *_est) de cada atributo. Cobertura de 24 de los 25 países (Belice no es evaluado). Datos bajo CC BY 4.0.",
    tier: "primary",
  },
  PTS: {
    key: "PTS",
    methodology_en: "The Political Terror Scale (PTS) codes the level of state-sponsored political violence and violations of physical integrity (executions, torture, disappearances and political imprisonment) on a scale from 1 (secure rule of law) to 5 (terror affecting the entire population). It has been built since 1976 through standardized coding of three independent sources: the annual reports of Amnesty International, Human Rights Watch and the U.S. Department of State. Futuros uses the Department of State score (PTS_S) for its complete coverage of the 25 countries. Data freely usable with citation.",
    methodology_pt: "A Escala de Terror Político (PTS) codifica o nível de violência política e de violações da integridade física patrocinadas pelo Estado (execuções, tortura, desaparecimentos e encarceramento político) em uma escala de 1 (Estado de direito seguro) a 5 (terror que afeta toda a população). É construída desde 1976 mediante codificação padronizada de três fontes independentes: os relatórios anuais da Amnesty International, da Human Rights Watch e do Departamento de Estado dos EUA. O Futuros usa a pontuação do Departamento de Estado (PTS_S) por sua cobertura completa dos 25 países. Dados de uso livre com citação.",
    cadence_en: "Annual.",
    cadence_pt: "Anual.",
    acronym: "PTS",
    full: "Political Terror Scale",
    agency: "Political Terror Scale Project (Univ. of North Carolina Asheville)",
    jurisdiction: "Global",
    url_root: "https://www.politicalterrorscale.org",
    cadence: "Anual.",
    methodology:
      "La Escala de Terror Político (PTS) codifica el nivel de violencia política y violaciones de la integridad física patrocinadas por el Estado (ejecuciones, tortura, desapariciones y encarcelamiento político) en una escala de 1 (Estado de derecho seguro) a 5 (terror que afecta a toda la población). Se construye desde 1976 mediante codificación estandarizada de tres fuentes independientes: los informes anuales de Amnistía Internacional, Human Rights Watch y el Departamento de Estado de EE.UU. Futuros usa el puntaje del Departamento de Estado (PTS_S) por su cobertura completa de los 25 países. Datos de uso libre con cita.",
    tier: "primary",
  },
} satisfies Pick<
  Record<SourceKey, SourceMeta>,
  | "WJP" | "IBP" | "OGP" | "HFI" | "RSF" | "HERITAGE" | "BTI" | "VDEM" | "IDEA" | "PTS"
>;
