/**
 * Indicator registry — per-indicator methodology layered on top of the source
 * registry. Where the source registry says "what's the WB", this registry says
 * "what's SP.DYN.LE00.IN, how is it built, what's its WB documentation URL".
 *
 * Coverage starts with the indicators that appear in the baked parameter
 * payloads (see public/data/parameter-cache/*). Unknown ids fall through to
 * the source-level methodology.
 */

export interface IndicatorMeta {
  id: string;            // matches Indicator.id in payloads (snake_case)
  wbCode?: string;       // canonical WB code (SP.DYN.LE00.IN)
  label: string;
  unit: string;
  definition: string;    // 50–120 words
  caveats?: string;
  label_en?: string;
  label_pt?: string;
  unit_en?: string;
  unit_pt?: string;
  definition_en?: string;
  definition_pt?: string;
  caveats_en?: string;
  caveats_pt?: string;
  doc_url?: string;
}

export const INDICATOR_REGISTRY: Record<string, IndicatorMeta> = {
  sp_dyn_le00_in: {
    id: "sp_dyn_le00_in",
    label_en:
      "Life expectancy at birth",
    label_pt:
      "Expectativa de vida ao nascer",
    unit_en:
      "years",
    unit_pt:
      "anos",
    definition_en:
      "Average number of years a newborn would live if the age-specific mortality rates observed in the reference year held constant throughout its life. Built from national life tables combining vital records, censuses and population projections. A synthetic outcome indicator: it simultaneously reflects nutrition, maternal and child health, control of communicable diseases and mortality from external causes.",
    definition_pt:
      "Número médio de anos que um recém-nascido viveria se as taxas de mortalidade por idade observadas no ano de referência se mantivessem constantes ao longo de toda a sua vida. Construída a partir de tábuas de vida nacionais que combinam registros vitais, censos e projeções populacionais. É um indicador de resultado sintético: reflete simultaneamente nutrição, saúde materno-infantil, controle de doenças transmissíveis e mortalidade por causas externas.",
    caveats_en:
      "In contexts of death under-registration (Haiti, parts of Central America), the reported value carries structural uncertainty greater than the nominal interval.",
    caveats_pt:
      "Em contextos de sub-registro de óbitos (Haiti, partes da América Central), o valor reportado tem incerteza estrutural maior que o intervalo nominal.",
    wbCode: "SP.DYN.LE00.IN",
    label: "Esperanza de vida al nacer",
    unit: "años",
    definition:
      "Promedio de años que viviría un recién nacido si las tasas de mortalidad por edad observadas en el año de referencia se mantuvieran constantes durante toda su vida. Construida desde tablas de vida nacionales que combinan registros vitales, censos y proyecciones poblacionales. Es un indicador de salida sintético: refleja simultáneamente nutrición, salud materno-infantil, control de enfermedades transmisibles y mortalidad por causas externas.",
    caveats:
      "En contextos de subregistro de muertes (Haití, partes de Centroamérica), el valor reportado tiene incertidumbre estructural mayor que el intervalo nominal.",
    doc_url: "https://datatopics.worldbank.org/world-development-indicators/themes/people.html",
  },
  sh_imm_idpt: {
    id: "sh_imm_idpt",
    label_en:
      "DTP3 coverage (12–23 months)",
    label_pt:
      "Cobertura DTP3 (12–23 meses)",
    unit_en:
      "%",
    unit_pt:
      "%",
    definition_en:
      "Percentage of children aged 12–23 months who received the three doses of the pentavalent vaccine (diphtheria + tetanus + pertussis + Hib + hepatitis B). It is the lead indicator of the primary immunization system's performance. Reported to WHO/UNICEF annually under the Joint Reporting Form (JRF). Sharp drops (>5pp) typically signal disruption of the cold chain, financing or territorial coverage.",
    definition_pt:
      "Percentual de crianças entre 12 e 23 meses que receberam as três doses da vacina pentavalente (difteria + tétano + coqueluche + Hib + hepatite B). É o indicador líder do funcionamento do sistema de imunização primário. Reportado à OMS/UNICEF anualmente pelo Joint Reporting Form (JRF). Quedas abruptas (>5pp) indicam tipicamente ruptura da cadeia de frio, do financiamento ou da cobertura territorial.",
    wbCode: "SH.IMM.IDPT",
    label: "Cobertura DTP3 (12-23 meses)",
    unit: "%",
    definition:
      "Porcentaje de niños entre 12 y 23 meses que recibieron las tres dosis de la vacuna pentavalente (difteria + tétanos + tos ferina + Hib + hepatitis B). Es el indicador líder de funcionamiento del sistema de inmunización primario. Se reporta a OMS/UNICEF anualmente bajo el JRF (Joint Reporting Form). Caídas abruptas (>5pp) indican típicamente disrupción de cadena de frío, financiamiento o cobertura territorial.",
    doc_url: "https://www.who.int/data/gho/data/indicators/indicator-details/GHO/diphtheria-tetanus-toxoid-and-pertussis-(dtp3)-immunization-coverage-among-1-year-olds-(-)",
  },
  sp_dyn_imrt_in: {
    id: "sp_dyn_imrt_in",
    label_en:
      "Infant mortality",
    label_pt:
      "Mortalidade infantil",
    unit_en:
      "deaths/1,000 live births",
    unit_pt:
      "mortes/1.000 nascidos vivos",
    definition_en:
      "Number of deaths of children under 1 year per 1,000 live births in the year. It is the indicator most sensitive to the performance of the primary health system and to social determinants (water, sanitation, maternal nutrition). UNICEF/IGME estimates the series with a Bayesian model over household surveys and vital statistics to smooth sampling error.",
    definition_pt:
      "Número de óbitos de menores de 1 ano por 1.000 nascidos vivos no ano. É o indicador mais sensível ao desempenho do sistema de saúde primário e a determinantes sociais (água, saneamento, nutrição materna). A UNICEF/IGME estima a série com um modelo bayesiano sobre pesquisas domiciliares e estatísticas vitais para suavizar erros de amostragem.",
    wbCode: "SP.DYN.IMRT.IN",
    label: "Mortalidad infantil",
    unit: "muertes/1 000 nacidos vivos",
    definition:
      "Número de muertes de menores de 1 año por cada 1 000 nacidos vivos en el año. Es el indicador más sensible al desempeño del sistema de salud primario y a determinantes sociales (agua, saneamiento, nutrición materna). UNICEF/IGME estima la serie con un modelo bayesiano sobre encuestas de hogares y estadísticas vitales para suavizar errores de muestreo.",
    doc_url: "https://childmortality.org",
  },
  sh_sta_mmrt: {
    id: "sh_sta_mmrt",
    label_en:
      "Maternal mortality",
    label_pt:
      "Mortalidade materna",
    unit_en:
      "deaths/100,000 live births",
    unit_pt:
      "mortes/100.000 nascidos vivos",
    definition_en:
      "Ratio of maternal deaths (during pregnancy, childbirth or 42 days postpartum, from related causes) per 100,000 live births. Modelled estimates (MMEIG), combining civil registries, household surveys and special studies. By construction, annual values have wide uncertainty intervals; use the trend, not the point.",
    definition_pt:
      "Razão de óbitos maternos (durante a gestação, o parto ou 42 dias pós-parto, por causas relacionadas) por 100.000 nascidos vivos. Estimativas modeladas (MMEIG) que combinam registros civis, pesquisas domiciliares e estudos especiais. Por construção, os valores anuais têm intervalos de incerteza amplos; usar a tendência, não o ponto.",
    wbCode: "SH.STA.MMRT",
    label: "Mortalidad materna",
    unit: "muertes/100 000 nacidos vivos",
    definition:
      "Razón de muertes maternas (durante embarazo, parto o 42 días post-parto, por causas relacionadas) por cada 100 000 nacidos vivos. Estimaciones modeladas (MMEIG) que combinan registros civiles, encuestas de hogares y estudios especiales. Por construcción, los valores anuales tienen intervalos de incertidumbre amplios; usar la tendencia, no el punto.",
    doc_url: "https://www.who.int/data/maternal-newborn-child-adolescent-ageing",
  },
  sh_dyn_mort: {
    id: "sh_dyn_mort",
    label_en:
      "Under-5 mortality",
    label_pt:
      "Mortalidade <5 anos",
    unit_en:
      "deaths/1,000 live births",
    unit_pt:
      "mortes/1.000 nascidos vivos",
    definition_en:
      "Probability (per thousand) of dying before age 5, given the year's age-specific mortality rates. Estimated by UN IGME. Together with infant mortality it defines the 'survival' component of the Human Development Index and is the most cross-country comparable indicator in child health.",
    definition_pt:
      "Probabilidade (por mil) de morrer antes dos 5 anos, dadas as taxas de mortalidade específicas por idade do ano. Estimada pelo UN IGME. Junto com a mortalidade infantil, define o componente 'sobrevivência' do Índice de Desenvolvimento Humano e é o indicador mais comparável entre países em saúde infantil.",
    wbCode: "SH.DYN.MORT",
    label: "Mortalidad <5 años",
    unit: "muertes/1 000 nacidos vivos",
    definition:
      "Probabilidad (por mil) de morir antes de cumplir 5 años, dadas las tasas de mortalidad específicas por edad del año. Estimada por UN IGME. Junto con la mortalidad infantil, define el componente 'supervivencia' del Índice de Desarrollo Humano y es el indicador más comparable cross-country en salud infantil.",
    doc_url: "https://childmortality.org",
  },
  sh_xpd_chex_gd_zs: {
    id: "sh_xpd_chex_gd_zs",
    label_en:
      "Current health expenditure (% GDP)",
    label_pt:
      "Gasto corrente em saúde (% PIB)",
    unit_en:
      "%",
    unit_pt:
      "%",
    definition_en:
      "Current health expenditure (public + private, excluding gross capital formation) as a percentage of GDP. Compiled by WHO from National Health Accounts. It captures the country's total effort but not its public/private composition nor its allocation between prevention and treatment.",
    definition_pt:
      "Gasto corrente em saúde (público + privado, sem formação bruta de capital) como percentual do PIB. Compilado pela OMS a partir das National Health Accounts. Capta o esforço total do país, mas não sua composição público/privada nem sua alocação entre prevenção e tratamento.",
    wbCode: "SH.XPD.CHEX.GD.ZS",
    label: "Gasto corriente en salud (% PIB)",
    unit: "%",
    definition:
      "Gasto corriente en salud (público + privado, sin formación bruta de capital) como porcentaje del PIB. Compilado por OMS desde National Health Accounts. Captura el esfuerzo total del país pero no su composición público/privado ni su asignación entre prevención y curación.",
    doc_url: "https://apps.who.int/nha/database",
  },
  sh_med_phys_zs: {
    id: "sh_med_phys_zs",
    label_en:
      "Physicians per 1,000 population",
    label_pt:
      "Médicos por 1.000 habitantes",
    unit_en:
      "/1,000 pop",
    unit_pt:
      "/1.000 hab",
    definition_en:
      "Number of general and specialist physicians per 1,000 population. Reported by the WHO Global Health Observatory. The series includes physicians in training when countries do not disaggregate them; compare across years with care when the national definition changes.",
    definition_pt:
      "Número de médicos gerais e especialistas por 1.000 habitantes. Reportado pelo WHO Global Health Observatory. A série inclui médicos em formação quando os países não os desagregam; comparar entre anos com cuidado quando a definição nacional muda.",
    wbCode: "SH.MED.PHYS.ZS",
    label: "Médicos por 1 000 habitantes",
    unit: "/1 000 hab",
    definition:
      "Número de médicos generales y especialistas por cada 1 000 habitantes. Reportado por OMS Global Health Observatory. La serie incluye médicos en formación cuando los países no los desagregan; comparar con cuidado entre años cuando cambia la definición nacional.",
    doc_url: "https://www.who.int/data/gho/data/indicators/indicator-details/GHO/medical-doctors-(per-10-000-population)",
  },
  sh_med_beds_zs: {
    id: "sh_med_beds_zs",
    label_en:
      "Hospital beds per 1,000 population",
    label_pt:
      "Leitos hospitalares por 1.000 habitantes",
    unit_en:
      "/1,000 pop",
    unit_pt:
      "/1.000 hab",
    definition_en:
      "Inpatient hospital beds (public + private) per 1,000 population. An indicator of installed capacity, not of utilization or quality. The declining trend in OECD countries reflects a shift toward outpatient surgery; in LATAM, low levels correlate with saturation during shocks (COVID-19).",
    definition_pt:
      "Leitos hospitalares de internação (públicos + privados) por 1.000 habitantes. Indicador de capacidade instalada, não de utilização nem de qualidade. A queda tendencial nos países da OCDE reflete o deslocamento para a cirurgia ambulatorial; na América Latina, níveis baixos correlacionam-se com saturação durante choques (COVID-19).",
    wbCode: "SH.MED.BEDS.ZS",
    label: "Camas hospitalarias por 1 000 habitantes",
    unit: "/1 000 hab",
    definition:
      "Camas hospitalarias inpatient (públicas + privadas) por cada 1 000 habitantes. Indicador de capacidad instalada, no de utilización ni de calidad. La caída tendencial en países OCDE refleja desplazamiento hacia cirugía ambulatoria; en LATAM, niveles bajos correlacionan con saturación durante shocks (COVID-19).",
    doc_url: "https://www.who.int/data/gho/data/indicators/indicator-details/GHO/hospital-beds-(per-10-000-population)",
  },
  ny_gdp_pcap_cd: {
    id: "ny_gdp_pcap_cd",
    label_en:
      "GDP per capita (current USD)",
    label_pt:
      "PIB per capita (USD correntes)",
    unit_en:
      "USD",
    unit_pt:
      "USD",
    definition_en:
      "Gross Domestic Product at market prices divided by mid-year population, expressed in current dollars (WB Atlas method). It is cross-country comparable but sensitive to the annual exchange rate; for within-country trends, prefer series in constant local currency.",
    definition_pt:
      "Produto Interno Bruto a preços de mercado dividido pela população de meio de ano, expresso em dólares correntes (método Atlas do Banco Mundial). É comparável entre países, mas sensível à taxa de câmbio anual; para tendências intrapaís, preferir séries em moeda local constante.",
    wbCode: "NY.GDP.PCAP.CD",
    label: "PIB per cápita (USD corrientes)",
    unit: "USD",
    definition:
      "Producto Interno Bruto a precios de mercado dividido por la población a mitad de año, expresado en dólares corrientes (Atlas method WB). Es comparable cross-country pero sensible al tipo de cambio anual; para tendencias intra-país, preferir series en moneda local constante.",
    doc_url: "https://datatopics.worldbank.org/world-development-indicators/the-world-by-income-and-region.html",
  },
  it_net_user_zs: {
    id: "it_net_user_zs",
    label_en:
      "Internet penetration",
    label_pt:
      "Penetração da internet",
    unit_en:
      "%",
    unit_pt:
      "%",
    definition_en:
      "Percentage of the population that used the internet (any device, any location) in the last 3 months. Compiled by ITU from national surveys. The definition does not distinguish intensity of use or connection quality: a country with heavy prepaid-mobile penetration can show high penetration and low effective connectivity.",
    definition_pt:
      "Percentual da população que usou a internet (qualquer dispositivo, qualquer local) nos últimos 3 meses. Compilado pela ITU a partir de pesquisas nacionais. A definição não distingue intensidade de uso nem qualidade de conexão: um país com muita penetração via celular pré-pago pode ter penetração alta e conectividade efetiva baixa.",
    wbCode: "IT.NET.USER.ZS",
    label: "Penetración de internet",
    unit: "%",
    definition:
      "Porcentaje de la población que usó internet (cualquier dispositivo, cualquier ubicación) en los últimos 3 meses. Compilado por ITU desde encuestas nacionales. La definición no distingue intensidad de uso ni calidad de conexión: un país con mucha penetración por celular pre-pago puede tener penetración alta y conectividad efectiva baja.",
    doc_url: "https://www.itu.int/en/ITU-D/Statistics/Pages/stat/default.aspx",
  },
  se_xpd_totl_gd_zs: {
    id: "se_xpd_totl_gd_zs",
    label_en:
      "Public expenditure on education (% GDP)",
    label_pt:
      "Gasto público em educação (% PIB)",
    unit_en:
      "%",
    unit_pt:
      "%",
    definition_en:
      "General government expenditure on education as a percentage of GDP. Compiled by UIS-UNESCO. It measures total effort, not allocation across levels nor spending efficiency. For comparisons, complement with spending per student in PPP.",
    definition_pt:
      "Gasto do governo geral em educação como percentual do PIB. Compilado pelo UIS-UNESCO. Mede o esforço total, não a alocação entre níveis nem a eficiência do gasto. Para comparações, complementar com o gasto por estudante em PPC.",
    wbCode: "SE.XPD.TOTL.GD.ZS",
    label: "Gasto público en educación (% PIB)",
    unit: "%",
    definition:
      "Gasto del gobierno general en educación como porcentaje del PIB. Compilado por UIS-UNESCO. Mide esfuerzo total, no asignación entre niveles ni eficiencia del gasto. Para comparaciones, complementar con gasto por estudiante PPP.",
    doc_url: "https://uis.unesco.org",
  },
  se_prm_cmpt_zs: {
    id: "se_prm_cmpt_zs",
    label_en:
      "Primary completion rate",
    label_pt:
      "Taxa de conclusão do ensino primário",
    unit_en:
      "%",
    unit_pt:
      "%",
    definition_en:
      "Students who completed primary school as a percentage of the population at the theoretical completion age. It can exceed 100% due to repeaters and late entry. UIS-UNESCO computes it from administrative school statistics.",
    definition_pt:
      "Estudantes que concluíram o ensino primário como percentual da população na idade teórica de conclusão. Pode superar 100% por repetentes e entrada tardia. O UIS-UNESCO calcula a partir de estatísticas administrativas escolares.",
    wbCode: "SE.PRM.CMPT.ZS",
    label: "Tasa de finalización primaria",
    unit: "%",
    definition:
      "Estudiantes que completaron primaria como porcentaje de la población en la edad teórica de finalización. Puede superar 100% por repetidores y entrada tardía. UIS-UNESCO calcula desde estadísticas administrativas escolares.",
    doc_url: "https://uis.unesco.org",
  },
  se_sec_enrr: {
    id: "se_sec_enrr",
    label_en:
      "Gross secondary enrolment",
    label_pt:
      "Matrícula bruta no ensino secundário",
    unit_en:
      "%",
    unit_pt:
      "%",
    definition_en:
      "Total secondary enrolment regardless of age, divided by the population at the level's theoretical age. The net rate (which excludes over-age students) is cleaner but less available.",
    definition_pt:
      "Matrícula total no ensino secundário independentemente da idade, dividida pela população na idade teórica do nível. A taxa líquida (que exclui a distorção idade-série) é mais limpa, porém menos disponível.",
    wbCode: "SE.SEC.ENRR",
    label: "Matrícula secundaria bruta",
    unit: "%",
    definition:
      "Matrícula total en secundaria sin importar edad, dividida por la población en la edad teórica del nivel. La tasa neta (que excluye sobre-edad) es más limpia pero menos disponible.",
    doc_url: "https://uis.unesco.org",
  },
  se_ter_enrr: {
    id: "se_ter_enrr",
    label_en:
      "Gross tertiary enrolment",
    label_pt:
      "Matrícula bruta no ensino superior",
    unit_en:
      "%",
    unit_pt:
      "%",
    definition_en:
      "Total enrolment in tertiary education (ISCED 5–8) divided by the theoretical five-year age population for the level (typically 18–22). Sensitive to the country's demographic structure.",
    definition_pt:
      "Matrícula total no ensino superior (ISCED 5–8) dividida pela população quinquenal teórica do nível (tipicamente 18–22). Sensível à estrutura demográfica do país.",
    wbCode: "SE.TER.ENRR",
    label: "Matrícula terciaria bruta",
    unit: "%",
    definition:
      "Matrícula total en educación terciaria (ISCED 5–8) dividida por la población quinquenal teórica del nivel (típicamente 18–22). Sensible a la estructura demográfica del país.",
    doc_url: "https://uis.unesco.org",
  },
  se_adt_litr_zs: {
    id: "se_adt_litr_zs",
    label_en:
      "Adult literacy rate",
    label_pt:
      "Taxa de alfabetização de adultos",
    unit_en:
      "%",
    unit_pt:
      "%",
    definition_en:
      "Percentage of people aged 15+ who can read and write, with understanding, a short simple statement about their everyday life. Reported by censuses and surveys. It is a floor; it does not measure functional literacy.",
    definition_pt:
      "Percentual de pessoas com 15 anos ou mais que conseguem ler e escrever, com compreensão, uma declaração curta e simples sobre sua vida cotidiana. Reportado por censos e pesquisas. É um piso; não mede alfabetização funcional.",
    wbCode: "SE.ADT.LITR.ZS",
    label: "Tasa de alfabetización adulta",
    unit: "%",
    definition:
      "Porcentaje de personas ≥15 años que pueden leer y escribir, con comprensión, una declaración corta y simple sobre su vida cotidiana. Reportado por censos y encuestas. Es un piso; no mide alfabetización funcional.",
    doc_url: "https://uis.unesco.org",
  },
  sp_pop_totl: {
    id: "sp_pop_totl",
    label_en:
      "Total population",
    label_pt:
      "População total",
    unit_en:
      "inhabitants",
    unit_pt:
      "habitantes",
    definition_en:
      "De facto resident population at mid-year. The World Bank reconciles censuses, civil registries and UN World Population Prospects projections. Annual figures are inter-census interpolations where applicable.",
    definition_pt:
      "População residente de fato no meio do ano. O Banco Mundial reconcilia censos, registros civis e projeções do UN World Population Prospects. As cifras anuais são interpolações intercensitárias quando aplicável.",
    wbCode: "SP.POP.TOTL",
    label: "Población total",
    unit: "habitantes",
    definition:
      "Población residente de facto a mitad de año. Banco Mundial reconcilia censos, registros civiles y proyecciones de UN World Population Prospects. Cifras anuales son interpolaciones entre censos cuando aplica.",
    doc_url: "https://population.un.org/wpp/",
  },

  // ── Governance / democracy / rule of law ──────────────────────────────
  // Feed the Índice de Resiliencia Democrática (/governance/observatorio).
  va_est: {
    id: "va_est",
    label_en:
      "Voice and accountability (WGI)",
    label_pt:
      "Voz e responsabilização (WGI)",
    unit_en:
      "index (−2.5 to 2.5)",
    unit_pt:
      "índice (−2,5 a 2,5)",
    definition_en:
      "Estimate of the 'Voice & Accountability' component of the World Bank's Worldwide Governance Indicators: it measures the extent to which citizens can participate in selecting their government, plus freedom of expression, association and the press. Built with an Unobserved Components Model aggregating ~35 sources (household and firm surveys, NGOs, commercial risk providers, the public sector) onto a standard normal scale.",
    definition_pt:
      "Estimativa do componente 'Voice & Accountability' dos Worldwide Governance Indicators do Banco Mundial: mede em que medida os cidadãos podem participar da escolha de seu governo, além da liberdade de expressão, de associação e de imprensa. Construído com um Modelo de Componentes Não Observados que agrega ~35 fontes (pesquisas domiciliares e empresariais, ONGs, provedores comerciais de risco, setor público) em uma escala normal padrão.",
    caveats_en:
      "Relative scale re-anchored each year: a country can fall in the ranking without its absolute value changing. Confidence intervals are wide; read the trend, not the point.",
    caveats_pt:
      "Escala relativa reancorada a cada ano: um país pode cair no ranking sem que seu valor absoluto mude. Os intervalos de confiança são amplos; ler a tendência, não o ponto.",
    wbCode: "VA.EST",
    label: "Voz y rendición de cuentas (WGI)",
    unit: "índice (−2.5 a 2.5)",
    definition:
      "Estimación del componente 'Voice & Accountability' de los Worldwide Governance Indicators del Banco Mundial: mide en qué medida los ciudadanos pueden participar en la elección de su gobierno, más libertad de expresión, de asociación y de prensa. Se construye con un Modelo de Componentes No Observados que agrega ~35 fuentes (encuestas de hogares y empresas, ONG, proveedores comerciales de riesgo, sector público) a una escala normal estándar.",
    caveats:
      "Escala relativa reanclada cada año: un país puede caer en el ranking sin que su valor absoluto cambie. Los intervalos de confianza son amplios; leer la tendencia, no el punto.",
    doc_url: "https://www.worldbank.org/en/publication/worldwide-governance-indicators",
  },
  pv_est: {
    id: "pv_est",
    label_en:
      "Political stability and absence of violence (WGI)",
    label_pt:
      "Estabilidade política e ausência de violência (WGI)",
    unit_en:
      "index (−2.5 to 2.5)",
    unit_pt:
      "índice (−2,5 a 2,5)",
    definition_en:
      "WGI component measuring the perceived likelihood of political instability and/or politically motivated violence, including terrorism. It aggregates survey sources and risk assessments through the World Bank's Unobserved Components Model.",
    definition_pt:
      "Componente WGI que mede a percepção da probabilidade de instabilidade política e/ou violência por motivos políticos, incluído o terrorismo. Agrega fontes de pesquisas e avaliações de risco por meio do Modelo de Componentes Não Observados do Banco Mundial.",
    wbCode: "PV.EST",
    label: "Estabilidad política y ausencia de violencia (WGI)",
    unit: "índice (−2.5 a 2.5)",
    definition:
      "Componente WGI que mide la percepción de probabilidad de inestabilidad política y/o violencia por motivos políticos, incluido el terrorismo. Agrega fuentes de encuestas y evaluaciones de riesgo mediante el Modelo de Componentes No Observados del Banco Mundial.",
    doc_url: "https://www.worldbank.org/en/publication/worldwide-governance-indicators",
  },
  ge_est: {
    id: "ge_est",
    label_en:
      "Government effectiveness (WGI)",
    label_pt:
      "Efetividade governamental (WGI)",
    unit_en:
      "index (−2.5 to 2.5)",
    unit_pt:
      "índice (−2,5 a 2,5)",
    definition_en:
      "WGI component on the quality of public services and the civil service, their independence from political pressure, and the credibility of the government's commitment to its policies. A proxy for state capacity rather than form of government.",
    definition_pt:
      "Componente WGI sobre a qualidade dos serviços públicos e da função pública, sua independência de pressões políticas e a credibilidade do compromisso do governo com suas políticas. Um proxy de capacidade estatal, mais do que de forma de governo.",
    wbCode: "GE.EST",
    label: "Efectividad gubernamental (WGI)",
    unit: "índice (−2.5 a 2.5)",
    definition:
      "Componente WGI sobre la calidad de los servicios públicos y la función pública, su independencia de presiones políticas, y la credibilidad del compromiso del gobierno con sus políticas. Un proxy de capacidad estatal más que de forma de gobierno.",
    doc_url: "https://www.worldbank.org/en/publication/worldwide-governance-indicators",
  },
  rq_est: {
    id: "rq_est",
    label_en:
      "Regulatory quality (WGI)",
    label_pt:
      "Qualidade regulatória (WGI)",
    unit_en:
      "index (−2.5 to 2.5)",
    unit_pt:
      "índice (−2,5 a 2,5)",
    definition_en:
      "WGI component on the government's ability to formulate and implement sound policies and regulations that enable and promote private-sector development. Central to reading regulatory capture and economic freedom.",
    definition_pt:
      "Componente WGI sobre a capacidade do governo de formular e implementar políticas e regulações sólidas que permitam e promovam o desenvolvimento do setor privado. Central para a leitura de captura regulatória e liberdade econômica.",
    wbCode: "RQ.EST",
    label: "Calidad regulatoria (WGI)",
    unit: "índice (−2.5 a 2.5)",
    definition:
      "Componente WGI sobre la capacidad del gobierno de formular e implementar políticas y regulaciones sólidas que permitan y promuevan el desarrollo del sector privado. Central para la lectura de captura regulatoria y libertad económica.",
    doc_url: "https://www.worldbank.org/en/publication/worldwide-governance-indicators",
  },
  rl_est: {
    id: "rl_est",
    label_en:
      "Rule of law (WGI)",
    label_pt:
      "Estado de direito (WGI)",
    unit_en:
      "index (−2.5 to 2.5)",
    unit_pt:
      "índice (−2,5 a 2,5)",
    definition_en:
      "WGI component on the extent to which agents have confidence in and abide by the rules of society: quality of contract enforcement, property rights, the police and the courts, and the likelihood of crime and violence. It is the World Bank's synthetic reading of the 'rule of law'.",
    definition_pt:
      "Componente WGI sobre em que medida os agentes confiam e respeitam as regras da sociedade: qualidade do cumprimento de contratos, direitos de propriedade, polícia e tribunais, e probabilidade de crime e violência. É a leitura sintética de 'império da lei' do Banco Mundial.",
    wbCode: "RL.EST",
    label: "Estado de derecho (WGI)",
    unit: "índice (−2.5 a 2.5)",
    definition:
      "Componente WGI sobre en qué medida los agentes confían y respetan las reglas de la sociedad: calidad del cumplimiento de contratos, derechos de propiedad, policía y tribunales, y probabilidad de crimen y violencia. Es la lectura sintética de 'imperio de la ley' del Banco Mundial.",
    doc_url: "https://www.worldbank.org/en/publication/worldwide-governance-indicators",
  },
  cc_est: {
    id: "cc_est",
    label_en:
      "Control of corruption (WGI)",
    label_pt:
      "Controle da corrupção (WGI)",
    unit_en:
      "index (−2.5 to 2.5)",
    unit_pt:
      "índice (−2,5 a 2,5)",
    definition_en:
      "WGI component on the extent to which public power is exercised for private gain, including petty and grand forms of corruption and the 'capture' of the state by elites and private interests. It complements Transparency International's CPI with a distinct multi-source aggregation.",
    definition_pt:
      "Componente WGI sobre em que medida o poder público é exercido para benefício privado, incluídas formas menores e maiores de corrupção e a 'captura' do Estado por elites e interesses privados. Complementa o CPI da Transparency International com uma agregação multifonte distinta.",
    wbCode: "CC.EST",
    label: "Control de la corrupción (WGI)",
    unit: "índice (−2.5 a 2.5)",
    definition:
      "Componente WGI sobre en qué medida el poder público se ejerce para beneficio privado, incluidas formas menores y mayores de corrupción y la 'captura' del Estado por élites e intereses privados. Complementa al CPI de Transparency International con una agregación multi-fuente distinta.",
    doc_url: "https://www.worldbank.org/en/publication/worldwide-governance-indicators",
  },
  ticpi_score: {
    id: "ticpi_score",
    label_en:
      "Corruption Perceptions Index (CPI)",
    label_pt:
      "Índice de Percepção da Corrupção (CPI)",
    unit_en:
      "0 (corrupt) – 100 (clean)",
    unit_pt:
      "0 (corrupto) – 100 (íntegro)",
    definition_en:
      "Transparency International's flagship index of perceived public-sector corruption, composed of at least 3 of 13 data sources from independent institutions (World Bank, WEF, country risk assessments, expert surveys). Standardized to a fixed reference year (2012), which makes it comparable from 2012 onward.",
    definition_pt:
      "Índice principal da Transparency International sobre corrupção percebida no setor público, composto por ao menos 3 de 13 fontes de dados de instituições independentes (Banco Mundial, WEF, avaliações de risco-país, pesquisas com especialistas). Padronizado a um ano de referência fixo (2012), o que o torna comparável de 2012 em diante.",
    caveats_en:
      "It measures perception, not direct incidence. Series before 2012 used a 0–10 scale and are not comparable. CC BY 4.0 license.",
    caveats_pt:
      "Mede percepção, não incidência direta. Séries anteriores a 2012 usavam escala 0–10 e não são comparáveis. Licença CC BY 4.0.",
    label: "Índice de Percepción de la Corrupción (CPI)",
    unit: "0 (corrupto) – 100 (íntegro)",
    definition:
      "Índice insignia de Transparency International sobre corrupción percibida en el sector público, compuesto por al menos 3 de 13 fuentes de datos de instituciones independientes (Banco Mundial, WEF, evaluaciones de riesgo país, encuestas a expertos). Estandarizado a un año de referencia fijo (2012), lo que lo hace comparable de 2012 en adelante.",
    caveats:
      "Mide percepción, no incidencia directa. Series anteriores a 2012 usaban escala 0–10 y no son comparables. Licencia CC BY 4.0.",
    doc_url: "https://www.transparency.org/en/cpi",
  },
  vdem_electoral_democracy: {
    id: "vdem_electoral_democracy",
    label_en:
      "Electoral democracy (V-Dem, polyarchy)",
    label_pt:
      "Democracia eleitoral (V-Dem, poliarquia)",
    unit_en:
      "0 – 1",
    unit_pt:
      "0 – 1",
    definition_en:
      "Varieties of Democracy's electoral democracy index (v2x_polyarchy): it measures the degree to which Dahl's ideal of polyarchy is achieved, covering suffrage, clean elections, elected offices, freedom of expression, alternative sources of information and freedom of association. Coded by ~3,700 country experts and converted to an interval scale via a Bayesian Item Response Theory model that models each coder's reliability and returns confidence intervals.",
    definition_pt:
      "Índice de democracia eleitoral (v2x_polyarchy) do Varieties of Democracy: mede o grau em que se alcança o ideal de poliarquia de Dahl, abrangendo sufrágio, eleições limpas, cargos eletivos, liberdade de expressão, fontes alternativas de informação e liberdade de associação. Codificado por ~3.700 especialistas por país e convertido em escala intervalar por um modelo bayesiano de Teoria de Resposta ao Item que modela a confiabilidade de cada codificador e devolve intervalos de confiança.",
    label: "Democracia electoral (V-Dem, poliarquía)",
    unit: "0 – 1",
    definition:
      "Índice de democracia electoral (v2x_polyarchy) de Varieties of Democracy: mide el grado en que se alcanza el ideal de poliarquía de Dahl, abarcando sufragio, elecciones limpias, cargos electivos, libertad de expresión, fuentes alternativas de información y libertad de asociación. Codificado por ~3 700 expertos país y convertido a escala interval mediante un modelo bayesiano de Teoría de Respuesta al Ítem que modela la fiabilidad de cada codificador y devuelve intervalos de confianza.",
    doc_url: "https://www.v-dem.net/documents/",
  },
  vdem_liberal_democracy: {
    id: "vdem_liberal_democracy",
    label_en:
      "Liberal democracy (V-Dem)",
    label_pt:
      "Democracia liberal (V-Dem)",
    unit_en:
      "0 – 1",
    unit_pt:
      "0 – 1",
    definition_en:
      "V-Dem's liberal democracy index (v2x_libdem): it starts from electoral democracy and adds the liberal component, namely protection of individual and minority liberties against the state and the majority, equality before the law, and effective limits on the executive (separation of powers, judicial independence, a legislature able to check power). It is the reading most aligned with the limited-government tradition.",
    definition_pt:
      "Índice de democracia liberal (v2x_libdem) do V-Dem: parte da democracia eleitoral e acrescenta o componente liberal, isto é, proteção das liberdades individuais e das minorias frente ao Estado e à maioria, igualdade perante a lei e limites efetivos ao Executivo (separação de poderes, independência judicial, legislativo com capacidade de controle). É a leitura mais alinhada à tradição de governo limitado.",
    label: "Democracia liberal (V-Dem)",
    unit: "0 – 1",
    definition:
      "Índice de democracia liberal (v2x_libdem) de V-Dem: parte de la democracia electoral y añade el componente liberal, es decir, protección de libertades individuales y de minorías frente al Estado y la mayoría, igualdad ante la ley y límites efectivos al Ejecutivo (separación de poderes, independencia judicial, legislativo con capacidad de control). Es la lectura más alineada con la tradición de gobierno limitado.",
    doc_url: "https://www.v-dem.net/documents/",
  },
  vdem_rule_of_law: {
    id: "vdem_rule_of_law",
    label_en:
      "Rule of law (V-Dem)",
    label_pt:
      "Estado de direito (V-Dem)",
    unit_en:
      "0 – 1",
    unit_pt:
      "0 – 1",
    definition_en:
      "V-Dem's rule of law index (v2x_rule): the extent to which laws are applied transparently, independently, predictably, impartially and equally, and the extent to which officials' actions abide by the law. Composed of indicators of executive compliance with the law, judicial and administrative corruption, and access to justice.",
    definition_pt:
      "Índice de império da lei (v2x_rule) do V-Dem: em que medida as leis são aplicadas de forma transparente, independente, previsível, imparcial e igualitária, e em que medida as ações dos funcionários respeitam a lei. Composto por indicadores de cumprimento da lei pelo Executivo, corrupção judicial e administrativa, e acesso à justiça.",
    label: "Estado de derecho (V-Dem)",
    unit: "0 – 1",
    definition:
      "Índice de imperio de la ley (v2x_rule) de V-Dem: en qué medida las leyes se aplican de forma transparente, independiente, predecible, imparcial y por igual, y en qué medida las acciones de los funcionarios se apegan a la ley. Compuesto por indicadores de cumplimiento de la ley por el Ejecutivo, corrupción judicial y administrativa, y acceso a la justicia.",
    doc_url: "https://www.v-dem.net/documents/",
  },
  wjp_rol_overall: {
    id: "wjp_rol_overall",
    label_en:
      "Rule of Law Index (WJP, overall)",
    label_pt:
      "Índice de Estado de Direito (WJP, geral)",
    unit_en:
      "0 – 1",
    unit_pt:
      "0 – 1",
    definition_en:
      "Overall score of the World Justice Project's Rule of Law Index, the only major index built on original primary data: a general-population survey (~1,000 representative households per country) plus questionnaires to local legal experts. It averages 8 factors: constraints on government powers, absence of corruption, open government, fundamental rights, order and security, regulatory enforcement, civil justice and criminal justice.",
    definition_pt:
      "Pontuação geral do Rule of Law Index do World Justice Project, único índice de grande porte construído sobre dados primários originais: pesquisa com a população geral (~1.000 domicílios representativos por país) mais questionários a especialistas jurídicos locais. Faz a média de 8 fatores: limites ao poder governamental, ausência de corrupção, governo aberto, direitos fundamentais, ordem e segurança, cumprimento regulatório, justiça civil e justiça penal.",
    caveats_en:
      "It measures the rule of law as experienced (bribery, judicial delay), not just perception. worldjusticeproject.org blocks automated downloads (Akamai).",
    caveats_pt:
      "Mede o Estado de direito tal como é vivido (suborno, demora judicial), não apenas a percepção. worldjusticeproject.org bloqueia o download automatizado (Akamai).",
    label: "Índice de Estado de Derecho (WJP, general)",
    unit: "0 – 1",
    definition:
      "Puntuación general del Rule of Law Index del World Justice Project, único índice mayor construido sobre datos primarios originales: encuesta a población general (~1 000 hogares representativos por país) más cuestionarios a expertos jurídicos locales. Promedia 8 factores: límites al poder gubernamental, ausencia de corrupción, gobierno abierto, derechos fundamentales, orden y seguridad, cumplimiento regulatorio, justicia civil y justicia penal.",
    caveats:
      "Mide el Estado de derecho tal como se experimenta (soborno, demora judicial), no sólo la percepción. worldjusticeproject.org bloquea la descarga automatizada (Akamai).",
    doc_url: "https://worldjusticeproject.org/rule-of-law-index/",
  },
  wjp_factor1_constraints_on_gov: {
    id: "wjp_factor1_constraints_on_gov",
    label_en:
      "Constraints on government powers (WJP, factor 1)",
    label_pt:
      "Limites ao poder governamental (WJP, fator 1)",
    unit_en:
      "0 – 1",
    unit_pt:
      "0 – 1",
    definition_en:
      "WJP Factor 1: the extent to which those who govern are subject to limits, whether by the legislature, by the judiciary, by independent audit and review, by sanction for official misconduct, or by a non-violent transfer of power. It is the most direct empirical reading of separation of powers and checks and balances.",
    definition_pt:
      "Fator 1 do WJP: em que medida quem governa está sujeito a limites, seja pelo legislativo, pela justiça, por auditoria e controle independentes, por sanção à má conduta de funcionários, ou por uma transição não violenta do poder. É a leitura empírica mais direta da separação de poderes e dos freios e contrapesos.",
    label: "Límites al poder gubernamental (WJP, factor 1)",
    unit: "0 – 1",
    definition:
      "Factor 1 del WJP: en qué medida quienes gobiernan están sujetos a límites, ya sea por el legislativo, por la justicia, por auditoría y control independiente, por sanción a la falta de conducta de funcionarios, o por una transición no violenta del poder. Es la lectura empírica más directa de separación de poderes y frenos y contrapesos.",
    doc_url: "https://worldjusticeproject.org/rule-of-law-index/",
  },
  wjp_factor8_criminal_justice: {
    id: "wjp_factor8_criminal_justice",
    label_en:
      "Criminal justice (WJP, factor 8)",
    label_pt:
      "Justiça penal (WJP, fator 8)",
    unit_en:
      "0 – 1",
    unit_pt:
      "0 – 1",
    definition_en:
      "WJP Factor 8: the effectiveness and impartiality of the criminal justice system, covering investigation, timely adjudication, a correctional system that reduces criminal behavior, impartiality, absence of corruption, and respect for due process and the rights of the accused.",
    definition_pt:
      "Fator 8 do WJP: efetividade e imparcialidade do sistema de justiça penal, abrangendo investigação, julgamento tempestivo, sistema prisional que reduz a conduta criminosa, imparcialidade, ausência de corrupção, e respeito ao devido processo e aos direitos do acusado.",
    label: "Justicia penal (WJP, factor 8)",
    unit: "0 – 1",
    definition:
      "Factor 8 del WJP: efectividad e imparcialidad del sistema de justicia penal, que abarca investigación, adjudicación oportuna, sistema penitenciario que reduce conducta criminal, imparcialidad, ausencia de corrupción, y respeto al debido proceso y a los derechos del acusado.",
    doc_url: "https://worldjusticeproject.org/rule-of-law-index/",
  },
  idea_gsod_rule_law: {
    id: "idea_gsod_rule_law",
    label_en:
      "Rule of law (IDEA GSoD)",
    label_pt:
      "Estado de direito (IDEA GSoD)",
    unit_en:
      "0 – 1",
    unit_pt:
      "0 – 1",
    definition_en:
      "The 'Rule of Law' category of International IDEA's Global State of Democracy Indices: access to justice, judicial independence, absence of corruption and predictability of law enforcement. Composed largely from V-Dem plus IDEA's own coding; coverage since 1975.",
    definition_pt:
      "Categoria 'Rule of Law' dos Global State of Democracy Indices do International IDEA: acesso à justiça, independência judicial, ausência de corrupção e previsibilidade do cumprimento da lei. Composta em boa parte a partir do V-Dem mais codificação própria; cobertura desde 1975.",
    label: "Estado de derecho (IDEA GSoD)",
    unit: "0 – 1",
    definition:
      "Categoría 'Rule of Law' de los Global State of Democracy Indices de International IDEA: acceso a la justicia, independencia judicial, ausencia de corrupción y previsibilidad del cumplimiento de la ley. Compuesto en buena parte a partir de V-Dem más codificación propia; cobertura desde 1975.",
    doc_url: "https://www.idea.int/democracytracker/gsod-indices",
  },
  idea_gsod_representation: {
    id: "idea_gsod_representation",
    label_en:
      "Representation (IDEA GSoD)",
    label_pt:
      "Representação (IDEA GSoD)",
    unit_en:
      "0 – 1",
    unit_pt:
      "0 – 1",
    definition_en:
      "The 'Representation' category of International IDEA's GSoD Indices: credible elections, effective suffrage, free parties, elected local government and social groups with access to power. A reading of electoral integrity and the system's representativeness.",
    definition_pt:
      "Categoria 'Representation' dos GSoD Indices do International IDEA: eleições críveis, sufrágio efetivo, partidos livres, governo local eleito e grupos sociais com acesso ao poder. Leitura da integridade eleitoral e da representatividade do sistema.",
    label: "Representación (IDEA GSoD)",
    unit: "0 – 1",
    definition:
      "Categoría 'Representation' de los GSoD Indices de International IDEA: elecciones creíbles, sufragio efectivo, partidos libres, gobierno local electo y grupos sociales con acceso al poder. Lectura de integridad electoral y representatividad del sistema.",
    doc_url: "https://www.idea.int/democracytracker/gsod-indices",
  },
  idea_gsod_rights: {
    id: "idea_gsod_rights",
    label_en:
      "Rights (IDEA GSoD)",
    label_pt:
      "Direitos (IDEA GSoD)",
    unit_en:
      "0 – 1",
    unit_pt:
      "0 – 1",
    definition_en:
      "The 'Rights' category of International IDEA's GSoD Indices: civil liberties, freedom of expression and of the press, equal access, freedom of association and assembly, and basic welfare. The individual-rights component of democratic resilience.",
    definition_pt:
      "Categoria 'Rights' dos GSoD Indices do International IDEA: liberdades civis, liberdade de expressão e de imprensa, acesso igualitário, liberdade de associação e reunião, e bem-estar básico. Componente de direitos individuais da resiliência democrática.",
    label: "Derechos (IDEA GSoD)",
    unit: "0 – 1",
    definition:
      "Categoría 'Rights' de los GSoD Indices de International IDEA: libertades civiles, libertad de expresión y de prensa, igualdad de acceso, libertad de asociación y reunión, y bienestar básico. Componente de derechos individuales de la resiliencia democrática.",
    doc_url: "https://www.idea.int/democracytracker/gsod-indices",
  },
  bti_democracy_status: {
    id: "bti_democracy_status",
    label_en:
      "Democracy status (BTI)",
    label_pt:
      "Status democrático (BTI)",
    unit_en:
      "1 – 10",
    unit_pt:
      "1 – 10",
    definition_en:
      "The Political Transformation Status Index of the Bertelsmann Transformation Index: it assesses stateness, political participation, rule of law, stability of democratic institutions, and political and social integration. A biennial expert assessment with a long-form country report backing each score.",
    definition_pt:
      "Índice de Status de Transformação Política do Bertelsmann Transformation Index: avalia 'stateness', participação política, Estado de direito, estabilidade das instituições democráticas e integração política e social. Avaliação especialista bienal, com relatório-país de forma longa que respalda cada pontuação.",
    caveats_en:
      "It does not cover Guyana or Suriname (transformation-country rule). Biennial periodicity.",
    caveats_pt:
      "Não cobre Guiana nem Suriname (regra de países em transformação). Periodicidade bienal.",
    label: "Estatus democrático (BTI)",
    unit: "1 – 10",
    definition:
      "Índice de Estatus de Transformación Política del Bertelsmann Transformation Index: evalúa 'stateness', participación política, Estado de derecho, estabilidad de instituciones democráticas e integración política y social. Evaluación experta bienal con informe país de forma larga que respalda cada puntuación.",
    caveats: "No cubre Guyana ni Surinam (regla de países en transformación). Periodicidad bienal.",
    doc_url: "https://bti-project.org/en/",
  },
  bti_governance_index: {
    id: "bti_governance_index",
    label_en:
      "Governance index (BTI)",
    label_pt:
      "Índice de governança (BTI)",
    unit_en:
      "1 – 10",
    unit_pt:
      "1 – 10",
    definition_en:
      "The BTI Governance Index: political steering capacity, covering level of difficulty, steering capability, efficient use of resources, consensus-building and international cooperation. It measures the quality of the political management with which the transformation is conducted.",
    definition_pt:
      "Índice de Governança do BTI: capacidade de condução política, abrangendo nível de dificuldade, capacidade de direção, uso eficiente de recursos, construção de consenso e cooperação internacional. Mede a qualidade da gestão política com que se conduz a transformação.",
    label: "Índice de gobernanza (BTI)",
    unit: "1 – 10",
    definition:
      "Índice de Gobernanza del BTI: capacidad de conducción política, que abarca nivel de dificultad, capacidad de dirección, uso eficiente de recursos, construcción de consenso y cooperación internacional. Mide la calidad del management político con que se conduce la transformación.",
    doc_url: "https://bti-project.org/en/",
  },
  owid_political_regime: {
    id: "owid_political_regime",
    label_en:
      "Political regime (OWID / V-Dem RoW)",
    label_pt:
      "Regime político (OWID / V-Dem RoW)",
    unit_en:
      "0 closed autocracy – 3 liberal democracy",
    unit_pt:
      "0 autocracia fechada – 3 democracia liberal",
    definition_en:
      "The 'Regimes of the World' classification (Lührmann et al., based on V-Dem) republished by Our World in Data: 0 closed autocracy, 1 electoral autocracy, 2 electoral democracy, 3 liberal democracy. It offers a legible categorical typology alongside the continuous indices. CC BY license.",
    definition_pt:
      "Classificação 'Regimes of the World' (Lührmann et al., baseada no V-Dem) republicada pelo Our World in Data: 0 autocracia fechada, 1 autocracia eleitoral, 2 democracia eleitoral, 3 democracia liberal. Oferece uma tipologia categórica legível ao lado dos índices contínuos. Licença CC BY.",
    label: "Régimen político (OWID / V-Dem RoW)",
    unit: "0 autocracia cerrada – 3 democracia liberal",
    definition:
      "Clasificación 'Regimes of the World' (Lührmann et al., basada en V-Dem) republicada por Our World in Data: 0 autocracia cerrada, 1 autocracia electoral, 2 democracia electoral, 3 democracia liberal. Ofrece una tipología categórica legible junto a los índices continuos. Licencia CC BY.",
    doc_url: "https://ourworldindata.org/democracy",
  },
  owid_corruption_vdem: {
    id: "owid_corruption_vdem",
    label_en:
      "Political corruption (V-Dem, via OWID)",
    label_pt:
      "Corrupção política (V-Dem, via OWID)",
    unit_en:
      "0 (less) – 1 (more corruption)",
    unit_pt:
      "0 (menos) – 1 (mais corrupção)",
    definition_en:
      "V-Dem's political corruption index republished by Our World in Data: the average of corruption in the executive, legislative and judicial branches and in the public and private sectors. Inverted direction: higher values mean MORE corruption (in the IRD it is inverted so that it scores integrity).",
    definition_pt:
      "Índice de corrupção política do V-Dem republicado pelo Our World in Data: média da corrupção nos poderes executivo, legislativo e judiciário e nos setores público e privado. Direção invertida: valores mais altos significam MAIS corrupção (no IRD é invertido para que pontue integridade).",
    label: "Corrupción política (V-Dem, vía OWID)",
    unit: "0 (menos) – 1 (más corrupción)",
    definition:
      "Índice de corrupción política de V-Dem republicado por Our World in Data: promedio de corrupción en los poderes ejecutivo, legislativo y judicial, y en los sectores público y privado. Dirección invertida: valores más altos significan MÁS corrupción (en el IRD se invierte para que puntúe integridad).",
    doc_url: "https://ourworldindata.org/corruption",
  },
};

/**
 * Resolve an Indicator.id (or a WB-style citation id like
 * "wb-sp-dyn-le00-in-mex-2024") back to an indicator metadata record.
 */
export function resolveIndicator(id: string | undefined): IndicatorMeta | undefined {
  if (!id) return undefined;
  // Direct hit on payload-style id
  if (INDICATOR_REGISTRY[id]) return INDICATOR_REGISTRY[id];

  // citation-id style: strip leading "wb-" and trailing "-iso(-year)?"
  const m = id.toLowerCase().match(/^wb-([a-z0-9-]+?)(?:-[a-z]{3,5})?(?:-\d{4})?$/);
  if (!m) return undefined;
  const candidate = m[1].replaceAll("-", "_");
  return INDICATOR_REGISTRY[candidate];
}
