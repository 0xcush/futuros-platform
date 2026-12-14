/**
 * WorldMonitor-inspired situational-awareness sources (conflict, disasters,
 * food, energy, sanctions, connectivity).
 */
import type { SourceKey, SourceMeta } from "../source-registry";
import { ISO3_TO_ISO2_WB, parseMultiId } from "./helpers";

export const SITUATIONAL_AWARENESS_SOURCES = {
  UCDP: {
    key: "UCDP",
    methodology_en: "The Uppsala Conflict Data Program (UCDP) is the most widely used academic record of organized violence in the world. Its Georeferenced Event Dataset (GED) codes each lethal event with date, location and estimated deaths based on press sources and verified reports, classifying it into three types: state violence (battle-related), non-state (e.g. between criminal groups) and one-sided (against civilians). Futuros ingests the total deaths from organized violence (the sum of the best estimates across the three types) and the number of events per country-year, because in Latin America violence is predominantly criminal/non-state and a 'battle-related'-only metric would gravely underestimate the phenomenon. A country-year with no recorded events is a true zero, not a missing value. Coverage 1989–2025; data under CC BY 4.0 license.",
    methodology_pt: "O Uppsala Conflict Data Program (UCDP) é o registro acadêmico de violência organizada mais usado do mundo. Seu Georeferenced Event Dataset (GED) codifica cada evento letal com data, localização e estimativa de mortes a partir de fontes de imprensa e relatórios verificados, classificando-o em três tipos: violência estatal (battle-related), não estatal (por exemplo, entre grupos criminosos) e unilateral (contra civis). O Futuros ingere o total de mortes por violência organizada (soma das melhores estimativas dos três tipos) e o número de eventos por país-ano, porque na América Latina a violência é majoritariamente criminal/não estatal e uma métrica apenas de 'battle-related' subestimaria gravemente o fenômeno. Um país-ano sem eventos registrados é um zero real, não um dado faltante. Cobertura 1989–2025; dados sob licença CC BY 4.0.",
    cadence_en: "Annual (version GED 26.1, events 1989–2025).",
    cadence_pt: "Anual (versão GED 26.1, eventos 1989–2025).",
    acronym: "UCDP",
    full: "UCDP · Uppsala Conflict Data Program (Georeferenced Event Dataset)",
    agency: "Uppsala Conflict Data Program, Universidad de Uppsala",
    jurisdiction: "Global",
    url_root: "https://ucdp.uu.se",
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const gw: Record<string, number> = {
        COL: 100, VEN: 101, BRA: 140, MEX: 70, PER: 135, GTM: 90, HND: 91,
        HTI: 41, ECU: 130, SLV: 92, ARG: 160, BOL: 145, JAM: 51, PRY: 150,
        CRI: 94, NIC: 93, PAN: 95, GUY: 110, TTO: 52, CHL: 155, CUB: 40,
        DOM: 42, BLZ: 80, SUR: 115, URY: 165,
      };
      return iso3 && gw[iso3] != null
        ? `https://ucdp.uu.se/country/${gw[iso3]}`
        : "https://ucdp.uu.se/downloads/";
    },
    cadence: "Anual (versión GED 26.1, eventos 1989–2025).",
    methodology:
      "El Uppsala Conflict Data Program (UCDP) es el registro académico de violencia organizada más usado del mundo. Su Georeferenced Event Dataset (GED) codifica cada evento letal con fecha, ubicación y estimación de muertes a partir de fuentes de prensa e informes verificados, clasificándolo en tres tipos: violencia estatal (battle-related), no estatal (p. ej. entre grupos criminales) y unilateral (contra civiles). Futuros ingiere el total de muertes por violencia organizada (suma de las mejores estimaciones sobre los tres tipos) y el número de eventos por país-año, porque en América Latina la violencia es mayoritariamente criminal/no estatal y una métrica solo de 'battle-related' subestimaría gravemente el fenómeno. Un país-año sin eventos registrados es un cero real, no un dato faltante. Cobertura 1989–2025; datos bajo licencia CC BY 4.0.",
    tier: "primary",
    license: "cc-by",
  },
  GDACS: {
    key: "GDACS",
    methodology_en: "GDACS is the disaster alert and coordination system jointly operated by the UN Office for the Coordination of Humanitarian Affairs (OCHA) and the Joint Research Centre of the European Commission. It monitors six types of natural hazard (earthquakes, tropical cyclones, floods, droughts, volcanic eruptions and wildfires) and assigns each event an alert level (green/orange/red) according to its estimated potential impact. Futuros ingests the number of significant events and of high-alert events (orange/red) per country-year, attributing each event to all affected countries. It is a monitor of significant events, not a complete census of disasters; coverage across types is complete since ~2010, so the series begins that year. Public data freely reusable with attribution.",
    methodology_pt: "O GDACS é o sistema de alerta e coordenação de desastres operado conjuntamente pelo Escritório da ONU para a Coordenação de Assuntos Humanitários (OCHA) e o Centro Comum de Investigação da Comissão Europeia. Monitora seis tipos de ameaça natural (terremotos, ciclones tropicais, inundações, secas, erupções vulcânicas e incêndios florestais) e atribui a cada evento um nível de alerta (verde/laranja/vermelho) segundo seu impacto potencial estimado. O Futuros ingere o número de eventos significativos e de eventos de alerta alto (laranja/vermelho) por país-ano, atribuindo cada evento a todos os países afetados. É um monitor de eventos significativos, não um censo completo de desastres; a cobertura entre tipos é completa desde ~2010, por isso a série começa nesse ano. Dados públicos de livre reutilização com atribuição.",
    cadence_en: "Real time (historical archive available for consultation since 2000).",
    cadence_pt: "Tempo real (arquivo histórico consultável desde 2000).",
    acronym: "GDACS",
    full: "GDACS · Global Disaster Alert and Coordination System",
    agency: "UN-OCHA y Centro Común de Investigación de la Comisión Europea (JRC)",
    jurisdiction: "Global",
    url_root: "https://www.gdacs.org",
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const names: Record<string, string> = {
        ARG: "Argentina", BLZ: "Belize", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile",
        COL: "Colombia", CRI: "Costa Rica", CUB: "Cuba", DOM: "Dominican Republic",
        ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras", HTI: "Haiti",
        JAM: "Jamaica", MEX: "Mexico", NIC: "Nicaragua", PAN: "Panama", PER: "Peru",
        PRY: "Paraguay", SLV: "El Salvador", SUR: "Suriname", TTO: "Trinidad and Tobago",
        URY: "Uruguay", VEN: "Venezuela",
      };
      const name = iso3 ? names[iso3] : undefined;
      // Without an explicit date range the SEARCH endpoint only covers the
      // recent window and answers HTTP 204 (blank page) for countries with no
      // current events. Pinning fromDate to the series start (2010) makes the
      // link resolve to the full historical record for every country.
      const toYear = new Date().getFullYear();
      return name
        ? `https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?fromDate=2010-01-01&toDate=${toYear}-12-31&country=${encodeURIComponent(name)}&eventlist=EQ;TC;FL;DR;VO;WF`
        : "https://www.gdacs.org/";
    },
    cadence: "Tiempo real (archivo histórico consultable desde 2000).",
    methodology:
      "GDACS es el sistema de alerta y coordinación de desastres operado conjuntamente por la Oficina de la ONU para la Coordinación de Asuntos Humanitarios (OCHA) y el Centro Común de Investigación de la Comisión Europea. Monitorea seis tipos de amenaza natural (terremotos, ciclones tropicales, inundaciones, sequías, erupciones volcánicas e incendios forestales) y asigna a cada evento un nivel de alerta (verde/naranja/rojo) según su impacto potencial estimado. Futuros ingiere el número de eventos significativos y de eventos de alerta alta (naranja/roja) por país-año, atribuyendo cada evento a todos los países afectados. Es un monitor de eventos significativos, no un censo completo de desastres; la cobertura entre tipos es completa desde ~2010, por lo que la serie comienza ese año. Datos públicos de libre reutilización con atribución.",
    tier: "primary",
  },
  FAO: {
    key: "FAO",
    methodology_en: "FAOSTAT is the FAO's statistical database, the world reference for food and agriculture. Futuros ingests two series through an open bulk download: the prevalence of undernourishment (the percentage of the population with insufficient caloric intake, published as a three-year moving average and attributed to the final year of each window) and the food production index (base 2014-2016=100), which measures the aggregate volume of food production. Undernourishment is the official SDG 2.1.1 indicator on hunger. Coverage of the 25 countries since 2000. Data under CC BY-NC-SA 4.0 license: redistributable with attribution for non-commercial use, a condition this initiative meets.",
    methodology_pt: "O FAOSTAT é a base estatística da FAO, referência mundial para alimentação e agricultura. O Futuros ingere duas séries por download em massa aberto: a prevalência de subnutrição (porcentagem da população com ingestão calórica insuficiente, publicada como média móvel trienal e atribuída ao ano final de cada janela) e o índice de produção de alimentos (base 2014-2016=100), que mede o volume agregado da produção alimentar. A subnutrição é o indicador oficial do ODS 2.1.1 sobre fome. Cobertura dos 25 países desde 2000. Dados sob licença CC BY-NC-SA 4.0: redistribuíveis com atribuição para uso não comercial, condição que esta iniciativa cumpre.",
    cadence_en: "Annual (bulk download; undernourishment as a three-year average).",
    cadence_pt: "Anual (download em massa; subnutrição como média trienal).",
    acronym: "FAOSTAT",
    full: "FAO · FAOSTAT (Organización de las Naciones Unidas para la Alimentación y la Agricultura)",
    agency: "Organización de las Naciones Unidas para la Alimentación y la Agricultura (FAO)",
    jurisdiction: "Global",
    url_root: "https://www.fao.org/faostat/en/",
    cadence: "Anual (descarga masiva; subalimentación como promedio trienal).",
    methodology:
      "FAOSTAT es la base estadística de la FAO, referencia mundial para alimentación y agricultura. Futuros ingiere dos series por descarga masiva abierta: la prevalencia de subalimentación (porcentaje de la población con ingesta calórica insuficiente, publicada como promedio móvil trienal y atribuida al año final de cada ventana) y el índice de producción de alimentos (base 2014-2016=100), que mide el volumen agregado de la producción alimentaria. La subalimentación es el indicador oficial del ODS 2.1.1 sobre hambre. Cobertura de los 25 países desde 2000. Datos bajo licencia CC BY-NC-SA 4.0: redistribuibles con atribución para uso no comercial, condición que cumple esta iniciativa.",
    tier: "primary",
    license: "non-commercial",
  },
  EIA: {
    key: "EIA",
    methodology_en: "The U.S. Energy Information Administration (EIA) publishes a harmonized international energy overview for almost every country. Through the open bulk manifest (INTL, public domain), Futuros ingests net electricity generation and renewable electricity generation, and from them calculates the renewable share of the electricity mix (renewable/total). Aggregate renewable generation includes hydro, wind, solar, geothermal and biomass. It is an independent, comparable source for gauging the region's energy sovereignty and electricity transition. Coverage of the 25 countries. A work of the U.S. government in the public domain (17 U.S.C. §105), freely reusable.",
    methodology_pt: "A U.S. Energy Information Administration (EIA) publica um panorama energético internacional harmonizado para quase todos os países. Por meio do manifesto em massa aberto (INTL, domínio público), o Futuros ingere a geração líquida de eletricidade e a geração de eletricidade renovável, e a partir delas calcula a participação renovável na matriz elétrica (renovável/total). A geração renovável agregada inclui hidrelétrica, eólica, solar, geotérmica e biomassa. É uma fonte independente e comparável para dimensionar a soberania energética e a transição elétrica da região. Cobertura dos 25 países. Obra do governo dos EUA em domínio público (17 U.S.C. §105), de livre reutilização.",
    cadence_en: "Annual (bulk INTL manifest, continuous update).",
    cadence_pt: "Anual (manifesto em massa INTL, atualização contínua).",
    acronym: "EIA",
    full: "EIA · U.S. Energy Information Administration (International Energy Data)",
    agency: "U.S. Energy Information Administration",
    jurisdiction: "Global",
    url_root: "https://www.eia.gov/international/data/world",
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      return iso3
        ? `https://www.eia.gov/opendata/browser/international?frequency=annual&data=value&facets=activityId%3A12%3BproductId%3A2%3BcountryRegionId%3A${iso3}%3BunitId%3ABKWH`
        : "https://www.eia.gov/international/data/world";
    },
    cadence: "Anual (manifiesto masivo INTL, actualización continua).",
    methodology:
      "La U.S. Energy Information Administration (EIA) publica un panorama energético internacional armonizado para casi todos los países. Futuros ingiere, a través del manifiesto masivo abierto (INTL, dominio público), la generación neta de electricidad y la generación de electricidad renovable, y calcula a partir de ellas la participación renovable en la matriz eléctrica (renovable/total). La generación renovable agregada incluye hidroeléctrica, eólica, solar, geotérmica y biomasa. Es una fuente independiente y comparable para dimensionar la soberanía energética y la transición eléctrica de la región. Cobertura de los 25 países. Obra del gobierno de EE.UU. en dominio público (17 U.S.C. §105), de libre reutilización.",
    tier: "primary",
  },
  INFORM: {
    key: "INFORM",
    methodology_en: "INFORM is the global humanitarian crisis risk index of the Joint Research Centre of the European Commission and the Inter-Agency Standing Committee (IASC): a 0–10 composite with three dimensions (hazards and exposure, vulnerability, and lack of coping capacity). Futuros ingests the trends series (consistent methodology) republished as an open CSV on the Humanitarian Data Exchange (HDX), avoiding the JRC portal that blocks automated clients. It covers the 25 countries by ISO3, 2016–present; higher score = greater risk. CC-BY license.",
    methodology_pt: "O INFORM é o índice global de risco de crises humanitárias do Centro Comum de Investigação da Comissão Europeia e do Comitê Permanente entre Organismos (IASC): um composto 0–10 com três dimensões (ameaças e exposição, vulnerabilidade e falta de capacidade de resposta). O Futuros ingere a série de tendências (metodologia consistente) republicada como CSV aberto no Humanitarian Data Exchange (HDX), evitando o portal JRC que bloqueia clientes automatizados. Cobre os 25 países por ISO3, 2016–presente; maior pontuação = maior risco. Licença CC-BY.",
    cadence_en: "Annual (trends series 2016–present).",
    cadence_pt: "Anual (série de tendências 2016–presente).",
    acronym: "INFORM",
    full: "INFORM Risk Index (Comisión Europea · JRC / IASC)",
    agency: "Centro Común de Investigación de la Comisión Europea (JRC) e IASC",
    jurisdiction: "Global",
    url_root: "https://data.humdata.org",
    cadence: "Anual (serie de tendencias 2016–presente).",
    methodology:
      "INFORM es el índice global de riesgo de crisis humanitarias del Centro Común de Investigación de la Comisión Europea y el Comité Permanente entre Organismos (IASC): un compuesto 0–10 con tres dimensiones (amenazas y exposición, vulnerabilidad, y falta de capacidad de respuesta). Futuros ingiere la serie de tendencias (metodología consistente) republicada como CSV abierto en el Humanitarian Data Exchange (HDX), evitando el portal JRC que bloquea clientes automatizados. Cubre los 25 países por ISO3, 2016–presente; mayor puntaje = mayor riesgo. Licencia CC-BY.",
    tier: "primary",
  },
  OFAC: {
    key: "OFAC",
    methodology_en: "The U.S. Treasury's OFAC maintains the SDN list of sanctioned persons and entities. Since the list is a snapshot with no listing date per record, Futuros reconstructs an annual series (2019–2024) from Internet Archive captures of the public add.csv file, counting the distinct sanctioned entities (by entity number) domiciled in each country. It is an indicator of sanctions exposure, an approximation by domicile rather than by nationality. U.S. government data in the public domain.",
    methodology_pt: "A OFAC do Tesouro dos EUA mantém a lista SDN de pessoas e entidades sancionadas. Como a lista é um instantâneo sem data de inclusão por registro, o Futuros reconstrói uma série anual (2019–2024) a partir de capturas do Internet Archive do arquivo público add.csv, contando as entidades sancionadas distintas (por número de entidade) com domicílio em cada país. É um indicador de exposição a sanções, uma aproximação por domicílio, não por nacionalidade. Dados do governo dos EUA em domínio público.",
    cadence_en: "Annual snapshots (reconstructed from the Internet Archive).",
    cadence_pt: "Instantâneos anuais (reconstruídos do Internet Archive).",
    acronym: "OFAC SDN",
    full: "OFAC · Lista de Nacionales Especialmente Designados (SDN)",
    agency: "Office of Foreign Assets Control, Departamento del Tesoro de EE.UU.",
    jurisdiction: "Global",
    url_root: "https://ofac.treasury.gov",
    cadence: "Instantáneas anuales (reconstruidas del Internet Archive).",
    methodology:
      "La OFAC del Tesoro de EE.UU. mantiene la lista SDN de personas y entidades sancionadas. Como la lista es una instantánea sin fecha de alta por registro, Futuros reconstruye una serie anual (2019–2024) a partir de capturas del Internet Archive del fichero público add.csv, contando las entidades sancionadas distintas (por número de entidad) con domicilio en cada país. Es un indicador de exposición a sanciones (una aproximación por domicilio, no por nacionalidad). Datos del gobierno de EE.UU. en dominio público.",
    tier: "secondary",
  },
  GEM: {
    key: "GEM",
    methodology_en: "Global Energy Monitor tracks the world's power plants along with their capacity (MW), operating status and commissioning year. Via its open API, Futuros derives, per country-year, the cumulative capacity of the operating fossil fleet (coal + oil/gas) indexed by commissioning year. It is a signal of fossil fuel dependence and lock-in (the greater the capacity, the worse for the transition); it reflects the currently operating fleet by its year of origin, without reconstructing already-retired capacity. CC-BY 4.0 license.",
    methodology_pt: "O Global Energy Monitor rastreia as usinas de energia do mundo com sua capacidade (MW), estado operacional e ano de entrada em operação. Por meio de sua API aberta, o Futuros deriva, por país-ano, a capacidade acumulada da frota fóssil em operação (carvão + petróleo/gás) indexada por ano de entrada em operação. É um sinal de dependência e lock-in de combustíveis fósseis (quanto maior a capacidade, pior para a transição); reflete a frota atualmente operacional por seu ano de origem, sem reconstruir a capacidade já desativada. Licença CC-BY 4.0.",
    cadence_en: "Continuous (by commissioning year of each plant).",
    cadence_pt: "Contínua (por ano de entrada em operação de cada usina).",
    acronym: "Global Energy Monitor",
    full: "Global Energy Monitor · Global Integrated Power Tracker",
    agency: "Global Energy Monitor",
    jurisdiction: "Global",
    url_root: "https://globalenergymonitor.org",
    // GEM's own wiki publishes a per-country "Energy profile" page built from
    // the same trackers the API serves (all 22 covered countries verified
    // resolvable 2026-07-23). BLZ/HTI/PRY have no GEM fossil-fleet citations.
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const names: Record<string, string> = {
        ARG: "Argentina", BOL: "Bolivia", BRA: "Brazil", CHL: "Chile",
        COL: "Colombia", CRI: "Costa_Rica", CUB: "Cuba", DOM: "Dominican_Republic",
        ECU: "Ecuador", GTM: "Guatemala", GUY: "Guyana", HND: "Honduras",
        JAM: "Jamaica", MEX: "Mexico", NIC: "Nicaragua", PAN: "Panama",
        PER: "Peru", SLV: "El_Salvador", SUR: "Suriname",
        TTO: "Trinidad_and_Tobago", URY: "Uruguay", VEN: "Venezuela",
      };
      const name = iso3 ? names[iso3] : undefined;
      return name
        ? `https://www.gem.wiki/Energy_profile:_${name}`
        : "https://globalenergymonitor.org/projects/global-integrated-power-tracker/";
    },
    cadence: "Continua (por año de puesta en servicio de cada central).",
    methodology:
      "Global Energy Monitor rastrea las centrales eléctricas del mundo con su capacidad (MW), estado operativo y año de puesta en servicio. Futuros deriva, por país-año, la capacidad acumulada de la flota fósil en operación (carbón + petróleo/gas) indexada por año de puesta en servicio, vía su API abierta. Es una señal de dependencia y lock-in de combustibles fósiles (a mayor capacidad, peor para la transición); refleja la flota actualmente operativa por su año de origen, sin reconstruir capacidad ya retirada. Licencia CC-BY 4.0.",
    tier: "primary",
  },
  FSI: {
    key: "FSI",
    methodology_en: "The Fragile States Index of the Fund for Peace measures pressure on states across 12 cohesion, political, economic and social indicators, aggregated into a total of 0–120 (higher = more fragile). Futuros ingests the annual books (2006–2023) published by Fund for Peace, extracting the total and key sub-indicators (security apparatus, human rights, state legitimacy, economy) per country-year. CC-BY-NC-SA license (non-commercial use with attribution); Futuros is a non-profit initiative.",
    methodology_pt: "O Fragile States Index do Fund for Peace mede a pressão sobre os Estados em 12 indicadores de coesão, política, economia e social, agregados em um total de 0–120 (maior = mais frágil). O Futuros ingere os livros anuais (2006–2023) publicados pelo Fund for Peace, extraindo o total e os subindicadores-chave (aparato de segurança, direitos humanos, legitimidade do Estado, economia) por país-ano. Licença CC-BY-NC-SA (uso não comercial com atribuição); o Futuros é uma iniciativa sem fins lucrativos.",
    cadence_en: "Annual; ingested 2006–2023 (FSI 2024 edition published, pending ingestion).",
    cadence_pt: "Anual; ingerido 2006–2023 (edição FSI 2024 publicada, pendente de ingestão).",
    acronym: "FSI",
    full: "Fragile States Index (Fund for Peace)",
    agency: "Fund for Peace",
    jurisdiction: "Global",
    url_root: "https://fragilestatesindex.org",
    cadence: "Anual; ingerido 2006–2023 (edición FSI 2024 publicada, pendiente de ingesta).",
    methodology:
      "El Fragile States Index del Fund for Peace mide la presión sobre los Estados en 12 indicadores cohesión, política, economía y social, agregados en un total 0–120 (mayor = más frágil). Futuros ingiere los libros anuales (2006–2023) publicados por Fund for Peace, extrayendo el total y sub-indicadores clave (aparato de seguridad, derechos humanos, legitimidad del Estado, economía) por país-año. Licencia CC-BY-NC-SA (uso no comercial con atribución); Futuros es una iniciativa sin fines de lucro.",
    tier: "secondary",
  },
  TELEGEO: {
    key: "TELEGEO",
    methodology_en: "TeleGeography maintains the world's reference map of submarine cables, with the ready-for-service (RFS) year and the landing points of each system. Futuros derives, by country-year, the cumulative count of in-service submarine cables that land in each country (a factual aggregation, not a reproduction of the map or of the database, which are subject to TeleGeography's rights). The number of cables is a structural measure of the depth and resilience of international connectivity (distinct from bandwidth or penetration); Bolivia and Paraguay, being landlocked, register no cables. Attribution to TeleGeography.",
    methodology_pt: "A TeleGeography mantém o mapa de referência dos cabos submarinos do mundo, com o ano de entrada em serviço (RFS) e os pontos de amarração de cada sistema. A Futuros deriva, por país-ano, a contagem acumulada de cabos submarinos em serviço que amarram em cada país (uma agregação factual, não uma reprodução do mapa nem da base de dados, sujeitos aos direitos da TeleGeography). O número de cabos é uma medida estrutural da profundidade e da resiliência da conectividade internacional (distinta da largura de banda ou da penetração); Bolívia e Paraguai, mediterrâneos, não registram cabos. Atribuição à TeleGeography.",
    cadence_en: "Continuous (updated as each cable enters service).",
    cadence_pt: "Contínua (atualizada à medida que cada cabo entra em serviço).",
    acronym: "TeleGeography",
    full: "TeleGeography · Submarine Cable Map",
    agency: "TeleGeography",
    jurisdiction: "Global",
    url_root: "https://www.submarinecablemap.com",
    cadence: "Continua (actualizada al entrar en servicio cada cable).",
    methodology:
      "TeleGeography mantiene el mapa de referencia de cables submarinos del mundo, con el año de entrada en servicio (RFS) y los puntos de amarre de cada sistema. Futuros deriva, por país-año, el conteo acumulado de cables submarinos en servicio que amarran en cada país (una agregación factual, no una reproducción del mapa ni de la base de datos, sujetos a derechos de TeleGeography). El número de cables es una medida estructural de la profundidad y resiliencia de la conectividad internacional (distinta del ancho de banda o la penetración); Bolivia y Paraguay, mediterráneos, no registran cables. Atribución a TeleGeography.",
    tier: "primary",
  },
  APNIC: {
    key: "APNIC",
    methodology_en: "APNIC Labs measures IPv6 deployment by economy from a global sampling of end-user connections (via advertisements that run connectivity tests), obtaining tens of millions of samples daily. Futuros ingests, by country-year, the percentage of users with IPv6 capability (`capable`) and with IPv6 preference (`preferred`), taking the annual mean of the 30-day smoothed series. IPv6 adoption is a concrete indicator of network infrastructure modernization and sovereignty (independent of bandwidth or penetration metrics), and it covers all 25 economies since 2011. Reuse permitted with attribution to APNIC.",
    methodology_pt: "O APNIC Labs mede a implantação de IPv6 por economia a partir de uma amostragem global de conexões de usuários finais (mediante anúncios que executam testes de conectividade), obtendo dezenas de milhões de amostras diárias. A Futuros ingere, por país-ano, o percentual de usuários com capacidade IPv6 (`capable`) e com preferência IPv6 (`preferred`), tomando a média anual da série suavizada em 30 dias. A adoção de IPv6 é um indicador concreto de modernização e soberania da infraestrutura de rede (independente das métricas de largura de banda ou de penetração) e cobre as 25 economias desde 2011. Reutilização permitida com atribuição ao APNIC.",
    cadence_en: "Daily (continuous sampling; aggregated to annual mean).",
    cadence_pt: "Diária (amostragem contínua; agregada à média anual).",
    acronym: "APNIC Labs",
    full: "APNIC Labs · IPv6 Deployment Measurement",
    agency: "Asia Pacific Network Information Centre (APNIC Labs)",
    jurisdiction: "Global",
    url_root: "https://stats.labs.apnic.net",
    cadence: "Diaria (muestreo continuo; agregada a media anual).",
    methodology:
      "APNIC Labs mide el despliegue de IPv6 por economía a partir de un muestreo global de conexiones de usuarios finales (mediante anuncios que ejecutan pruebas de conectividad), obteniendo decenas de millones de muestras diarias. Futuros ingiere, por país-año, el porcentaje de usuarios con capacidad IPv6 (`capable`) y con preferencia IPv6 (`preferred`), tomando la media anual de la serie suavizada a 30 días. La adopción de IPv6 es un indicador concreto de modernización y soberanía de la infraestructura de red (independiente de las métricas de ancho de banda o penetración) y cubre las 25 economías desde 2011. Reutilización permitida con atribución a APNIC.",
    tier: "primary",
  },
  USGS_EQ: {
    key: "USGS_EQ",
    methodology_en: "The USGS Earthquake Hazards Program maintains the global real-time earthquake catalog via the FDSN API. Futuros ingests, by country-year, the number of significant earthquakes (magnitude ≥ 4.5) and the annual maximum magnitude, querying the Latin America bounding box and attributing each event to the country named in its `place` field (events on oceanic ridges, with no country, are discarded). It covers the regional seismic arc (Chile, Peru, Mexico, Ecuador, Colombia, Central America, Argentina, Bolivia, the Caribbean) since 2000. It is an independent, verifiable natural-hazard exposure layer. U.S. government data in the public domain.",
    methodology_pt: "O Programa de Riscos Sísmicos do USGS mantém o catálogo mundial de terremotos em tempo real via a API FDSN. A Futuros ingere, por país-ano, o número de sismos significativos (magnitude ≥ 4,5) e a magnitude máxima anual, consultando a caixa envolvente da América Latina e atribuindo cada evento ao país nomeado em seu campo `place` (os eventos em dorsais oceânicas, sem país, são descartados). Cobre o arco sísmico regional (Chile, Peru, México, Equador, Colômbia, América Central, Argentina, Bolívia, o Caribe) desde 2000. É uma camada de exposição a ameaças naturais, independente e verificável. Dados do governo dos EUA em domínio público.",
    cadence_en: "Real time (global seismic catalog; aggregated to annual count).",
    cadence_pt: "Tempo real (catálogo sísmico global; agregado à contagem anual).",
    acronym: "USGS Sismos",
    full: "USGS · Earthquake Hazards Program (FDSN Event)",
    agency: "U.S. Geological Survey · Earthquake Hazards Program",
    jurisdiction: "Global",
    url_root: "https://earthquake.usgs.gov",
    // The exact FDSN query the ingest runs (per-year, M≥4.5, LATAM bounding
    // box; see scripts/sources/adapters.ts adapterUSGS). The API has no
    // country filter — attribution to a country happens via each event's
    // `place` field — so the year+region query IS the provenance record.
    url_template: (id) => {
      const { year } = parseMultiId(id);
      return year
        ? `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${year}-01-01&endtime=${year}-12-31&minmagnitude=4.5&minlatitude=-56&maxlatitude=33&minlongitude=-118&maxlongitude=-34`
        : "https://earthquake.usgs.gov/earthquakes/search/";
    },
    cadence: "Tiempo real (catálogo sísmico global; agregado a conteo anual).",
    methodology:
      "El Programa de Riesgos Sísmicos del USGS mantiene el catálogo mundial de terremotos en tiempo real vía la API FDSN. Futuros ingiere, por país-año, el número de sismos significativos (magnitud ≥ 4,5) y la magnitud máxima anual, consultando la caja envolvente de América Latina y atribuyendo cada evento al país nombrado en su campo `place` (los eventos en dorsales oceánicas, sin país, se descartan). Cubre el arco sísmico regional (Chile, Perú, México, Ecuador, Colombia, Centroamérica, Argentina, Bolivia, el Caribe) desde 2000. Es una capa de exposición a amenazas naturales, independiente y verificable. Datos del gobierno de EE.UU. en dominio público.",
    tier: "primary",
  },
  PORTWATCH: {
    key: "PORTWATCH",
    methodology_en: "IMF PortWatch estimates port activity and transit through maritime chokepoints from satellite ship tracking (AIS, via the UN Global Platform), covering ~1,400 ports and 27 chokepoints since 2019. Futuros ingests annual maritime trade (sum of imports and exports in tonnes), ship port calls by country-year, and annual Panama Canal transits, whose 2023-24 drop due to drought is a distinctive regional data point. Coverage spans 23 of the 25 countries (Bolivia and Paraguay are landlocked, with no seaports). It is an independent, high-frequency source on trade exposure and logistics infrastructure. IMF data freely reusable with attribution (IMF terms of use).",
    methodology_pt: "O IMF PortWatch estima a atividade portuária e o trânsito por pontos de estrangulamento marítimos a partir do rastreamento por satélite de embarcações (AIS, via a Plataforma Global da ONU), cobrindo ~1.400 portos e 27 chokepoints desde 2019. A Futuros ingere o comércio marítimo anual (soma de importações e exportações em toneladas), as escalas portuárias de embarcações por país-ano e os trânsitos anuais do Canal do Panamá, cuja queda de 2023-24 pela seca é um dado distintivo da região. A cobertura abrange 23 dos 25 países (Bolívia e Paraguai são mediterrâneos, sem portos marítimos). É uma fonte independente e de alta frequência sobre exposição comercial e infraestrutura logística. Dados do IMF de livre reutilização com atribuição (termos de uso do IMF).",
    cadence_en: "Daily (AIS estimates; aggregated to annual total).",
    cadence_pt: "Diária (estimativas AIS; agregadas ao total anual).",
    acronym: "IMF PortWatch",
    full: "IMF PortWatch · Port & Chokepoint Monitoring",
    agency: "Fondo Monetario Internacional (Departamento de Estudios)",
    jurisdiction: "Global",
    url_root: "https://portwatch.imf.org",
    cadence: "Diaria (estimaciones AIS; agregadas a total anual).",
    methodology:
      "IMF PortWatch estima la actividad portuaria y el tránsito por puntos de estrangulamiento marítimos a partir del rastreo satelital de buques (AIS, vía la Plataforma Global de la ONU), cubriendo ~1.400 puertos y 27 chokepoints desde 2019. Futuros ingiere el comercio marítimo anual (suma de importaciones y exportaciones en toneladas), las escalas portuarias de buques por país-año, y los tránsitos anuales del Canal de Panamá, cuya caída de 2023-24 por la sequía es un dato distintivo de la región. La cobertura abarca 23 de los 25 países (Bolivia y Paraguay son mediterráneos, sin puertos marítimos). Es una fuente independiente y de alta frecuencia sobre exposición comercial e infraestructura logística. Datos del FMI de libre reutilización con atribución (términos de uso del FMI).",
    tier: "primary",
  },
  CLOUDFLARE: {
    key: "CLOUDFLARE",
    methodology_en: "Cloudflare Radar publishes the Internet Quality Index (IQI), estimates of internet connection quality derived from Cloudflare's global network via aggregated speed tests. Futuros ingests the annual median (p50) of bandwidth (Mbps, higher is better) and latency (ms, lower is better) by country, computed from the IQI summary endpoint for each country-year (the series begins in 2022). It is a comparable digital-infrastructure signal, complementary to official connectivity indicators; in small economies Cloudflare's sample is noisier. The API requires a token; without it the adapter remains inactive. Data under CC BY-NC 4.0 license (non-commercial use with attribution), consistent with this initiative.",
    methodology_pt: "O Cloudflare Radar publica o Internet Quality Index (IQI), estimativas da qualidade da conexão à internet derivadas da rede global da Cloudflare mediante testes de velocidade agregados. A Futuros ingere a mediana (p50) anual da largura de banda (Mbps, maior é melhor) e da latência (ms, menor é melhor) por país, calculadas a partir do endpoint de resumo do IQI para cada país-ano (a série começa em 2022). É um sinal comparável de infraestrutura digital, complementar aos indicadores oficiais de conectividade; em economias pequenas a amostra da Cloudflare é mais ruidosa. A API requer token; sem ele o adaptador fica inativo. Dados sob licença CC BY-NC 4.0 (uso não comercial com atribuição), compatível com esta iniciativa.",
    cadence_en: "Continuous (Internet Quality Index; history since Dec-2021).",
    cadence_pt: "Contínua (Internet Quality Index; histórico desde dez-2021).",
    acronym: "Cloudflare Radar",
    full: "Cloudflare Radar · Internet Quality Index (IQI)",
    agency: "Cloudflare, Inc.",
    jurisdiction: "Global",
    url_root: "https://radar.cloudflare.com",
    url_template: (id) => {
      const { iso3 } = parseMultiId(id);
      const iso2 = iso3 ? ISO3_TO_ISO2_WB[iso3] : undefined;
      return iso2 ? `https://radar.cloudflare.com/${iso2.toLowerCase()}` : "https://radar.cloudflare.com";
    },
    cadence: "Continua (Internet Quality Index; historia desde dic-2021).",
    methodology:
      "Cloudflare Radar publica el Internet Quality Index (IQI), estimaciones de la calidad de conexión a internet derivadas de la red global de Cloudflare mediante pruebas de velocidad agregadas. Futuros ingiere la mediana (p50) anual del ancho de banda (Mbps, mayor es mejor) y de la latencia (ms, menor es mejor) por país, calculadas a partir del endpoint de resumen del IQI para cada país-año (la serie comienza en 2022). Es una señal comparable de infraestructura digital, complementaria a los indicadores oficiales de conectividad; en economías pequeñas la muestra de Cloudflare es más ruidosa. La API requiere token; sin él el adaptador queda inactivo. Datos bajo licencia CC BY-NC 4.0 (uso no comercial con atribución), acorde con esta iniciativa.",
    tier: "secondary",
    license: "non-commercial",
  },
} satisfies Pick<
  Record<SourceKey, SourceMeta>,
  | "UCDP" | "GDACS" | "FAO" | "EIA" | "INFORM" | "OFAC" | "GEM" | "FSI"
  | "TELEGEO" | "APNIC" | "USGS_EQ" | "PORTWATCH" | "CLOUDFLARE"
>;
