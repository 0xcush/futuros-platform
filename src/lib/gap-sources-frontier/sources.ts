/**
 * gap-sources-frontier — SourceMeta + prefix rules for the frontier-technology corpus.
 *
 * Lives in the modular gap-sources layout so we do not
 * re-append ~2,400 lines to source-registry.ts. url_template deep links and
 * citation-id prefixes are preserved; inferSourceKey resolves via GAP_PREFIX_RULES.
 */
import type { SourceMeta } from "../source-registry";
import { frFixed, frLink, frName, oaYear, OA_SEMI_TOPICS, OA_FRONTIER_AI_TOPICS } from "./_helpers";
import { ISO3_TO_ISO2_WB, parseMultiId } from "../registry/helpers";

export const SOURCES = {
  EPOCH_AI_DATA_CENTERS: {
    key: "EPOCH_AI_DATA_CENTERS",
    acronym: "Epoch AI DC",
    full: "Epoch AI · AI Data Centers tracker",
    agency: "Epoch AI (instituto de investigación sobre trayectorias de la IA)",
    jurisdiction: "Global (83 centros de datos frontera en el mundo)",
    url_root: "https://epoch.ai",
    url_template: frFixed("https://epoch.ai/data/ai-data-centers"),
    cadence: "Revisión Futuros: quincenal (cada 14 días), acceso sin clave.",
    cadence_en: "Futuros re-check: fortnightly (every 14 days), keyless access.",
    cadence_pt: "Revisão Futuros: quinzenal (a cada 14 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. Epoch AI mantiene el único inventario abierto de centros de datos de IA frontera, con chips instalados, capacidad eléctrica y costo de capital por sitio. Futuros lo usa para una sola cifra: cuántos de esos centros están en los 25 países. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia CC BY: los valores pueden hornearse con atribución. El conteo exacto es cero de 83 centros en todo el mundo. El ZIP se regenera a diario, así que la verificación se hace sobre el número de filas y el histograma de países, nunca sobre el checksum, y la columna de país es texto libre en inglés que exige un mapa de nombre a ISO3.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. Epoch AI maintains the only open inventory of frontier AI data centers, with installed chips, power capacity and capital cost per site. Futuros uses it for a single figure: how many of those centers sit in the 25 countries. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence CC BY: values may be baked with attribution. The exact count is zero of 83 centers worldwide. The ZIP is regenerated daily, so verification runs on row count and country histogram, never on the checksum, and the country column is free-text English requiring a name-to-ISO3 map.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. A Epoch AI mantém o único inventário aberto de data centers de IA de fronteira, com chips instalados, capacidade elétrica e custo de capital por sítio. A Futuros o usa para uma única cifra: quantos desses centros estão nos 25 países. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença CC BY: os valores podem ser assados com atribuição. A contagem exata é zero de 83 centros em todo o mundo. O ZIP é regerado diariamente, então a verificação usa a contagem de linhas e o histograma de países, nunca o checksum, e a coluna de país é texto livre em inglês que exige um mapa de nome para ISO3.",
    tier: "secondary",
    license: "cc-by",
  },
  EPOCH_GPU_CLUSTERS: {
    key: "EPOCH_GPU_CLUSTERS",
    acronym: "Epoch GPU",
    full: "Epoch AI · GPU Clusters / AI Supercomputers",
    agency: "Epoch AI (instituto de investigación sobre trayectorias de la IA)",
    jurisdiction: "Global (482 clústeres; 10 en la región)",
    url_root: "https://epoch.ai",
    url_template: frFixed("https://epoch.ai/data/gpu-clusters"),
    cadence: "Revisión Futuros: quincenal (cada 14 días), acceso sin clave.",
    cadence_en: "Futuros re-check: fortnightly (every 14 days), keyless access.",
    cadence_pt: "Revisão Futuros: quinzenal (a cada 14 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. Epoch AI cataloga los clústeres de cómputo de IA conocidos del mundo con tipo y cantidad de chips, equivalentes H100, potencia y sector del propietario. Futuros toma el conteo de clústeres y la capacidad instalada en equivalentes H100 por país. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Es la sustitución honesta del indicador fabricado de PFLOPs: ninguna fuente publica FLOPs instalados por país. Brasil tiene 9 clústeres (7 de Petrobras, uno solo de investigación pública) y México 1; los otros 23 países son un cero obtenido. Deduplicar por las columnas «Possible Duplicate» y «Superseded by» o el conteo regional se infla.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. Epoch AI catalogues the world's known AI compute clusters with chip type and count, H100 equivalents, power and owner sector. Futuros takes the cluster count and the installed H100-equivalent capacity per country. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. This is the honest replacement for the fabricated PFLOPs indicator: no source publishes installed FLOPs per country. Brazil has 9 clusters (7 Petrobras-owned, exactly one public-research machine) and Mexico 1; the other 23 countries are a fetched zero. Deduplicate on the 'Possible Duplicate' and 'Superseded by' columns or the regional count inflates.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. A Epoch AI cataloga os clusters de computação de IA conhecidos do mundo com tipo e quantidade de chips, equivalentes H100, potência e setor do proprietário. A Futuros usa a contagem de clusters e a capacidade instalada em equivalentes H100 por país. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. É a substituição honesta do indicador fabricado de PFLOPs: nenhuma fonte publica FLOPs instalados por país. O Brasil tem 9 clusters (7 da Petrobras, apenas uma máquina de pesquisa pública) e o México 1; os outros 23 países são um zero obtido. Deduplicar pelas colunas 'Possible Duplicate' e 'Superseded by' ou a contagem regional infla.",
    tier: "secondary",
    license: "cc-by",
  },
  TOP500: {
    key: "TOP500",
    acronym: "TOP500",
    full: "TOP500 · Lista de supercomputadoras",
    agency: "Proyecto TOP500 (Universidad de Tennessee, LBNL y Universidad de Mannheim)",
    jurisdiction: "Global (500 sistemas por edición; 10 en la región)",
    url_root: "https://www.top500.org",
    url_template: frFixed("https://www.top500.org/lists/top500/"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. TOP500 clasifica dos veces al año las 500 supercomputadoras más rápidas medidas con LINPACK, con Rmax, núcleos, operador y país de cada sistema. Futuros toma el conteo de sistemas y el Rmax por país. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. La ausencia es la ausencia de un sistema PRESENTADO a la lista, no la prueba de que no exista hardware: se redacta así siempre. De las 500 máquinas, 10 están en la región, 9 en Brasil y 6 de ellas de Petrobras; la única entrada argentina es el servicio meteorológico nacional.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. TOP500 ranks the 500 fastest supercomputers twice a year by LINPACK, with Rmax, cores, operator and country for every system. Futuros takes the system count and Rmax per country. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. An absence here is the absence of a SUBMITTED system, not proof that no hardware exists: it is always worded that way. Of the 500 machines, 10 are in the region, 9 in Brazil and 6 of those Petrobras; Argentina's single entry is the national weather service.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. O TOP500 classifica duas vezes por ano os 500 supercomputadores mais rápidos medidos por LINPACK, com Rmax, núcleos, operador e país de cada sistema. A Futuros usa a contagem de sistemas e o Rmax por país. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. A ausência aqui é a ausência de um sistema SUBMETIDO à lista, não a prova de que não exista hardware: é sempre redigida assim. Das 500 máquinas, 10 estão na região, 9 no Brasil e 6 delas da Petrobras; a única entrada argentina é o serviço meteorológico nacional.",
    tier: "primary",
    license: "cite-only",
  },
  GREEN500: {
    key: "GREEN500",
    acronym: "Green500",
    full: "Green500 · Ranking de eficiencia energética del TOP500",
    agency: "Proyecto TOP500 (Universidad de Tennessee, LBNL y Universidad de Mannheim)",
    jurisdiction: "Global (mismo universo de máquinas que TOP500)",
    url_root: "https://top500.org",
    url_template: frFixed("https://top500.org/lists/green500/"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. Green500 reordena las máquinas del TOP500 por GFlops por vatio. Futuros la usa solo para la dimensión de eficiencia energética, nunca como un segundo conteo de supercomputadoras regionales. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. La máquina pública brasileña de investigación es la más eficiente de la región, por delante de los equipos mayores de Petrobras: leído junto a la matriz eléctrica renovable, ese es el argumento de cómputo limpio.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. Green500 reorders the TOP500 machines by GFlops per watt. Futuros uses it only for the energy-efficiency dimension, never as a second count of regional supercomputers. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Brazil's public research machine is the region's most efficient, ahead of the larger Petrobras rigs: read against the renewable electricity mix, that is the clean-compute argument.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. O Green500 reordena as máquinas do TOP500 por GFlops por watt. A Futuros o usa apenas para a dimensão de eficiência energética, nunca como uma segunda contagem de supercomputadores regionais. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. A máquina pública brasileira de pesquisa é a mais eficiente da região, à frente dos equipamentos maiores da Petrobras: lido junto à matriz elétrica renovável, esse é o argumento de computação limpa.",
    tier: "primary",
    license: "cite-only",
  },
  IMF_AIPI: {
    key: "IMF_AIPI",
    acronym: "FMI AIPI",
    full: "Fondo Monetario Internacional · Índice de Preparación para la IA (AIPI)",
    agency: "Fondo Monetario Internacional (DataMapper)",
    jurisdiction: "Global (24 de los 25 países; Cuba ausente)",
    url_root: "https://www.imf.org",
    url_template: frLink((_c, iso3) => `https://www.imf.org/external/datamapper/AI_PI@AIPI/${iso3}`, "https://www.imf.org/external/datamapper/AI_PI@AIPI"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. El AIPI del FMI resume la preparación de cada país para la IA en infraestructura digital, capital humano, innovación, integración económica y regulación. Futuros publica el puntaje con atribución y enlace, junto a la brecha frente a la mediana de economías avanzadas. Cobertura verificada por sonda en agosto de 2026: 24 de 25 países con valor recuperado; los 1 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Toda la serie tiene una sola cosecha, 2023: es un nivel, no una tendencia, y no se traza una serie temporal con un punto. La ausencia de Cuba es en sí misma un hallazgo.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. The IMF's AIPI summarises each country's AI preparedness across digital infrastructure, human capital, innovation, economic integration and regulation. Futuros publishes the score with attribution and a link, alongside the gap against the advanced-economy median. Coverage probe-verified in August 2026: 24 of 25 countries with a fetched value; the remaining 1 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The whole series has a single vintage, 2023: it is a level, not a trend, and no time series is drawn from one point. Cuba's absence is itself a finding.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. O AIPI do FMI resume a preparação de cada país para a IA em infraestrutura digital, capital humano, inovação, integração econômica e regulação. A Futuros publica a pontuação com atribuição e link, junto à distância em relação à mediana das economias avançadas. Cobertura verificada por sonda em agosto de 2026: 24 de 25 países com valor obtido; os 1 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Toda a série tem uma única safra, 2023: é um nível, não uma tendência, e não se traça uma série temporal com um ponto. A ausência de Cuba é, em si, um achado.",
    tier: "primary",
    license: "cite-only",
  },
  HUGGINGFACE_HUB: {
    key: "HUGGINGFACE_HUB",
    acronym: "Hugging Face",
    full: "Hugging Face Hub · modelos, datasets y organizaciones",
    agency: "Hugging Face, Inc.",
    jurisdiction: "Global (atribución por lista curada de organizaciones)",
    url_root: "https://huggingface.co",
    url_template: frFixed("https://huggingface.co/models?sort=downloads"),
    cadence: "Revisión Futuros: quincenal (cada 14 días), acceso sin clave.",
    cadence_en: "Futuros re-check: fortnightly (every 14 days), keyless access.",
    cadence_pt: "Revisão Futuros: quinzenal (a cada 14 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. El Hub de Hugging Face publica los modelos y conjuntos de datos abiertos de cada organización, con descargas y etiquetas de idioma. Futuros lo usa para contar modelos y datasets de organizaciones latinoamericanas y, en particular, los etiquetados en quechua, guaraní y aimara. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. La API no tiene campo de país: la atribución nacional viene de una lista curada de organizaciones, nunca de la etiqueta de idioma, porque los modelos en español y portugués son mayoritariamente de fuera de la región. Las descargas son móviles de 30 días, no acumuladas.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. The Hugging Face Hub publishes each organisation's open models and datasets, with downloads and language tags. Futuros uses it to count models and datasets from Latin American organisations and, in particular, those tagged Quechua, Guarani and Aymara. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The API has no country field: national attribution comes from a curated organisation allowlist, never from the language tag, because Spanish and Portuguese models are overwhelmingly non-regional. Download counts are 30-day rolling, not cumulative.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. O Hub da Hugging Face publica os modelos e conjuntos de dados abertos de cada organização, com downloads e etiquetas de idioma. A Futuros o usa para contar modelos e datasets de organizações latino-americanas e, em especial, os etiquetados em quéchua, guarani e aimará. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. A API não tem campo de país: a atribuição nacional vem de uma lista curada de organizações, nunca da etiqueta de idioma, porque os modelos em espanhol e português são majoritariamente de fora da região. Os downloads são móveis de 30 dias, não acumulados.",
    tier: "secondary",
    license: "cite-only",
  },
  UN_COMTRADE_COMPUTE_HW: {
    key: "UN_COMTRADE_COMPUTE_HW",
    acronym: "Comtrade HW",
    full: "UN Comtrade · comercio de hardware de cómputo (nivel público de vista previa)",
    agency: "División de Estadística de las Naciones Unidas (UNSD)",
    jurisdiction: "Global (declarantes; verificado en México y Brasil)",
    url_root: "https://comtradeplus.un.org",
    url_template: frLink((_c, iso3) => `https://comtradeplus.un.org/TradeFlow?Frequency=A&Flows=M&CommodityCodes=847150&Partners=0&Reporters=${iso3}`, "https://comtradeplus.un.org/TradeFlow"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. Comtrade recoge las declaraciones aduaneras oficiales de cada país. Futuros toma las importaciones de servidores y unidades de procesamiento (HS 847150) y de circuitos integrados (HS 8542), en dólares y unidades, más la concentración por socio comercial. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Hay que fijar motCode=0 y customsCode=C00 o la respuesta se abre en filas por modo de transporte y se suman las importaciones de un país varias veces. Un 429 es reintento, jamás un cero. HS 847150 son TODOS los servidores, no solo los acelerados.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. Comtrade collects each country's official customs declarations. Futuros takes imports of servers and processing units (HS 847150) and integrated circuits (HS 8542), in dollars and units, plus partner concentration. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. motCode=0 and customsCode=C00 must be pinned or the response fans out into mode-of-transport rows and a country's imports get summed several times. A 429 is a retry, never a zero. HS 847150 is ALL servers, not only accelerated ones.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. O Comtrade reúne as declarações aduaneiras oficiais de cada país. A Futuros usa as importações de servidores e unidades de processamento (HS 847150) e de circuitos integrados (HS 8542), em dólares e unidades, mais a concentração por parceiro comercial. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. É preciso fixar motCode=0 e customsCode=C00 ou a resposta se abre em linhas por modo de transporte e as importações de um país são somadas várias vezes. Um 429 é nova tentativa, jamais um zero. HS 847150 são TODOS os servidores, não só os acelerados.",
    tier: "primary",
    license: "cite-only",
  },
  AIID: {
    key: "AIID",
    acronym: "AIID",
    full: "AI Incident Database · registro de daños de sistemas de IA",
    agency: "Responsible AI Collaborative",
    jurisdiction: "Global (geolocalización derivada de texto)",
    url_root: "https://incidentdatabase.ai",
    url_template: frFixed("https://incidentdatabase.ai/apps/incidents/"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. La AI Incident Database registra incidentes documentados de daño causado por sistemas de IA, con organización desplegadora, desarrolladora y categoría de parte afectada. Futuros la usa para la tendencia global y para la lectura de ausencia regional. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia compartir igual: los valores pueden hornearse con atribución con la obligación de compartir igual aguas abajo. No hay campo de país: la atribución geográfica exige procesamiento de lenguaje sobre la descripción y es ruidosa, así que toda cifra regional se publica con nota de método explícita o no se publica.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. The AI Incident Database records documented incidents of harm caused by AI systems, with deploying and developing organisation and harmed-party category. Futuros uses it for the global trend and for the regional absence read. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence share-alike: values may be baked with attribution with the share-alike obligation travelling downstream. There is no country field: geographic attribution requires language processing over the description text and is noisy, so any regional figure ships with an explicit method note or does not ship.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. A AI Incident Database registra incidentes documentados de dano causado por sistemas de IA, com organização implantadora, desenvolvedora e categoria de parte afetada. A Futuros a usa para a tendência global e para a leitura de ausência regional. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença compartilha igual: os valores podem ser assados com atribuição com a obrigação de compartilha igual rio abaixo. Não há campo de país: a atribuição geográfica exige processamento de linguagem sobre a descrição e é ruidosa, então qualquer cifra regional é publicada com nota de método explícita ou não é publicada.",
    tier: "secondary",
    license: "share-alike",
  },
  OPENALEX_AI_TOPICS: {
    key: "OPENALEX_AI_TOPICS",
    acronym: "OpenAlex IA",
    full: "OpenAlex · corte temático de inteligencia artificial y aprendizaje automático",
    agency: "OurResearch (OpenAlex)",
    jurisdiction: "Global (los 25 países direccionables)",
    url_root: "https://openalex.org",
    url_template: frLink((c, _i, y) => `https://openalex.org/works?filter=topics.id:T10883,authorships.countries:${c}${oaYear(y)}`, "https://openalex.org/works"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. OpenAlex es el catálogo abierto de la producción científica mundial. Este corte cuenta las publicaciones de IA y aprendizaje automático por país y año, la participación de cada país en la producción mundial y la proporción de coautoría internacional. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Los identificadores de tema se reajustan periódicamente y un id equivocado devuelve un tema real pero distinto, con conteos plausibles y silenciosamente erróneos: se fija el conjunto de ids y se verifica display_name en cada ciclo. Filtrar por autoría o por institución da números distintos y no se mezclan entre superficies.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. OpenAlex is the open catalogue of global scholarly output. This slice counts AI and machine-learning publications per country and year, each country's share of world output, and the international co-authorship share. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. Topic ids are periodically re-fit and a wrong id resolves to a real but different topic, returning plausible and silently wrong counts: the id set is pinned and display_name asserted every cycle. Filtering by authorship versus by institution gives different numbers and the two are never mixed across surfaces.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. O OpenAlex é o catálogo aberto da produção científica mundial. Este corte conta as publicações de IA e aprendizado de máquina por país e ano, a participação de cada país na produção mundial e a proporção de coautoria internacional. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. Os identificadores de tema são reajustados periodicamente e um id errado resolve para um tema real, porém distinto, devolvendo contagens plausíveis e silenciosamente erradas: o conjunto de ids é fixado e display_name é verificado a cada ciclo. Filtrar por autoria ou por instituição dá números diferentes e os dois nunca se misturam entre superfícies.",
    tier: "curated",
    license: "open",
  },
  MLPERF_RESULTS: {
    key: "MLPERF_RESULTS",
    acronym: "MLPerf",
    full: "MLCommons MLPerf · resultados de referencia de inferencia y entrenamiento",
    agency: "MLCommons",
    jurisdiction: "Global (32 organizaciones remitentes)",
    url_root: "https://mlcommons.org",
    url_template: frFixed("https://mlcommons.org/benchmarks/inference-datacenter/"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. MLPerf es el banco de pruebas de referencia de la industria para entrenamiento e inferencia, con resultados medidos por organización y acelerador. Futuros lo usa para una sola frase: cuántas instituciones de la región han remitido resultados alguna vez. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia abierta: los valores pueden hornearse con atribución. La respuesta es ninguna, de 32 organizaciones remitentes. Es una fuente estrictamente global y nunca se presenta como serie por país.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. MLPerf is the industry's reference benchmark for training and inference, with measured results per organisation and accelerator. Futuros uses it for a single sentence: how many institutions in the region have ever submitted results. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence open: values may be baked with attribution. The answer is none, out of 32 submitting organisations. It is a strictly global source and is never presented as a per-country series.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. O MLPerf é a bancada de referência da indústria para treinamento e inferência, com resultados medidos por organização e acelerador. A Futuros o usa para uma única frase: quantas instituições da região já submeteram resultados. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença aberta: os valores podem ser assados com atribuição. A resposta é nenhuma, de 32 organizações submetentes. É uma fonte estritamente global e nunca é apresentada como série por país.",
    tier: "secondary",
    license: "open",
  },
  CRFM_ECOSYSTEM_GRAPHS: {
    key: "CRFM_ECOSYSTEM_GRAPHS",
    acronym: "CRFM EG",
    full: "Stanford CRFM · Ecosystem Graphs de activos de modelos fundacionales",
    agency: "Center for Research on Foundation Models, Universidad de Stanford",
    jurisdiction: "Global (639 activos, 173 organizaciones)",
    url_root: "https://crfm.stanford.edu",
    url_template: frFixed("https://crfm.stanford.edu/ecosystem-graphs/index.html?mode=table"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio IA y cómputo. Ecosystem Graphs es el registro de Stanford de activos de modelos fundacionales, con tipo de activo, organización, nacionalidad y postura de acceso. Futuros lo usa para el conteo de activos de origen regional. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. El cero es de cero sobre 639, calculado sobre el campo nationality del propio Stanford, mientras Filipinas, Bélgica y Dinamarca sí aparecen. El corpus está congelado desde enero de 2025, así que toda cita lleva esa fecha.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, AI & compute domain. Ecosystem Graphs is Stanford's registry of foundation-model assets, with asset type, organisation, nationality and access posture. Futuros uses it for the count of regionally-originated assets. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence cite-only: cite and link only, its values are never baked into the corpus. The zero is zero of 639, computed on Stanford's own nationality field, while the Philippines, Belgium and Denmark each do appear. The corpus has been frozen since January 2025, so every citation carries that date.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio IA e computação. O Ecosystem Graphs é o registro de Stanford de ativos de modelos fundacionais, com tipo de ativo, organização, nacionalidade e postura de acesso. A Futuros o usa para a contagem de ativos de origem regional. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. O zero é zero de 639, calculado sobre o campo nationality do próprio Stanford, enquanto Filipinas, Bélgica e Dinamarca aparecem. O corpus está congelado desde janeiro de 2025, então toda citação leva essa data.",
    tier: "secondary",
    license: "cite-only",
  },
  // semiconductors
  ETO_CHIP_SUPPLY: {
    key: "ETO_CHIP_SUPPLY",
    acronym: "ETO/CSET",
    full: "ETO (CSET Georgetown) · cadena de suministro de semiconductores avanzados",
    agency: "Emerging Technology Observatory, Center for Security and Emerging Technology, Universidad de Georgetown",
    jurisdiction: "Global (403 proveedores, 23 nodos país)",
    url_root: "https://eto.tech",
    url_template: frFixed("https://chipexplorer.eto.tech/"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio semiconductores. ETO mapea la cadena de suministro de semiconductores avanzados nodo por nodo, con la cuota de mercado de cada proveedor y su país. Futuros lo usa para responder dónde participa la región y qué cuellos de botella tendría que negociar una política industrial. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia no comercial: los valores pueden hornearse con atribución con la obligación no comercial aguas abajo. La región no aparece en ninguno de los 403 proveedores ni en ninguno de los 23 nodos país: es importadora al cien por ciento sin presencia aguas arriba, y el archivo nombra los cuellos de botella (EUV, grabado y limpieza, fotorresistencias, EDA). La licencia CC BY-NC obliga a que la marca de uso no comercial viaje con el dato.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, semiconductors domain. ETO maps the advanced semiconductor supply chain node by node, with each provider's market share and country. Futuros uses it to answer where the region participates and which chokepoints an industrial policy would have to negotiate. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence non-commercial: values may be baked with attribution with the non-commercial obligation travelling downstream. The region appears in none of the 403 providers and none of the 23 country nodes: a 100% importer with no upstream presence, and the file names the chokepoints (EUV, etch and clean, photoresist, EDA). The CC BY-NC licence requires the non-commercial flag to travel with the data.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio semicondutores. O ETO mapeia a cadeia de suprimentos de semicondutores avançados nó a nó, com a fatia de mercado de cada fornecedor e seu país. A Futuros o usa para responder onde a região participa e quais gargalos uma política industrial teria de negociar. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença não comercial: os valores podem ser assados com atribuição com a obrigação não comercial rio abaixo. A região não aparece em nenhum dos 403 fornecedores nem em nenhum dos 23 nós de país: é importadora integral, sem presença a montante, e o arquivo nomeia os gargalos (EUV, corrosão e limpeza, fotorresistes, EDA). A licença CC BY-NC exige que a marca de uso não comercial viaje com o dado.",
    tier: "secondary",
    license: "non-commercial",
  },
  OEC_SEMI_TRADE: {
    key: "OEC_SEMI_TRADE",
    acronym: "OEC chips",
    full: "Observatory of Economic Complexity · cubo HS4 espejo de BACI",
    agency: "Observatory of Economic Complexity (Datawheel)",
    jurisdiction: "Los 25 países, incluidos los que no declaran a Comtrade",
    url_root: "https://oec.world",
    url_template: frLink((_c, iso3) => `https://oec.world/en/profile/country/${iso3.toLowerCase()}`, "https://oec.world/en/profile/hs/integrated-circuits"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio semiconductores. El OEC republica el cubo BACI del CEPII a nivel HS4 con complejidad económica asociada. Futuros lo usa como contraste del comercio de chips para los 25 países en una sola llamada, incluidos Cuba, Haití, Surinam y Belice, que nunca declaran a Comtrade. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Es solo cita: los números horneados salen de CEPII BACI, que es el mismo dato subyacente con licencia Etalab abierta. Las claves HS4 llevan prefijo de revisión (8542 pasa a 168542) y una clave desnuda devuelve 200 con un array vacío.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, semiconductors domain. The OEC republishes CEPII's BACI cube at HS4 with associated economic complexity. Futuros uses it as the cross-check on chip trade for all 25 countries in a single call, including Cuba, Haiti, Suriname and Belize, which never file to Comtrade. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence cite-only: cite and link only, its values are never baked into the corpus. It is cite-only: the baked numbers come from CEPII BACI, which is the same underlying data under the open Etalab licence. HS4 keys are revision-prefixed (8542 becomes 168542) and a bare key returns 200 with an empty array.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio semicondutores. O OEC republica o cubo BACI do CEPII em nível HS4 com complexidade econômica associada. A Futuros o usa como contraste do comércio de chips para os 25 países em uma única chamada, incluindo Cuba, Haiti, Suriname e Belize, que nunca declaram ao Comtrade. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. É apenas citação: os números assados vêm do CEPII BACI, que é o mesmo dado subjacente sob a licença Etalab aberta. As chaves HS4 têm prefixo de revisão (8542 vira 168542) e uma chave nua devolve 200 com um array vazio.",
    tier: "secondary",
    license: "cite-only",
  },
  OPENALEX_SEMI: {
    key: "OPENALEX_SEMI",
    acronym: "OpenAlex semi",
    full: "OpenAlex · corte temático de semiconductores y microelectrónica",
    agency: "OurResearch (OpenAlex)",
    jurisdiction: "Global (18 de los 25 países con producción)",
    url_root: "https://openalex.org",
    url_template: frLink((c, _i, y) => `https://openalex.org/works?filter=topics.id:${OA_SEMI_TOPICS},authorships.countries:${c}${oaYear(y)}`, "https://openalex.org/works"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio semiconductores. Corte de OpenAlex sobre los temas de semiconductores y microelectrónica. Futuros toma las publicaciones por país y año, la participación regional en la investigación mundial de chips y los socios de coautoría. Cobertura verificada por sonda en agosto de 2026: 18 de 25 países con valor recuperado; los 7 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Los identificadores de tema se consultan, nunca se adivinan: un id inventado resolvió a «Estudios bíblicos» y devolvió un cuerpo verosímil de 13.738 trabajos con cero filas regionales, es decir una respuesta equivocada sin error. El contraste que importa: Costa Rica exporta miles de millones en circuitos integrados con cinco artículos de investigación.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, semiconductors domain. An OpenAlex slice over the semiconductor and microelectronics topics. Futuros takes publications per country and year, the regional share of world chip research, and co-authorship partners. Coverage probe-verified in August 2026: 18 of 25 countries with a fetched value; the remaining 7 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. Topic ids are looked up, never guessed: an invented id resolved to 'Biblical Studies' and returned a plausible 13,738-work body with zero regional rows, a wrong answer with no error. The contrast that matters: Costa Rica exports billions in integrated circuits on five research papers.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio semicondutores. Corte do OpenAlex sobre os temas de semicondutores e microeletrônica. A Futuros usa as publicações por país e ano, a participação regional na pesquisa mundial de chips e os parceiros de coautoria. Cobertura verificada por sonda em agosto de 2026: 18 de 25 países com valor obtido; os 7 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. Os identificadores de tema são consultados, nunca adivinhados: um id inventado resolveu para 'Estudos bíblicos' e devolveu um corpo plausível de 13.738 trabalhos com zero linhas regionais, ou seja, uma resposta errada sem erro. O contraste que importa: a Costa Rica exporta bilhões em circuitos integrados com cinco artigos de pesquisa.",
    tier: "curated",
    license: "open",
  },
  USGS_MCS_SEMI_MINERALS: {
    key: "USGS_MCS_SEMI_MINERALS",
    acronym: "USGS MCS Si",
    full: "USGS Mineral Commodity Summaries · silicio metálico y ferrosilicio",
    agency: "U.S. Geological Survey",
    jurisdiction: "Brasil (único productor LATAM reportado)",
    url_root: "https://www.usgs.gov/centers/national-minerals-information-center",
    // Narrow prefixes only (`usgs-silicon-`, `usgs-ferrosilicon-`) — bare `usgs-`
    // belongs to the platform USGS earthquake/minerals built-in.
    url_template: frFixed("https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-silicon.pdf"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso sin clave.",
    cadence_en: "Futuros re-check: annual (every 365 days), keyless access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio semiconductores. USGS MCS publica la producción de silicio metálico y ferrosilicio (contenido de Si) por país. Brasil es el único productor LATAM con cifra en el resumen. Dominio público (17 U.S.C. §105): los valores pueden hornearse con atribución.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, semiconductors domain. USGS MCS publishes silicon-metal and ferrosilicon production (Si content) by country. Brazil is the only LATAM producer with a figure in the summary. US public domain (17 U.S.C. §105): values may be baked with attribution.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio semicondutores. O USGS MCS publica a produção de silício metálico e ferrossilício (conteúdo de Si) por país. O Brasil é o único produtor LATAM com cifra no sumário. Domínio público dos EUA (17 U.S.C. §105): os valores podem ser assados com atribuição.",
    tier: "primary",
    license: "open",
  },
  WSTS_BILLINGS: {
    key: "WSTS_BILLINGS",
    acronym: "WSTS",
    full: "World Semiconductor Trade Statistics · facturación mundial y pronóstico",
    agency: "World Semiconductor Trade Statistics",
    jurisdiction: "Global (sin granularidad por país)",
    url_root: "https://www.wsts.org",
    url_template: frFixed("https://www.wsts.org/76/Recent-News-Release"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio semiconductores. WSTS publica el tamaño del mercado mundial de semiconductores y su pronóstico por segmento de producto y macrorregión. Futuros lo usa exclusivamente como denominador contra el cual se expresa cualquier cifra regional. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. No hay granularidad por país y «Américas» agrupa a Estados Unidos con el hemisferio, así que no es una geografía utilizable. Las cifras de primavera de 2026 son PRONÓSTICOS, se etiquetan como tales con su cosecha y nunca como observaciones.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, semiconductors domain. WSTS publishes the global semiconductor market size and forecast by product segment and macro-region. Futuros uses it strictly as the denominator against which any regional figure is expressed. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence cite-only: cite and link only, its values are never baked into the corpus. There is no country granularity and 'Americas' bundles the United States with the hemisphere, so it is not a usable geography. The Spring 2026 figures are FORECASTS, labelled as such with their vintage and never as observations.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio semicondutores. A WSTS publica o tamanho do mercado mundial de semicondutores e sua previsão por segmento de produto e macrorregião. A Futuros a usa estritamente como denominador contra o qual qualquer cifra regional é expressa. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Não há granularidade por país e 'Américas' agrupa os Estados Unidos com o hemisfério, portanto não é uma geografia utilizável. As cifras da primavera de 2026 são PREVISÕES, rotuladas como tais com sua safra e nunca como observações.",
    tier: "primary",
    license: "cite-only",
  },
  UN_COMTRADE_SEMI: {
    key: "UN_COMTRADE_SEMI",
    acronym: "Comtrade chips",
    full: "UN Comtrade · flujos HS 8541/8542/8471/8486 de semiconductores",
    agency: "División de Estadística de las Naciones Unidas (UNSD)",
    jurisdiction: "20 de los 25 países declaran; 5 son no declarantes verificados",
    url_root: "https://comtradeplus.un.org",
    url_template: frLink((_c, iso3) => `https://comtradeplus.un.org/TradeFlow?Frequency=A&Flows=M&CommodityCodes=8542&Partners=0&Reporters=${iso3}`, "https://comtradeplus.un.org/TradeFlow"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio semiconductores. La vista nacional del comercio de chips: lo que cada país declara ante la aduana. Futuros toma circuitos integrados (HS 8542), dispositivos semiconductores (8541), computadoras y servidores (8471) y maquinaria de fabricación de chips (8486). Cobertura verificada por sonda en agosto de 2026: 19 de 25 países con valor recuperado; los 6 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Cinco países que una primera pasada dio por no declarantes (Guatemala, Jamaica, Nicaragua, El Salvador y Trinidad y Tobago) sí declaran: publicar «este país no reporta» habría sido una afirmación falsa. La línea HS 8486 responde si un país puede siquiera fabricar chips, y Argentina importó 248 dólares de ese equipo en todo 2023.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, semiconductors domain. The national filing view of chip trade: what each country declares at customs. Futuros takes integrated circuits (HS 8542), semiconductor devices (8541), computers and servers (8471) and chip-making machinery (8486). Coverage probe-verified in August 2026: 19 of 25 countries with a fetched value; the remaining 6 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Five countries an earlier pass wrote off as non-reporters (Guatemala, Jamaica, Nicaragua, El Salvador and Trinidad and Tobago) do in fact file: publishing 'this country does not report' would have been a false claim. The HS 8486 line answers whether a country can build chips at all, and Argentina imported USD 248 of that equipment in all of 2023.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio semicondutores. A visão nacional do comércio de chips: o que cada país declara na alfândega. A Futuros usa circuitos integrados (HS 8542), dispositivos semicondutores (8541), computadores e servidores (8471) e maquinário de fabricação de chips (8486). Cobertura verificada por sonda em agosto de 2026: 19 de 25 países com valor obtido; os 6 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Cinco países que uma primeira passagem deu como não declarantes (Guatemala, Jamaica, Nicarágua, El Salvador e Trinidad e Tobago) de fato declaram: publicar 'este país não reporta' teria sido uma afirmação falsa. A linha HS 8486 responde se um país sequer consegue fabricar chips, e a Argentina importou 248 dólares desse equipamento em todo o ano de 2023.",
    tier: "primary",
    license: "cite-only",
  },
  CEPII_BACI_HS6: {
    key: "CEPII_BACI_HS6",
    acronym: "CEPII BACI",
    full: "CEPII BACI · comercio bilateral reconciliado a nivel HS6",
    agency: "Centre d'Études Prospectives et d'Informations Internationales (CEPII), París",
    jurisdiction: "Los 25 países, con estimaciones espejo para los no declarantes",
    url_root: "https://www.cepii.fr",
    url_template: frFixed("https://www.cepii.fr/CEPII/en/bdd_modele/bdd_modele_item.asp?id=37"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso sin clave.",
    cadence_en: "Futuros re-check: annual (every 365 days), keyless access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio semiconductores. BACI reconcilia las declaraciones espejo de Comtrade en una serie bilateral HS6 coherente, en dólares y toneladas. Es la fuente horneable del comercio de chips: cubre los 25 países, incluidos los cinco que no declaran, y permite calcular valor unitario y dependencia de importación por socio. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia abierta: los valores pueden hornearse con atribución. Los valores son FOB en MILES de dólares: el error de escala por mil es el modo de fallo obvio de este indicador. El sitio del CEPII sirve un cuerpo «Erreur 500» bajo estado 200 si se pide por http, así que todo enlace usa https.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, semiconductors domain. BACI reconciles Comtrade's mirror declarations into a coherent HS6 bilateral series, in dollars and tonnes. It is the bakeable chip-trade source: it covers all 25 countries, including the five non-reporters, and yields unit values and per-partner import dependency. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence open: values may be baked with attribution. Values are FOB in THOUSANDS of dollars: the 1000x scaling error is this indicator's obvious failure mode. The CEPII site serves an 'Erreur 500' body under a 200 status over http, so every link uses https.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio semicondutores. O BACI reconcilia as declarações espelho do Comtrade em uma série bilateral HS6 coerente, em dólares e toneladas. É a fonte assável do comércio de chips: cobre os 25 países, incluídos os cinco não declarantes, e permite calcular valor unitário e dependência de importação por parceiro. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença aberta: os valores podem ser assados com atribuição. Os valores são FOB em MILHARES de dólares: o erro de escala de mil vezes é o modo de falha óbvio deste indicador. O site do CEPII serve um corpo 'Erreur 500' sob status 200 por http, então todo link usa https.",
    tier: "primary",
    license: "open",
  },
  WITS_TARIFF_SEMI: {
    key: "WITS_TARIFF_SEMI",
    acronym: "WITS TRAINS",
    full: "Banco Mundial WITS / UNCTAD TRAINS · aranceles aplicados a líneas de chips",
    agency: "Banco Mundial (WITS) con datos de UNCTAD TRAINS y la OMC",
    jurisdiction: "Verificado en Brasil y México",
    url_root: "https://wits.worldbank.org",
    url_template: frLink((_c, iso3) => `https://wits.worldbank.org/tariff/trains/en/country/${iso3}/year/2023/tradeflow/Imports/partner/WLD/product/854231`, "https://wits.worldbank.org/tariff/trains/en/country/ALL"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio semiconductores. TRAINS recoge los aranceles efectivamente aplicados por línea arancelaria. Futuros toma el arancel NMF sobre procesadores, dispositivos semiconductores y computadoras, y sobre el equipo de fabricación de chips (HS 8486). Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Responde honestamente si la región grava el cómputo que necesita, y Brasil y México están ambos en 0% NMF sobre procesadores: un hecho concreto que complica el relato habitual de que el proteccionismo bloquea el cómputo. Se mantiene en solo cita hasta leer una concesión específica de WITS/TRAINS.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, semiconductors domain. TRAINS collects tariffs actually applied per tariff line. Futuros takes the MFN tariff on processors, semiconductor devices and computers, and on chip-making equipment (HS 8486). Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. It answers honestly whether the region taxes the compute it needs, and Brazil and Mexico are both at 0% MFN on processors: a concrete fact that complicates the usual story that protectionism blocks compute. Held at cite-only until a WITS/TRAINS-specific grant is read.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio semicondutores. O TRAINS reúne as tarifas efetivamente aplicadas por linha tarifária. A Futuros usa a tarifa NMF sobre processadores, dispositivos semicondutores e computadores, e sobre o equipamento de fabricação de chips (HS 8486). Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Responde honestamente se a região tributa a computação de que precisa, e Brasil e México estão ambos em 0% NMF sobre processadores: um fato concreto que complica a narrativa habitual de que o protecionismo bloqueia a computação. Mantido em apenas citação até que uma concessão específica do WITS/TRAINS seja lida.",
    tier: "primary",
    license: "cite-only",
  },
  COMEXSTAT_BR_SEMI: {
    key: "COMEXSTAT_BR_SEMI",
    acronym: "Comex Stat",
    full: "Comex Stat (MDIC Brasil) · comercio de chips por unidad federativa y NCM de 8 dígitos",
    agency: "Ministério do Desenvolvimento, Indústria, Comércio e Serviços (MDIC), Brasil",
    jurisdiction: "Brasil, con desagregación estatal (ADM1)",
    url_root: "https://comexstat.mdic.gov.br",
    url_template: frFixed("https://comexstat.mdic.gov.br/pt/comex-vis"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio semiconductores. Comex Stat publica el comercio exterior brasileño al nivel NCM de ocho dígitos y por estado. Futuros lo usa para auditar directamente el régimen de la Zona Franca de Manaos midiendo las importaciones de circuitos integrados de Amazonas. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Se mantiene en solo cita hasta recuperar el Plano de Dados Abertos del MDIC: el único aviso de licencia legible por máquina en la página citada es CC BY-ND, que prohíbe justo las tablas agregadas que este registro produciría. El servicio devuelve 429 tras dos llamadas, hay que esperar once segundos.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, semiconductors domain. Comex Stat publishes Brazilian foreign trade at 8-digit NCM level and by state. Futuros uses it to audit the Zona Franca de Manaus regime directly by measuring Amazonas' integrated-circuit imports. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Held at cite-only until MDIC's Plano de Dados Abertos is retrieved: the only machine-readable licence on the cited page is CC BY-ND, which forbids exactly the aggregated tables this record would produce. The service returns 429 after two calls, so sleep eleven seconds.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio semicondutores. O Comex Stat publica o comércio exterior brasileiro no nível NCM de oito dígitos e por estado. A Futuros o usa para auditar diretamente o regime da Zona Franca de Manaus medindo as importações de circuitos integrados do Amazonas. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Mantido em apenas citação até que o Plano de Dados Abertos do MDIC seja recuperado: o único aviso de licença legível por máquina na página citada é CC BY-ND, que proíbe justamente as tabelas agregadas que este registro produziria. O serviço devolve 429 após duas chamadas, é preciso esperar onze segundos.",
    tier: "primary",
    license: "cite-only",
  },
  ECFR_BIS_ENTITY_LIST: {
    key: "ECFR_BIS_ENTITY_LIST",
    acronym: "BIS Entity List",
    full: "eCFR · Entity List y MEU List del BIS (15 CFR Parte 744)",
    agency: "Bureau of Industry and Security, Departamento de Comercio de Estados Unidos (texto vía eCFR)",
    jurisdiction: "11 de los 25 países con entidades designadas",
    url_root: "https://www.ecfr.gov",
    url_template: frFixed("https://www.ecfr.gov/current/title-15/subtitle-B/chapter-VII/subchapter-C/part-744"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio semiconductores. La Entity List es el registro estadounidense de entidades sujetas a restricciones de exportación. Futuros extrae del texto oficial las entidades domiciliadas en cada país de la región, su política de revisión de licencias y la fecha de designación. Cobertura verificada por sonda en agosto de 2026: 11 de 25 países con valor recuperado; los 14 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. El conteo honesto es 11 de 25, no 9: Bolivia y Ecuador también son encabezados reales. Dos correcciones obligadas: uno de los dos encabezados de Venezuela dice literalmente «[Reserved]», y las filas de Ecuador, Costa Rica, Panamá y Venezuela son la MISMA entidad (Novax Group S.A.) en direcciones alternas, así que contarlas como designaciones nacionales distintas duplica.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, semiconductors domain. The Entity List is the United States register of entities under export restrictions. Futuros extracts from the official text the entities domiciled in each country of the region, their licence-review policy and their designation date. Coverage probe-verified in August 2026: 11 of 25 countries with a fetched value; the remaining 14 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. The honest count is 11 of 25, not 9: Bolivia and Ecuador are real headings too. Two mandatory corrections: one of Venezuela's two headings literally reads '[Reserved]', and the Ecuador, Costa Rica, Panama and Venezuela rows are the SAME entity (Novax Group S.A.) at alternate addresses, so counting them as distinct national designations double-counts.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio semicondutores. A Entity List é o registro estadunidense de entidades sujeitas a restrições de exportação. A Futuros extrai do texto oficial as entidades domiciliadas em cada país da região, sua política de revisão de licenças e a data de designação. Cobertura verificada por sonda em agosto de 2026: 11 de 25 países com valor obtido; os 14 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. A contagem honesta é 11 de 25, não 9: Bolívia e Equador também são cabeçalhos reais. Duas correções obrigatórias: um dos dois cabeçalhos da Venezuela diz literalmente '[Reserved]', e as linhas de Equador, Costa Rica, Panamá e Venezuela são a MESMA entidade (Novax Group S.A.) em endereços alternativos, então contá-las como designações nacionais distintas duplica.",
    tier: "primary",
    license: "open",
  },
  // nuclear
  IAEA_CNPP: {
    key: "IAEA_CNPP",
    acronym: "OIEA CNPP",
    full: "OIEA · Country Nuclear Power Profiles",
    agency: "Organismo Internacional de Energía Atómica (OIEA)",
    jurisdiction: "Los 25 países; 3 con reactores de potencia y 22 con cero obtenido",
    url_root: "https://cnpp.iaea.org",
    url_template: frLink((c) => `https://cnpp.iaea.org/public/countries/${c}`, "https://cnpp.iaea.org/public/countries"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio nuclear. Los perfiles del OIEA son el registro oficial de la capacidad nuclear de potencia de cada país: reactores operables, capacidad instalada en MWe por unidad, tipo, operador, proveedor y fechas de primera conexión a red y operación comercial. Futuros los usa como sustituto del sistema PRIS, que dejó de tener superficie consultable. Cobertura verificada por sonda en agosto de 2026: 3 de 25 países con valor recuperado; los 22 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Veintidós países devuelven cero reactores y ese cero es un valor recuperado, no una fila vacía. Dos trampas de ingesta: countryId es el código ISO2 y no el GUID de los catálogos, que devuelve items vacíos en silencio; y omitir el año devuelve HTTP 500. Los identificadores de tabla cambian por edición, así que se buscan por título y nunca se fijan en código.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, nuclear domain. The IAEA's profiles are the official register of each country's nuclear power capacity: operable reactors, installed MWe per unit, type, operator, supplier and first-grid and commercial-operation dates. Futuros uses them as the substitute for PRIS, which no longer has a queryable surface. Coverage probe-verified in August 2026: 3 of 25 countries with a fetched value; the remaining 22 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. Twenty-two countries return zero reactors and that zero is a fetched value, not an empty row. Two ingestion traps: countryId is the ISO2 code and not the lookup GUID, which silently returns empty items; and omitting the year returns HTTP 500. Table ids change per edition, so they are matched on title and never hardcoded.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio nuclear. Os perfis da AIEA são o registro oficial da capacidade nuclear de potência de cada país: reatores operáveis, capacidade instalada em MWe por unidade, tipo, operador, fornecedor e datas de primeira conexão à rede e operação comercial. A Futuros os usa como substituto do PRIS, que deixou de ter superfície consultável. Cobertura verificada por sonda em agosto de 2026: 3 de 25 países com valor obtido; os 22 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. Vinte e dois países devolvem zero reatores e esse zero é um valor obtido, não uma linha vazia. Duas armadilhas de ingestão: countryId é o código ISO2 e não o GUID dos catálogos, que devolve itens vazios em silêncio; e omitir o ano devolve HTTP 500. Os identificadores de tabela mudam por edição, então são buscados por título e nunca fixados em código.",
    tier: "primary",
    license: "cc-by",
  },
  IAEA_RRDB: {
    key: "IAEA_RRDB",
    acronym: "OIEA RRDB",
    full: "OIEA · Research Reactor Database",
    agency: "Organismo Internacional de Energía Atómica (OIEA)",
    jurisdiction: "10 de los 25 países han operado alguna vez un reactor de investigación",
    url_root: "https://nucleus.iaea.org",
    url_template: frFixed("https://nucleus.iaea.org/rrdb/RR/ReactorSearch.aspx"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio nuclear. El RRDB es el inventario completo de reactores de investigación del mundo, con estado, potencia térmica, flujo neutrónico, tipo y fechas de construcción y primera criticidad. Es donde se mide la capacidad nuclear aplicada de la región, no su generación eléctrica. Cobertura verificada por sonda en agosto de 2026: 10 de 25 países con valor recuperado; los 15 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Quince de los 25 países no han operado NUNCA un reactor de investigación, verificado contra el volcado global y no contra consultas por país. Trampa de ingesta: cualquier ruta bajo nucleus.iaea.org/rrdb/ que no sea real devuelve el index.html de la aplicación Angular con HTTP 200, así que hay que exigir que el cuerpo parsee como JSON con un array data.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, nuclear domain. The RRDB is the world's complete inventory of research reactors, with status, thermal power, neutron flux, type and construction and first-criticality dates. It is where the region's applied nuclear capability is measured, not its electricity generation. Coverage probe-verified in August 2026: 10 of 25 countries with a fetched value; the remaining 15 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. Fifteen of the 25 countries have NEVER operated a research reactor, verified against the global dump rather than per-country queries. Ingestion trap: any path under nucleus.iaea.org/rrdb/ that is not a real route returns the Angular app's index.html with HTTP 200, so the body must be asserted to parse as JSON with a data array.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio nuclear. O RRDB é o inventário completo dos reatores de pesquisa do mundo, com estado, potência térmica, fluxo de nêutrons, tipo e datas de construção e primeira criticidade. É onde se mede a capacidade nuclear aplicada da região, não sua geração elétrica. Cobertura verificada por sonda em agosto de 2026: 10 de 25 países com valor obtido; os 15 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. Quinze dos 25 países NUNCA operaram um reator de pesquisa, verificado contra o despejo global e não contra consultas por país. Armadilha de ingestão: qualquer rota sob nucleus.iaea.org/rrdb/ que não seja real devolve o index.html do aplicativo Angular com HTTP 200, então é preciso exigir que o corpo faça parse como JSON com um array data.",
    tier: "primary",
    license: "cc-by",
  },
  IAEA_DIRAC: {
    key: "IAEA_DIRAC",
    acronym: "OIEA DIRAC",
    full: "OIEA DIRAC · Directorio de centros de radioterapia",
    agency: "Organismo Internacional de Energía Atómica (OIEA)",
    jurisdiction: "23 de los 25 países; Belice y Haití no aparecen",
    url_root: "https://dirac.iaea.org",
    url_template: frFixed("https://dirac.iaea.org/Query/Countries"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio nuclear. DIRAC es el directorio mundial de centros de radioterapia. Futuros lo usa como el gradiente de equidad de la tecnología nuclear aplicada: centros por país y por millón de habitantes, con Brasil en 227 frente a Nicaragua 2, Guyana 1 y Surinam 1. Cobertura verificada por sonda en agosto de 2026: 23 de 25 países con valor recuperado; los 2 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Las columnas de equipamiento (aceleradores lineales, Co60, braquiterapia, TC) vuelven en cero para TODAS las filas de la región porque están suprimidas en el nivel público: nunca se publica «Brasil tiene 0 aceleradores lineales». La columna de población también viene en cero, así que el per cápita se calcula uniendo a otra fuente.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, nuclear domain. DIRAC is the world directory of radiotherapy centres. Futuros uses it as the equity gradient of applied nuclear technology: centres per country and per million inhabitants, with Brazil at 227 against Nicaragua 2, Guyana 1 and Suriname 1. Coverage probe-verified in August 2026: 23 of 25 countries with a fetched value; the remaining 2 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. The equipment columns (linear accelerators, Co60, brachytherapy, CT) come back zero for EVERY regional row because they are suppressed in the public tier: 'Brazil has 0 linear accelerators' is never published. The population column is also zero throughout, so per-capita figures are joined from another source.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio nuclear. O DIRAC é o diretório mundial de centros de radioterapia. A Futuros o usa como gradiente de equidade da tecnologia nuclear aplicada: centros por país e por milhão de habitantes, com o Brasil em 227 contra Nicarágua 2, Guiana 1 e Suriname 1. Cobertura verificada por sonda em agosto de 2026: 23 de 25 países com valor obtido; os 2 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. As colunas de equipamento (aceleradores lineares, Co60, braquiterapia, TC) voltam zeradas para TODAS as linhas da região porque estão suprimidas no nível público: nunca se publica 'o Brasil tem 0 aceleradores lineares'. A coluna de população também vem zerada, então o per capita é calculado unindo a outra fonte.",
    tier: "primary",
    license: "cc-by",
  },
  OPENALEX_NUCLEAR_FRONTIER: {
    key: "OPENALEX_NUCLEAR_FRONTIER",
    acronym: "OpenAlex nuclear",
    full: "OpenAlex · corte temático de fisión y fusión nuclear",
    agency: "OurResearch (OpenAlex)",
    jurisdiction: "19 de los 25 países con producción en fisión",
    url_root: "https://openalex.org",
    url_template: (citationId: string) => {
      const { iso3, year } = parseMultiId(citationId.toLowerCase());
      const iso2 = iso3 ? ISO3_TO_ISO2_WB[iso3] : undefined;
      if (!iso3 || !iso2) return "https://openalex.org/works";
      const topic = citationId.toLowerCase().includes("fusion") ? "T10346" : "T10597";
      return `https://openalex.org/works?filter=topics.id:${topic},authorships.institutions.country_code:${iso2}${oaYear(year)}`;
    },
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio nuclear. Mide la base de conocimiento que las bases de reactores no pueden ver: publicaciones de física e ingeniería de reactores y de fusión por país y año. La región produce el 1,9% de la producción mundial en fisión y el 0,9% en fusión, y Brasil aporta más de la mitad de ambas. Cobertura verificada por sonda en agosto de 2026: 19 de 25 países con valor recuperado; los 6 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Seis países tienen literalmente cero producción en fisión y trece en fusión. Los identificadores de tema no son estables entre reagrupamientos: T10321 es «puntos cuánticos», no computación cuántica, así que se verifica display_name en cada ciclo.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, nuclear domain. It measures the knowledge base the reactor databases cannot see: reactor-physics, nuclear-engineering and fusion publications per country and year. The region produces 1.9% of world fission output and 0.9% of fusion, with Brazil contributing over half of both. Coverage probe-verified in August 2026: 19 of 25 countries with a fetched value; the remaining 6 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. Six countries have literally zero fission output and thirteen zero fusion. Topic ids are not stable across re-clusterings: T10321 is 'Quantum Dots', not quantum computing, so display_name is asserted every cycle.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio nuclear. Mede a base de conhecimento que as bases de reatores não conseguem ver: publicações de física e engenharia de reatores e de fusão por país e ano. A região produz 1,9% da produção mundial em fissão e 0,9% em fusão, e o Brasil aporta mais da metade de ambas. Cobertura verificada por sonda em agosto de 2026: 19 de 25 países com valor obtido; os 6 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. Seis países têm literalmente zero produção em fissão e treze em fusão. Os identificadores de tema não são estáveis entre reagrupamentos: T10321 é 'pontos quânticos', não computação quântica, então display_name é verificado a cada ciclo.",
    tier: "curated",
    license: "open",
  },
  IAEA_INIS: {
    key: "IAEA_INIS",
    acronym: "OIEA INIS",
    full: "OIEA INIS · Sistema Internacional de Documentación Nuclear",
    agency: "Organismo Internacional de Energía Atómica (OIEA)",
    jurisdiction: "18 de los 25 países con literatura registrada",
    url_root: "https://inis.iaea.org",
    url_template: frFixed("https://inis.iaea.org/search"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio nuclear. INIS es el registro bibliográfico nuclear del OIEA, incluida la literatura gris que ningún índice comercial recoge: informes técnicos, actas y documentos institucionales. Futuros toma los registros por país de publicación como medida de memoria institucional nuclear. Cobertura verificada por sonda en agosto de 2026: 18 de 25 países con valor recuperado; los 7 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Dos defectos reales del servicio: las agregaciones por faceta se calculan ANTES del filtro, así que una faceta filtrada muestra conteos globales y no debe leerse como conteo filtrado; y combinar filtros devuelve HTTP 500. Por eso solo son fiables los totales acumulados por país. Los códigos de país van en minúscula e incluyen códigos que no son países.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, nuclear domain. INIS is the IAEA's nuclear bibliographic register, including the grey literature no commercial index carries: technical reports, proceedings and institutional documents. Futuros takes records per country of publication as a measure of nuclear institutional memory. Coverage probe-verified in August 2026: 18 of 25 countries with a fetched value; the remaining 7 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. Two real service defects: facet aggregations are computed BEFORE the filter, so a filtered facet shows global counts and must not be read as a filtered count; and combining filters returns HTTP 500. Only cumulative per-country totals are therefore reliable. Country codes are lowercase and include non-country codes.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio nuclear. O INIS é o registro bibliográfico nuclear da AIEA, incluída a literatura cinzenta que nenhum índice comercial recolhe: relatórios técnicos, atas e documentos institucionais. A Futuros usa os registros por país de publicação como medida de memória institucional nuclear. Cobertura verificada por sonda em agosto de 2026: 18 de 25 países com valor obtido; os 7 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. Dois defeitos reais do serviço: as agregações por faceta são calculadas ANTES do filtro, então uma faceta filtrada mostra contagens globais e não deve ser lida como contagem filtrada; e combinar filtros devolve HTTP 500. Por isso só os totais acumulados por país são confiáveis. Os códigos de país vão em minúscula e incluem códigos que não são países.",
    tier: "primary",
    license: "cc-by",
  },
  ONS_BR_NUCLEAR: {
    key: "ONS_BR_NUCLEAR",
    acronym: "ONS Brasil",
    full: "ONS Brasil · generación horaria por usina, corte nuclear (Angra 1 y 2)",
    agency: "Operador Nacional do Sistema Elétrico (ONS), Brasil",
    jurisdiction: "Brasil (unidades Angra 1 y Angra 2)",
    url_root: "https://dados.ons.org.br",
    url_template: frFixed("https://dados.ons.org.br/dataset/geracao-usina-2"),
    cadence: "Revisión Futuros: semanal (cada 7 días), acceso sin clave.",
    cadence_en: "Futuros re-check: weekly (every 7 days), keyless access.",
    cadence_pt: "Revisão Futuros: semanal (a cada 7 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio nuclear. El ONS publica la generación horaria de cada usina del sistema interconectado brasileño. Futuros extrae las dos unidades nucleares para obtener el factor de carga MEDIDO, no el de diseño, y detectar paradas no programadas por las horas en cero. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Es la única serie de este tipo en América Latina: ni CENACE ni CAMMESA publican un CSV por unidad sin clave. Contra la placa de 609 MWe de Angra 1 en el OIEA, el archivo muestra 647,1 MW entregados, así que las dos fuentes se validan cruzadamente. El archivo es de TODA la red y hay que filtrar por unidad: la primera fila de la sonda era una planta fotovoltaica.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, nuclear domain. ONS publishes hourly generation for every plant on Brazil's interconnected system. Futuros extracts the two nuclear units to obtain the MEASURED load factor, not the design one, and to detect unplanned outages from the hours at zero. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. It is the only series of its kind in Latin America: neither CENACE nor CAMMESA publishes a keyless per-unit CSV. Against Angra 1's 609 MWe nameplate at the IAEA, the file shows 647.1 MW delivered, so the two sources cross-validate. The file covers the WHOLE grid and must be filtered by unit: the probe's first row was a photovoltaic plant.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio nuclear. O ONS publica a geração horária de cada usina do sistema interligado brasileiro. A Futuros extrai as duas unidades nucleares para obter o fator de carga MEDIDO, não o de projeto, e detectar paradas não programadas pelas horas em zero. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. É a única série desse tipo na América Latina: nem o CENACE nem a CAMMESA publicam um CSV por unidade sem chave. Contra a placa de 609 MWe de Angra 1 na AIEA, o arquivo mostra 647,1 MW entregues, então as duas fontes se validam mutuamente. O arquivo é de TODA a rede e precisa ser filtrado por unidade: a primeira linha da sonda era uma usina fotovoltaica.",
    tier: "primary",
    license: "cc-by",
  },
  IAEA_NDS_EXFOR: {
    key: "IAEA_NDS_EXFOR",
    acronym: "OIEA EXFOR",
    full: "OIEA Nuclear Data Services · Data Explorer (EXFOR)",
    agency: "Organismo Internacional de Energía Atómica (OIEA), Sección de Datos Nucleares",
    jurisdiction: "Por código de instituto EXFOR; verificado en Brasil (IPEN)",
    url_root: "https://nds.iaea.org",
    url_template: frFixed("https://nds.iaea.org/dataexplorer/"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio nuclear. EXFOR es el archivo mundial de mediciones experimentales de reacciones nucleares. Futuros lo usa como la medida menos manipulable de capacidad experimental nacional: cuántas mediciones ha producido cada laboratorio del país y con qué tipo de instalación. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. No existe filtro por país: la granularidad nacional exige el diccionario de códigos de instituto EXFOR, que hay que obtener antes de barrer los 25. Un código truncado devuelve hits 0 en silencio, indistinguible de un cero real, así que el listado de códigos se valida primero.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, nuclear domain. EXFOR is the world archive of experimental nuclear-reaction measurements. Futuros uses it as the least gameable measure of national experimental capability: how many measurements each national laboratory has produced and with what kind of facility. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. There is no country filter: national granularity requires the EXFOR institute-code dictionary, which must be sourced before sweeping all 25. A truncated code silently returns hits 0, indistinguishable from a real zero, so the code list is validated first.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio nuclear. O EXFOR é o arquivo mundial de medições experimentais de reações nucleares. A Futuros o usa como a medida menos manipulável de capacidade experimental nacional: quantas medições cada laboratório do país produziu e com que tipo de instalação. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. Não existe filtro por país: a granularidade nacional exige o dicionário de códigos de instituto EXFOR, que precisa ser obtido antes de varrer os 25. Um código truncado devolve hits 0 em silêncio, indistinguível de um zero real, então a lista de códigos é validada primeiro.",
    tier: "primary",
    license: "cc-by",
  },
  WNA_COUNTRY_PROFILES: {
    key: "WNA_COUNTRY_PROFILES",
    acronym: "WNA",
    full: "World Nuclear Association · perfiles de país y recursos de uranio",
    agency: "World Nuclear Association (asociación industrial, Londres)",
    jurisdiction: "Perfiles por país; verificado en Argentina y Brasil",
    url_root: "https://world-nuclear.org",
    url_template: frFixed("https://world-nuclear.org/information-library/country-profiles"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio nuclear. Los perfiles de la WNA aportan dos cosas que ninguna fuente del OIEA expone de forma legible por máquina: los recursos identificados de uranio (Brasil, 167.800 tU, el 3% mundial) y el ESTADO real de cada programa nacional. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Es una asociación industrial y una fuente secundaria: se conecta solo como proveedor de documento, con fragmento y enlace, nunca como valor horneado. Su aporte crítico es el estado: el OIEA sigue listando el reactor modular CAREM25 como «en construcción» mientras la WNA reporta los trabajos suspendidos.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, nuclear domain. The WNA profiles supply two things no IAEA endpoint exposes machine-readably: identified uranium resources (Brazil, 167,800 tU, 3% of the world) and the real STATUS of each national programme. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. It is an industry association and a secondary source: it is wired only as a document provider, snippet and link, never as a baked value. Its critical contribution is status: the IAEA still lists the CAREM25 modular reactor as 'under construction' while the WNA reports work suspended.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio nuclear. Os perfis da WNA fornecem duas coisas que nenhuma fonte da AIEA expõe de forma legível por máquina: os recursos identificados de urânio (Brasil, 167.800 tU, 3% do mundo) e o ESTADO real de cada programa nacional. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. É uma associação industrial e uma fonte secundária: é conectada apenas como provedor de documento, com trecho e link, nunca como valor assado. Sua contribuição crítica é o estado: a AIEA ainda lista o reator modular CAREM25 como 'em construção' enquanto a WNA reporta os trabalhos suspensos.",
    tier: "secondary",
    license: "cite-only",
  },
  OWID_EMBER_NUCLEAR: {
    key: "OWID_EMBER_NUCLEAR",
    acronym: "OWID/Ember nuclear",
    full: "Our World in Data / Ember · generación eléctrica nuclear por país",
    agency: "Our World in Data, con datos de Ember",
    jurisdiction: "24 de los 25 países; El Salvador no tiene filas",
    url_root: "https://ourworldindata.org",
    url_template: frLink((_c, iso3) => `https://ourworldindata.org/grapher/nuclear-energy-generation?country=~${iso3}`, "https://ourworldindata.org/grapher/nuclear-energy-generation"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio nuclear. Serie anual de electricidad generada por fuente nuclear en TWh. Su valor está en los ceros explícitos: para casi todos los países de la región la fila existe y dice cero, que es una afirmación sostenida y no un dato faltante. Cobertura verificada por sonda en agosto de 2026: 24 de 25 países con valor recuperado; los 1 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. El Salvador es la excepción y no tiene ninguna fila ni coincidencia de nombre: para ese país es un dato faltante, no un cero, y así se publica. Un ingestor que confiara en la cobertura de 25 escribiría silencio para El Salvador donde el registro prometía un cero con fuente. La serie se revisa retroactivamente, así que se guarda la cosecha.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, nuclear domain. Annual series of electricity generated from nuclear power in TWh. Its value lies in the explicit zeros: for almost every country in the region the row exists and says zero, which is a supported claim rather than a missing datum. Coverage probe-verified in August 2026: 24 of 25 countries with a fetched value; the remaining 1 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. El Salvador is the exception and has no rows and no name match at all: for that country it is a missing datum, not a zero, and it is published that way. An ingest trusting an all-25 claim would write silence for El Salvador where the record promised a sourced zero. The series is revised retroactively, so the vintage is snapshotted.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio nuclear. Série anual de eletricidade gerada por fonte nuclear em TWh. Seu valor está nos zeros explícitos: para quase todos os países da região a linha existe e diz zero, o que é uma afirmação sustentada e não um dado faltante. Cobertura verificada por sonda em agosto de 2026: 24 de 25 países com valor obtido; os 1 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. El Salvador é a exceção e não tem nenhuma linha nem correspondência de nome: para esse país é um dado faltante, não um zero, e assim é publicado. Uma ingestão que confiasse na cobertura de 25 escreveria silêncio para El Salvador onde o registro prometia um zero com fonte. A série é revisada retroativamente, então a safra é guardada.",
    tier: "primary",
    license: "cc-by",
  },
  // biotech
  ENA_INSDC_GEO: {
    key: "ENA_INSDC_GEO",
    acronym: "ENA/INSDC",
    full: "EMBL-EBI European Nucleotide Archive · muestras por país de origen",
    agency: "European Molecular Biology Laboratory, European Bioinformatics Institute (EMBL-EBI)",
    jurisdiction: "Los 25 países con valor recuperado",
    url_root: "https://www.ebi.ac.uk",
    url_template: frName((n) => `https://www.ebi.ac.uk/ena/browser/text-search?query=${encodeURIComponent(n)}`, "https://www.ebi.ac.uk/ena/browser/home"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio biotecnología. El ENA es el nodo europeo de INSDC, el archivo mundial de secuencias biológicas. Futuros cuenta las muestras cuyo país de origen declarado es cada uno de los 25, que es el libro mayor de soberanía genómica: quién puede secuenciar su propia biodiversidad. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia abierta: los valores pueden hornearse con atribución. Brasil con 221.817 muestras y México con 200.322 frente a El Salvador con 1.637 y Paraguay con 1.946 cuantifican exactamente la asimetría sobre la que se escribió el Protocolo de Nagoya. El campo de país es texto libre tal como lo envió quien depositó («Brazil:Brazil»), así que se filtra del lado del servidor y nunca por coincidencia de cadena local.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, biotech domain. The ENA is the European node of INSDC, the world archive of biological sequences. Futuros counts the samples whose declared country of origin is each of the 25, which is the genomic-sovereignty ledger: who can sequence their own biodiversity. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence open: values may be baked with attribution. Brazil at 221,817 samples and Mexico at 200,322 against El Salvador at 1,637 and Paraguay at 1,946 quantify exactly the asymmetry the Nagoya Protocol was written about. The country field is free text as submitted ('Brazil:Brazil'), so filtering happens server-side and never by local string matching.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio biotecnologia. O ENA é o nó europeu do INSDC, o arquivo mundial de sequências biológicas. A Futuros conta as amostras cujo país de origem declarado é cada um dos 25, que é o livro-razão da soberania genômica: quem consegue sequenciar a própria biodiversidade. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença aberta: os valores podem ser assados com atribuição. O Brasil com 221.817 amostras e o México com 200.322 diante de El Salvador com 1.637 e do Paraguai com 1.946 quantificam exatamente a assimetria sobre a qual o Protocolo de Nagoia foi escrito. O campo de país é texto livre como enviado por quem depositou ('Brazil:Brazil'), então o filtro é feito no servidor e nunca por correspondência local de cadeia.",
    tier: "primary",
    license: "open",
  },
  GWAS_CATALOG_ANCESTRY: {
    key: "GWAS_CATALOG_ANCESTRY",
    acronym: "GWAS Catalog",
    full: "NHGRI-EBI GWAS Catalog · ancestría y país de reclutamiento",
    agency: "National Human Genome Research Institute y EMBL-EBI",
    jurisdiction: "21 de los 25 países; 4 con cero registros",
    url_root: "https://www.ebi.ac.uk",
    url_template: frFixed("https://www.ebi.ac.uk/gwas/docs/file-downloads"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio biotecnología. El GWAS Catalog registra cada estudio de asociación de genoma completo con su país de reclutamiento y la categoría ancestral de los participantes. Futuros lo usa como la medida directa de la brecha de equidad en medicina de precisión. Cobertura verificada por sonda en agosto de 2026: 21 de 25 países con valor recuperado; los 4 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Belice, Guyana, Haití y Nicaragua tienen CERO registros de reclutamiento: la medicina genómica entrenada en cualquier lugar del mundo nunca ha visto a esas poblaciones, y eso señala dónde una cohorte regional tendría el mayor valor marginal. Los encabezados del archivo traen erratas de origen que hay que respetar literalmente al parsear.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, biotech domain. The GWAS Catalog records every genome-wide association study with its country of recruitment and the participants' ancestral category. Futuros uses it as the direct measure of the precision-medicine equity gap. Coverage probe-verified in August 2026: 21 of 25 countries with a fetched value; the remaining 4 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. Belize, Guyana, Haiti and Nicaragua have ZERO recruitment records: genomic medicine trained anywhere on earth has never seen those populations, which identifies where a regional cohort would have the highest marginal value. The file's headers carry upstream typos that must be matched literally when parsing.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio biotecnologia. O GWAS Catalog registra cada estudo de associação de genoma completo com seu país de recrutamento e a categoria ancestral dos participantes. A Futuros o usa como a medida direta da lacuna de equidade em medicina de precisão. Cobertura verificada por sonda em agosto de 2026: 21 de 25 países com valor obtido; os 4 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. Belize, Guiana, Haiti e Nicarágua têm ZERO registros de recrutamento: a medicina genômica treinada em qualquer lugar do mundo nunca viu essas populações, o que aponta onde uma coorte regional teria o maior valor marginal. Os cabeçalhos do arquivo trazem erros de digitação de origem que precisam ser respeitados literalmente ao fazer o parse.",
    tier: "primary",
    license: "open",
  },
  NIH_REPORTER: {
    key: "NIH_REPORTER",
    acronym: "NIH RePORTER",
    full: "NIH RePORTER · financiamiento biomédico estadounidense a instituciones extranjeras",
    agency: "National Institutes of Health, Estados Unidos",
    jurisdiction: "21 de los 25 países; 4 con cero real",
    url_root: "https://reporter.nih.gov",
    url_template: frFixed("https://reporter.nih.gov/search/advanced"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio biotecnología. RePORTER es el registro público de proyectos financiados por los NIH. Futuros lo usa para medir cuánta investigación biomédica de la región paga un solo gobierno extranjero, y NOMBRA las instituciones receptoras. Cobertura verificada por sonda en agosto de 2026: 21 de 25 países con valor recuperado; los 4 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Perú con 404 proyectos y Haití con 211, programas de enfermedades tropicales y VIH donde agencias estadounidenses fijan la agenda, contra Cuba en 0 por el embargo y Chile en 71 pese a una producción científica mucho mayor. Un cambio de política de financiamiento en Estados Unidos es un choque medible sobre instituciones con nombre y apellido.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, biotech domain. RePORTER is the public register of NIH-funded projects. Futuros uses it to measure how much of the region's biomedical research a single foreign government pays for, and it NAMES the recipient institutions. Coverage probe-verified in August 2026: 21 of 25 countries with a fetched value; the remaining 4 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. Peru at 404 projects and Haiti at 211, tropical-disease and HIV programmes where US agencies set the agenda, against Cuba at 0 under the embargo and Chile at 71 despite far larger scientific output. A shift in US funding policy is a measurable shock to named institutions.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio biotecnologia. O RePORTER é o registro público de projetos financiados pelo NIH. A Futuros o usa para medir quanto da pesquisa biomédica da região é paga por um único governo estrangeiro, e NOMEIA as instituições receptoras. Cobertura verificada por sonda em agosto de 2026: 21 de 25 países com valor obtido; os 4 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. O Peru com 404 projetos e o Haiti com 211, programas de doenças tropicais e HIV em que agências estadunidenses definem a agenda, contra Cuba em 0 pelo embargo e o Chile em 71 apesar de uma produção científica muito maior. Uma mudança de política de financiamento nos Estados Unidos é um choque mensurável sobre instituições com nome e sobrenome.",
    tier: "primary",
    license: "open",
  },
  PATHOPLEXUS_LAPIS: {
    key: "PATHOPLEXUS_LAPIS",
    acronym: "Pathoplexus",
    full: "Pathoplexus · base abierta de genomas de patógenos (API LAPIS)",
    agency: "Consorcio Pathoplexus (ETH Zúrich y socios)",
    jurisdiction: "8 de los 25 países con secuencias depositadas",
    url_root: "https://pathoplexus.org",
    url_template: frFixed("https://pathoplexus.org/west-nile-virus"),
    cadence: "Revisión Futuros: quincenal (cada 14 días), acceso sin clave.",
    cadence_en: "Futuros re-check: fortnightly (every 14 days), keyless access.",
    cadence_pt: "Revisão Futuros: quinzenal (a cada 14 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio biotecnología. Pathoplexus es la alternativa de licencia abierta a GISAID, construida porque los términos de acceso de GISAID impiden la redistribución y el análisis reproducible. Para un proyecto de soberanía de datos, es la única base de genómica de patógenos que se puede hornear legalmente. Cobertura verificada por sonda en agosto de 2026: 8 de 25 países con valor recuperado; los 17 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia compartir igual: los valores pueden hornearse con atribución con la obligación de compartir igual aguas abajo. Colombia con 286 genomas de mpox frente a México con 1 muestra que la capacidad de vigilancia es desigual incluso entre vecinos grandes. El conjunto de organismos soportados es pequeño y cambia, así que se consulta y no se fija en código.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, biotech domain. Pathoplexus is the open-licence alternative to GISAID, built because GISAID's access terms make redistribution and reproducible analysis impossible. For a data-sovereignty project it is the only pathogen-genomics database that can legally be baked. Coverage probe-verified in August 2026: 8 of 25 countries with a fetched value; the remaining 17 are published as a fetched zero or a declared absence, never as an estimate. Licence share-alike: values may be baked with attribution with the share-alike obligation travelling downstream. Colombia's 286 mpox genomes against Mexico's 1 show that surveillance capacity is wildly uneven even between large neighbours. The supported organism set is small and changes, so it is queried rather than hardcoded.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio biotecnologia. O Pathoplexus é a alternativa de licença aberta ao GISAID, construída porque os termos de acesso do GISAID impedem a redistribuição e a análise reprodutível. Para um projeto de soberania de dados, é a única base de genômica de patógenos que pode ser assada legalmente. Cobertura verificada por sonda em agosto de 2026: 8 de 25 países com valor obtido; os 17 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença compartilha igual: os valores podem ser assados com atribuição com a obrigação de compartilha igual rio abaixo. A Colômbia com 286 genomas de mpox diante do México com 1 mostra que a capacidade de vigilância é desigual mesmo entre vizinhos grandes. O conjunto de organismos suportados é pequeno e muda, então é consultado e não fixado em código.",
    tier: "secondary",
    license: "share-alike",
  },
  ANVISA_MEDICAMENTOS: {
    key: "ANVISA_MEDICAMENTOS",
    acronym: "ANVISA",
    full: "ANVISA · datos abiertos de medicamentos y productos biológicos registrados",
    agency: "Agência Nacional de Vigilância Sanitária (ANVISA), Brasil",
    jurisdiction: "Brasil",
    url_root: "https://dados.anvisa.gov.br",
    url_template: frFixed("https://dados.anvisa.gov.br/dados/DADOS_ABERTOS_MEDICAMENTOS.csv"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio biotecnología. El registro completo de medicamentos de Brasil, con categoría regulatoria, estado del registro y empresa titular. Futuros lo usa para separar biológicos y biosimilares de genéricos: la diferencia entre un país que formula medicamentos y uno que los fabrica. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Brasil es el único fabricante grande de biológicos de la región y la ANVISA es autoridad de referencia regional de la OPS. La columna de titular lleva el CNPJ, lo que permite el corte entre capital nacional y multinacional sin adivinar por el nombre.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, biotech domain. Brazil's full medicines register, with regulatory category, registration status and holding company. Futuros uses it to separate biologicals and biosimilars from generics: the difference between a country that formulates drugs and one that makes them. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. Brazil is the region's only large biologics manufacturer and ANVISA is a PAHO regional reference authority. The holder column carries the CNPJ, which makes the domestic-versus-multinational split possible without guessing from the name.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio biotecnologia. O registro completo de medicamentos do Brasil, com categoria regulatória, estado do registro e empresa detentora. A Futuros o usa para separar biológicos e biossimilares de genéricos: a diferença entre um país que formula medicamentos e um que os fabrica. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. O Brasil é o único fabricante grande de biológicos da região e a ANVISA é autoridade de referência regional da OPAS. A coluna de detentor traz o CNPJ, o que permite o corte entre capital nacional e multinacional sem adivinhar pelo nome.",
    tier: "primary",
    license: "open",
  },
  CTGOV_V2: {
    key: "CTGOV_V2",
    acronym: "ClinicalTrials.gov",
    full: "ClinicalTrials.gov · API v2 del registro de ensayos clínicos",
    agency: "National Library of Medicine, National Institutes of Health, Estados Unidos",
    jurisdiction: "Los 25 países con valor recuperado",
    url_root: "https://clinicaltrials.gov",
    url_template: frName((n) => `https://clinicaltrials.gov/search?locStr=${encodeURIComponent(n)}`, "https://clinicaltrials.gov/search"),
    cadence: "Revisión Futuros: semanal (cada 7 días), acceso sin clave.",
    cadence_en: "Futuros re-check: weekly (every 7 days), keyless access.",
    cadence_pt: "Revisão Futuros: semanal (a cada 7 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio biotecnología. El registro estadounidense de ensayos clínicos, el más completo del mundo. Futuros toma los ensayos con sede en cada país, el corte por clase de patrocinador (industria frente a otros) como razón de dependencia, y la distribución por fase y año de inicio. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia abierta: los valores pueden hornearse con atribución. Los conteos son PISOS, no totales: los ensayos registrados solo en ReBEC, RPCEC o REPEC son invisibles aquí porque el ICTRP de la OMS no tiene API pública y los registros nacionales no respondieron. Eso vale sobre todo para los 72 ensayos de Cuba.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, biotech domain. The United States clinical-trials register, the world's most complete. Futuros takes trials with a site in each country, the sponsor-class split (industry versus other) as a dependency ratio, and the distribution by phase and start year. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence open: values may be baked with attribution. Counts are FLOORS, not totals: trials registered only in ReBEC, RPCEC or REPEC are invisible here because the WHO ICTRP has no public API and the national registries were unreachable. That applies above all to Cuba's 72 trials.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio biotecnologia. O registro estadunidense de ensaios clínicos, o mais completo do mundo. A Futuros usa os ensaios com sede em cada país, o corte por classe de patrocinador (indústria frente a outros) como razão de dependência, e a distribuição por fase e ano de início. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença aberta: os valores podem ser assados com atribuição. As contagens são PISOS, não totais: os ensaios registrados apenas no ReBEC, RPCEC ou REPEC são invisíveis aqui porque o ICTRP da OMS não tem API pública e os registros nacionais não responderam. Isso vale sobretudo para os 72 ensaios de Cuba.",
    tier: "primary",
    license: "open",
  },
  ABSCH_IRCC: {
    key: "ABSCH_IRCC",
    acronym: "ABSCH IRCC",
    full: "Centro de Intercambio de Información sobre ABS · certificados internacionalmente reconocidos de cumplimiento",
    agency: "Secretaría del Convenio sobre la Diversidad Biológica (Protocolo de Nagoya)",
    jurisdiction: "11 de los 25 países con certificados publicados; 14 en cero",
    url_root: "https://absch.cbd.int",
    url_template: frFixed("https://absch.cbd.int/en/search/nationalRecords?schema=absPermit"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio biotecnología. Los IRCC son la única prueba exigible bajo el Protocolo de Nagoya de que un país cobró por el acceso a sus recursos genéticos. Futuros cuenta los certificados publicados por país, por año y por materia. Cobertura verificada por sonda en agosto de 2026: 11 de 25 países con valor recuperado; los 14 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. El conteo correcto es 11 presentes y 14 en cero, no 13 y 12 como decía la prosa del registro contra su propia lista: el hallazgo de titular es la ausencia y subestimarla en dos países la debilita. Leído junto al ENA, el contraste es brutal: Brasil tiene 221.817 muestras genómicas depositadas y CERO certificados publicados, mientras Guyana y Panamá, con muchísimo menos material, sí administran el trámite.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, biotech domain. IRCCs are the only enforceable proof under the Nagoya Protocol that a country charged for access to its genetic resources. Futuros counts published certificates per country, per year and by subject matter. Coverage probe-verified in August 2026: 11 of 25 countries with a fetched value; the remaining 14 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The correct count is 11 present and 14 at zero, not 13 and 12 as the record's prose said against its own list: the headline finding is the absence, and understating it by two countries weakens it. Read against the ENA the contrast is brutal: Brazil has 221,817 deposited genomic samples and ZERO published certificates, while Guyana and Panama, with far less material, do administer the paperwork.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio biotecnologia. Os IRCC são a única prova exigível sob o Protocolo de Nagoia de que um país cobrou pelo acesso a seus recursos genéticos. A Futuros conta os certificados publicados por país, por ano e por matéria. Cobertura verificada por sonda em agosto de 2026: 11 de 25 países com valor obtido; os 14 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. A contagem correta é 11 presentes e 14 em zero, não 13 e 12 como dizia a prosa do registro contra sua própria lista: o achado de manchete é a ausência, e subestimá-la em dois países a enfraquece. Lido junto ao ENA, o contraste é brutal: o Brasil tem 221.817 amostras genômicas depositadas e ZERO certificados publicados, enquanto Guiana e Panamá, com muitíssimo menos material, administram o trâmite.",
    tier: "primary",
    license: "cite-only",
  },
  ABSCH_NATIONAL_MEASURES: {
    key: "ABSCH_NATIONAL_MEASURES",
    acronym: "ABSCH medidas",
    full: "Centro de Intercambio de Información sobre ABS · medidas legislativas y administrativas nacionales",
    agency: "Secretaría del Convenio sobre la Diversidad Biológica (Protocolo de Nagoya)",
    jurisdiction: "14 de los 25 países con medidas notificadas; 11 sin ninguna",
    url_root: "https://absch.cbd.int",
    url_template: frFixed("https://absch.cbd.int/en/search/nationalRecords?schema=measure"),
    cadence: "Revisión Futuros: bimestral (cada 60 días), acceso sin clave.",
    cadence_en: "Futuros re-check: bimonthly (every 60 days), keyless access.",
    cadence_pt: "Revisão Futuros: bimestral (a cada 60 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio biotecnología. Registro de las medidas legislativas, administrativas y de política sobre acceso y distribución de beneficios que cada país ha notificado. Emparejado con los certificados IRCC separa dos fracasos muy distintos: no tener ley y tener ley sin maquinaria. Cobertura verificada por sonda en agosto de 2026: 14 de 25 países con valor recuperado; los 11 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. El conteo correcto es 14 presentes y 11 en cero: la prosa del registro decía 16 y 9 y se contradecía con su propio arreglo. Brasil tiene 1 medida notificada y 0 certificados, es decir ley con maquinaria detenida.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, biotech domain. A register of the access-and-benefit-sharing legislative, administrative and policy measures each country has notified. Paired with the IRCC certificates it separates two very different failures: having no law, and having a law with no machinery. Coverage probe-verified in August 2026: 14 of 25 countries with a fetched value; the remaining 11 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The correct count is 14 present and 11 at zero: the record's prose said 16 and 9 and contradicted its own array. Brazil has 1 notified measure and 0 certificates, that is, a law with the machinery idle.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio biotecnologia. Registro das medidas legislativas, administrativas e de política sobre acesso e repartição de benefícios que cada país notificou. Emparelhado com os certificados IRCC separa dois fracassos muito distintos: não ter lei e ter lei sem maquinaria. Cobertura verificada por sonda em agosto de 2026: 14 de 25 países com valor obtido; os 11 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. A contagem correta é 14 presentes e 11 em zero: a prosa do registro dizia 16 e 9 e contradizia seu próprio arranjo. O Brasil tem 1 medida notificada e 0 certificados, isto é, lei com a maquinaria parada.",
    tier: "curated",
    license: "cite-only",
  },
  IGEM_TEAMS: {
    key: "IGEM_TEAMS",
    acronym: "iGEM",
    full: "iGEM · registro de equipos de biología sintética por país",
    agency: "iGEM Foundation",
    jurisdiction: "4 de los 25 países con equipos; 21 sin ninguno",
    url_root: "https://igem.org",
    url_template: frFixed("https://teams.igem.org/"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio biotecnología. iGEM es la competencia mundial de biología sintética universitaria y su registro de equipos es el proxy más limpio disponible de la cantera formativa de un país en el área. Futuros cuenta equipos DISTINTOS por país y año. Cobertura verificada por sonda en agosto de 2026: 4 de 25 países con valor recuperado; los 21 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Los conteos deben deduplicarse por identificador de equipo o se cuentan filas de institución: la cifra correcta es 12 equipos regionales, no 14, con una participación de 12 de 415 (2,9%), y China tiene 197 equipos distintos, no 224. El hallazgo cualitativo sobrevive intacto: 21 de 25 países no presentaron a nadie en 2024.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, biotech domain. iGEM is the world university synthetic-biology competition and its team registry is the cleanest available proxy for a country's training pipeline in the field. Futuros counts DISTINCT teams per country and year. Coverage probe-verified in August 2026: 4 of 25 countries with a fetched value; the remaining 21 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Counts must be deduplicated on team id or institution rows get counted: the correct figure is 12 regional teams, not 14, a 12-of-415 share (2.9%), and China has 197 distinct teams, not 224. The qualitative finding survives intact: 21 of 25 countries fielded nobody in 2024.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio biotecnologia. O iGEM é a competição mundial de biologia sintética universitária e seu registro de equipes é o proxy mais limpo disponível do celeiro formativo de um país na área. A Futuros conta equipes DISTINTAS por país e ano. Cobertura verificada por sonda em agosto de 2026: 4 de 25 países com valor obtido; os 21 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. As contagens precisam ser deduplicadas por identificador de equipe ou contam-se linhas de instituição: a cifra correta é 12 equipes regionais, não 14, com participação de 12 de 415 (2,9%), e a China tem 197 equipes distintas, não 224. O achado qualitativo sobrevive intacto: 21 de 25 países não apresentaram ninguém em 2024.",
    tier: "secondary",
    license: "cite-only",
  },
  GLOBAL_BIOLABS: {
    key: "GLOBAL_BIOLABS",
    acronym: "Global BioLabs",
    full: "Global BioLabs · inventario mundial de laboratorios BSL-4 y BSL-3+",
    agency: "King's College London y Schar School, George Mason University",
    jurisdiction: "América del Sur: un laboratorio BSL-4 planificado, en Brasil",
    url_root: "https://www.globalbiolabs.org",
    url_template: frFixed("https://www.globalbiolabs.org/map"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso sin clave.",
    cadence_en: "Futuros re-check: annual (every 365 days), keyless access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio biotecnología. Global BioLabs inventaría los laboratorios de máxima contención del mundo y puntúa la gobernanza de bioseguridad de los países que los albergan. Futuros lo usa para una afirmación acotada y verificable sobre la infraestructura de contención de la región. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. La afirmación es la del informe, textual: América del Sur tiene un laboratorio BSL-4 PLANIFICADO, en Brasil, y ninguno operativo. No hay JSON ni CSV: la fuente es el PDF del informe, así que se conecta como proveedor de documento con fragmento y enlace.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, biotech domain. Global BioLabs inventories the world's maximum-containment laboratories and scores the biosafety governance of the countries hosting them. Futuros uses it for one bounded, verifiable claim about the region's containment infrastructure. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The claim is the report's own, verbatim: South America has one PLANNED BSL-4 laboratory, in Brazil, and none operational. There is no JSON or CSV: the source is the report PDF, so it is wired as a document provider with snippet and link.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio biotecnologia. O Global BioLabs inventaria os laboratórios de máxima contenção do mundo e pontua a governança de biossegurança dos países que os abrigam. A Futuros o usa para uma afirmação delimitada e verificável sobre a infraestrutura de contenção da região. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. A afirmação é a do relatório, textual: a América do Sul tem um laboratório BSL-4 PLANEJADO, no Brasil, e nenhum operacional. Não há JSON nem CSV: a fonte é o PDF do relatório, então é conectada como provedor de documento com trecho e link.",
    tier: "secondary",
    license: "cite-only",
  },
  // quantum
  OPENALEX_QUANTUM_WORKS: {
    key: "OPENALEX_QUANTUM_WORKS",
    acronym: "OpenAlex cuántica",
    full: "OpenAlex · corte temático de computación cuántica",
    agency: "OurResearch (OpenAlex)",
    jurisdiction: "14 de los 25 países con producción cuántica",
    url_root: "https://openalex.org",
    url_template: frLink((c, _i, y) => `https://openalex.org/works?filter=primary_topic.id:T10682,authorships.countries:${c}${oaYear(y)}`, "https://openalex.org/works"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. Corte de OpenAlex sobre el tema estrecho de algoritmos y arquitecturas de computación cuántica. Futuros toma los trabajos por país y año y la participación regional en la producción mundial. Cobertura verificada por sonda en agosto de 2026: 14 de 25 países con valor recuperado; los 11 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. El tema adyacente de transporte cuántico tiene 143 mil trabajos y no es computación cuántica: ampliar el filtro infla la cifra sin avisar. Filtrar por primary_topic da conteos conservadores y por topics da alrededor del doble; se elige uno y se mantiene fijo o la serie se rompe.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. An OpenAlex slice over the narrow quantum-computing algorithms and architecture topic. Futuros takes works per country and year and the regional share of world output. Coverage probe-verified in August 2026: 14 of 25 countries with a fetched value; the remaining 11 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. The adjacent quantum-transport topic holds 143,000 works and is not quantum computing: widening the filter inflates the figure without warning. Filtering on primary_topic gives conservative counts and on topics roughly double; one is picked and kept fixed or the series breaks.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. Corte do OpenAlex sobre o tema estreito de algoritmos e arquiteturas de computação quântica. A Futuros usa os trabalhos por país e ano e a participação regional na produção mundial. Cobertura verificada por sonda em agosto de 2026: 14 de 25 países com valor obtido; os 11 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. O tema adjacente de transporte quântico tem 143 mil trabalhos e não é computação quântica: ampliar o filtro infla a cifra sem aviso. Filtrar por primary_topic dá contagens conservadoras e por topics cerca do dobro; escolhe-se um e mantém-se fixo ou a série quebra.",
    tier: "curated",
    license: "open",
  },
  OPENAIRE_QUANTUM: {
    key: "OPENAIRE_QUANTUM",
    acronym: "OpenAIRE cuántica",
    full: "OpenAIRE Graph · producción cuántica por país",
    agency: "OpenAIRE AMKE (infraestructura europea de ciencia abierta)",
    jurisdiction: "Los 25 países con valor recuperado; 6 con cero duro",
    url_root: "https://explore.openaire.eu",
    url_template: frLink((c) => `https://explore.openaire.eu/search/find/research-outcomes?f0=q&fv0=quantum%20computing&country=%22${c}%22`, "https://explore.openaire.eu/search/find/research-outcomes"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. OpenAIRE agrega repositorios institucionales además de revistas, incluidos los de habla hispana y portuguesa que OpenAlex subcuenta. Es la única fuente cuántica que resuelve los 25 países con un número recuperado. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia compartir igual: los valores pueden hornearse con atribución con la obligación de compartir igual aguas abajo. Seis países dan cero y es un cero creíble porque la API respondió 200 con cuerpo bien formado. Hay que enviar format=json Y la cabecera Accept o la respuesta vuelve en XML; size=0 devuelve un cuerpo de 333 bytes con el total, que es el barrido barato.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. OpenAIRE aggregates institutional repositories as well as journals, including the Spanish- and Portuguese-language ones OpenAlex under-counts. It is the only quantum source that resolves all 25 countries with a fetched number. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence share-alike: values may be baked with attribution with the share-alike obligation travelling downstream. Six countries return zero and it is a credible zero because the API answered 200 with a well-formed body. Both format=json AND the Accept header must be sent or the response comes back as XML; size=0 returns a 333-byte body carrying the total, which is the cheap sweep.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. O OpenAIRE agrega repositórios institucionais além de revistas, incluídos os de língua espanhola e portuguesa que o OpenAlex subconta. É a única fonte quântica que resolve os 25 países com um número obtido. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença compartilha igual: os valores podem ser assados com atribuição com a obrigação de compartilha igual rio abaixo. Seis países dão zero e é um zero crível porque a API respondeu 200 com corpo bem formado. É preciso enviar format=json E o cabeçalho Accept ou a resposta volta em XML; size=0 devolve um corpo de 333 bytes com o total, que é a varredura barata.",
    tier: "curated",
    license: "share-alike",
  },
  UNITARY_QOSS_SURVEY: {
    key: "UNITARY_QOSS_SURVEY",
    acronym: "Unitary QOSS",
    full: "Unitary Foundation · encuesta de software cuántico de código abierto",
    agency: "Unitary Foundation",
    jurisdiction: "Los 25 países listados explícitamente; 17 con cero registrado",
    url_root: "https://unitaryfoundation.github.io",
    url_template: frFixed("https://unitaryfoundation.github.io/survey-2025/"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso sin clave.",
    cadence_en: "Futuros re-check: annual (every 365 days), keyless access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. La única fuente abierta que mide PERSONAS del ámbito cuántico y no artículos: profesionales de software cuántico por país. Nombra los 25 explícitamente, así que un cero es un cero REGISTRADO y no una fila faltante. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. México con 16 supera a Brasil con 13, invirtiendo el orden de las publicaciones: es un hallazgo sobre dónde está la capacidad aplicada frente a la académica. Es una encuesta en línea autoseleccionada, con n pequeño, y así se etiqueta cada cifra.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. The only open source that measures quantum PEOPLE rather than papers: quantum software practitioners per country. It names all 25 explicitly, so a zero is a RECORDED zero and not a missing row. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence cite-only: cite and link only, its values are never baked into the corpus. Mexico at 16 edges Brazil at 13, inverting the publication ranking: a finding about where applied rather than academic capacity sits. It is a self-selected online survey with a small n, and every figure is labelled that way.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. A única fonte aberta que mede PESSOAS do âmbito quântico e não artigos: profissionais de software quântico por país. Nomeia os 25 explicitamente, então um zero é um zero REGISTRADO e não uma linha faltante. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. O México com 16 supera o Brasil com 13, invertendo a ordem das publicações: é um achado sobre onde está a capacidade aplicada frente à acadêmica. É uma pesquisa on-line autosselecionada, com n pequeno, e assim cada cifra é rotulada.",
    tier: "secondary",
    license: "cite-only",
  },
  GITHUB_INNOVATION_GRAPH_QUANTUM: {
    key: "GITHUB_INNOVATION_GRAPH_QUANTUM",
    acronym: "GitHub IG cuántica",
    full: "GitHub Innovation Graph · actividad en el tema de computación cuántica por economía",
    agency: "GitHub, Inc.",
    jurisdiction: "Global (32 filas de economía por trimestre; ninguna de la región)",
    url_root: "https://innovationgraph.github.com",
    url_template: frFixed("https://innovationgraph.github.com/global-metrics/programming-languages"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. El Innovation Graph publica trimestralmente los temas de repositorio más activos por economía. Futuros lo usa como el complemento de práctica a los conteos de publicaciones: quién escribe código cuántico, no quién publica sobre él. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia abierta: los valores pueden hornearse con atribución. El encuadre es obligatorio: los temas se reportan solo por encima de un umbral de privacidad y volumen, así que esto se publica como «nunca supera el umbral de reporte de GitHub» y NUNCA como «cero desarrolladores». Con esa redacción, el hallazgo es presencia investigadora y ausencia de ingeniería.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. The Innovation Graph publishes the most active repository topics per economy each quarter. Futuros uses it as the practice complement to publication counts: who writes quantum code, not who publishes about it. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence open: values may be baked with attribution. The framing is mandatory: topics are reported only above a privacy and volume threshold, so this is published as 'never rises above GitHub's reporting threshold' and NEVER as 'zero developers'. With that wording the finding is research presence and engineering absence.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. O Innovation Graph publica trimestralmente os temas de repositório mais ativos por economia. A Futuros o usa como complemento de prática às contagens de publicações: quem escreve código quântico, não quem publica sobre isso. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença aberta: os valores podem ser assados com atribuição. O enquadramento é obrigatório: os temas são reportados apenas acima de um limiar de privacidade e volume, então isso é publicado como 'nunca supera o limiar de reporte do GitHub' e NUNCA como 'zero desenvolvedores'. Com essa redação, o achado é presença de pesquisa e ausência de engenharia.",
    tier: "curated",
    license: "open",
  },
  WIKIDATA_QUANTUM_HARDWARE: {
    key: "WIKIDATA_QUANTUM_HARDWARE",
    acronym: "Wikidata cuántica",
    full: "Wikidata · computadoras cuánticas con nombre y país anfitrión (SPARQL)",
    agency: "Wikimedia Foundation (Wikidata)",
    jurisdiction: "Global (9 máquinas con país declarado; ninguna en la región)",
    url_root: "https://www.wikidata.org",
    // A re-runnable WDQS permalink for the exact world roster behind the value:
    // every instance of (or subclass of) Q176555 "quantum computer" with its host
    // country. Verified 2026-08-23: 9 bindings, matching the adapter's own count.
    // The bare query-service home it replaced was a landing page, not a record.
    url_template: frFixed(
      "https://query.wikidata.org/#SELECT%20%3Fitem%20%3FitemLabel%20%3FcountryLabel%20%3Fiso3%20%3Finception%20WHERE%20%7B%0A%20%20%3Fitem%20wdt%3AP31%2Fwdt%3AP279%2A%20wd%3AQ176555%20.%0A%20%20OPTIONAL%20%7B%20%3Fitem%20wdt%3AP17%20%3Fcountry%20.%20OPTIONAL%20%7B%20%3Fcountry%20wdt%3AP298%20%3Fiso3%20.%20%7D%20%7D%0A%20%20OPTIONAL%20%7B%20%3Fitem%20wdt%3AP571%20%3Finception%20.%20%7D%0A%20%20SERVICE%20wikibase%3Alabel%20%7B%20bd%3AserviceParam%20wikibase%3Alanguage%20%22en%2Ces%22.%20%7D%0A%7D",
    ),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. Una consulta SPARQL sobre Wikidata devuelve las computadoras cuánticas con nombre propio y su país anfitrión. Futuros la usa porque el resultado es reejecutable y verificable en cada ciclo de ingesta. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia abierta: los valores pueden hornearse con atribución. La cobertura de hardware en Wikidata es DELGADA: varias máquinas importantes no tienen declaración de país, así que «sin país» no equivale a «sin máquina». Se reporta estrictamente como «máquinas con nombre y país declarado en el registro estructurado abierto», que es una afirmación más chica y verdadera.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. A SPARQL query over Wikidata returns the named quantum computers and their host country. Futuros uses it because the result is re-runnable and verifiable on every ingestion cycle. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence open: values may be baked with attribution. Wikidata's hardware coverage is THIN: several major machines carry no country statement at all, so 'no country' does not equal 'no machine'. It is reported strictly as 'named machines with a declared country in the open structured record', which is a smaller and true claim.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. Uma consulta SPARQL sobre o Wikidata devolve os computadores quânticos com nome próprio e seu país anfitrião. A Futuros a usa porque o resultado é reexecutável e verificável a cada ciclo de ingestão. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença aberta: os valores podem ser assados com atribuição. A cobertura de hardware no Wikidata é FINA: várias máquinas importantes não têm declaração de país, então 'sem país' não equivale a 'sem máquina'. É reportado estritamente como 'máquinas com nome e país declarado no registro estruturado aberto', que é uma afirmação menor e verdadeira.",
    tier: "curated",
    license: "open",
  },
  ARXIV_QUANTPH: {
    key: "ARXIV_QUANTPH",
    acronym: "arXiv quant-ph",
    full: "arXiv quant-ph · flujo de preprints (OAI-PMH)",
    agency: "arXiv, Universidad Cornell",
    jurisdiction: "Global (sin campo de país)",
    url_root: "https://arxiv.org",
    url_template: frFixed("https://arxiv.org/list/quant-ph/recent"),
    cadence: "Revisión Futuros: semanal (cada 7 días), acceso sin clave.",
    cadence_en: "Futuros re-check: weekly (every 7 days), keyless access.",
    cadence_pt: "Revisão Futuros: semanal (a cada 7 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. El canal quant-ph de arXiv es el registro canónico del campo cuántico y publica meses antes que cualquier revista indexada. Futuros lo usa como denominador de ritmo y como clave de unión hacia OpenAlex, donde sí hay país. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia abierta: los valores pueden hornearse con atribución. No tiene campo de afiliación ni de país y el rodeo por texto de afiliación devuelve cero, lo que lo prueba: nunca se conecta como fuente por país. Que el registro canónico del campo no pueda decir DÓNDE se hizo el trabajo es parte de por qué la capacidad cuántica del Sur global es sistemáticamente invisible.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. arXiv's quant-ph feed is the field's canonical record and publishes months before any indexed journal. Futuros uses it as the pace denominator and as the join key into OpenAlex, where country does exist. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence open: values may be baked with attribution. It has no affiliation or country field and the affiliation-text workaround returns zero, which proves it: it is never wired as a per-country source. That the field's canonical record cannot say WHERE the work happened is part of why Global South quantum capacity is systematically invisible.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. O canal quant-ph do arXiv é o registro canônico do campo quântico e publica meses antes de qualquer revista indexada. A Futuros o usa como denominador de ritmo e como chave de junção para o OpenAlex, onde há país. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença aberta: os valores podem ser assados com atribuição. Não tem campo de afiliação nem de país e o contorno por texto de afiliação devolve zero, o que o comprova: nunca é conectado como fonte por país. Que o registro canônico do campo não consiga dizer ONDE o trabalho foi feito é parte de por que a capacidade quântica do Sul global é sistematicamente invisível.",
    tier: "secondary",
    license: "open",
  },
  METRIQ_DATA: {
    key: "METRIQ_DATA",
    acronym: "Metriq",
    full: "Unitary Foundation Metriq · resultados de referencia de hardware cuántico",
    agency: "Unitary Foundation",
    jurisdiction: "Global (dispositivos en Estados Unidos, Europa y China; ninguno en la región)",
    url_root: "https://github.com/unitaryfoundation",
    url_template: frFixed("https://github.com/unitaryfoundation/metriq-data/tree/main/metriq-gym"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. Metriq publica mediciones reproducibles y fechadas de fidelidad y error por compuerta en dispositivos cuánticos con nombre. Es la respuesta técnica honesta a la pregunta de qué tan lejos está la región de la frontera. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia CC BY: los valores pueden hornearse con atribución. No hay ningún dispositivo alojado en la región en ninguna versión del banco de pruebas, y esa es la cifra que sostiene el argumento de acceso en la nube frente a adquisición de hardware: el registro de referencia es lo que un programa regional tendría que igualar, y se mueve cada mes.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. Metriq publishes reproducible, dated fidelity and per-gate error measurements on named quantum devices. It is the honest technical answer to how far behind the frontier the region is. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence CC BY: values may be baked with attribution. No device hosted in the region appears in any benchmark version, and that figure is what supports the cloud-access rather than hardware-acquisition argument: the benchmark record is what a regional programme would have to match, and it moves monthly.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. O Metriq publica medições reprodutíveis e datadas de fidelidade e erro por porta em dispositivos quânticos com nome. É a resposta técnica honesta à pergunta de quão longe a região está da fronteira. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença CC BY: os valores podem ser assados com atribuição. Não há nenhum dispositivo hospedado na região em nenhuma versão da bancada, e essa é a cifra que sustenta o argumento de acesso em nuvem frente à aquisição de hardware: o registro de referência é o que um programa regional teria de igualar, e ele se move a cada mês.",
    tier: "secondary",
    license: "cc-by",
  },
  WIKIPEDIA_QPU_LIST: {
    key: "WIKIPEDIA_QPU_LIST",
    acronym: "Wikipedia QPU",
    full: "Wikipedia · lista de procesadores cuánticos",
    agency: "Wikimedia Foundation (Wikipedia en inglés)",
    jurisdiction: "Global (112 dispositivos catalogados; ninguno en la región)",
    url_root: "https://en.wikipedia.org",
    url_template: frFixed("https://en.wikipedia.org/wiki/List_of_quantum_processors"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. Una tabla mucho más grande que el registro estructurado de Wikidata, con recuento de cúbits, tecnología, fidelidad y fecha por dispositivo. Futuros la usa como segundo testigo independiente del cero regional y como trayectoria histórica de la frontera técnica. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia compartir igual: solo cita y enlace, sus valores nunca se hornean en el corpus. Es una fuente terciaria y se cita como tal, con la fecha de recuperación: su función es corroborar, no fundar. El artículo no nombra a ningún país de la región en ninguna de sus 112 filas de dispositivo.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. A far larger table than Wikidata's structured record, with qubit count, technology, fidelity and date per device. Futuros uses it as an independent second witness to the regional zero and as the historical trajectory of the technical frontier. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence share-alike: cite and link only, its values are never baked into the corpus. It is a tertiary source and is cited as such, with the retrieval date: its job is to corroborate, not to found. The article names no country of the region in any of its 112 device rows.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. Uma tabela muito maior que o registro estruturado do Wikidata, com contagem de qubits, tecnologia, fidelidade e data por dispositivo. A Futuros a usa como segunda testemunha independente do zero regional e como trajetória histórica da fronteira técnica. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença compartilha igual: apenas citação e link, seus valores nunca são assados no corpus. É uma fonte terciária e é citada como tal, com a data de recuperação: sua função é corroborar, não fundamentar. O artigo não nomeia nenhum país da região em nenhuma de suas 112 linhas de dispositivo.",
    tier: "secondary",
    license: "share-alike",
  },
  QURECA_QUANTUM_INVESTMENT: {
    key: "QURECA_QUANTUM_INVESTMENT",
    acronym: "QURECA",
    full: "QURECA · iniciativas cuánticas nacionales e inversión anunciada",
    agency: "QURECA Ltd. (consultora del sector cuántico)",
    jurisdiction: "Brasil es el único país de la región seguido",
    url_root: "https://www.qureca.com",
    url_template: frFixed("https://www.qureca.com/quantum-initiatives-worldwide/"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. QURECA compila el dinero público anunciado para tecnologías cuánticas por país y los vehículos de financiamiento nombrados. Es la única cifra de inversión cuántica que alguien publica de forma comparable. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Es una consultora y una fuente SECUNDARIA: las cifras son compromisos ANUNCIADOS agregados de comunicados, no ejecución presupuestaria auditada, y se atribuyen y fechan siempre. Que solo siga a un país de la región es en sí el argumento de un instrumento regional mancomunado en vez de 25 nacionales.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. QURECA compiles announced public money for quantum technologies per country and the named funding vehicles. It is the only quantum investment figure anyone publishes comparably. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. It is a consultancy and a SECONDARY source: the figures are ANNOUNCED commitments aggregated from press releases, not audited budget execution, and are always attributed and dated. That it tracks only one country in the region is itself the argument for a pooled regional instrument rather than 25 national ones.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. A QURECA compila o dinheiro público anunciado para tecnologias quânticas por país e os veículos de financiamento nomeados. É a única cifra de investimento quântico que alguém publica de forma comparável. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. É uma consultoria e uma fonte SECUNDÁRIA: as cifras são compromissos ANUNCIADOS agregados de comunicados, não execução orçamentária auditada, e são sempre atribuídas e datadas. Que acompanhe apenas um país da região é, em si, o argumento por um instrumento regional mancomunado em vez de 25 nacionais.",
    tier: "secondary",
    license: "cite-only",
  },
  OECD_STIP_QUANTUM: {
    key: "OECD_STIP_QUANTUM",
    acronym: "STIP cuántica",
    full: "EC-OECD STIP Compass · iniciativas nacionales de política cuántica",
    agency: "Comisión Europea y OCDE (encuesta STIP)",
    jurisdiction: "7 de los 25 países encuestados; 18 no participan",
    url_root: "https://stip.oecd.org",
    url_template: frFixed("https://stip.oecd.org/stip/interactive-dashboards/policy-initiatives"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso sin clave.",
    cadence_en: "Futuros re-check: annual (every 365 days), keyless access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. Corte cuántico de la encuesta STIP: qué países declaran una iniciativa nacional explícita de política cuántica, con año de inicio, ministerio responsable, objetivos y rango presupuestario. Cobertura verificada por sonda en agosto de 2026: 7 de 25 países con valor recuperado; los 18 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Hay que deduplicar por identificador de iniciativa: las 129 iniciativas mundiales del conteo bruto son 83 distintas. La región aporta tres, no dos, porque «Smart Colombia» (2024) también califica. Dieciocho de los 25 países ni siquiera son encuestados, y esa es la prueba de ausencia por el lado de la política.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. The quantum slice of the STIP survey: which countries declare an explicit national quantum policy initiative, with start year, responsible ministry, objectives and budget range. Coverage probe-verified in August 2026: 7 of 25 countries with a fetched value; the remaining 18 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Deduplication on initiative id is required: the 129 worldwide initiatives of the raw count are 83 distinct ones. The region contributes three, not two, because 'Smart Colombia' (2024) also qualifies. Eighteen of the 25 countries are not surveyed at all, and that is the policy-side absence proof.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. Corte quântico da pesquisa STIP: quais países declaram uma iniciativa nacional explícita de política quântica, com ano de início, ministério responsável, objetivos e faixa orçamentária. Cobertura verificada por sonda em agosto de 2026: 7 de 25 países com valor obtido; os 18 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. É preciso deduplicar por identificador de iniciativa: as 129 iniciativas mundiais da contagem bruta são 83 distintas. A região aporta três, não duas, porque 'Smart Colombia' (2024) também qualifica. Dezoito dos 25 países sequer são pesquisados, e essa é a prova de ausência pelo lado da política.",
    tier: "curated",
    license: "cite-only",
  },
  OPENALEX_QUANTUM_INSTITUTIONS: {
    key: "OPENALEX_QUANTUM_INSTITUTIONS",
    acronym: "OpenAlex inst. cuánticas",
    full: "OpenAlex · instituciones que hacen investigación cuántica (corte de entidades)",
    agency: "OurResearch (OpenAlex)",
    jurisdiction: "Por país; verificado en Brasil",
    url_root: "https://openalex.org",
    url_template: frLink((c) => `https://openalex.org/institutions?filter=country_code:${c}`, "https://openalex.org/institutions"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio cuántica. Agrupa la producción cuántica por institución para nombrar los laboratorios reales con los que se diseñaría un piloto, y para medir cuántas instituciones sostienen toda la producción de un país. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Defecto que habría publicado datos falsos: como el agrupamiento incluye TODAS las instituciones de un artículo en coautoría, Paraguay devuelve 30 grupos, casi todos europeos. Un adaptador ingenuo publicaría «Universidad de Zúrich» como institución cuántica paraguaya. Hay que filtrar por país de la institución, no por país de la autoría.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, quantum domain. It groups quantum output by institution to name the real laboratories a pilot would be designed with, and to measure how few institutions carry a country's entire output. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. A defect that would have shipped false data: because the grouping includes EVERY institution on a co-authored paper, Paraguay returns 30 groups, nearly all European. A naive adapter would publish 'University of Zurich' as a Paraguayan quantum institution. Filtering must be on institution country, not authorship country.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio quântica. Agrupa a produção quântica por instituição para nomear os laboratórios reais com os quais um piloto seria desenhado, e para medir quantas instituições sustentam toda a produção de um país. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. Defeito que teria publicado dados falsos: como o agrupamento inclui TODAS as instituições de um artigo em coautoria, o Paraguai devolve 30 grupos, quase todos europeus. Um adaptador ingênuo publicaria 'Universidade de Zurique' como instituição quântica paraguaia. É preciso filtrar por país da instituição, não por país da autoria.",
    tier: "curated",
    license: "open",
  },
  // space
  UNOOSA_OSOINDEX: {
    key: "UNOOSA_OSOINDEX",
    acronym: "UNOOSA",
    full: "UNOOSA · índice en línea de objetos lanzados al espacio ultraterrestre",
    agency: "Oficina de Asuntos del Espacio Ultraterrestre de las Naciones Unidas (UNOOSA)",
    jurisdiction: "13 de los 25 países han registrado objetos; 12 nunca",
    url_root: "https://www.unoosa.org",
    url_template: frFixed("https://www.unoosa.org/oosa/osoindex/search-ng.jspx"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. El registro de la ONU es el libro mayor DE DERECHO de la soberanía espacial: qué estado ha inscrito qué objeto bajo el Convenio sobre Registro, desde qué año y en qué situación orbital. Cobertura verificada por sonda en agosto de 2026: 13 de 25 países con valor recuperado; los 12 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Doce de los 25 países no han registrado NUNCA un solo objeto. Uruguay, con 53, supera a Argentina y México (19 cada uno) porque la constelación de Satellogic está registrada bajo bandera uruguaya: un estado pequeño comprando presencia espacial por domicilio corporativo y no por programa nacional.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. The UN register is the DE JURE ledger of space sovereignty: which state has registered which object under the Registration Convention, from what year and in what orbital status. Coverage probe-verified in August 2026: 13 of 25 countries with a fetched value; the remaining 12 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Twelve of the 25 countries have NEVER registered a single object. Uruguay, at 53, outranks Argentina and Mexico (19 each) because Satellogic's constellation is registered under the Uruguayan flag: a small state buying space presence through corporate domicile rather than a national programme.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. O registro da ONU é o livro-razão DE DIREITO da soberania espacial: qual estado inscreveu qual objeto sob a Convenção de Registro, desde que ano e em que situação orbital. Cobertura verificada por sonda em agosto de 2026: 13 de 25 países com valor obtido; os 12 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Doze dos 25 países NUNCA registraram um único objeto. O Uruguai, com 53, supera Argentina e México (19 cada) porque a constelação da Satellogic está registrada sob bandeira uruguaia: um estado pequeno comprando presença espacial por domicílio corporativo e não por programa nacional.",
    tier: "primary",
    license: "cite-only",
  },
  GCAT_SATCAT: {
    key: "GCAT_SATCAT",
    acronym: "GCAT",
    full: "GCAT · catálogo general de objetos espaciales artificiales (McDowell)",
    agency: "Jonathan McDowell, Harvard-Smithsonian Center for Astrophysics",
    jurisdiction: "13 de los 25 países con objetos atribuidos",
    url_root: "https://planet4589.org",
    url_template: frFixed("https://planet4589.org/space/gcat/data/cat/satcat.html"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. GCAT es el catálogo espacial por país que sí se puede hornear, con licencia CC BY explícita, a diferencia de CelesTrak, que no publica ninguna. Trae estado y operador del objeto, masa de carga útil, fabricante y bus. Cobertura verificada por sonda en agosto de 2026: 13 de 25 países con valor recuperado; los 12 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Atribuye correctamente la flota de Satellogic a Uruguay (55 objetos, más que los 42 de Brasil), el dato espacial más importante y menos conocido de la región. Como trae fabricante y bus, permite separar los satélites que un país POSEE de los que un país CONSTRUYÓ, que es la pregunta de soberanía real. Usa códigos de país propios y el archivo tiene dos líneas de encabezado.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. GCAT is the per-country space catalogue that can actually be baked, under an explicit CC BY licence, unlike CelesTrak which publishes none. It carries object owner and status, payload mass, manufacturer and bus. Coverage probe-verified in August 2026: 13 of 25 countries with a fetched value; the remaining 12 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. It correctly attributes Satellogic's fleet to Uruguay (55 objects, more than Brazil's 42), the region's most important and least-known space fact. Because it carries manufacturer and bus, it separates the satellites a country OWNS from those a country BUILT, which is the real sovereignty question. It uses its own country codes and the file has two header lines.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. O GCAT é o catálogo espacial por país que de fato pode ser assado, sob licença CC BY explícita, ao contrário do CelesTrak, que não publica nenhuma. Traz estado e operador do objeto, massa de carga útil, fabricante e bus. Cobertura verificada por sonda em agosto de 2026: 13 de 25 países com valor obtido; os 12 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. Atribui corretamente a frota da Satellogic ao Uruguai (55 objetos, mais que os 42 do Brasil), o dado espacial mais importante e menos conhecido da região. Como traz fabricante e bus, permite separar os satélites que um país POSSUI dos que um país CONSTRUIU, que é a pergunta de soberania real. Usa códigos de país próprios e o arquivo tem duas linhas de cabeçalho.",
    tier: "secondary",
    license: "cc-by",
  },
  STARLINK_AVAILABILITY: {
    key: "STARLINK_AVAILABILITY",
    acronym: "Starlink",
    full: "Starlink · disponibilidad del servicio por país (archivo público de SpaceX)",
    agency: "Space Exploration Technologies Corp. (SpaceX)",
    jurisdiction: "Los 25 países con estado declarado",
    url_root: "https://www.starlink.com",
    url_template: frFixed("https://www.starlink.com/map"),
    cadence: "Revisión Futuros: quincenal (cada 14 días), acceso sin clave.",
    cadence_en: "Futuros re-check: fortnightly (every 14 days), keyless access.",
    cadence_pt: "Revisão Futuros: quinzenal (a cada 14 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. El archivo público de SpaceX declara el estado del servicio de consumo por país: disponible, lanzado o próximamente, con fecha esperada. Futuros lo usa como medida directa de soberanía de conectividad orbital. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Veintiuno de los 25 países ya tienen servicio de consumo en vivo de una sola constelación LEO extranjera y privada, incluidas la cuenca amazónica, el altiplano andino y el Caribe, justo las geografías que los operadores terrestres saltearon. Las cuatro excepciones (Belice, Cuba, Nicaragua y Surinam) mapean limpiamente sobre postura regulatoria y geopolítica.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. SpaceX's public file declares consumer service status per country: available, launched or coming soon, with an expected date. Futuros uses it as a direct measure of orbital connectivity sovereignty. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence cite-only: cite and link only, its values are never baked into the corpus. Twenty-one of the 25 countries already have live consumer service from a single foreign, privately-owned LEO constellation, including the Amazon basin, the Andean altiplano and the Caribbean, exactly the geographies terrestrial operators skipped. The four exceptions (Belize, Cuba, Nicaragua and Suriname) map cleanly onto regulatory and geopolitical posture.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. O arquivo público da SpaceX declara o estado do serviço de consumo por país: disponível, lançado ou em breve, com data esperada. A Futuros o usa como medida direta de soberania de conectividade orbital. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Vinte e um dos 25 países já têm serviço de consumo ativo de uma única constelação LEO estrangeira e privada, incluídas a bacia amazônica, o altiplano andino e o Caribe, justamente as geografias que os operadores terrestres pularam. As quatro exceções (Belize, Cuba, Nicarágua e Suriname) mapeiam limpamente sobre postura regulatória e geopolítica.",
    tier: "secondary",
    license: "cite-only",
  },
  INPE_BDC_STAC: {
    key: "INPE_BDC_STAC",
    acronym: "INPE BDC",
    full: "INPE Brazil Data Cube · catálogo STAC de observación terrestre soberana (CBERS, Amazonia-1)",
    agency: "Instituto Nacional de Pesquisas Espaciais (INPE), Brasil",
    jurisdiction: "Brasil como operador; huella de adquisición regional",
    url_root: "https://data.inpe.br",
    url_template: frFixed("https://data.inpe.br/bdc/stac/v1/collections"),
    cadence: "Revisión Futuros: quincenal (cada 14 días), acceso sin clave.",
    cadence_en: "Futuros re-check: fortnightly (every 14 days), keyless access.",
    cadence_pt: "Revisão Futuros: quinzenal (a cada 14 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. El único flujo de observación terrestre plenamente soberano, operativo y con licencia abierta que produce alguno de los 25 países. Futuros cuenta escenas adquiridas por período y por geometría de país. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. El contraste es el argumento entero: Amazonia-1 es de diseño y construcción brasileños, CBERS-4/4A es de coconstrucción china, y todo lo demás de lo que depende la región es europeo o estadounidense. Consultar la MISMA geometría contra INPE, Copernicus y Landsat da una razón de dependencia de tres vías por país.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. The only fully sovereign, operational, openly-licensed Earth-observation stream produced by any of the 25 countries. Futuros counts scenes acquired per period and per country geometry. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. The contrast is the whole argument: Amazonia-1 is Brazilian-designed and Brazilian-built, CBERS-4/4A is Chinese co-built, and everything else the region relies on is European or American. Querying the SAME geometry against INPE, Copernicus and Landsat yields a three-way dependency ratio per country.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. O único fluxo de observação da Terra plenamente soberano, operacional e com licença aberta produzido por algum dos 25 países. A Futuros conta cenas adquiridas por período e por geometria de país. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. O contraste é o argumento inteiro: o Amazonia-1 é de projeto e construção brasileiros, o CBERS-4/4A é de coconstrução chinesa, e todo o resto de que a região depende é europeu ou estadunidense. Consultar a MESMA geometria contra INPE, Copernicus e Landsat dá uma razão de dependência de três vias por país.",
    tier: "primary",
    license: "cc-by",
  },
  COPERNICUS_CDSE: {
    key: "COPERNICUS_CDSE",
    acronym: "Copernicus",
    full: "Copernicus Data Space Ecosystem · catálogo Sentinel",
    agency: "Comisión Europea y Agencia Espacial Europea (ESA)",
    jurisdiction: "Consulta geométrica sobre los 25 países",
    url_root: "https://dataspace.copernicus.eu",
    // The Sentinel-2 collection record — what the indicator counts. Verified 200
    // on 2026-08-23 (the /explore-data/ path 301s here). The Copernicus Browser
    // home it replaced was a bare host with no collection in it; the per-country
    // OData query the adapter stamps is more specific still and wins on country
    // rows, so this template is what the regional aggregate resolves to.
    url_template: frFixed(
      "https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-2",
    ),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. Cuantifica el subsidio europeo gratuito de observación terrestre sobre el que corre en silencio casi todo programa ambiental, agrícola y de deforestación de la región, y fija la línea base contra la que hay que argumentar cualquier propuesta de constelación regional. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Es una consulta geométrica, no una tabla precortada por país: una llamada por geometría nacional. El filtro OData debe escaparse con cuidado, porque un $filter sin escapar se convierte en una consulta SIN filtrar y devuelve el catálogo entero con estado 200.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. It quantifies the free European Earth-observation subsidy that nearly every environmental, agricultural and deforestation programme in the region silently runs on, and sets the baseline any regional-constellation proposal must be argued against. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. It is a geometric query, not a pre-split country table: one call per national geometry. The OData filter must be escaped carefully, because an unescaped $filter silently becomes an UNFILTERED query and returns the whole catalogue under a 200 status.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. Quantifica o subsídio europeu gratuito de observação da Terra sobre o qual roda em silêncio quase todo programa ambiental, agrícola e de desmatamento da região, e fixa a linha de base contra a qual qualquer proposta de constelação regional precisa ser argumentada. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. É uma consulta geométrica, não uma tabela pré-dividida por país: uma chamada por geometria nacional. O filtro OData precisa ser escapado com cuidado, porque um $filter sem escape vira uma consulta SEM filtro e devolve o catálogo inteiro sob status 200.",
    tier: "primary",
    license: "open",
  },
  SATNOGS_NETWORK: {
    key: "SATNOGS_NETWORK",
    acronym: "SatNOGS",
    full: "SatNOGS · red global abierta de estaciones terrenas satelitales",
    agency: "Libre Space Foundation",
    jurisdiction: "Por punto geográfico; confirmado en Argentina y México",
    url_root: "https://network.satnogs.org",
    url_template: frFixed("https://network.satnogs.org/stations/"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. Donde el IGS mide infraestructura geodésica del estado, SatNOGS mide capacidad de bajada de datos de base: quién puede hablar con un satélite sin alquilar tiempo de teleprocesamiento extranjero. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia compartir igual: los valores pueden hornearse con atribución con la obligación de compartir igual aguas abajo. Las estaciones traen solo latitud y longitud, así que la asignación por país exige punto en polígono contra los límites administrativos: un recuadro envolvente sobrecaptura de forma demostrable, incluidas estaciones de la costa del Golfo estadounidense.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. Where IGS measures state geodetic infrastructure, SatNOGS measures grassroots downlink capacity: who can actually talk to a satellite without renting foreign teleport time. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence share-alike: values may be baked with attribution with the share-alike obligation travelling downstream. Stations carry only latitude and longitude, so country assignment requires point-in-polygon against administrative boundaries: a bounding box demonstrably over-captures, including US Gulf-coast stations.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. Onde o IGS mede infraestrutura geodésica do estado, o SatNOGS mede capacidade de recepção de base: quem consegue falar com um satélite sem alugar tempo de teleporto estrangeiro. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença compartilha igual: os valores podem ser assados com atribuição com a obrigação de compartilha igual rio abaixo. As estações trazem apenas latitude e longitude, então a atribuição por país exige ponto em polígono contra os limites administrativos: uma caixa envolvente sobrecaptura de forma demonstrável, incluindo estações da costa do Golfo estadunidense.",
    tier: "secondary",
    license: "share-alike",
  },
  USGS_LANDSATLOOK_STAC: {
    key: "USGS_LANDSATLOOK_STAC",
    acronym: "LandsatLook",
    full: "USGS LandsatLook · catálogo STAC de escenas Landsat Collection 2",
    agency: "United States Geological Survey (USGS)",
    jurisdiction: "Consulta geométrica sobre los 25 países",
    url_root: "https://landsatlook.usgs.gov",
    url_template: frFixed("https://landsatlook.usgs.gov/stac-server/collections/landsat-c2l2-sr"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. La pata estadounidense del triángulo de dependencia de observación terrestre. Corriendo el mismo recuadro contra INPE, Copernicus y Landsat se obtiene el desglose defendible de quién suministra las imágenes con las que un estado vigila sus bosques, fronteras y cosechas. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Trampa silenciosa: el campo context.matched está AUSENTE en esta implementación y solo numberMatched lleva el total, así que un adaptador que lea el primero registra cero escenas sin error. Landsat aporta además el archivo más profundo, con base desde 1972, que ninguna misión regional puede replicar.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. The American leg of the Earth-observation dependency triangle. Running the same bounding box against INPE, Copernicus and LandsatLook gives the defensible breakdown of who supplies the imagery a state polices its forests, borders and harvests with. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. Silent trap: the context.matched field is ABSENT in this implementation and only numberMatched carries the total, so an adapter reading the former records zero scenes with no error. Landsat also supplies the deepest archive, back to 1972, which no regional mission can replicate.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. A perna estadunidense do triângulo de dependência de observação da Terra. Rodando a mesma caixa contra INPE, Copernicus e Landsat obtém-se a divisão defensável de quem fornece as imagens com que um estado vigia suas florestas, fronteiras e colheitas. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. Armadilha silenciosa: o campo context.matched está AUSENTE nesta implementação e apenas numberMatched carrega o total, então um adaptador que leia o primeiro registra zero cenas sem erro. O Landsat fornece ainda o arquivo mais profundo, desde 1972, que nenhuma missão regional pode replicar.",
    tier: "primary",
    license: "open",
  },
  NASA_CMR: {
    key: "NASA_CMR",
    acronym: "NASA CMR",
    full: "NASA Common Metadata Repository · descubrimiento de conjuntos de datos de observación terrestre",
    agency: "National Aeronautics and Space Administration (NASA)",
    jurisdiction: "Consulta por recuadro; verificado en Brasil",
    url_root: "https://cmr.earthdata.nasa.gov",
    url_template: frFixed("https://cmr.earthdata.nasa.gov/search/collections.json"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. El CMR indexa los conjuntos de datos de observación terrestre disponibles y su cobertura espacial y temporal. Futuros lo registra como capa de descubrimiento: mide la OFERTA de datos, no la capacidad nacional. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Es la granularidad por país más débil del bloque espacial y se declara así: devuelve COLECCIONES, no valores de país, y un conteo de colecciones nunca se presenta como estadística nacional. Los recuadros son rectangulares y se solapan con los vecinos, así que «conjuntos que cubren Brasil» cubren también Bolivia y Perú.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. The CMR indexes available Earth-observation datasets and their spatial and temporal coverage. Futuros registers it as a discovery layer: it measures data SUPPLY, not national capability. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. It is the weakest per-country granularity in the space block and is declared as such: it returns COLLECTIONS, not country values, and a collection count is never presented as a national statistic. Bounding boxes are rectangular and overlap neighbours, so 'datasets covering Brazil' also cover Bolivia and Peru.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. O CMR indexa os conjuntos de dados de observação da Terra disponíveis e sua cobertura espacial e temporal. A Futuros o registra como camada de descoberta: mede a OFERTA de dados, não a capacidade nacional. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. É a granularidade por país mais fraca do bloco espacial e é declarada assim: devolve COLEÇÕES, não valores de país, e uma contagem de coleções nunca é apresentada como estatística nacional. As caixas são retangulares e se sobrepõem aos vizinhos, então 'conjuntos que cobrem o Brasil' cobrem também Bolívia e Peru.",
    tier: "primary",
    license: "open",
  },
  CELESTRAK_SATCAT: {
    key: "CELESTRAK_SATCAT",
    acronym: "CelesTrak",
    full: "CelesTrak SATCAT · catálogo de satélites con códigos de propietario",
    agency: "CelesTrak (Dr. T. S. Kelso)",
    jurisdiction: "14 códigos de propietario vinculados a la región",
    url_root: "https://celestrak.org",
    url_template: frFixed("https://celestrak.org/satcat/search.php"),
    cadence: "Revisión Futuros: semanal (cada 7 días), acceso sin clave.",
    cadence_en: "Futuros re-check: weekly (every 7 days), keyless access.",
    cadence_pt: "Revisão Futuros: semanal (a cada 7 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. Catálogo de objetos con propietario, régimen orbital y SITIO DE LANZAMIENTO usado, del que sale la razón de dependencia de lanzamiento extranjero. Futuros lo usa como corroboración de GCAT, nunca como fuente horneada. Cobertura verificada por sonda en agosto de 2026: 14 de 25 países con valor recuperado; los 11 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. No existe licencia, términos ni aviso de derechos de autor en ninguna parte del sitio: las rutas /license, /terms y /about/copyright dan 404, y «acceso gratuito con límite de 15 peticiones por hora» es un precio, no una concesión. El mayor código de propietario vinculado a la región es CHBZ, la asociación China-Brasil, con 92 objetos, no un programa nacional.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. A catalogue of objects with owner, orbital regime and LAUNCH SITE used, from which the foreign-launch dependency ratio is derived. Futuros uses it as corroboration of GCAT, never as a baked source. Coverage probe-verified in August 2026: 14 of 25 countries with a fetched value; the remaining 11 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. No licence, terms or copyright notice exists anywhere on the site: /license, /terms and /about/copyright all 404, and 'free access at 15 requests per hour' is a price, not a grant. The largest region-linked owner code is CHBZ, the China-Brazil partnership, with 92 objects, not a national programme.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. Catálogo de objetos com proprietário, regime orbital e SÍTIO DE LANÇAMENTO usado, do qual sai a razão de dependência de lançamento estrangeiro. A Futuros o usa como corroboração do GCAT, nunca como fonte assada. Cobertura verificada por sonda em agosto de 2026: 14 de 25 países com valor obtido; os 11 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Não existe licença, termos nem aviso de direitos autorais em nenhuma parte do site: as rotas /license, /terms e /about/copyright dão 404, e 'acesso gratuito com limite de 15 requisições por hora' é um preço, não uma concessão. O maior código de proprietário vinculado à região é CHBZ, a parceria China-Brasil, com 92 objetos, não um programa nacional.",
    tier: "secondary",
    license: "cite-only",
  },
  THESPACEDEVS_LL2: {
    key: "THESPACEDEVS_LL2",
    acronym: "Launch Library 2",
    full: "The Space Devs · Launch Library 2 (sitios de lanzamiento, agencias y lanzamientos)",
    agency: "The Space Devs",
    jurisdiction: "Un sitio de lanzamiento orbital en la región (Alcântara, Brasil)",
    url_root: "https://thespacedevs.com",
    url_template: frFixed("https://ll.thespacedevs.com/2.2.0/location/"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. Registro en vivo de sitios de lanzamiento orbital, agencias espaciales y lanzamientos. Futuros lo usa para el dato de ausencia más duro del bloque espacial, con endpoint citable. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. De los 53 sitios de lanzamiento orbital de la Tierra, exactamente UNO está dentro de los 25: Alcântara, con 4 lanzamientos y 0 aterrizajes, mientras Kourou, en suelo sudamericano, cuenta como Francia. Límite duro de 15 peticiones por hora, el más estricto del conjunto. Sin licencia escrita: se atribuye y no se hornea.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. A live register of orbital launch sites, space agencies and launches. Futuros uses it for the space block's hardest absence statistic, with a citable endpoint. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Of Earth's 53 orbital launch locations, exactly ONE sits inside the 25: Alcântara, with 4 launches and 0 landings, while Kourou, on South American soil, counts as France. A hard limit of 15 requests per hour, the strictest in the set. No written licence: it is attributed and not baked.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. Registro ao vivo de sítios de lançamento orbital, agências espaciais e lançamentos. A Futuros o usa para o dado de ausência mais duro do bloco espacial, com endpoint citável. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Dos 53 sítios de lançamento orbital da Terra, exatamente UM está dentro dos 25: Alcântara, com 4 lançamentos e 0 pousos, enquanto Kourou, em solo sul-americano, conta como França. Limite duro de 15 requisições por hora, o mais estrito do conjunto. Sem licença escrita: é atribuído e não assado.",
    tier: "secondary",
    license: "cite-only",
  },
  IGS_NETWORK: {
    key: "IGS_NETWORK",
    acronym: "IGS",
    full: "International GNSS Service · red mundial de estaciones GNSS de referencia",
    agency: "International GNSS Service (IAG)",
    jurisdiction: "14 de los 25 países alojan estaciones; 11 ninguna",
    url_root: "https://igs.org",
    url_template: frFixed("https://network.igs.org/"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. Las estaciones GNSS de referencia son la pieza de segmento terreno más barata y tratable que un estado puede poseer, y la precondición de cualquier servicio de posicionamiento de precisión. El registro trae además la AGENCIA OPERADORA de cada estación. Cobertura verificada por sonda en agosto de 2026: 14 de 25 países con valor recuperado; los 11 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. El conteo correcto es 14 países que alojan y 11 que no, no 17 y 8 como decía la prosa del registro contra su propia lista: el conteo de ceros es todo el punto estratégico de esta fuente y equivocarlo debilita el hallazgo de desigualdad en tres países. El país sale de los caracteres 7 a 9 del nombre de nueve caracteres de la estación.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. GNSS reference stations are the cheapest, most tractable piece of ground segment a state can own, and the precondition for any precision-positioning service. The register also carries each station's OPERATING AGENCY. Coverage probe-verified in August 2026: 14 of 25 countries with a fetched value; the remaining 11 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. The correct count is 14 host countries and 11 with none, not 17 and 8 as the record's prose said against its own list: the zero count is this source's whole strategic point and getting it wrong weakens the inequality finding by three countries. Country comes from characters 7 to 9 of the nine-character station name.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. As estações GNSS de referência são a peça de segmento terrestre mais barata e tratável que um estado pode possuir, e a precondição de qualquer serviço de posicionamento de precisão. O registro traz ainda a AGÊNCIA OPERADORA de cada estação. Cobertura verificada por sonda em agosto de 2026: 14 de 25 países com valor obtido; os 11 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. A contagem correta é 14 países que hospedam e 11 que não, não 17 e 8 como dizia a prosa do registro contra sua própria lista: a contagem de zeros é todo o ponto estratégico desta fonte e errá-la enfraquece o achado de desigualdade em três países. O país sai dos caracteres 7 a 9 do nome de nove caracteres da estação.",
    tier: "primary",
    license: "open",
  },
  OPENALEX_SPACE_SCIENCE: {
    key: "OPENALEX_SPACE_SCIENCE",
    acronym: "OpenAlex espacial",
    full: "OpenAlex · producción en ciencia espacial y planetaria",
    agency: "OurResearch (OpenAlex)",
    jurisdiction: "17 de los 25 países con producción; 8 en cero",
    url_root: "https://openalex.org",
    url_template: frLink((c, _i, y) => `https://openalex.org/works?filter=primary_topic.subfield.id:subfields/1912,authorships.countries:${c}${oaYear(y)}`, "https://openalex.org/works"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio espacio. Corte de OpenAlex sobre el subcampo de ciencia espacial y planetaria: publicaciones por país y año, socios de coautoría internacional e instituciones productoras. Cobertura verificada por sonda en agosto de 2026: 17 de 25 países con valor recuperado; los 8 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. El reparto correcto es 17 países con producción y 8 en cero, no 18 y 7: es un error de uno en una afirmación de ausencia contable y publicable. La región produce el 1,6% de la literatura espacial mundial con el 8% de la población.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, space domain. An OpenAlex slice over the space and planetary science subfield: publications per country and year, international co-authorship partners and producing institutions. Coverage probe-verified in August 2026: 17 of 25 countries with a fetched value; the remaining 8 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. The correct split is 17 countries with output and 8 at zero, not 18 and 7: an off-by-one on a countable, publishable absence claim. The region produces 1.6% of world space-science literature with 8% of the population.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio espaço. Corte do OpenAlex sobre o subcampo de ciência espacial e planetária: publicações por país e ano, parceiros de coautoria internacional e instituições produtoras. Cobertura verificada por sonda em agosto de 2026: 17 de 25 países com valor obtido; os 8 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. A divisão correta é 17 países com produção e 8 em zero, não 18 e 7: é um erro de um em uma afirmação de ausência contável e publicável. A região produz 1,6% da literatura espacial mundial com 8% da população.",
    tier: "curated",
    license: "open",
  },
  // patents & IP
  WIPO_IPSTATS_TECH: {
    key: "WIPO_IPSTATS_TECH",
    acronym: "OMPI IPStats",
    full: "OMPI Estadísticas de PI · patentes por campo tecnológico",
    agency: "Organización Mundial de la Propiedad Intelectual (OMPI/WIPO)",
    jurisdiction: "Los 25 países con valor recuperado",
    url_root: "https://www.wipo.int",
    url_template: frFixed("https://www3.wipo.int/ipstats/"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso sin clave.",
    cadence_en: "Futuros re-check: annual (every 365 days), keyless access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio patentes y propiedad intelectual. La tabla canónica mundial de patentes por campo tecnológico, con los 35 dominios de la OMPI por origen, oficina y año. Futuros toma los cortes de frontera: tecnología informática, comunicación digital, telecomunicaciones, semiconductores, biotecnología, farmacia y nanotecnología. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Trampa de frescura: el ZIP se resirve a diario pero los CSV de adentro están fechados en diciembre de 2023 y llegan hasta 2022, así que la frescura se calcula sobre el año máximo DENTRO del archivo y no sobre la fecha HTTP. La taxonomía de 35 campos entierra lo cuántico dentro de «tecnología informática», así que los conteos cuánticos salen de la CIP en crudo.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, patents & IP domain. The canonical world table of patents by technology field, with WIPO's 35 domains by origin, office and year. Futuros takes the frontier cuts: computer technology, digital communication, telecommunications, semiconductors, biotechnology, pharmaceuticals and nanotechnology. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence cite-only: cite and link only, its values are never baked into the corpus. Freshness trap: the ZIP is re-served daily but the CSVs inside are dated December 2023 and stop at 2022, so freshness is keyed on the maximum year INSIDE the file, not the HTTP date. The 35-field taxonomy buries quantum inside 'computer technology', so quantum counts come from raw IPC.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio patentes e propriedade intelectual. A tabela canônica mundial de patentes por campo tecnológico, com os 35 domínios da OMPI por origem, escritório e ano. A Futuros usa os cortes de fronteira: tecnologia da informação, comunicação digital, telecomunicações, semicondutores, biotecnologia, farmácia e nanotecnologia. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Armadilha de frescor: o ZIP é reservido diariamente mas os CSV de dentro estão datados de dezembro de 2023 e param em 2022, então o frescor é calculado sobre o ano máximo DENTRO do arquivo e não sobre a data HTTP. A taxonomia de 35 campos enterra o quântico dentro de 'tecnologia da informação', então as contagens quânticas saem da CIP em bruto.",
    tier: "primary",
    license: "cite-only",
  },
  RICYT_PATENTS: {
    key: "RICYT_PATENTS",
    acronym: "RICYT patentes",
    full: "RICYT · patentes y patentes de transformación digital",
    agency: "Red de Indicadores de Ciencia y Tecnología Iberoamericana e Interamericana (RICYT / OCTS-OEI)",
    jurisdiction: "23 de los 25 países; sin Belice ni Surinam",
    url_root: "https://www.ricyt.org",
    url_template: frFixed("https://app.ricyt.org/ui/v3/comparative.html"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio patentes y propiedad intelectual. La única serie de patentes de origen latinoamericano y en español, con una taxonomía de frontera hecha a propósito: las Patentes de Transformación Digital cortadas en 13 áreas que mapean casi uno a uno sobre los pilares del blueprint. Incluye el corte residentes frente a no residentes, del que sale la tasa de dependencia. Cobertura verificada por sonda en agosto de 2026: 23 de 25 países con valor recuperado; los 2 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Cubre 23 de los 25 países, nueve más que la OCDE. Se mantiene en solo cita: una concesión escrita de RICYT movería este registro y el de indicadores de ciencia y tecnología a horneable de una sola vez, y es la petición de licencia de mayor valor de todo el corpus frontera.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, patents & IP domain. The only Latin American, Spanish-first patent series, with a purpose-built frontier taxonomy: Digital Transformation Patents cut into 13 areas that map nearly one-to-one onto the blueprint's pillars. It includes the resident versus non-resident split, from which the dependency ratio comes. Coverage probe-verified in August 2026: 23 of 25 countries with a fetched value; the remaining 2 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. It covers 23 of the 25 countries, nine more than the OECD. Held at cite-only: a written grant from RICYT would move this record and the science-and-technology indicators one to bakeable in a single step, and it is the highest-value licence ask in the whole frontier corpus.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio patentes e propriedade intelectual. A única série de patentes de origem latino-americana e em espanhol, com uma taxonomia de fronteira feita de propósito: as Patentes de Transformação Digital cortadas em 13 áreas que mapeiam quase um a um sobre os pilares do blueprint. Inclui o corte residentes frente a não residentes, do qual sai a taxa de dependência. Cobertura verificada por sonda em agosto de 2026: 23 de 25 países com valor obtido; os 2 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Cobre 23 dos 25 países, nove a mais que a OCDE. Mantido em apenas citação: uma concessão escrita da RICYT moveria este registro e o de indicadores de ciência e tecnologia para assável de uma só vez, e é o pedido de licença de maior valor de todo o corpus de fronteira.",
    tier: "curated",
    license: "cite-only",
  },
  EPO_LOD_SPARQL: {
    key: "EPO_LOD_SPARQL",
    acronym: "EPO LOD",
    full: "Oficina Europea de Patentes · datos abiertos enlazados (SPARQL)",
    agency: "Oficina Europea de Patentes (EPO)",
    jurisdiction: "Por país de domicilio del solicitante; verificado en Brasil",
    url_root: "https://data.epo.org",
    url_template: frFixed("https://data.epo.org/linked-data/"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio patentes y propiedad intelectual. La ruta sin clave al registro europeo de patentes. Responde qué organizaciones de la región presentan patentes de frontera en Europa y en qué clase CIP, que es la señal de calidad hacia afuera que los conteos de oficina nacional no ven, y NOMBRA a los solicitantes. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. El conjunto de resultados brasileño está dominado por filiales de multinacionales, y ese hallazgo ES la historia de dependencia. Trampa silenciosa: una forma de triple equivocada devuelve 200 con un array de bindings VACÍO, indistinguible de un cero real, así que la consulta se valida contra un caso conocido antes de barrer.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, patents & IP domain. The keyless route into the European patent record. It answers which organisations in the region file frontier patents in Europe and in which IPC class, the outbound quality signal national-office counts miss, and it NAMES the applicants. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The Brazilian result set is dominated by multinational subsidiaries, and that finding IS the dependency story. Silent trap: a wrong triple shape returns 200 with an EMPTY bindings array, indistinguishable from a real zero, so the query is validated against a known case before sweeping.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio patentes e propriedade intelectual. A rota sem chave para o registro europeu de patentes. Responde quais organizações da região depositam patentes de fronteira na Europa e em que classe CIP, que é o sinal de qualidade para fora que as contagens de escritório nacional não veem, e NOMEIA os requerentes. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. O conjunto de resultados brasileiro é dominado por filiais de multinacionais, e esse achado É a história de dependência. Armadilha silenciosa: uma forma de tripla errada devolve 200 com um array de bindings VAZIO, indistinguível de um zero real, então a consulta é validada contra um caso conhecido antes da varredura.",
    tier: "primary",
    license: "cite-only",
  },
  WIPO_IPC_TECH_CONCORDANCE: {
    key: "WIPO_IPC_TECH_CONCORDANCE",
    acronym: "OMPI CIP",
    full: "OMPI · tabla de concordancia CIP a los 35 campos tecnológicos",
    agency: "Organización Mundial de la Propiedad Intelectual (OMPI/WIPO)",
    jurisdiction: "Instrumento habilitante, sin geografía propia",
    url_root: "https://www.wipo.int",
    url_template: frFixed("https://www.wipo.int/en/web/ip-statistics"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso sin clave.",
    cadence_en: "Futuros re-check: annual (every 365 days), keyless access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio patentes y propiedad intelectual. El instrumento que hace comparable todo lo demás: sin él, un símbolo CIP como G06N 3/08 en el registro brasileño o colombiano no se puede comparar con nada. Con él, cada registro nacional aterriza en el mismo marco de 35 campos que reportan la OMPI y la OCDE, y trae las etiquetas en español. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. La concordancia está fechada por edición y los símbolos CIP se reclasifican entre ediciones, así que se aplica la edición correspondiente al año de la solicitud. Sigue sin resolver lo cuántico: G06N10 queda enterrado dentro de «tecnología informática» y los conteos cuánticos deben salir de la CIP en crudo.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, patents & IP domain. The instrument that makes everything else comparable: without it, an IPC symbol like G06N 3/08 in the Brazilian or Colombian register cannot be compared to anything. With it, every national register lands in the same 35-field frame WIPO and the OECD report, and it ships the Spanish labels. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence cite-only: cite and link only, its values are never baked into the corpus. The concordance is edition-dated and IPC symbols are reclassified between editions, so the edition matching the filing year is applied. It still does not solve quantum: G06N10 stays buried inside 'computer technology' and quantum counts must come from raw IPC.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio patentes e propriedade intelectual. O instrumento que torna todo o resto comparável: sem ele, um símbolo CIP como G06N 3/08 no registro brasileiro ou colombiano não pode ser comparado com nada. Com ele, cada registro nacional aterrissa no mesmo quadro de 35 campos que a OMPI e a OCDE reportam, e traz as etiquetas em espanhol. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. A concordância é datada por edição e os símbolos CIP são reclassificados entre edições, então aplica-se a edição correspondente ao ano do depósito. Continua sem resolver o quântico: G06N10 fica enterrado dentro de 'tecnologia da informação' e as contagens quânticas precisam sair da CIP em bruto.",
    tier: "primary",
    license: "cite-only",
  },
  INAPI_CL_PATENTS: {
    key: "INAPI_CL_PATENTS",
    acronym: "INAPI Chile",
    full: "INAPI Chile · solicitudes y registros de patentes (datos.gob.cl)",
    agency: "Instituto Nacional de Propiedad Industrial (INAPI), Chile",
    jurisdiction: "Chile",
    url_root: "https://datos.gob.cl",
    url_template: frFixed("https://datos.gob.cl/dataset/solicitudes-de-patentes"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio patentes y propiedad intelectual. El registro nacional de patentes más permisivo encontrado en la región: licencia CC0 y datos corrientes hasta 2026, con solicitante, inventor, símbolo CIP, título y resultado del trámite. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. El libro trae columna CIP y columna de país estructuradas, así que el corte por campo de frontera se hace por UNIÓN con la concordancia CIP y no por clasificación frágil del título en español. Las fechas vienen como serial de Excel.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, patents & IP domain. The most permissive national patent register found in the region: a CC0 licence and data current to 2026, with applicant, inventor, IPC symbol, title and case outcome. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. The workbook carries structured IPC and country columns, so the frontier-field cut is done by JOIN against the IPC concordance and not by brittle Spanish title-text classification. Dates arrive as Excel serials.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio patentes e propriedade intelectual. O registro nacional de patentes mais permissivo encontrado na região: licença CC0 e dados atuais até 2026, com requerente, inventor, símbolo CIP, título e resultado do trâmite. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. O livro traz coluna CIP e coluna de país estruturadas, então o corte por campo de fronteira é feito por JUNÇÃO com a concordância CIP e não por classificação frágil do título em espanhol. As datas vêm como serial do Excel.",
    tier: "primary",
    license: "open",
  },
  SIC_CO_PATENTS_IPC: {
    key: "SIC_CO_PATENTS_IPC",
    acronym: "SIC Colombia",
    full: "SIC Colombia · patentes concedidas, publicadas y presentadas (con CIP)",
    agency: "Superintendencia de Industria y Comercio (SIC), Colombia",
    jurisdiction: "Colombia",
    url_root: "https://www.datos.gov.co",
    url_template: frFixed("https://www.datos.gov.co/d/w8hf-jz4a"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio patentes y propiedad intelectual. El registro nacional mejor estructurado en español que se encontró: símbolo CIP, bandera explícita de residente o no residente, país de origen del solicitante y etiqueta sectorial. Da el perfil de campos de frontera de Colombia y su tasa de dependencia sin minería de texto. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia compartir igual: los valores pueden hornearse con atribución con la obligación de compartir igual aguas abajo. Combinado con la concordancia CIP de la OMPI, Colombia cae directamente en el mismo marco de 35 campos que la OCDE y la OMPI, lo que la hace comparable con Brasil y Chile. La licencia es compartir igual, así que la obligación viaja aguas abajo.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, patents & IP domain. The best-structured national register found in Spanish: IPC symbol, an explicit resident or non-resident flag, applicant country of origin and a sector label. It yields Colombia's frontier-field profile and its dependency ratio with no text mining. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence share-alike: values may be baked with attribution with the share-alike obligation travelling downstream. Combined with the WIPO IPC concordance, Colombia drops straight into the same 35-field frame as the OECD and WIPO, making it directly comparable to Brazil and Chile. The licence is share-alike, so the obligation travels downstream.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio patentes e propriedade intelectual. O registro nacional mais bem estruturado encontrado em espanhol: símbolo CIP, sinalizador explícito de residente ou não residente, país de origem do requerente e etiqueta setorial. Dá o perfil de campos de fronteira da Colômbia e sua taxa de dependência sem mineração de texto. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença compartilha igual: os valores podem ser assados com atribuição com a obrigação de compartilha igual rio abaixo. Combinado com a concordância CIP da OMPI, a Colômbia cai diretamente no mesmo quadro de 35 campos que a OCDE e a OMPI, o que a torna comparável com Brasil e Chile. A licença é compartilha igual, então a obrigação viaja rio abaixo.",
    tier: "curated",
    license: "share-alike",
  },
  OECD_PAT_FRONTIER_TECH: {
    key: "OECD_PAT_FRONTIER_TECH",
    acronym: "OCDE patentes IA",
    full: "OCDE · patentes en tecnologías seleccionadas (IA, biotecnología, nanotecnología, TIC)",
    agency: "Organización para la Cooperación y el Desarrollo Económicos (OCDE), SDMX",
    jurisdiction: "16 de los 25 países",
    url_root: "https://data-explorer.oecd.org",
    url_template: frFixed("https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_PATENTS%40DF_PATENTS_OECDSPECIFIC"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio patentes y propiedad intelectual. Familias de patentes en inteligencia artificial, biotecnología, nanotecnología y TIC por país de solicitante o inventor y año de prioridad, servidas por SDMX. Cobertura verificada por sonda en agosto de 2026: 16 de 25 países con valor recuperado; los 9 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. La frase de ausencia hay que decirla con cuidado: en el corte IP5 de IA de 2021, Colombia SÍ tiene una observación distinta de cero bajo el segundo rol de agente, mientras Chile, Cuba, Uruguay, Panamá y Trinidad y Tobago se mantienen en cero. Se declara el rol de agente o se saca a Colombia de esa lista. La página de términos de la OCDE devuelve 403 a clientes automáticos, así que se mantiene en solo cita.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, patents & IP domain. Patent families in artificial intelligence, biotechnology, nanotechnology and ICT by applicant or inventor country and priority year, served over SDMX. Coverage probe-verified in August 2026: 16 of 25 countries with a fetched value; the remaining 9 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The absence sentence must be said carefully: at the 2021 IP5 AI cut, Colombia DOES hold a non-zero observation under the second agent-role slot, while Chile, Cuba, Uruguay, Panama and Trinidad and Tobago hold at zero. Either state the agent role or drop Colombia from that list. The OECD terms page returns 403 to automated clients, so it is held at cite-only.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio patentes e propriedade intelectual. Famílias de patentes em inteligência artificial, biotecnologia, nanotecnologia e TIC por país de requerente ou inventor e ano de prioridade, servidas por SDMX. Cobertura verificada por sonda em agosto de 2026: 16 de 25 países com valor obtido; os 9 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. A frase de ausência precisa ser dita com cuidado: no corte IP5 de IA de 2021, a Colômbia TEM uma observação diferente de zero sob o segundo papel de agente, enquanto Chile, Cuba, Uruguai, Panamá e Trinidad e Tobago se mantêm em zero. Ou se declara o papel de agente ou se tira a Colômbia dessa lista. A página de termos da OCDE devolve 403 a clientes automáticos, então é mantida em apenas citação.",
    tier: "primary",
    license: "cite-only",
  },
  OECD_PAT_WIPO_FIELDS: {
    key: "OECD_PAT_WIPO_FIELDS",
    acronym: "OCDE patentes OMPI",
    full: "OCDE · patentes por dominios tecnológicos de la OMPI (corte de 35 campos)",
    agency: "Organización para la Cooperación y el Desarrollo Económicos (OCDE), SDMX",
    jurisdiction: "16 de los 25 países; 9 sin ninguna fila",
    url_root: "https://data-explorer.oecd.org",
    url_template: frFixed("https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_PATENTS%40DF_PATENTS_WIPO"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio patentes y propiedad intelectual. Sería la gemela redistribuible de la tabla de la OMPI: misma taxonomía de 35 dominios, calculada por la OCDE y llegando hasta 2023, es decir más fresca que el volcado de la propia OMPI. Por eso la pregunta de licencia importa y hay que resolverla. Cobertura verificada por sonda en agosto de 2026: 16 de 25 países con valor recuperado; los 9 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Los nueve países que faltan (Belice, Bolivia, República Dominicana, Guyana, Honduras, Haití, Nicaragua, Paraguay y Surinam) devuelven cero filas, no cero patentes: hay que escribirlo como sin dato, no como cero. Dos registros de la OCDE no pueden sostener posturas de licencia opuestas sobre una página no leída, así que los tres se mantienen en solo cita.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, patents & IP domain. It would be the redistributable twin of the WIPO table: same 35-domain taxonomy, computed by the OECD and reaching 2023, that is, fresher than WIPO's own bulk. That is exactly why the licence question matters and must be settled. Coverage probe-verified in August 2026: 16 of 25 countries with a fetched value; the remaining 9 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The nine missing countries (Belize, Bolivia, Dominican Republic, Guyana, Honduras, Haiti, Nicaragua, Paraguay and Suriname) return zero rows, not zero patents: that must be written as no data, not as zero. Two OECD records cannot hold opposite licence postures on one unread page, so all three are held at cite-only.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio patentes e propriedade intelectual. Seria a gêmea redistribuível da tabela da OMPI: mesma taxonomia de 35 domínios, calculada pela OCDE e chegando até 2023, ou seja, mais fresca que o despejo da própria OMPI. Por isso a questão de licença importa e precisa ser resolvida. Cobertura verificada por sonda em agosto de 2026: 16 de 25 países com valor obtido; os 9 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Os nove países ausentes (Belize, Bolívia, República Dominicana, Guiana, Honduras, Haiti, Nicarágua, Paraguai e Suriname) devolvem zero linhas, não zero patentes: isso precisa ser escrito como sem dado, não como zero. Dois registros da OCDE não podem sustentar posturas de licença opostas sobre uma página não lida, então os três são mantidos em apenas citação.",
    tier: "primary",
    license: "cite-only",
  },
  INPI_BR_BULK_PATENTS: {
    key: "INPI_BR_BULK_PATENTS",
    acronym: "INPI Brasil",
    full: "INPI Brasil · corpus completo de patentes con clasificación CIP",
    agency: "Instituto Nacional da Propriedade Industrial (INPI), Brasil",
    jurisdiction: "Brasil",
    url_root: "https://dadosabertos.inpi.gov.br",
    url_template: frFixed("https://dadosabertos.inpi.gov.br/index/patentes/"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio patentes y propiedad intelectual. Brasil es cerca de la mitad de todo el patentamiento de la región y este es el registro EN CRUDO: cada solicitud con su clasificación CIP, así que se puede cortar a la precisión que se quiera, incluido G06N10 para lo cuántico. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. El motor quedó forzado a proveedor por la puerta de licencia: el único aviso legible por máquina en el portal citado es CC BY-ND, que prohíbe derivados. Es plausible que ese aviso cubra el contenido del portal y no los conjuntos de datos, pero «plausible» no es una concesión, así que hay que recuperar el Plano de Dados Abertos del INPI antes de hornear nada.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, patents & IP domain. Brazil is roughly half of all regional patenting and this is the RAW register: every application with its IPC classification, so it can be cut at any precision wanted, including G06N10 for quantum. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The engine was forced to provider by the licence gate: the only machine-readable notice on the cited portal is CC BY-ND, which forbids derivatives. It is plausible that the notice covers portal content rather than the datasets, but 'plausible' is not a grant, so INPI's Plano de Dados Abertos must be retrieved before anything is baked.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio patentes e propriedade intelectual. O Brasil é cerca de metade de todo o patenteamento da região e este é o registro EM BRUTO: cada pedido com sua classificação CIP, então pode ser cortado na precisão desejada, incluído G06N10 para o quântico. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. O motor foi forçado a provedor pela porta de licença: o único aviso legível por máquina no portal citado é CC BY-ND, que proíbe derivados. É plausível que esse aviso cubra o conteúdo do portal e não os conjuntos de dados, mas 'plausível' não é uma concessão, então é preciso recuperar o Plano de Dados Abertos do INPI antes de assar qualquer coisa.",
    tier: "primary",
    license: "cite-only",
  },
  WIPO_GREEN_TECH_DB: {
    key: "WIPO_GREEN_TECH_DB",
    acronym: "WIPO GREEN",
    full: "WIPO GREEN · base de tecnologías y necesidades climáticas",
    agency: "Organización Mundial de la Propiedad Intelectual (OMPI/WIPO)",
    jurisdiction: "Registros con desarrollo declarado; verificado en Brasil",
    url_root: "https://wipogreen.wipo.int",
    url_template: frFixed("https://wipogreen.wipo.int/wipogreen-database/search"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio patentes y propiedad intelectual. WIPO GREEN lista tecnologías climáticas ofrecidas y NECESIDADES publicadas por actores de cada país, con enlace desde la tecnología a su registro de patente. Es la única fuente del bloque que registra demanda además de oferta. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. La verificación de salud tiene que ser más estricta de lo habitual: el modo de fallo aquí es HTTP 202 con cuerpo HTML de cero bytes, así que hay que exigir 200 Y tipo JSON Y longitud distinta de cero. Un adaptador que solo mire códigos 4xx y 5xx escribiría un resultado vacío como si fuera verdad.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, patents & IP domain. WIPO GREEN lists offered climate technologies and NEEDS posted by actors in each country, with a link from the technology to its patent record. It is the only source in the block that registers demand as well as supply. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The health check must be stricter than usual: the failure mode here is HTTP 202 with a zero-byte HTML body, so 200 AND a JSON content type AND non-zero length must all be asserted. An adapter watching only for 4xx and 5xx would write an empty result as truth.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio patentes e propriedade intelectual. O WIPO GREEN lista tecnologias climáticas ofertadas e NECESSIDADES publicadas por atores de cada país, com link da tecnologia para seu registro de patente. É a única fonte do bloco que registra demanda além de oferta. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. A verificação de saúde precisa ser mais estrita que o habitual: o modo de falha aqui é HTTP 202 com corpo HTML de zero bytes, então é preciso exigir 200 E tipo JSON E comprimento diferente de zero. Um adaptador que só observe códigos 4xx e 5xx escreveria um resultado vazio como se fosse verdade.",
    tier: "secondary",
    license: "cite-only",
  },
  // research & talent
  OPENALEX_FRONTIER_TOPICS: {
    key: "OPENALEX_FRONTIER_TOPICS",
    acronym: "OpenAlex frontera",
    full: "OpenAlex · corte de temas de frontera agrupado por país de la institución",
    agency: "OurResearch (OpenAlex)",
    jurisdiction: "21 de los 25 países devuelven grupo; 4 deben escribirse como cero explícito",
    url_root: "https://openalex.org",
    url_template: frLink((c, _i, y) => `https://openalex.org/works?filter=topics.id:${OA_FRONTIER_AI_TOPICS},institutions.country_code:${c}${oaYear(y)}`, "https://openalex.org/works"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio investigación y talento. Convierte el OpenAlex ya conectado de un contador de volumen en el mapa de capacidad de frontera: trabajos por país, por tema de frontera y por año, con participación mundial, colaboración internacional y acceso abierto. Cobertura verificada por sonda en agosto de 2026: 21 de 25 países con valor recuperado; los 4 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. El agrupamiento OMITE los grupos en cero, así que solo aparecen 21 países y Belice, Guyana, Surinam y Haití deben ESCRIBIRSE como cero explícito, nunca dejarse nulos: esa es exactamente la clase de fallo de «no llegó nada» escrito como «no hay nada». La cifra de titular de 2024: los 25 países juntos produjeron unos 222 trabajos de IA contra 9.520 de China.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, research & talent domain. It turns the already-wired OpenAlex from a volume counter into the frontier-capability map: works per country, per frontier topic and per year, with world share, international collaboration and open access. Coverage probe-verified in August 2026: 21 of 25 countries with a fetched value; the remaining 4 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. The grouping OMITS zero groups, so only 21 countries appear and Belize, Guyana, Suriname and Haiti must be WRITTEN as an explicit zero, never left null: that is exactly the 'nothing arrived' written as 'nothing is there' failure class. The 2024 headline: all 25 countries combined produced about 222 AI works against China's 9,520.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio pesquisa e talento. Converte o OpenAlex já conectado de um contador de volume no mapa de capacidade de fronteira: trabalhos por país, por tema de fronteira e por ano, com participação mundial, colaboração internacional e acesso aberto. Cobertura verificada por sonda em agosto de 2026: 21 de 25 países com valor obtido; os 4 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. O agrupamento OMITE os grupos em zero, então só aparecem 21 países e Belize, Guiana, Suriname e Haiti precisam ser ESCRITOS como zero explícito, nunca deixados nulos: essa é exatamente a classe de falha de 'nada chegou' escrita como 'não há nada'. A cifra de manchete de 2024: os 25 países juntos produziram cerca de 222 trabalhos de IA contra 9.520 da China.",
    tier: "curated",
    license: "open",
  },
  OPENAIRE_GRAPH: {
    key: "OPENAIRE_GRAPH",
    acronym: "OpenAIRE",
    full: "OpenAIRE Graph · productos de investigación por país y palabra clave de frontera",
    agency: "OpenAIRE AMKE (infraestructura europea de ciencia abierta)",
    jurisdiction: "Los 25 países con valor recuperado",
    url_root: "https://explore.openaire.eu",
    url_template: frLink((c) => `https://explore.openaire.eu/search/find/research-outcomes?country=%22${c}%22`, "https://explore.openaire.eu/search/find/research-outcomes"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio investigación y talento. OpenAIRE cuenta publicaciones, datos y SOFTWARE por país y palabra clave de frontera, y recoge la producción de repositorios institucionales en español y portugués que otros índices subcuentan. Complementa a OpenAlex en vez de duplicarlo. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia compartir igual: los valores pueden hornearse con atribución con la obligación de compartir igual aguas abajo. Los nueve países que la primera pasada no había probado devuelven todos enteros reales, así que la cobertura de los 25 está VERIFICADA y no inferida. Los valores más bajos son defendibles porque la API respondió 200 con cuerpo bien formado: Surinam con 1 publicación de IA, Belice con 10, Haití con 16.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, research & talent domain. OpenAIRE counts publications, data and SOFTWARE per country and frontier keyword, and picks up the Spanish- and Portuguese-language institutional-repository output other indexes under-count. It complements OpenAlex rather than duplicating it. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence share-alike: values may be baked with attribution with the share-alike obligation travelling downstream. The nine countries the first pass had not probed all return real integers, so all-25 coverage is VERIFIED rather than inferred. The lowest values are defensible because the API answered 200 with a well-formed body: Suriname at 1 AI publication, Belize at 10, Haiti at 16.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio pesquisa e talento. O OpenAIRE conta publicações, dados e SOFTWARE por país e palavra-chave de fronteira, e recolhe a produção de repositórios institucionais em espanhol e português que outros índices subcontam. Complementa o OpenAlex em vez de duplicá-lo. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença compartilha igual: os valores podem ser assados com atribuição com a obrigação de compartilha igual rio abaixo. Os nove países que a primeira passagem não havia sondado devolvem todos inteiros reais, então a cobertura dos 25 está VERIFICADA e não inferida. Os valores mais baixos são defensáveis porque a API respondeu 200 com corpo bem formado: Suriname com 1 publicação de IA, Belize com 10, Haiti com 16.",
    tier: "primary",
    license: "share-alike",
  },
  ROR: {
    key: "ROR",
    acronym: "ROR",
    full: "ROR · Research Organization Registry",
    agency: "Research Organization Registry Community (Crossref, DataCite y California Digital Library)",
    jurisdiction: "Los 25 países con organizaciones registradas",
    url_root: "https://ror.org",
    url_template: frLink((c) => `https://ror.org/search?query=&filter=country.country_code:${c}`, "https://ror.org/search"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio investigación y talento. ROR aporta el denominador y el mapa que todo otro indicador de investigación necesita: no cuántos artículos, sino cuántas instituciones existen, de qué tipo, fundadas cuándo y DÓNDE dentro del país. El tipo «instalación» es el proxy práctico de inventario de laboratorios de frontera. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia abierta: los valores pueden hornearse con atribución. Como cada registro trae identificadores GRID, Wikidata y Fundref y una subdivisión administrativa, ROR es la CLAVE DE UNIÓN que cose la producción de frontera de OpenAlex, la movilidad de ORCID y el atlas subnacional. Los conteos son «registradas en X» y en parte reflejan el compromiso institucional con el registro, no solo su existencia.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, research & talent domain. ROR supplies the denominator and the map every other research indicator needs: not how many papers, but how many institutions exist, of what type, founded when, and WHERE inside the country. The facility type is the practical frontier-lab inventory proxy. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence open: values may be baked with attribution. Because every record carries GRID, Wikidata and Fundref identifiers and an administrative subdivision, ROR is the JOIN KEY stitching OpenAlex frontier output, ORCID mobility and the subnational atlas together. Counts are 'registered in X' and partly reflect institutional engagement with the registry, not existence alone.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio pesquisa e talento. O ROR aporta o denominador e o mapa de que todo outro indicador de pesquisa precisa: não quantos artigos, mas quantas instituições existem, de que tipo, fundadas quando e ONDE dentro do país. O tipo 'instalação' é o proxy prático de inventário de laboratórios de fronteira. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença aberta: os valores podem ser assados com atribuição. Como cada registro traz identificadores GRID, Wikidata e Fundref e uma subdivisão administrativa, o ROR é a CHAVE DE JUNÇÃO que costura a produção de fronteira do OpenAlex, a mobilidade do ORCID e o atlas subnacional. As contagens são 'registradas em X' e em parte refletem o engajamento institucional com o registro, não apenas a existência.",
    tier: "primary",
    license: "open",
  },
  ORCID_PUBLIC: {
    key: "ORCID_PUBLIC",
    acronym: "ORCID",
    full: "ORCID · API pública de registro de personas investigadoras por afiliación",
    agency: "ORCID, Inc.",
    jurisdiction: "Por institución, agregado a país mediante la lista de ROR",
    url_root: "https://orcid.org",
    url_template: frFixed("https://orcid.org/orcid-search/search"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio investigación y talento. La única ruta abierta y sin clave verificada para medir FUGA DE CEREBROS: los historiales de afiliación de ORCID, unidos a la lista de instituciones de ROR, permiten seguir a quien empezó en una institución de la región y hoy está fuera, y también el flujo de retorno. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. La alternativa obvia no existe como API: un barrido de los 2.949 nombres de flujo de la OCDE no devolvió ningún flujo de expatriados, y el más cercano es del lado del destino y solo con cuatro países de la región, inútil para medir salida DESDE la región.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, research & talent domain. The only verified open, keyless route to measuring BRAIN DRAIN: ORCID affiliation histories, joined to ROR's institution list, track who started at a regional institution and is now abroad, and the return flow as well. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. The obvious alternative does not exist as an API: a scan of all 2,949 OECD dataflow names returned no expatriate flow, and the nearest one is destination-side with only four countries of the region, useless for measuring outflow FROM the region.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio pesquisa e talento. A única rota aberta e sem chave verificada para medir FUGA DE CÉREBROS: os históricos de afiliação do ORCID, unidos à lista de instituições do ROR, permitem seguir quem começou em uma instituição da região e hoje está fora, e também o fluxo de retorno. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. A alternativa óbvia não existe como API: uma varredura dos 2.949 nomes de fluxo da OCDE não devolveu nenhum fluxo de expatriados, e o mais próximo é do lado do destino e só com quatro países da região, inútil para medir saída DA região.",
    tier: "primary",
    license: "open",
  },
  DOAJ: {
    key: "DOAJ",
    acronym: "DOAJ",
    full: "DOAJ · Directorio de Revistas de Acceso Abierto",
    agency: "Directory of Open Access Journals (DOAJ), Reino Unido",
    jurisdiction: "Los 25 países consultables; 5 con cero revistas",
    url_root: "https://doaj.org",
    url_template: frLink((c) => `https://doaj.org/search/journals?source=%7B%22query%22%3A%7B%22term%22%3A%7B%22bibjson.publisher.country%22%3A%22${c}%22%7D%7D%7D`, "https://doaj.org/search/journals"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio investigación y talento. Mide INFRAESTRUCTURA de publicación académica, una palanca poco cubierta. Brasil, Colombia, Argentina y México operan uno de los sistemas de acceso abierto sin cargos por publicación más densos del mundo: un activo regional real sobre el que construir el argumento de conocimiento soberano. Cobertura verificada por sonda en agosto de 2026: 20 de 25 países con valor recuperado; los 5 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia compartir igual: los valores pueden hornearse con atribución con la obligación de compartir igual aguas abajo. Los ceros cortan al revés: Belice, Guyana, Haití, Jamaica y Surinam no tienen capacidad doméstica de publicación en acceso abierto. Trampa silenciosa: usar el camino de campo equivocado devuelve 200 con total 0, así que siempre se lee de vuelta la consulta que la API repite y se verifica.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, research & talent domain. It measures scholarly-publishing INFRASTRUCTURE, an under-covered lever. Brazil, Colombia, Argentina and Mexico run one of the world's densest no-fee open-access systems: a genuine regional asset to build the sovereign-knowledge argument on. Coverage probe-verified in August 2026: 20 of 25 countries with a fetched value; the remaining 5 are published as a fetched zero or a declared absence, never as an estimate. Licence share-alike: values may be baked with attribution with the share-alike obligation travelling downstream. The zeros cut the other way: Belize, Guyana, Haiti, Jamaica and Suriname have no domestic open-access publishing capacity. Silent trap: the wrong field path returns 200 with total 0, so the query the API echoes back is always read and asserted.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio pesquisa e talento. Mede INFRAESTRUTURA de publicação acadêmica, uma alavanca pouco coberta. Brasil, Colômbia, Argentina e México operam um dos sistemas de acesso aberto sem taxas de publicação mais densos do mundo: um ativo regional real sobre o qual construir o argumento de conhecimento soberano. Cobertura verificada por sonda em agosto de 2026: 20 de 25 países com valor obtido; os 5 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença compartilha igual: os valores podem ser assados com atribuição com a obrigação de compartilha igual rio abaixo. Os zeros cortam ao contrário: Belize, Guiana, Haiti, Jamaica e Suriname não têm capacidade doméstica de publicação em acesso aberto. Armadilha silenciosa: usar o caminho de campo errado devolve 200 com total 0, então sempre se lê de volta a consulta que a API repete e se verifica.",
    tier: "primary",
    license: "share-alike",
  },
  RE3DATA: {
    key: "RE3DATA",
    acronym: "re3data",
    full: "re3data · registro de repositorios de datos de investigación",
    agency: "re3data (DataCite y socios)",
    jurisdiction: "Los 25 países consultables; 5 probados",
    url_root: "https://www.re3data.org",
    url_template: frLink((_c, iso3) => `https://www.re3data.org/search?query=&countries%5B%5D=${iso3}`, "https://www.re3data.org/search"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio investigación y talento. La infraestructura de DATOS abiertos de investigación es la precondición del trabajo de frontera que propone el blueprint y es invisible en cualquier conteo de publicaciones. re3data la cuenta por país, con materia, tipo de repositorio y soporte de identificadores persistentes. Cobertura verificada por sonda en agosto de 2026: 5 de 25 países con valor recuperado; los 20 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Trampa mayor: la versión 1 de la API IGNORA EN SILENCIO el filtro de país y devuelve un megabyte con los 3.520 repositorios del registro mundial bajo estado 200; cualquier cosa construida sobre ella atribuiría el mundo entero a un solo país. Se usa la ruta beta con el parámetro de países y se verifica que el conteo sea plausible.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, research & talent domain. Open research DATA infrastructure is the precondition for the frontier work the blueprint proposes and is invisible in any publication count. re3data counts it per country, with subject, repository type and persistent-identifier support. Coverage probe-verified in August 2026: 5 of 25 countries with a fetched value; the remaining 20 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. Major trap: version 1 of the API SILENTLY IGNORES the country filter and returns a megabyte with the global registry's 3,520 repositories under a 200 status; anything built on it would attribute the whole world to one country. The beta path with the countries parameter is used and the count asserted plausible.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio pesquisa e talento. A infraestrutura de DADOS abertos de pesquisa é a precondição do trabalho de fronteira que o blueprint propõe e é invisível em qualquer contagem de publicações. O re3data a conta por país, com matéria, tipo de repositório e suporte a identificadores persistentes. Cobertura verificada por sonda em agosto de 2026: 5 de 25 países com valor obtido; os 20 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. Armadilha maior: a versão 1 da API IGNORA EM SILÊNCIO o filtro de país e devolve um megabyte com os 3.520 repositórios do registro mundial sob status 200; qualquer coisa construída sobre ela atribuiria o mundo inteiro a um só país. Usa-se a rota beta com o parâmetro de países e verifica-se que a contagem seja plausível.",
    tier: "primary",
    license: "open",
  },
  CAPES_BR: {
    key: "CAPES_BR",
    acronym: "CAPES",
    full: "CAPES Dados Abertos · posgrado y cuerpo docente de posgrado en Brasil",
    agency: "Coordenação de Aperfeiçoamento de Pessoal de Nível Superior (CAPES), Brasil",
    jurisdiction: "Brasil, con desagregación estatal (ADM1)",
    url_root: "https://dadosabertos.capes.gov.br",
    url_template: frFixed("https://dadosabertos.capes.gov.br/dataset"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio investigación y talento. RICYT da los totales de doctorados de Brasil pero su serie de investigadores se detiene en 2018; CAPES da la misma cantera por programa, institución, área de conocimiento y ESTADO hasta 2024. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Para el país que aloja nueve de las diez supercomputadoras de la región y su única gran máquina pública de investigación, saber cuántos doctorados en computación y física produce por año, y dónde, es la diferencia entre afirmar y DEMOSTRAR que existe la base humana.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, research & talent domain. RICYT gives Brazil's doctorate totals but its researcher series stops at 2018; CAPES gives the same pipeline by programme, institution, knowledge area and STATE through 2024. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. For the country hosting nine of the region's ten supercomputers and its only large public research machine, knowing how many computing and physics doctorates it produces per year, and where, is the difference between asserting and DEMONSTRATING that the human base exists.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio pesquisa e talento. A RICYT dá os totais de doutorados do Brasil mas sua série de pesquisadores para em 2018; a CAPES dá o mesmo celeiro por programa, instituição, área de conhecimento e ESTADO até 2024. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. Para o país que abriga nove dos dez supercomputadores da região e sua única grande máquina pública de pesquisa, saber quantos doutorados em computação e física produz por ano, e onde, é a diferença entre afirmar e DEMONSTRAR que existe a base humana.",
    tier: "primary",
    license: "cc-by",
  },
  ARXIV_API: {
    key: "ARXIV_API",
    acronym: "arXiv",
    full: "arXiv · API de consulta del registro de preprints de frontera",
    agency: "arXiv, Universidad Cornell",
    jurisdiction: "Global (sin campo de país)",
    url_root: "https://arxiv.org",
    url_template: frFixed("https://arxiv.org/list/cs.LG/recent"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio investigación y talento. Registrado honestamente como DENOMINADOR y clave de unión, nunca como fuente por país. Los campos de frontera publican primero en arXiv, meses antes de llegar a una revista indexada, así que una medida basada solo en revistas retrasa sistemáticamente la lectura de la región. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia abierta: los valores pueden hornearse con atribución. No existe campo de afiliación ni de país y el rodeo por texto devuelve cero, lo que lo demuestra: la atribución nacional viene de unir por DOI hacia OpenAlex. El presupuesto de peticiones es de una cada tres segundos y se comparte con el canal quant-ph.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, research & talent domain. Registered honestly as a DENOMINATOR and join key, never as a per-country source. Frontier fields publish to arXiv first, months before anything reaches an indexed journal, so a journal-only measure systematically lags the region's reading. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence open: values may be baked with attribution. There is no affiliation or country field and the text workaround returns zero, which proves it: national attribution comes from a DOI join into OpenAlex. The request budget is one every three seconds and is shared with the quant-ph feed.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio pesquisa e talento. Registrado honestamente como DENOMINADOR e chave de junção, nunca como fonte por país. Os campos de fronteira publicam primeiro no arXiv, meses antes de chegar a uma revista indexada, então uma medida baseada só em revistas atrasa sistematicamente a leitura da região. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença aberta: os valores podem ser assados com atribuição. Não existe campo de afiliação nem de país e o contorno por texto devolve zero, o que o demonstra: a atribuição nacional vem de unir por DOI ao OpenAlex. O orçamento de requisições é de uma a cada três segundos e é compartilhado com o canal quant-ph.",
    tier: "secondary",
    license: "open",
  },
  NATURE_INDEX: {
    key: "NATURE_INDEX",
    acronym: "Nature Index",
    full: "Nature Index · tablas por país en ciencias naturales, de la salud y aplicadas",
    agency: "Springer Nature",
    jurisdiction: "Global (ningún valor por país recuperado)",
    url_root: "https://www.nature.com",
    url_template: frFixed("https://www.nature.com/nature-index/country-outputs/generate/all/global"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso con registro previo.",
    cadence_en: "Futuros re-check: annual (every 365 days), with prior registration access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso com registro prévio.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio investigación y talento. Registrado como hueco honesto: la página carga y la licencia es verificable, pero NINGÚN valor por país es alcanzable porque las tablas se renderizan en el cliente desde un endpoint que no se pudo identificar. No se conecta ningún adaptador contra el HTML esperando filas. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia no comercial: solo cita y enlace, sus valores nunca se hornean en el corpus. Su valor distintivo, si alguna vez se obtiene, es que mide una rebanada ESTRECHA Y DE ÉLITE: producción en 145 revistas de alto prestigio seleccionadas a mano, una prueba distinta y más dura que el corpus completo de OpenAlex. Requiere cuenta registrada.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, research & talent domain. Registered as an honest gap: the page loads and the licence is verifiable, but NO per-country value is reachable because the tables are client-rendered from an endpoint that could not be identified. No adapter is wired against the HTML expecting rows. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence non-commercial: cite and link only, its values are never baked into the corpus. Its distinct value, if ever obtained, is that it measures a NARROW, ELITE slice: output in 145 hand-selected high-prestige journals, a different and harsher test than OpenAlex's whole corpus. It requires a registered account.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio pesquisa e talento. Registrado como lacuna honesta: a página carrega e a licença é verificável, mas NENHUM valor por país é alcançável porque as tabelas são renderizadas no cliente a partir de um endpoint que não pôde ser identificado. Nenhum adaptador é conectado contra o HTML esperando linhas. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença não comercial: apenas citação e link, seus valores nunca são assados no corpus. Seu valor distintivo, se algum dia for obtido, é que mede uma fatia ESTREITA E DE ELITE: produção em 145 revistas de alto prestígio selecionadas à mão, um teste diferente e mais duro que o corpus completo do OpenAlex. Exige conta registrada.",
    tier: "secondary",
    license: "non-commercial",
  },
  // energy & datacenter
  AZURE_REGION_GLOBE: {
    key: "AZURE_REGION_GLOBE",
    acronym: "Azure",
    full: "Microsoft Azure Datacenter Globe · metadatos de regiones",
    agency: "Microsoft Corporation",
    jurisdiction: "3 de los 25 países con región declarada; solo una abierta",
    url_root: "https://datacenters.microsoft.com",
    url_template: frFixed("https://datacenters.microsoft.com/globe/explore"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. El globo de centros de datos de Microsoft publica las regiones de Azure con una bandera isOpen que distingue lo ANUNCIADO de lo OPERATIVO, además del nivel de zonas de disponibilidad. Cobertura verificada por sonda en agosto de 2026: 3 de 25 países con valor recuperado; los 22 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Esa bandera es el campo de honestidad más útil de todo el bloque de energía y cómputo: Chile Central y México Central llevan AÑOS anunciadas y siguen sin abrir, mientras Brasil (2014) es la única región de Azure operativa en los 25 países. Toda estrategia nacional de IA de la región cita que «viene una región de hiperescalador»; este endpoint le pone fecha a esa afirmación.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. Microsoft's datacenter globe publishes Azure regions with an isOpen flag separating the ANNOUNCED from the OPERATING, plus the availability-zone tier. Coverage probe-verified in August 2026: 3 of 25 countries with a fetched value; the remaining 22 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. That flag is the most useful honesty field in the whole energy-compute block: Chile Central and Mexico Central have been announced for YEARS and are still not open, while Brazil (2014) is the only operating Azure region across the 25 countries. Every national AI strategy in the region cites that 'a hyperscaler region is coming'; this endpoint date-stamps that claim.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. O globo de data centers da Microsoft publica as regiões do Azure com um sinalizador isOpen que separa o ANUNCIADO do OPERACIONAL, além do nível de zonas de disponibilidade. Cobertura verificada por sonda em agosto de 2026: 3 de 25 países com valor obtido; os 22 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Esse sinalizador é o campo de honestidade mais útil de todo o bloco de energia e computação: Chile Central e México Central estão anunciadas há ANOS e seguem sem abrir, enquanto o Brasil (2014) é a única região do Azure operacional nos 25 países. Toda estratégia nacional de IA da região cita que 'vem uma região de hiperescalador'; este endpoint data essa afirmação.",
    tier: "secondary",
    license: "cite-only",
  },
  GCP_CLOUD_SCOPES: {
    key: "GCP_CLOUD_SCOPES",
    acronym: "Google Cloud",
    full: "Google Cloud · rangos de IP publicados y lista oficial de regiones",
    agency: "Google LLC",
    jurisdiction: "3 de los 25 países con región de GCP",
    url_root: "https://cloud.google.com",
    url_template: frFixed("https://cloud.google.com/about/locations"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. El archivo público de rangos de IP de Google declara oficialmente qué regiones existen y desde cuáles se sirve tráfico. Completa la tríada de hiperescaladores junto a AWS y Azure. Cobertura verificada por sonda en agosto de 2026: 3 de 25 países con valor recuperado; los 22 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Leídos los tres juntos, el hallazgo es que exactamente TRES países (Brasil, Chile y México) alojan alguna región de cómputo de hiperescalador operativa, y con asimetrías: Chile tiene GCP pero no Azure, México tiene los tres anunciados pero solo AWS y GCP en vivo. Ese es el mapa concreto de dónde pueden correr legal y físicamente las cargas de frontera de la región.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. Google's public IP-range file officially declares which regions exist and which serve traffic. It completes the hyperscaler triad alongside AWS and Azure. Coverage probe-verified in August 2026: 3 of 25 countries with a fetched value; the remaining 22 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Read together, the finding is that exactly THREE countries (Brazil, Chile and Mexico) host any operating hyperscaler compute region, and with asymmetries: Chile has GCP but not Azure, Mexico has all three announced but only AWS and GCP live. That is the concrete map of where the region's frontier workloads can legally and physically run.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. O arquivo público de faixas de IP do Google declara oficialmente quais regiões existem e de quais se serve tráfego. Completa a tríade de hiperescaladores junto a AWS e Azure. Cobertura verificada por sonda em agosto de 2026: 3 de 25 países com valor obtido; os 22 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Lidos os três juntos, o achado é que exatamente TRÊS países (Brasil, Chile e México) hospedam alguma região de computação de hiperescalador operacional, e com assimetrias: o Chile tem GCP mas não Azure, o México tem os três anunciados mas só AWS e GCP no ar. Esse é o mapa concreto de onde as cargas de fronteira da região podem rodar legal e fisicamente.",
    tier: "secondary",
    license: "cite-only",
  },
  OSM_OVERPASS_DC: {
    key: "OSM_OVERPASS_DC",
    acronym: "OSM Overpass",
    full: "OpenStreetMap vía Overpass · centros de datos e infraestructura eléctrica mapeados",
    agency: "OpenStreetMap Foundation (comunidad de mapeo abierto)",
    jurisdiction: "Los 25 países consultables; 15 sondeados",
    url_root: "https://www.openstreetmap.org",
    url_template: frFixed("https://overpass-turbo.eu/"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. El único inventario de centros de datos por país abierto, con licencia de compartir igual y alcanzable: Data Center Map y datacenters.com están detrás de un cortafuegos de aplicaciones. La misma plantilla de consulta produce además plantas eléctricas, subestaciones y líneas de transmisión, y funciona a nivel ADM1. Cobertura verificada por sonda en agosto de 2026: 15 de 25 países con valor recuperado; los 10 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia compartir igual: los valores pueden hornearse con atribución con la obligación de compartir igual aguas abajo. Los conteos son de INSTALACIONES MAPEADAS y se redactan siempre así, como un piso y no como un total: nadie ha mapeado todo. Con esa redacción produce exactamente la estadística de ausencia que el blueprint necesita, con Guatemala, Haití y Cuba en cero duro frente a las 54 de Brasil. Overpass devuelve 504 de forma intermitente y hay que reintentar con timeout alto.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. The only fully open, share-alike, per-country datacenter inventory that is reachable: Data Center Map and datacenters.com both sit behind an application firewall. The same query template also yields power plants, substations and transmission lines, and works at ADM1 level. Coverage probe-verified in August 2026: 15 of 25 countries with a fetched value; the remaining 10 are published as a fetched zero or a declared absence, never as an estimate. Licence share-alike: values may be baked with attribution with the share-alike obligation travelling downstream. Counts are of MAPPED FACILITIES and are always worded that way, a floor and not a total: nobody has mapped everything. With that wording it produces exactly the absence statistic the blueprint needs, with Guatemala, Haiti and Cuba at a hard zero against Brazil's 54. Overpass intermittently returns 504 and must be retried with a high timeout.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. O único inventário de data centers por país aberto, com licença de compartilha igual e alcançável: Data Center Map e datacenters.com estão atrás de um firewall de aplicações. O mesmo modelo de consulta produz ainda usinas, subestações e linhas de transmissão, e funciona em nível ADM1. Cobertura verificada por sonda em agosto de 2026: 15 de 25 países com valor obtido; os 10 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença compartilha igual: os valores podem ser assados com atribuição com a obrigação de compartilha igual rio abaixo. As contagens são de INSTALAÇÕES MAPEADAS e são sempre redigidas assim, como um piso e não como um total: ninguém mapeou tudo. Com essa redação produz exatamente a estatística de ausência de que o blueprint precisa, com Guatemala, Haiti e Cuba em zero duro diante das 54 do Brasil. O Overpass devolve 504 de forma intermitente e é preciso repetir com timeout alto.",
    tier: "secondary",
    license: "share-alike",
  },
  IODA_ALERTS: {
    key: "IODA_ALERTS",
    acronym: "IODA",
    full: "IODA · detección y análisis de cortes de internet",
    agency: "Internet Intelligence Lab, Georgia Institute of Technology",
    jurisdiction: "Los 25 países consultables; verificado en Cuba y Brasil",
    url_root: "https://ioda.inetintel.cc.gatech.edu",
    url_template: frLink((c) => `https://ioda.inetintel.cc.gatech.edu/country/${c}`, "https://ioda.inetintel.cc.gatech.edu"),
    cadence: "Revisión Futuros: semanal (cada 7 días), acceso sin clave.",
    cadence_en: "Futuros re-check: weekly (every 7 days), keyless access.",
    cadence_pt: "Revisão Futuros: semanal (a cada 7 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. La RESILIENCIA de conectividad, que es la mitad que falta de la historia de infraestructura: un país puede tener cables y puntos de intercambio y aun así estar fuera de línea. IODA registra eventos de corte con severidad, profundidad y duración, y funciona a nivel ADM1. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Los cortes se correlacionan tanto con fallas de red eléctrica como con apagones deliberados, lo que enlaza este indicador con el observatorio de gobernanza. El código de entidad es ISO2 y las marcas de tiempo van en segundos Unix.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. Connectivity RESILIENCE, the missing half of the infrastructure story: a country can have cables and exchange points and still be offline. IODA records outage events with severity, depth and duration, and works at ADM1 level. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Outages correlate with both grid failure and deliberate shutdowns, which links this indicator to the governance observatory. The entity code is ISO2 and timestamps are in Unix seconds.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. A RESILIÊNCIA de conectividade, que é a metade que falta da história de infraestrutura: um país pode ter cabos e pontos de troca e ainda assim estar fora do ar. O IODA registra eventos de corte com severidade, profundidade e duração, e funciona em nível ADM1. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Os cortes se correlacionam tanto com falhas da rede elétrica quanto com apagões deliberados, o que liga este indicador ao observatório de governança. O código de entidade é ISO2 e as marcas de tempo vão em segundos Unix.",
    tier: "secondary",
    license: "cite-only",
  },
  GEM_NUCLEAR_TRACKER: {
    key: "GEM_NUCLEAR_TRACKER",
    acronym: "GEM nuclear",
    full: "Global Energy Monitor · Global Nuclear Power Tracker",
    agency: "Global Energy Monitor",
    jurisdiction: "5 de los 25 países con filas; 20 en cero",
    url_root: "https://globalenergymonitor.org",
    url_template: frFixed("https://globalenergymonitor.org/projects/global-nuclear-power-tracker/tracker-map/"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. El rastreador nuclear de GEM completa la parte firme y libre de carbono de la matriz disponible para un centro de datos que opera las 24 horas, junto a la cartera de proyectos anunciados y en construcción. Cobertura verificada por sonda en agosto de 2026: 5 de 25 países con valor recuperado; los 20 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Etiqueta que hay que corregir antes de publicar: la hoja es de capacidad AGREGADA por año, no de capacidad operativa. Los 1.763 MW de Argentina aquí SUPERAN los 1.631 MW realmente operables según el OIEA, y los 10 MW de Panamá no son capacidad de potencia. Se relabela el indicador y se contrasta cada unidad contra los perfiles del OIEA antes de citar un total regional.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. GEM's nuclear tracker completes the clean-firm share of the mix available to a 24/7 data center, alongside the announced and under-construction pipeline. Coverage probe-verified in August 2026: 5 of 25 countries with a fetched value; the remaining 20 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. A label to fix before publication: the sheet is capacity ADDED by year, not operating capacity. Argentina's 1,763 MW here EXCEEDS the 1,631 MW actually operable per the IAEA, and Panama's 10 MW is not power capacity at all. The indicator is relabelled and every unit cross-checked against the IAEA profiles before a regional total is quoted.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. O rastreador nuclear da GEM completa a parte firme e livre de carbono da matriz disponível para um data center que opera 24 horas, junto à carteira de projetos anunciados e em construção. Cobertura verificada por sonda em agosto de 2026: 5 de 25 países com valor obtido; os 20 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. Etiqueta a corrigir antes de publicar: a planilha é de capacidade ADICIONADA por ano, não de capacidade operacional. Os 1.763 MW da Argentina aqui SUPERAM os 1.631 MW realmente operáveis segundo a AIEA, e os 10 MW do Panamá não são capacidade de potência. O indicador é rerrotulado e cada unidade contrastada contra os perfis da AIEA antes de citar um total regional.",
    tier: "secondary",
    license: "cc-by",
  },
  WRI_GPPD: {
    key: "WRI_GPPD",
    acronym: "WRI GPPD",
    full: "WRI · Global Power Plant Database v1.3.0",
    agency: "World Resources Institute (WRI)",
    jurisdiction: "23 de los 25 países con plantas registradas",
    url_root: "https://datasets.wri.org",
    url_template: frFixed("https://datasets.wri.org/datasets/global-power-plant-database"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso sin clave.",
    cadence_en: "Futuros re-check: annual (every 365 days), keyless access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. Da la mitad energética del bloque a nivel de PLANTA y CON COORDENADAS, que es lo que un análisis de emplazamiento real necesita: para cualquier ubicación candidata de centro de datos se puede calcular cuánta capacidad firme y libre de carbono hay dentro de un radio dado. Cobertura verificada por sonda en agosto de 2026: 23 de 25 países con valor recuperado; los 2 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Está DESACTUALIZADA y se etiqueta así: la versión 1.3.0 se publicó el 2 de junio de 2021 y el WRI no ha sacado sucesora. Se usa solo para ESTRUCTURA, GEOLOCALIZACIÓN y composición de flota, nunca para capacidad corriente, que sale de las series vivas ya conectadas.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. It supplies the energy half of the block at PLANT level and WITH COORDINATES, which is what a real siting analysis needs: for any candidate data-center location one can compute how much clean-firm capacity sits within a given radius. Coverage probe-verified in August 2026: 23 of 25 countries with a fetched value; the remaining 2 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. It is STALE and labelled so: version 1.3.0 was released on 2 June 2021 and WRI has shipped no successor. It is used only for STRUCTURE, GEOLOCATION and fleet composition, never for current capacity, which comes from the live series already wired.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. Dá a metade energética do bloco em nível de USINA e COM COORDENADAS, que é o que uma análise de localização real precisa: para qualquer local candidato de data center pode-se calcular quanta capacidade firme e livre de carbono há dentro de um raio dado. Cobertura verificada por sonda em agosto de 2026: 23 de 25 países com valor obtido; os 2 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. Está DESATUALIZADA e é rotulada assim: a versão 1.3.0 foi publicada em 2 de junho de 2021 e o WRI não lançou sucessora. É usada apenas para ESTRUTURA, GEOLOCALIZAÇÃO e composição de frota, nunca para capacidade atual, que vem das séries vivas já conectadas.",
    tier: "primary",
    license: "cc-by",
  },
  WRI_AQUEDUCT40: {
    key: "WRI_AQUEDUCT40",
    acronym: "Aqueduct 4.0",
    full: "WRI Aqueduct 4.0 · rankings de riesgo hídrico por país y provincia",
    agency: "World Resources Institute (WRI)",
    jurisdiction: "Los 25 países y sus divisiones ADM1",
    url_root: "https://www.wri.org",
    url_template: frFixed("https://www.wri.org/applications/aqueduct/country-rankings/"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso sin clave.",
    cadence_en: "Futuros re-check: annual (every 365 days), keyless access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. El agua es la restricción que todo el mundo olvida y sobre la que gira cada disputa por un centro de datos en la región. Aqueduct da estrés hídrico de base, agotamiento, variabilidad interanual, riesgo de sequía e inundación, a nivel país y a nivel ADM1, más proyecciones a 2030, 2050 y 2080. Cobertura verificada por sonda en agosto de 2026: los 25 países con valor recuperado. Licencia CC BY: los valores pueden hornearse con atribución. Hay que citar la ponderación correcta: la cifra de titular de Chile, 4,57 «extremadamente alto», es la ponderación de RIEGO; la ponderación INDUSTRIAL, que es la que aplica a un centro de datos, da 3,93 «alto». Se declara la ponderación explícitamente o la afirmación es falsa. Superponer región de hiperescalador anunciada contra estrés hídrico ADM1 convierte una consigna en un argumento.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. Water is the constraint everyone forgets and the one every regional data-center fight turns on. Aqueduct gives baseline water stress, depletion, interannual variability, drought and flood risk, at country and ADM1 level, plus 2030, 2050 and 2080 projections. Coverage probe-verified in August 2026: all 25 countries with a fetched value. Licence CC BY: values may be baked with attribution. The right weighting must be quoted: Chile's headline 4.57 'extremely high' is the IRRIGATION weighting; the INDUSTRIAL weighting, the one that applies to a data center, gives 3.93 'high'. State the weighting explicitly or the claim is wrong. Overlaying announced hyperscaler regions against ADM1 water stress turns a slogan into an argument.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. A água é a restrição que todos esquecem e sobre a qual gira cada disputa por um data center na região. O Aqueduct dá estresse hídrico de base, esgotamento, variabilidade interanual, risco de seca e de inundação, em nível de país e ADM1, mais projeções para 2030, 2050 e 2080. Cobertura verificada por sonda em agosto de 2026: os 25 países com valor obtido. Licença CC BY: os valores podem ser assados com atribuição. É preciso citar a ponderação correta: a cifra de manchete do Chile, 4,57 'extremamente alto', é a ponderação de IRRIGAÇÃO; a ponderação INDUSTRIAL, a que se aplica a um data center, dá 3,93 'alto'. Declare a ponderação explicitamente ou a afirmação é falsa. Sobrepor região de hiperescalador anunciada contra estresse hídrico ADM1 transforma um slogan em um argumento.",
    tier: "primary",
    license: "cc-by",
  },
  GLOBAL_SOLAR_ATLAS: {
    key: "GLOBAL_SOLAR_ATLAS",
    acronym: "Global Solar Atlas",
    full: "ESMAP / Banco Mundial · Global Solar Atlas (API por punto)",
    agency: "Energy Sector Management Assistance Program (ESMAP), Grupo Banco Mundial, con datos de Solargis",
    jurisdiction: "Cualquier coordenada dentro de los 25 países",
    url_root: "https://globalsolaratlas.info",
    url_template: frFixed("https://globalsolaratlas.info/map"),
    cadence: "Revisión Futuros: anual (cada 365 días), acceso sin clave.",
    cadence_en: "Futuros re-check: annual (every 365 days), keyless access.",
    cadence_pt: "Revisão Futuros: anual (a cada 365 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. Convierte «la región tiene mucho sol» en un número atado a una COORDENADA: rendimiento fotovoltaico específico, irradiación global y directa, ángulo óptimo y temperatura media del aire, que es un proxy directo de horas de enfriamiento gratuito. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia CC BY: los valores pueden hornearse con atribución. Junto al estrés hídrico de Aqueduct y la flota firme del WRI construye un puntaje de emplazamiento real para cualquier campus de cómputo soberano propuesto, y por ser una API por punto corre también sobre los centroides de las 456 unidades ADM1 del atlas subnacional.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. It turns 'the region has great solar' into a number attached to a COORDINATE: specific PV yield, global and direct irradiation, optimum tilt and mean air temperature, which is a direct free-cooling-hours proxy. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence CC BY: values may be baked with attribution. Together with Aqueduct's water stress and WRI's firm fleet it builds a real siting score for any proposed sovereign-compute campus, and because it is a point API it also runs over the centroids of the subnational atlas's 456 ADM1 units.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. Converte 'a região tem muito sol' em um número atado a uma COORDENADA: rendimento fotovoltaico específico, irradiação global e direta, ângulo ótimo e temperatura média do ar, que é um proxy direto de horas de resfriamento gratuito. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença CC BY: os valores podem ser assados com atribuição. Junto ao estresse hídrico do Aqueduct e à frota firme do WRI constrói uma pontuação de localização real para qualquer campus de computação soberana proposto, e por ser uma API por ponto roda também sobre os centroides das 456 unidades ADM1 do atlas subnacional.",
    tier: "primary",
    license: "cc-by",
  },
  GPP_ELECTRICITY_PRICE: {
    key: "GPP_ELECTRICITY_PRICE",
    acronym: "GlobalPetrolPrices",
    full: "GlobalPetrolPrices · precio de la electricidad para hogares y empresas",
    agency: "GlobalPetrolPrices.com",
    jurisdiction: "20 de los 25 países con precio publicado",
    url_root: "https://www.globalpetrolprices.com",
    url_template: frFixed("https://www.globalpetrolprices.com/electricity_prices/"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. El precio de la electricidad es el mayor costo recurrente de un centro de datos de IA. Futuros toma el precio para empresas e industria en dólares por kWh y la razón entre tarifa industrial y residencial como indicador de subsidio cruzado. Cobertura verificada por sonda en agosto de 2026: 20 de 25 países con valor recuperado; los 5 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia no comercial: solo cita y enlace, sus valores nunca se hornean en el corpus. La dispersión regional es de un FACTOR DE CINCO: Paraguay a 0,046 dólares por kWh contra Jamaica a 0,242. Esa dispersión, con la hidroeléctrica de Itaipú abajo y las islas caribeñas a diésel arriba, es toda la geografía económica de dónde se puede construir cómputo regional. Es fuente secundaria y no comercial: se cita y no se hornea.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. Electricity price is the largest recurring cost of an AI data center. Futuros takes the business and industrial price in dollars per kWh and the industrial-to-residential ratio as a cross-subsidy indicator. Coverage probe-verified in August 2026: 20 of 25 countries with a fetched value; the remaining 5 are published as a fetched zero or a declared absence, never as an estimate. Licence non-commercial: cite and link only, its values are never baked into the corpus. The regional spread is a FACTOR OF FIVE: Paraguay at USD 0.046 per kWh against Jamaica at 0.242. That spread, with Itaipú hydro at the bottom and diesel Caribbean islands at the top, is the whole economic geography of where regional compute can be built. It is a secondary, non-commercial source: it is cited, not baked.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. O preço da eletricidade é o maior custo recorrente de um data center de IA. A Futuros usa o preço para empresas e indústria em dólares por kWh e a razão entre tarifa industrial e residencial como indicador de subsídio cruzado. Cobertura verificada por sonda em agosto de 2026: 20 de 25 países com valor obtido; os 5 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença não comercial: apenas citação e link, seus valores nunca são assados no corpus. A dispersão regional é de um FATOR DE CINCO: Paraguai a 0,046 dólares por kWh contra Jamaica a 0,242. Essa dispersão, com a hidrelétrica de Itaipu embaixo e as ilhas caribenhas a diesel em cima, é toda a geografia econômica de onde se pode construir computação regional. É fonte secundária e não comercial: é citada e não assada.",
    tier: "secondary",
    license: "non-commercial",
  },
  AWS_REGION_SERVICES: {
    key: "AWS_REGION_SERVICES",
    acronym: "AWS",
    full: "AWS · tabla de servicios regionales (matriz región por servicio)",
    agency: "Amazon Web Services, Inc.",
    jurisdiction: "2 de los 25 países con región de AWS",
    url_root: "https://aws.amazon.com",
    url_template: frFixed("https://aws.amazon.com/about-aws/global-infrastructure/regional-product-services/"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. La matriz oficial de qué servicios existen en cada región. Futuros la usa para la brecha de CAPACIDAD, no solo de presencia: cuántos servicios ofrece una región regional frente a una estadounidense o europea, y si los servicios de IA nombrados están o no disponibles. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Dos motivos para mantenerla en solo cita. La licencia: los metadatos del propio archivo dicen «todos los derechos reservados» y «destinado a uso solo en aws.amazon.com», así que se publican conteos derivados con atribución y nunca el conjunto de filas. Y la frescura: el campo de versión de la fuente lleva meses sin moverse contra una cadencia declarada de 30 días, así que el registro de frescura se ancla en esa versión y no en la fecha HTTP, o escribiría «fresco» sobre un archivo estancado.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. The official matrix of which services exist in which region. Futuros uses it for the CAPABILITY gap, not just presence: how many services a regional region offers against a US or European one, and whether the named AI services are available at all. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Two reasons to hold it at cite-only. Licence: the file's own metadata says 'all rights reserved' and 'intended for use only on aws.amazon.com', so derived counts ship with attribution and never the row set. And freshness: the source version field has not moved in months against a declared 30-day cadence, so the freshness ledger keys on that version and not the HTTP date, or it would write 'fresh' over a stale file.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. A matriz oficial de quais serviços existem em cada região. A Futuros a usa para a lacuna de CAPACIDADE, não só de presença: quantos serviços uma região regional oferece frente a uma estadunidense ou europeia, e se os serviços de IA nomeados estão disponíveis. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Dois motivos para mantê-la em apenas citação. A licença: os metadados do próprio arquivo dizem 'todos os direitos reservados' e 'destinado a uso somente em aws.amazon.com', então publicam-se contagens derivadas com atribuição e nunca o conjunto de linhas. E o frescor: o campo de versão da fonte não se move há meses contra uma cadência declarada de 30 dias, então o registro de frescor se ancora nessa versão e não na data HTTP, ou escreveria 'fresco' sobre um arquivo parado.",
    tier: "secondary",
    license: "cite-only",
  },
  PEERINGDB_FAC: {
    key: "PEERINGDB_FAC",
    acronym: "PeeringDB fac",
    full: "PeeringDB · corte de instalaciones de colocación",
    agency: "PeeringDB (organización sin fines de lucro)",
    jurisdiction: "Los 25 países consultables; verificado en Brasil",
    url_root: "https://www.peeringdb.com",
    url_template: frLink((c) => `https://www.peeringdb.com/api/fac?country=${c}`, "https://www.peeringdb.com/api/fac"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. El único inventario de colocación por país sin clave que además trae un número de DENSIDAD DE INTERCONEXIÓN: cuántas redes están presentes en cada instalación. Convierte «Brasil tiene centros de datos» en «una sola instalación aloja 590 redes mientras la mayor de otro país aloja 4». Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. El campo de subestaciones de servicio diversas es un cruce genuino entre energía y cómputo: dice si el edificio sobrevive a la caída de una sola alimentación eléctrica. La postura de licencia se mantiene conservadora hasta reemplazar la evidencia: la cita de CC-BY que traía el registro NO está en la página que señalaba, y lo único recuperable cubre el software.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. The only keyless per-country colocation inventory that also carries an INTERCONNECTION DENSITY number: how many networks are present at each facility. It turns 'Brazil has data centers' into 'one facility alone hosts 590 networks while another country's largest hosts 4'. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. The diverse serving substations field is a genuine energy-compute crossover: it says whether the building survives the loss of a single power feed. The licence posture is held conservative until the evidence is replaced: the CC-BY quote the record carried is NOT on the page it pointed at, and the only retrievable licence covers the software.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. O único inventário de colocação por país sem chave que ainda traz um número de DENSIDADE DE INTERCONEXÃO: quantas redes estão presentes em cada instalação. Converte 'o Brasil tem data centers' em 'uma única instalação hospeda 590 redes enquanto a maior de outro país hospeda 4'. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. O campo de subestações de serviço diversas é um cruzamento genuíno entre energia e computação: diz se o edifício sobrevive à queda de uma única alimentação elétrica. A postura de licença é mantida conservadora até substituir a evidência: a citação de CC-BY que o registro trazia NÃO está na página que apontava, e o único recuperável cobre o software.",
    tier: "curated",
    license: "open",
  },
  LACNIC_DELEGATED: {
    key: "LACNIC_DELEGATED",
    acronym: "LACNIC",
    full: "LACNIC · estadísticas delegadas extendidas (ASN, IPv4 e IPv6 por país)",
    agency: "Registro de Direcciones de Internet para América Latina y el Caribe (LACNIC)",
    jurisdiction: "24 de los 25 países; Jamaica es atendida por ARIN",
    url_root: "https://www.lacnic.net",
    url_template: frFixed("https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-extended-latest"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio energía y centros de datos. El archivo delegado de LACNIC registra cada asignación de número de sistema autónomo y de espacio IPv4 e IPv6, con fecha, desde 1987: es una serie de formación de red de casi cuarenta años por país. Cobertura verificada por sonda en agosto de 2026: 24 de 25 países con valor recuperado; los 1 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. Cubre 24, no 25: Jamaica devuelve cero filas porque la atiende ARIN y no LACNIC. Publicarla como país con cero sistemas autónomos sería una AUSENCIA FALSA, justo la clase de defecto que este proyecto persigue. Cuba tiene 7 sistemas autónomos, menos que Guyana.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, energy & datacenter domain. LACNIC's delegated file records every autonomous system number and IPv4 and IPv6 allocation, with a date, back to 1987: a nearly forty-year network-formation series per country. Coverage probe-verified in August 2026: 24 of 25 countries with a fetched value; the remaining 1 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. It covers 24, not 25: Jamaica returns zero rows because ARIN, not LACNIC, serves it. Publishing it as a zero-ASN country would be a FALSE ABSENCE, exactly the defect class this project hunts. Cuba has 7 autonomous systems, fewer than Guyana.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio energia e data centers. O arquivo delegado do LACNIC registra cada alocação de número de sistema autônomo e de espaço IPv4 e IPv6, com data, desde 1987: uma série de formação de rede de quase quarenta anos por país. Cobertura verificada por sonda em agosto de 2026: 24 de 25 países com valor obtido; os 1 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. Cobre 24, não 25: a Jamaica devolve zero linhas porque quem a atende é o ARIN e não o LACNIC. Publicá-la como país com zero sistemas autônomos seria uma AUSÊNCIA FALSA, justamente a classe de defeito que este projeto persegue. Cuba tem 7 sistemas autônomos, menos que a Guiana.",
    tier: "primary",
    license: "open",
  },
  // industry & deployment
  STIP_COMPASS: {
    key: "STIP_COMPASS",
    acronym: "STIP Compass",
    full: "EC-OECD STIP Compass · iniciativas nacionales de política de ciencia, tecnología e innovación",
    agency: "Comisión Europea y OCDE (encuesta STIP)",
    jurisdiction: "7 de los 25 países encuestados",
    url_root: "https://stip.oecd.org",
    url_template: frFixed("https://stip.oecd.org/stip/interactive-dashboards/policy-initiatives"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio industria y despliegue. El sustrato legible por máquina que hay debajo de los tableros de política de IA de la OCDE: 959 iniciativas nombradas en siete países de la región, cada una con objetivos, tipo de instrumento, grupo destinatario, presupuesto declarado y años de inicio y fin. Cobertura verificada por sonda en agosto de 2026: 7 de 25 países con valor recuperado; los 18 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Convierte «¿tiene el país X una estrategia de IA?» en «el país X tiene N instrumentos de tecnología de frontera, de estos tipos, con estos presupuestos». Dieciocho de los 25 países no son encuestados y esa ausencia se declara, no se rellena. El archivo es grande y viene delimitado por barras verticales.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, industry & deployment domain. The machine-readable substrate under the OECD's national AI policy dashboards: 959 named initiatives across seven countries of the region, each with objectives, instrument type, target group, declared budget and start and end years. Coverage probe-verified in August 2026: 7 of 25 countries with a fetched value; the remaining 18 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. It turns 'does country X have an AI strategy?' into 'country X has N frontier-tech instruments, of these types, with these budgets'. Eighteen of the 25 countries are not surveyed and that absence is declared, not filled in. The file is large and pipe-delimited.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio indústria e implantação. O substrato legível por máquina que está sob os painéis de política de IA da OCDE: 959 iniciativas nomeadas em sete países da região, cada uma com objetivos, tipo de instrumento, grupo-alvo, orçamento declarado e anos de início e fim. Cobertura verificada por sonda em agosto de 2026: 7 de 25 países com valor obtido; os 18 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. Converte 'o país X tem uma estratégia de IA?' em 'o país X tem N instrumentos de tecnologia de fronteira, destes tipos, com estes orçamentos'. Dezoito dos 25 países não são pesquisados e essa ausência é declarada, não preenchida. O arquivo é grande e delimitado por barras verticais.",
    tier: "primary",
    license: "cite-only",
  },
  SECOP_FRONTIER_SLICE: {
    key: "SECOP_FRONTIER_SLICE",
    acronym: "SECOP frontera",
    full: "SECOP II · corte de contratos públicos por palabra clave de tecnología de frontera (Colombia)",
    agency: "Colombia Compra Eficiente (SECOP II), vía datos.gov.co",
    jurisdiction: "Colombia, con desagregación por entidad y territorio",
    url_root: "https://www.datos.gov.co",
    url_template: frFixed("https://www.datos.gov.co/d/jbjy-vk9h"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso sin clave.",
    cadence_en: "Futuros re-check: monthly (every 30 days), keyless access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio industria y despliegue. Responde lo que ningún documento de estrategia puede: si el estado está COMPRANDO tecnología de frontera o solo escribiendo sobre ella. Futuros toma los contratos que mencionan IA, robótica o computación cuántica, con entidad compradora, valor y proveedor. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia compartir igual: los valores pueden hornearse con atribución con la obligación de compartir igual aguas abajo. El indicador se llama «contratos públicos que mencionan IA» y nunca «despliegues de IA»: la primera fila de la sonda es un contrato de servicios de apoyo de 8,4 millones de pesos, unos 2.000 dólares. Leer valores reales contra descripciones reales separa el despliegue genuino del etiquetado oportunista, así que los conteos brutos y los filtrados por descripción se mantienen separados.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, industry & deployment domain. It answers what no strategy document can: whether the state is actually BUYING frontier technology or only writing about it. Futuros takes contracts mentioning AI, robotics or quantum computing, with buying entity, value and supplier. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence share-alike: values may be baked with attribution with the share-alike obligation travelling downstream. The indicator is called 'public contracts mentioning AI' and never 'AI deployments': the probe's first row is a COP 8.4 million support-services contract, about USD 2,000. Reading real values against real descriptions separates genuine deployment from opportunistic labelling, so raw and description-filtered counts are kept separate.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio indústria e implantação. Responde o que nenhum documento de estratégia pode: se o estado está COMPRANDO tecnologia de fronteira ou apenas escrevendo sobre ela. A Futuros usa os contratos que mencionam IA, robótica ou computação quântica, com entidade compradora, valor e fornecedor. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença compartilha igual: os valores podem ser assados com atribuição com a obrigação de compartilha igual rio abaixo. O indicador se chama 'contratos públicos que mencionam IA' e nunca 'implantações de IA': a primeira linha da sonda é um contrato de serviços de apoio de 8,4 milhões de pesos, cerca de 2.000 dólares. Ler valores reais contra descrições reais separa a implantação genuína da rotulagem oportunista, então as contagens brutas e as filtradas por descrição são mantidas separadas.",
    tier: "curated",
    license: "share-alike",
  },
  CHILECOMPRA_MP: {
    key: "CHILECOMPRA_MP",
    acronym: "Mercado Público",
    full: "ChileCompra / Mercado Público · API de licitaciones públicas",
    agency: "Dirección de Compras y Contratación Pública (ChileCompra), Chile",
    jurisdiction: "Chile",
    url_root: "https://www.mercadopublico.cl",
    url_template: frFixed("https://www.mercadopublico.cl/Home/BusquedaLicitacion"),
    cadence: "Revisión Futuros: mensual (cada 30 días), acceso con registro previo.",
    cadence_en: "Futuros re-check: monthly (every 30 days), with prior registration access.",
    cadence_pt: "Revisão Futuros: mensal (a cada 30 dias), acesso com registro prévio.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio industria y despliegue. Chile es el caso de política de IA más citado de la región y el único sistema grande de compras públicas que faltaba en el corpus. Incorporarlo hace posible la comparación de cuatro países sobre si el estado compra de verdad tecnología de frontera. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. El formato de fecha es ddmmaaaa sin separadores, una trampa real, y el listado devuelve un solo día por llamada con campos mínimos, así que el detalle exige una segunda llamada por licitación. Requiere registro para obtener el ticket de acceso.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, industry & deployment domain. Chile is the region's most-cited AI policy case and the one large public procurement system missing from the corpus. Adding it makes the four-country comparison of whether the state actually buys frontier technology possible. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The date format is ddmmyyyy with no separators, a real trap, and the listing returns one day per call with minimal fields, so detail requires a second call per tender. It requires registration to obtain the access ticket.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio indústria e implantação. O Chile é o caso de política de IA mais citado da região e o único sistema grande de compras públicas que faltava no corpus. Incorporá-lo torna possível a comparação de quatro países sobre se o estado de fato compra tecnologia de fronteira. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. O formato de data é ddmmaaaa sem separadores, uma armadilha real, e a listagem devolve um único dia por chamada com campos mínimos, então o detalhe exige uma segunda chamada por licitação. Exige registro para obter o ticket de acesso.",
    tier: "primary",
    license: "cite-only",
  },
  GLEIF_LEI: {
    key: "GLEIF_LEI",
    acronym: "GLEIF",
    full: "GLEIF · índice mundial de identificadores de entidad jurídica",
    agency: "Global Legal Entity Identifier Foundation (GLEIF), Basilea",
    jurisdiction: "Los 25 países consultables; 24 con registros",
    url_root: "https://www.gleif.org",
    url_template: frLink((c) => `https://search.gleif.org/#/search/simpleSearch=&fulltextFilterId=LEIREC_LEGALADDR_COUNTRY&currentPage=1&filterValue=${c}`, "https://search.gleif.org/"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio industria y despliegue. La única espina dorsal corporativa gratuita, CC0 y resoluble por entidad para los 25 países: es lo que permite unir una empresa nombrada en un contrato público, una lista de inversión o un artículo científico con una entidad jurídica, un país y una matriz. Cobertura verificada por sonda en agosto de 2026: 24 de 25 países con valor recuperado; los 1 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia abierta: los valores pueden hornearse con atribución. La advertencia es la parte más valiosa: Panamá con 6.292 identificadores y Belice con 1.530 superan a Argentina con 959 o Chile con 1.689 porque los LEI los impulsan las obligaciones de reporte financiero europeas, no la actividad empresarial. NUNCA se lee como «empresas por país».",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, industry & deployment domain. The only free, CC0, entity-resolvable corporate spine covering all 25 countries: it is what lets a company named in a public contract, an investment list or a research paper be joined to a legal entity, a country and a parent. Coverage probe-verified in August 2026: 24 of 25 countries with a fetched value; the remaining 1 are published as a fetched zero or a declared absence, never as an estimate. Licence open: values may be baked with attribution. The caveat is the most valuable part: Panama at 6,292 identifiers and Belize at 1,530 exceed Argentina at 959 or Chile at 1,689 because LEIs are driven by European financial reporting obligations, not by business activity. It is NEVER read as 'companies per country'.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio indústria e implantação. A única espinha dorsal corporativa gratuita, CC0 e resolvível por entidade para os 25 países: é o que permite unir uma empresa nomeada em um contrato público, uma lista de investimento ou um artigo científico a uma entidade jurídica, um país e uma matriz. Cobertura verificada por sonda em agosto de 2026: 24 de 25 países com valor obtido; os 1 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença aberta: os valores podem ser assados com atribuição. A advertência é a parte mais valiosa: o Panamá com 6.292 identificadores e Belize com 1.530 superam a Argentina com 959 ou o Chile com 1.689 porque os LEI são impulsionados pelas obrigações de reporte financeiro europeias, não pela atividade empresarial. NUNCA é lido como 'empresas por país'.",
    tier: "primary",
    license: "open",
  },
  YC_COMPANIES: {
    key: "YC_COMPANIES",
    acronym: "Y Combinator",
    full: "Y Combinator · directorio de empresas",
    agency: "Y Combinator Management LLC",
    jurisdiction: "4 de los 25 países con empresas registradas",
    url_root: "https://www.ycombinator.com",
    url_template: frFixed("https://www.ycombinator.com/companies"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio industria y despliegue. Registrado con honestidad porque el encargo pedía alternativas a las bases comerciales de capital de riesgo: NO existe ningún conjunto de datos abierto y por país de inversión en tecnología profunda para la región. Dealroom devuelve 401, Crunchbase y Tracxn son de pago, y LAVCA, Latitud y Endeavor publican solo PDF. Cobertura verificada por sonda en agosto de 2026: 4 de 25 países con valor recuperado; los 21 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. El directorio de YC es el único registro grande, sin clave y estructurado que existe, con campos explícitos de país y ciudad y etiquetas de IA y hardware. No se puede hornear porque sus términos lo prohíben, así que se cita. La brecha misma es el hallazgo y se publica como tal.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, industry & deployment domain. Registered honestly because the brief asked for alternatives to commercial venture databases: there is NO open, per-country deep-tech investment dataset covering the region. Dealroom returns 401, Crunchbase and Tracxn are paid, and LAVCA, Latitud and Endeavor publish PDFs only. Coverage probe-verified in August 2026: 4 of 25 countries with a fetched value; the remaining 21 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. YC's directory is the one large, keyless, structured registry that exists, with explicit country and city fields and AI and hardware tags. It cannot be baked because its terms forbid it, so it is cited. The gap itself is the finding and is published as such.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio indústria e implantação. Registrado com honestidade porque o encargo pedia alternativas às bases comerciais de capital de risco: NÃO existe nenhum conjunto de dados aberto e por país de investimento em tecnologia profunda para a região. A Dealroom devolve 401, Crunchbase e Tracxn são pagas, e LAVCA, Latitud e Endeavor publicam apenas PDF. Cobertura verificada por sonda em agosto de 2026: 4 de 25 países com valor obtido; os 21 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. O diretório da YC é o único registro grande, sem chave e estruturado que existe, com campos explícitos de país e cidade e etiquetas de IA e hardware. Não pode ser assado porque seus termos o proíbem, então é citado. A lacuna em si é o achado e é publicada como tal.",
    tier: "secondary",
    license: "cite-only",
  },
  IFR_ROBOT_DENSITY_OWID: {
    key: "IFR_ROBOT_DENSITY_OWID",
    acronym: "IFR robots",
    full: "IFR World Robotics · densidad de robots, vía Our World in Data",
    agency: "International Federation of Robotics (IFR), publicado por Our World in Data",
    jurisdiction: "21 economías cubiertas; ninguna de los 25 países",
    url_root: "https://ifr.org",
    url_template: frFixed("https://ourworldindata.org/grapher/industrial-robots-in-operation-per-1000-employees"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio industria y despliegue. Registrado precisamente porque NO contiene ningún dato de la región, y la ausencia llega en una respuesta 200 completa y válida, no en un fallo de descarga. IFR World Robotics es el registro canónico de automatización industrial y su serie pública de densidad cubre 21 economías, ninguna de los 25 países. Sonda de agosto de 2026: la respuesta fue completa y válida y no contiene ninguna fila de los 25 países. Ese cero está recuperado, no supuesto, y nunca se escribe como dato faltante ni al revés. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. El hallazgo es que la región no está meramente atrasada en automatización: NO está medida. Toda cifra de densidad de robots para América Latina en circulación es una estimación, no una observación, y esta fuente es el patrón contra el que se contrasta cualquier estimación construida desde datos de importación.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, industry & deployment domain. Registered precisely because it contains NO data for the region, and the absence arrives in a complete, valid 200 response, not in a failed download. IFR World Robotics is the canonical record of industrial automation and its public density series covers 21 economies, none of the 25 countries. August 2026 probe: the response was complete and valid and contains no row for any of the 25 countries. That zero is fetched, not assumed, and is never written as a missing datum nor the reverse. Licence cite-only: cite and link only, its values are never baked into the corpus. The finding is that the region is not merely behind on automation: it is NOT MEASURED. Every LATAM robot-density figure in circulation is an estimate, not an observation, and this source is the benchmark against which any import-derived estimate is checked.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio indústria e implantação. Registrado precisamente porque NÃO contém nenhum dado da região, e a ausência chega em uma resposta 200 completa e válida, não em uma falha de download. O IFR World Robotics é o registro canônico da automação industrial e sua série pública de densidade cobre 21 economias, nenhuma dos 25 países. Sonda de agosto de 2026: a resposta foi completa e válida e não contém nenhuma linha dos 25 países. Esse zero foi obtido, não suposto, e nunca é escrito como dado faltante nem o contrário. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. O achado é que a região não está meramente atrasada em automação: NÃO está medida. Toda cifra de densidade de robôs para a América Latina em circulação é uma estimativa, não uma observação, e esta fonte é o padrão contra o qual qualquer estimativa construída a partir de dados de importação é contrastada.",
    tier: "secondary",
    license: "cite-only",
  },
  WB_MICRODATA_NADA: {
    key: "WB_MICRODATA_NADA",
    acronym: "WB Microdata",
    full: "Banco Mundial · Biblioteca de Microdatos (API del catálogo NADA)",
    agency: "Grupo Banco Mundial",
    jurisdiction: "Catálogo por país; verificado en Argentina y Brasil",
    url_root: "https://microdata.worldbank.org",
    url_template: frFixed("https://microdata.worldbank.org/index.php/catalog"),
    cadence: "Revisión Futuros: semestral (cada 180 días), acceso sin clave.",
    cadence_en: "Futuros re-check: half-yearly (every 180 days), keyless access.",
    cadence_pt: "Revisão Futuros: semestral (a cada 180 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio industria y despliegue. Una capa de DESCUBRIMIENTO más un hueco documentado, y nunca una fuente de indicadores: qué encuestas de adopción tecnológica a nivel de empresa existen por país, de qué año y con qué nivel de acceso. Cobertura verificada por sonda en agosto de 2026: 2 de 25 países con valor recuperado; los 23 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. El hallazgo honesto es que la ruta directa está ROTA: el servidor de la API de Enterprise Surveys del Banco Mundial no resuelve en DNS y su ruta de reemplazo devuelve 404, así que hoy NO hay ninguna API sin clave que devuelva indicadores de adopción tecnológica de empresas por país. Eso deja la evidencia de adopción de IA a nivel de firma sin fuente, y así se declara.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, industry & deployment domain. A DISCOVERY layer plus a documented gap, and never an indicator source: which firm-level technology-adoption surveys exist per country, from what year and at what access tier. Coverage probe-verified in August 2026: 2 of 25 countries with a fetched value; the remaining 23 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The honest finding is that the direct route is BROKEN: the World Bank Enterprise Surveys API host does not resolve in DNS and its replacement path 404s, so there is currently NO keyless API returning firm-level technology-adoption indicators per country. That leaves firm-level AI adoption unsourced, and it is declared that way.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio indústria e implantação. Uma camada de DESCOBERTA mais uma lacuna documentada, e nunca uma fonte de indicadores: quais pesquisas de adoção tecnológica em nível de empresa existem por país, de que ano e com que nível de acesso. Cobertura verificada por sonda em agosto de 2026: 2 de 25 países com valor obtido; os 23 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. O achado honesto é que a rota direta está QUEBRADA: o servidor da API do Enterprise Surveys do Banco Mundial não resolve em DNS e sua rota de substituição devolve 404, então hoje NÃO há nenhuma API sem chave que devolva indicadores de adoção tecnológica de empresas por país. Isso deixa a adoção de IA em nível de firma sem fonte, e assim é declarado.",
    tier: "primary",
    license: "cite-only",
  },
  UN_COMTRADE_FRONTIER_GOODS: {
    key: "UN_COMTRADE_FRONTIER_GOODS",
    acronym: "Comtrade frontera",
    full: "UN Comtrade · corte de bienes de tecnología de frontera (robots, chips, equipos, servidores)",
    agency: "División de Estadística de las Naciones Unidas (UNSD)",
    jurisdiction: "20 de los 25 países declaran; 5 son ceros genuinos",
    url_root: "https://comtradeplus.un.org",
    url_template: frLink((_c, iso3) => `https://comtradeplus.un.org/TradeFlow?Frequency=A&Flows=M&CommodityCodes=847950&Partners=0&Reporters=${iso3}`, "https://comtradeplus.un.org/TradeFlow"),
    cadence: "Revisión Futuros: trimestral (cada 90 días), acceso sin clave.",
    cadence_en: "Futuros re-check: quarterly (every 90 days), keyless access.",
    cadence_pt: "Revisão Futuros: trimestral (a cada 90 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio industria y despliegue. Importaciones de robots industriales en dólares Y EN UNIDADES FÍSICAS (HS 847950), circuitos integrados, equipo de fabricación de semiconductores y servidores. Es la única vía abierta a una cifra de automatización de la región, dado que la serie canónica de densidad de robots no la mide. Cobertura verificada por sonda en agosto de 2026: 20 de 25 países con valor recuperado; los 5 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. La contabilidad de cobertura queda cerrada: veinte de 25 países declaran, incluida Costa Rica, que no figuraba en ninguna de las dos listas del registro, y los cinco no declarantes genuinos que devuelven conteo cero son Cuba, Guyana, Surinam, Haití y Venezuela. Veinte más cinco son 25, completo. La regla se aplicó literalmente: un 429 es reintento, nunca un cero.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, industry & deployment domain. Industrial-robot imports in dollars AND IN PHYSICAL UNITS (HS 847950), integrated circuits, semiconductor manufacturing equipment and servers. It is the only open route to an automation figure for the region, given that the canonical robot-density series does not measure it. Coverage probe-verified in August 2026: 20 of 25 countries with a fetched value; the remaining 5 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. The coverage accounting is closed: twenty of 25 countries file, including Costa Rica, which appeared in neither of the record's two lists, and the five genuine non-reporters returning a zero count are Cuba, Guyana, Suriname, Haiti and Venezuela. Twenty plus five is 25, complete. The rule was applied literally: a 429 is a retry, never a zero.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio indústria e implantação. Importações de robôs industriais em dólares E EM UNIDADES FÍSICAS (HS 847950), circuitos integrados, equipamento de fabricação de semicondutores e servidores. É a única via aberta a uma cifra de automação da região, dado que a série canônica de densidade de robôs não a mede. Cobertura verificada por sonda em agosto de 2026: 20 de 25 países com valor obtido; os 5 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. A contabilidade de cobertura fica fechada: vinte dos 25 países declaram, incluída a Costa Rica, que não figurava em nenhuma das duas listas do registro, e os cinco não declarantes genuínos que devolvem contagem zero são Cuba, Guiana, Suriname, Haiti e Venezuela. Vinte mais cinco são 25, completo. A regra foi aplicada literalmente: um 429 é nova tentativa, nunca um zero.",
    tier: "curated",
    license: "cite-only",
  },
  PNCP_FRONTIER_SLICE: {
    key: "PNCP_FRONTIER_SLICE",
    acronym: "PNCP frontera",
    full: "PNCP · corte de licitaciones por palabra clave de tecnología de frontera (Brasil)",
    agency: "Portal Nacional de Contratações Públicas (PNCP), Brasil",
    jurisdiction: "Brasil, con desagregación federal, estatal y municipal",
    url_root: "https://pncp.gov.br",
    url_template: frFixed("https://pncp.gov.br/app/editais"),
    cadence: "Revisión Futuros: quincenal (cada 14 días), acceso sin clave.",
    cadence_en: "Futuros re-check: fortnightly (every 14 days), keyless access.",
    cadence_pt: "Revisão Futuros: quinzenal (a cada 14 dias), acesso sem chave.",
    methodology:
      "Fuente del corpus de tecnologías frontera de Futuros, dominio industria y despliegue. El equivalente brasileño del corte de compras públicas de frontera: 7.355 documentos de licitación que mencionan inteligencia artificial, con tipo de órgano contratante y modalidad de contratación. Cobertura verificada por sonda en agosto de 2026: 1 de 25 países con valor recuperado; los 24 restantes se publican como cero obtenido o como ausencia declarada, nunca como cifra estimada. Licencia solo cita: solo cita y enlace, sus valores nunca se hornean en el corpus. Se publican los conteos como afirmaciones CITADAS con enlace directo a pncp.gov.br, sin hornear una tabla derivada bajo la marca del PNCP, hasta que una persona resuelva si el aviso CC BY-ND del portal cubre el contenido o los conjuntos de datos. La primera fila de la sonda es un TALLER de IA: el número bruto no es un conteo de despliegues.",
    methodology_en:
      "A source in the Futuros frontier-technology corpus, industry & deployment domain. The Brazilian equivalent of the frontier procurement slice: 7,355 tender documents mentioning artificial intelligence, with contracting-body type and contracting modality. Coverage probe-verified in August 2026: 1 of 25 countries with a fetched value; the remaining 24 are published as a fetched zero or a declared absence, never as an estimate. Licence cite-only: cite and link only, its values are never baked into the corpus. Counts are published as CITED claims with a direct link to pncp.gov.br, without baking a derived table under the PNCP brand, until a human resolves whether the portal's CC BY-ND notice covers content or the datasets. The probe's first row is an AI WORKSHOP: the raw number is not a deployment count.",
    methodology_pt:
      "Fonte do corpus de tecnologias de fronteira da Futuros, domínio indústria e implantação. O equivalente brasileiro do corte de compras públicas de fronteira: 7.355 documentos de licitação que mencionam inteligência artificial, com tipo de órgão contratante e modalidade de contratação. Cobertura verificada por sonda em agosto de 2026: 1 de 25 países com valor obtido; os 24 restantes são publicados como zero obtido ou como ausência declarada, nunca como cifra estimada. Licença apenas citação: apenas citação e link, seus valores nunca são assados no corpus. As contagens são publicadas como afirmações CITADAS com link direto para pncp.gov.br, sem assar uma tabela derivada sob a marca do PNCP, até que uma pessoa resolva se o aviso CC BY-ND do portal cobre o conteúdo ou os conjuntos de dados. A primeira linha da sonda é uma OFICINA de IA: o número bruto não é uma contagem de implantações.",
    tier: "curated",
    license: "cite-only",
  },
} as unknown as Record<string, SourceMeta>;

/** Longest prefixes first — `inferSourceKey` takes the first match. */
export const PREFIXES: Array<[string, string]> = [
  ["openaire-quantum-", "OPENAIRE_QUANTUM"],
  ["mercadopublico-", "CHILECOMPRA_MP"],
  ["comtradesemi-", "UN_COMTRADE_SEMI"],
  ["oa-quantinst-", "OPENALEX_QUANTUM_INSTITUTIONS"],
  ["oecdpat-wipo-", "OECD_PAT_WIPO_FIELDS"],
  ["wipo-ipstats-", "WIPO_IPSTATS_TECH"],
  ["gcat-satcat-", "GCAT_SATCAT"],
  ["natureindex-", "NATURE_INDEX"],
  ["oa-frontier-", "OPENALEX_FRONTIER_TOPICS"],
  ["pathoplexus-", "PATHOPLEXUS_LAPIS"],
  ["absch-ircc-", "ABSCH_IRCC"],
  ["comtradefr-", "UN_COMTRADE_FRONTIER_GOODS"],
  ["comtradehw-", "UN_COMTRADE_COMPUTE_HW"],
  ["iaea-dirac-", "IAEA_DIRAC"],
  ["iaea-exfor-", "IAEA_NDS_EXFOR"],
  ["oa-nuclear-", "OPENALEX_NUCLEAR_FRONTIER"],
  ["oa-quantum-", "OPENALEX_QUANTUM_WORKS"],
  ["oecdpat-ft-", "OECD_PAT_FRONTIER_TECH"],
  ["absch-med-", "ABSCH_NATIONAL_MEASURES"],
  ["celestrak-", "CELESTRAK_SATCAT"],
  ["comexstat-", "COMEXSTAT_BR_SEMI"],
  ["iaea-cnpp-", "IAEA_CNPP"],
  ["iaea-inis-", "IAEA_INIS"],
  ["iaea-rrdb-", "IAEA_RRDB"],
  ["wdquantum-", "WIKIDATA_QUANTUM_HARDWARE"],
  ["wipogreen-", "WIPO_GREEN_TECH_DB"],
  ["aqueduct-", "WRI_AQUEDUCT40"],
  ["epochgpu-", "EPOCH_GPU_CLUSTERS"],
  ["green500-", "GREEN500"],
  ["ifrrobot-", "IFR_ROBOT_DENSITY_OWID"],
  ["oa-space-", "OPENALEX_SPACE_SCIENCE"],
  ["openaire-", "OPENAIRE_GRAPH"],
  ["ricytpat-", "RICYT_PATENTS"],
  ["starlink-", "STARLINK_AVAILABILITY"],
  ["wipo-ipc-", "WIPO_IPC_TECH_CONCORDANCE"],
  ["arxivqp-", "ARXIV_QUANTPH"],
  ["bdcstac-", "INPE_BDC_STAC"],
  ["biolabs-", "GLOBAL_BIOLABS"],
  ["epochdc-", "EPOCH_AI_DATA_CENTERS"],
  ["etochip-", "ETO_CHIP_SUPPLY"],
  ["gpprice-", "GPP_ELECTRICITY_PRICE"],
  ["landsat-", "USGS_LANDSATLOOK_STAC"],
  ["nasacmr-", "NASA_CMR"],
  ["oa-semi-", "OPENALEX_SEMI"],
  ["usgs-ferrosilicon-", "USGS_MCS_SEMI_MINERALS"],
  ["usgs-silicon-", "USGS_MCS_SEMI_MINERALS"],
  ["oecsemi-", "OEC_SEMI_TRADE"],
  ["owidnuc-", "OWID_EMBER_NUCLEAR"],
  ["re3data-", "RE3DATA"],
  ["satnogs-", "SATNOGS_NETWORK"],
  ["secopfr-", "SECOP_FRONTIER_SLICE"],
  ["witstrn-", "WITS_TARIFF_SEMI"],
  ["anvisa-biologicos-", "ANVISA_MEDICAMENTOS"],
  ["anvisa-genericos-", "ANVISA_MEDICAMENTOS"],
  ["crfmeg-", "CRFM_ECOSYSTEM_GRAPHS"],
  ["epolod-", "EPO_LOD_SPARQL"],
  ["gemnuc-", "GEM_NUCLEAR_TRACKER"],
  ["inpibr-", "INPI_BR_BULK_PATENTS"],
  ["lacnic-", "LACNIC_DELEGATED"],
  ["metriq-", "METRIQ_DATA"],
  ["mlperf-", "MLPERF_RESULTS"],
  ["nihrpt-", "NIH_REPORTER"],
  ["pdbfac-", "PEERINGDB_FAC"],
  ["pncpfr-", "PNCP_FRONTIER_SLICE"],
  ["qureca-", "QURECA_QUANTUM_INVESTMENT"],
  ["top500-", "TOP500"],
  ["unoosa-", "UNOOSA_OSOINDEX"],
  ["wbnada-", "WB_MICRODATA_NADA"],
  ["arxiv-", "ARXIV_API"],
  ["azure-", "AZURE_REGION_GLOBE"],
  ["bisel-", "ECFR_BIS_ENTITY_LIST"],
  ["capes-", "CAPES_BR"],
  ["ctgov-", "CTGOV_V2"],
  ["ghigq-", "GITHUB_INNOVATION_GRAPH_QUANTUM"],
  ["gleif-", "GLEIF_LEI"],
  ["hfhub-", "HUGGINGFACE_HUB"],
  ["inapi-", "INAPI_CL_PATENTS"],
  ["oa-ai-", "OPENALEX_AI_TOPICS"],
  ["onsbr-", "ONS_BR_NUCLEAR"],
  ["orcid-", "ORCID_PUBLIC"],
  ["osmdc-", "OSM_OVERPASS_DC"],
  ["sicco-", "SIC_CO_PATENTS_IPC"],
  ["stipq-", "OECD_STIP_QUANTUM"],
  ["wpqpu-", "WIKIPEDIA_QPU_LIST"],
  ["aiid-", "AIID"],
  ["aipi-", "IMF_AIPI"],
  ["baci-", "CEPII_BACI_HS6"],
  ["cdse-", "COPERNICUS_CDSE"],
  ["doaj-", "DOAJ"],
  ["gppd-", "WRI_GPPD"],
  ["gwas-", "GWAS_CATALOG_ANCESTRY"],
  ["igem-", "IGEM_TEAMS"],
  ["ioda-", "IODA_ALERTS"],
  ["qoss-", "UNITARY_QOSS_SURVEY"],
  ["stip-", "STIP_COMPASS"],
  ["wsts-", "WSTS_BILLINGS"],
  ["aws-", "AWS_REGION_SERVICES"],
  ["ena-", "ENA_INSDC_GEO"],
  ["gcp-", "GCP_CLOUD_SCOPES"],
  ["gsa-", "GLOBAL_SOLAR_ATLAS"],
  ["igs-", "IGS_NETWORK"],
  ["ll2-", "THESPACEDEVS_LL2"],
  ["ror-", "ROR"],
  ["wna-", "WNA_COUNTRY_PROFILES"],
  ["yc-", "YC_COMPANIES"],
];
