// Shared EN + pt-BR i18n source-of-truth for pilots.
//
// ES is the canonical language (project mandate); this module carries the real
// English and Brazilian-Portuguese strings layered on top. It is imported by
// the generator (scripts/gen-pilots-e.mjs, so future regens emit correct
// EN/PT).
//
// The translations are hand-authored, not machine token-swaps — the bug they
// fix is exactly a token-swap (name_en was `title_es.replace("IA","AI")`).
// Pitch templates keep the {COUNTRY} placeholder and mirror the ES sentence
// structure so the data-forward chip splitter (pilotPitchParts) behaves the
// same across languages (en uses " and ", pt uses " e ").

/* ─── Country names per language ──────────────────────────────────────── */

export const COUNTRY_NAME_ES = {
  MEX: "México", GTM: "Guatemala", BLZ: "Belice", HND: "Honduras",
  SLV: "El Salvador", NIC: "Nicaragua", CRI: "Costa Rica", PAN: "Panamá",
  CUB: "Cuba", DOM: "República Dominicana", HTI: "Haití", JAM: "Jamaica",
  TTO: "Trinidad y Tobago", GUY: "Guyana", SUR: "Surinam", COL: "Colombia",
  VEN: "Venezuela", ECU: "Ecuador", PER: "Perú", BOL: "Bolivia",
  BRA: "Brasil", PRY: "Paraguay", URY: "Uruguay", ARG: "Argentina", CHL: "Chile",
};

export const COUNTRY_NAME_EN = {
  MEX: "Mexico", GTM: "Guatemala", BLZ: "Belize", HND: "Honduras",
  SLV: "El Salvador", NIC: "Nicaragua", CRI: "Costa Rica", PAN: "Panama",
  CUB: "Cuba", DOM: "Dominican Republic", HTI: "Haiti", JAM: "Jamaica",
  TTO: "Trinidad and Tobago", GUY: "Guyana", SUR: "Suriname", COL: "Colombia",
  VEN: "Venezuela", ECU: "Ecuador", PER: "Peru", BOL: "Bolivia",
  BRA: "Brazil", PRY: "Paraguay", URY: "Uruguay", ARG: "Argentina", CHL: "Chile",
};

export const COUNTRY_NAME_PT = {
  MEX: "México", GTM: "Guatemala", BLZ: "Belize", HND: "Honduras",
  SLV: "El Salvador", NIC: "Nicarágua", CRI: "Costa Rica", PAN: "Panamá",
  CUB: "Cuba", DOM: "República Dominicana", HTI: "Haiti", JAM: "Jamaica",
  TTO: "Trinidad e Tobago", GUY: "Guiana", SUR: "Suriname", COL: "Colômbia",
  VEN: "Venezuela", ECU: "Equador", PER: "Peru", BOL: "Bolívia",
  BRA: "Brasil", PRY: "Paraguai", URY: "Uruguai", ARG: "Argentina", CHL: "Chile",
};

export const COUNTRY_NAME_BY_LANG = {
  es: COUNTRY_NAME_ES, en: COUNTRY_NAME_EN, pt: COUNTRY_NAME_PT,
};

/* ─── Archetype titles + pitch templates (keyed by archetype.key) ─────── */

export const ARCH_I18N = {
  // salud
  "cds-rural": {
    title_en: "Clinical-support AI for rural hospitals",
    title_pt: "IA de apoio clínico para hospitais rurais",
    pitch_template_en: "Deployment of clinical decision-support AI in rural hospitals across {COUNTRY}, with data under national jurisdiction, human medical oversight, and validation on local cohorts. It aims to reduce maternal mortality and improve triage in areas with few specialists.",
    pitch_template_pt: "Implantação de IA de apoio à decisão clínica em hospitais rurais de {COUNTRY}, com dados sob jurisdição nacional, supervisão médica humana e validação em coortes locais. Busca reduzir a mortalidade materna e melhorar a triagem em regiões com baixa densidade de especialistas.",
  },
  "tele-diag": {
    title_en: "Cancer tele-diagnosis network (FONASA-style)",
    title_pt: "Rede de telediagnóstico oncológico (modelo FONASA)",
    pitch_template_en: "Deployment of cancer-screening AI in {COUNTRY} across a public hospital network, connected to pathologists via tele-diagnosis. It cuts time to diagnosis and increases early detection, especially outside metropolitan areas.",
    pitch_template_pt: "Implantação de IA de rastreamento oncológico em {COUNTRY} com uma rede pública de hospitais, conectada a patologistas via telediagnóstico. Reduz o tempo de diagnóstico e aumenta a detecção precoce, especialmente fora das áreas metropolitanas.",
  },
  "epi-surveil": {
    title_en: "AI-enabled epidemiological surveillance",
    title_pt: "Vigilância epidemiológica com IA",
    pitch_template_en: "AI-enabled epidemiological surveillance platform for {COUNTRY} that integrates sentinel hospitals, climate data, and community reports. It detects outbreaks 4–7 days earlier than the current system.",
    pitch_template_pt: "Plataforma de vigilância epidemiológica com IA para {COUNTRY} que integra hospitais sentinela, dados climáticos e relatos comunitários. Detecta surtos de 4 a 7 dias antes do sistema atual.",
  },
  // educacion
  "ai-tutor": {
    title_en: "AI tutor in {TLANG} for secondary school",
    title_pt: "Tutor de IA em {TLANG} para o ensino médio",
    pitch_template_en: "AI tutor accessible on low-end phones for secondary-school students in {COUNTRY}, with a curriculum aligned to the education ministry, an offline-first model, verifiable learning assessment, and support for {TSUP}.",
    pitch_template_pt: "Tutor de IA acessível em celulares de baixo custo para estudantes do ensino médio de {COUNTRY}, com currículo alinhado ao ministério da educação, modelo offline-first, avaliação de aprendizagem verificável e suporte a {TSUP}.",
  },
  "stem-girls": {
    title_en: "STEM accelerator for girls and adolescents",
    title_pt: "Aceleradora STEM para meninas e adolescentes",
    pitch_template_en: "STEM accelerator for 120k girls and adolescents in {COUNTRY} with a short curriculum, LATAM mentors, olympiad scholarships, and a bridge to public university. It aims to close the gender gap in engineering.",
    pitch_template_pt: "Aceleradora STEM para 120 mil meninas e adolescentes de {COUNTRY} com currículo curto, mentoras latino-americanas, bolsas para olimpíadas e conexão com a universidade pública. Busca fechar a lacuna de gênero nas engenharias.",
  },
  "tvet-ai": {
    title_en: "TVET platform + AI micro-credentials",
    title_pt: "Plataforma técnico-profissional + microcredenciais de IA",
    pitch_template_en: "Technical and vocational platform for {COUNTRY} with verifiable micro-credentials, matching to formal employers, and pathways into the university system. Co-financed with IDB Lab and the private sector.",
    pitch_template_pt: "Plataforma técnico-profissional para {COUNTRY} com microcredenciais verificáveis, conexão com empregadores formais e trilhas rumo ao sistema universitário. Cofinanciada com o BID Lab e o setor privado.",
  },
  // trabajo-economia
  "credit-informal": {
    title_en: "Credit scoring with informal-economy data",
    title_pt: "Score de crédito com dados da economia informal",
    pitch_template_en: "Mobile-first scoring model for {COUNTRY} that combines mobile wallets, public transit, and micro-payments to originate credit for informal workers. Auditable models with oversight from the local financial regulator.",
    pitch_template_pt: "Modelo de score mobile-first para {COUNTRY} que integra carteiras digitais, transporte público e micropagamentos para originar crédito a trabalhadores informais. Modelos auditáveis e supervisão do regulador financeiro local.",
  },
  "youth-employ": {
    title_en: "Youth employment + skills matching",
    title_pt: "Emprego juvenil + correspondência de habilidades",
    pitch_template_en: "Job-matching platform for NEET youth in {COUNTRY} with recognition of non-formal skills, micro-credential certification, and connections to formal employers. A commitment to measurable placements.",
    pitch_template_pt: "Plataforma de correspondência de emprego para jovens nem-nem em {COUNTRY} com reconhecimento de habilidades não formais, certificação por microcredenciais e conexão com empregadores formais. Compromisso com colocações mensuráveis.",
  },
  "sme-productivity": {
    title_en: "SME productivity with AI + technical assistance",
    title_pt: "Produtividade de PMEs com IA + assistência técnica",
    pitch_template_en: "SME productivity program for {COUNTRY} with AI-assisted technical support in management, digital marketing, exports, and financing. It aims to bring 40k SMEs into the formal/digital channel.",
    pitch_template_pt: "Programa de produtividade para PMEs de {COUNTRY} com assistência técnica assistida por IA em gestão, marketing digital, exportação e financiamento. Busca levar 40 mil PMEs ao canal formal/digital.",
  },
  // seguridad
  "anti-gang": {
    title_en: "Criminal-network analysis with safeguards",
    title_pt: "Análise de redes criminosas com salvaguardas",
    pitch_template_en: "Criminal-network analysis platform in {COUNTRY} with human-rights safeguards, judicial oversight, and civil audit. Focused on deconfliction and financial mapping, not predictive policing.",
    pitch_template_pt: "Plataforma de análise de redes criminosas em {COUNTRY} com salvaguardas de direitos humanos, supervisão judicial e auditoria civil. Foco em deconfliction e mapeamento financeiro, não em policiamento preditivo.",
  },
  "femicide-prev": {
    title_en: "Femicide prevention + shelter network",
    title_pt: "Prevenção de feminicídios + rede de abrigos",
    pitch_template_en: "Femicide prevention and response network in {COUNTRY}, co-designed with feminist observatories. It integrates reports, protective orders, and a shelter network. A predictive model of lethal violence with a human in the loop and strict safeguards.",
    pitch_template_pt: "Rede de prevenção e resposta a feminicídios em {COUNTRY}, codesenhada com observatórios feministas. Integra denúncias, medidas protetivas e uma rede de abrigos. Modelo preditivo de violência letal com supervisão humana e salvaguardas rígidas.",
  },
  "cyber-gov": {
    title_en: "Sovereign public-sector cyber-defense",
    title_pt: "Defesa cibernética soberana do setor público",
    pitch_template_en: "Sovereign cybersecurity operations center for the public sector of {COUNTRY}, with AI-assisted detection, mutualization across agencies, and an incident-response plan co-signed with the regional CSIRT.",
    pitch_template_pt: "Centro de operações de cibersegurança soberano para o setor público de {COUNTRY}, com detecção assistida por IA, mutualização entre agências e plano de resposta a incidentes coassinado com o CSIRT regional.",
  },
  // justicia-estado-derecho
  "open-courts": {
    title_en: "Open justice and court-backlog prediction",
    title_pt: "Justiça aberta e previsão de morosidade judicial",
    pitch_template_en: "Open-source platform in {COUNTRY} that ingests civil cases, predicts time to resolution, flags cases delayed beyond 24 months, and publishes a citizen dashboard. Case-management support and transparency, not a replacement for the judge.",
    pitch_template_pt: "Plataforma open-source em {COUNTRY} que processa casos cíveis, prevê o tempo de resolução, sinaliza processos parados há mais de 24 meses e publica um painel cidadão. Apoio à gestão e transparência, não substituição do juiz.",
  },
  "legal-aid": {
    title_en: "AI legal assistance for public defenders",
    title_pt: "Assistência jurídica com IA para a defensoria pública",
    pitch_template_en: "AI legal co-pilot for public defense in {COUNTRY}, with local case-law bases and human oversight. It cuts case-preparation time and improves the quality of representation for vulnerable populations.",
    pitch_template_pt: "Copiloto jurídico com IA para a defensoria pública em {COUNTRY}, com bases jurisprudenciais locais e supervisão humana. Reduz o tempo de preparação de casos e melhora a qualidade da representação para populações vulneráveis.",
  },
  "anti-corruption": {
    title_en: "Anti-corruption and illicit-enrichment AI",
    title_pt: "IA anticorrupção e enriquecimento ilícito",
    pitch_template_en: "AI platform in {COUNTRY} to detect patterns of illicit enrichment in asset declarations and cross-check them against public procurement and corporate registries. Co-governed with the anti-corruption office and civil society.",
    pitch_template_pt: "Plataforma de IA em {COUNTRY} para detectar padrões de enriquecimento ilícito em declarações de bens e cruzá-los com compras públicas e registros empresariais. Cogovernada com o órgão anticorrupção e a sociedade civil.",
  },
  // medio-ambiente-clima
  "deforest-radar": {
    title_en: "Near-real-time AI deforestation radar",
    title_pt: "Radar de IA de desmatamento em tempo quase real",
    pitch_template_en: "AI deforestation radar in {COUNTRY} with detection in under 72h, integrated with national monitoring systems and alerts to environmental prosecutors and indigenous communities. 30-day response commitments.",
    pitch_template_pt: "Radar de IA de desmatamento em {COUNTRY} com detecção em menos de 72h, integrado a sistemas nacionais de monitoramento e alertas a promotorias ambientais e comunidades indígenas. Compromissos de resposta em 30 dias.",
  },
  "early-warning": {
    title_en: "Multi-hazard climate early warning",
    title_pt: "Alerta precoce climático multirrisco",
    pitch_template_en: "Unified climate early-warning system in {COUNTRY} that integrates radars, weather models, and community data. Distribution via SMS, community radio, and app. It reduces disaster mortality.",
    pitch_template_pt: "Sistema unificado de alerta precoce climático em {COUNTRY} que integra radares, modelos meteorológicos e dados comunitários. Distribuição via SMS, rádio comunitária e aplicativo. Reduz a mortalidade por desastres.",
  },
  "agro-climate": {
    title_en: "Climate-smart agriculture with AI",
    title_pt: "Agricultura climaticamente inteligente com IA",
    pitch_template_en: "Climate-smart agriculture platform for {COUNTRY}: AI recommendations to smallholders on crops, irrigation, pests, and prices. It combines satellite data with public rural extension.",
    pitch_template_pt: "Plataforma de agricultura climaticamente inteligente para {COUNTRY}: recomendações de IA a pequenos produtores sobre cultivo, irrigação, pragas e preços. Integra dados de satélite com a extensão rural pública.",
  },
  // infraestructura
  "port-ai": {
    title_en: "Port AI + demurrage reduction",
    title_pt: "IA portuária + redução de demurrage",
    pitch_template_en: "Port AI platform for {COUNTRY} that predicts berthing, optimizes yard and quay, and reduces demurrage. Data shared under public governance. Logistics savings across the export chain.",
    pitch_template_pt: "Plataforma de IA portuária para {COUNTRY} que prevê a atracação, otimiza pátio e cais e reduz o demurrage. Dados compartilhados sob governança pública. Economia logística na cadeia exportadora.",
  },
  "water-twin": {
    title_en: "Watershed digital twin for water management",
    title_pt: "Gêmeo digital de bacia para gestão hídrica",
    pitch_template_en: "Digital twin of a key watershed for {COUNTRY} with AI for pumping optimization, leak detection, and scarcity planning. Majority urban coverage; it unlocks tertiary reuse.",
    pitch_template_pt: "Gêmeo digital de uma bacia estratégica para {COUNTRY} com IA para otimização de bombeamento, detecção de vazamentos e planejamento de escassez. Cobertura majoritariamente urbana; destrava o reúso terciário.",
  },
  "rural-broadband": {
    title_en: "Hybrid rural broadband (LEO + community fiber)",
    title_pt: "Banda larga rural híbrida (LEO + fibra comunitária)",
    pitch_template_en: "Hybrid rural broadband rollout in {COUNTRY}: LEO + community fiber + 4G fixed-wireless. A PPP with community cooperatives. It closes the rural-urban connectivity gap.",
    pitch_template_pt: "Implantação híbrida de banda larga rural em {COUNTRY}: LEO + fibra comunitária + 4G fixed-wireless. PPP com cooperativas comunitárias. Fecha a lacuna de conectividade rural-urbana.",
  },
  // innovacion-soberania-tecnologica
  "sovereign-cloud": {
    title_en: "Sovereign cloud with critical-data federation",
    title_pt: "Nuvem soberana com federação de dados críticos",
    pitch_template_en: "Sovereign cloud federation in {COUNTRY} with local jurisdiction for sensitive health, education, and identity data. Hosted in renewable-powered data centers, an open-stack model, inter-agency governance, and public opt-in.",
    pitch_template_pt: "Federação de nuvem soberana em {COUNTRY} com jurisdição local para dados sensíveis de saúde, educação e identidade. Hospedada em data centers movidos a energia renovável, modelo open-stack, governança interagências e opt-in público.",
  },
  "indigenous-llm": {
    title_en: "Multi-language indigenous LLM with community co-governance",
    title_pt: "LLM multilíngue indígena com cogovernança comunitária",
    pitch_template_en: "Open-weights language model trained on the living indigenous languages of {COUNTRY} with co-governance by speaker communities and legal, health, and education use cases. A linguistic-sovereignty clause.",
    pitch_template_pt: "Modelo de linguagem open-weights treinado nas línguas indígenas vivas de {COUNTRY} com cogovernança das comunidades falantes e casos de uso jurídico, de saúde e educacional. Cláusula de soberania linguística.",
  },
  "compute-hub": {
    title_en: "AI compute hub on renewables",
    title_pt: "Hub de computação de IA com energia renovável",
    pitch_template_en: "AI compute hub in {COUNTRY} powered by certified renewables (solar/wind/hydro) with preferential access for LATAM researchers and public-use commitments for the resulting models.",
    pitch_template_pt: "Hub de computação de IA em {COUNTRY} alimentado por renováveis certificadas (solar/eólica/hídrica) com acesso preferencial para pesquisadores latino-americanos e compromissos de uso público dos modelos resultantes.",
  },
  // cohesion-social-inclusion
  "social-registry": {
    title_en: "Interoperable social registry + transfer targeting",
    title_pt: "Cadastro social interoperável + focalização de transferências",
    pitch_template_en: "Interoperable social registry for {COUNTRY} with targeting of conditional transfers, a right to explanation for beneficiaries, and an annual public audit. It connects sectoral programs and reduces inclusion/exclusion errors.",
    pitch_template_pt: "Cadastro social interoperável para {COUNTRY} com focalização de transferências condicionadas, direito à explicação para beneficiários e auditoria pública anual. Conecta programas setoriais e reduz erros de inclusão/exclusão.",
  },
  "migration-services": {
    title_en: "AI public services for migrants",
    title_pt: "Serviços públicos para migrantes com IA",
    pitch_template_en: "Public-services platform for migrants in {COUNTRY} that onboards them to health, education, and formal work in their source language. Co-designed with UNHCR and diaspora organizations.",
    pitch_template_pt: "Plataforma de serviços públicos para migrantes em {COUNTRY} que faz o onboarding para saúde, educação e trabalho formal no idioma de origem. Codesenhada com o ACNUR e organizações da diáspora.",
  },
  "disability-access": {
    title_en: "Universal public-service accessibility with assistive AI",
    title_pt: "Acessibilidade universal de serviços públicos com IA assistiva",
    pitch_template_en: "Universal-accessibility layer with assistive AI over the state digital services of {COUNTRY}, co-designed with organizations of persons with disabilities. Annual WCAG accessibility audit.",
    pitch_template_pt: "Camada de acessibilidade universal com IA assistiva sobre os serviços digitais do Estado de {COUNTRY}, codesenhada com organizações de pessoas com deficiência. Auditoria anual de acessibilidade WCAG.",
  },
  // gobernanza-democratica
  "open-procurement": {
    title_en: "Smart anti-collusion public procurement",
    title_pt: "Compras públicas inteligentes anticartel",
    pitch_template_en: "Public-procurement platform in {COUNTRY} with anti-collusion AI and real-time transparency. It detects cartels, conflicts of interest, and overpricing. Co-governed with the competition authority and the comptroller.",
    pitch_template_pt: "Plataforma de compras públicas em {COUNTRY} com IA anticartel e transparência em tempo real. Detecta cartéis, conflitos de interesse e sobrepreços. Cogovernada com a autoridade de concorrência e a controladoria.",
  },
  "tax-ai": {
    title_en: "Anti-evasion tax AI + citizen transparency",
    title_pt: "IA fiscal antievasão + transparência cidadã",
    pitch_template_en: "Anti-evasion tax AI deployment in {COUNTRY} across high-risk sectors, with a citizen dashboard of incremental collection by sector. Daily transparency. A model replicable at regional scale.",
    pitch_template_pt: "Implantação de IA fiscal antievasão em {COUNTRY} em setores de alto risco, com painel cidadão de arrecadação incremental por setor. Transparência diária. Modelo replicável em escala regional.",
  },
  "id-equity": {
    title_en: "Digital identity with right to explanation and equity",
    title_pt: "Identidade digital com direito à explicação e equidade",
    pitch_template_en: "Federated digital-identity rollout in {COUNTRY} with a right to explanation, rigorous opt-out, and a public dashboard of error rates by demographic. Annual algorithmic audit.",
    pitch_template_pt: "Implantação de identidade digital federada em {COUNTRY} com direito à explicação, opt-out rigoroso e painel público de taxas de erro por demografia. Auditoria algorítmica anual.",
  },
};

// Some on-disk pilots carry an `archetype` field that differs slightly from the
// generator's archetype.key (hand-authored flagships). Map them to a key above.
export const ARCH_ALIAS = {
  "epi-surveillance": "epi-surveil",
};

/* ─── Bespoke curated/flagship pilots (keyed by slug) ─────────────────── */
// These don't derive from a single archetype template — each carries its own
// hand-authored ES name + pitch, so EN/PT are authored per pilot. name_en is
// taken from the existing (already-English) curated value where it was real.

export const BESPOKE_I18N = {
  "epi-surveil-gtm-flagship-e": {
    name_en: "AI-enabled epidemiological surveillance — Central America + Caribbean",
    name_pt: "Vigilância epidemiológica com IA — América Central + Caribe",
    pitch_en: "AI-enabled epidemiological surveillance platform for Guatemala that integrates sentinel hospitals, climate data, and community reports. It detects outbreaks 4–7 days earlier than the current system.",
    pitch_pt: "Plataforma de vigilância epidemiológica com IA para a Guatemala que integra hospitais sentinela, dados climáticos e relatos comunitários. Detecta surtos de 4 a 7 dias antes do sistema atual.",
  },
  "ai-ethics-regulator-meso": {
    name_en: "Regional algorithmic-governance authority — Mexico + Central America",
    name_pt: "Autoridade regional de governança algorítmica — México + América Central",
    pitch_en: "A regional authority inspired by CADE (BR) and AEPD (ES) for algorithmic auditing of AI in public services: health, justice, ID, scoring. A mandate to audit, sanction, and publish. Co-governed by 7 countries. A framework grounded in LATAM legal traditions, not a direct copy of the EU AI Act. Commitments with the IACHR.",
    pitch_pt: "Autoridade regional inspirada no CADE (BR) e na AEPD (ES) para auditoria algorítmica de IA em serviços públicos: saúde, justiça, identidade, scoring. Mandato para auditar, sancionar e publicar. Cogovernada por 7 países. Marco baseado nas tradições jurídicas latino-americanas, não uma cópia direta do AI Act da UE. Compromissos com a CIDH.",
  },
  "smart-grid-andean": {
    name_en: "Solar microgrids + storage for 800 isolated communities — Andes (PE/BO/EC)",
    name_pt: "Microrredes solares + baterias para 800 comunidades isoladas — Andes (PE/BO/EC)",
    pitch_en: "Deployment of 800 solar-plus-battery microgrids with AI-SCADA in off-grid communities above 1,000m in Peru, Bolivia, and Ecuador. A PPP model with local cooperatives, blended financing (CAF + Climate Investment Funds), and pro-poor tariffs. It replaces 3,400 community diesel generators.",
    pitch_pt: "Implantação de 800 microrredes solar+bateria com SCADA-IA em comunidades acima de 1.000m sem rede no Peru, na Bolívia e no Equador. Modelo de PPP com cooperativas locais, financiamento blended (CAF + Climate Investment Funds) e tarifas pró-pobre. Substitui 3.400 geradores a diesel comunitários.",
  },
  "zk-identity-ury-agesic": {
    name_en: "Sovereign digital identity with zkProofs and selective disclosure — Uruguay (AGESIC + LNET)",
    name_pt: "Identidade digital soberana com zkProofs e divulgação seletiva — Uruguai (AGESIC + LNET)",
    pitch_en: "AGESIC and the Civil Registry deploy citizen identity based on DIDs (LNET) and W3C Verifiable Credentials with selective disclosure via zkProofs. Citizens prove attributes (legal age, residence, qualifications) without exposing the underlying data, optionally linkable to the physical ID. Anti-Worldcoin by design: no incentive token, keys in the holder's Secure Enclave, public governance. A reference model for CELAC.",
    pitch_pt: "A AGESIC e o Registro Civil implantam identidade cidadã baseada em DIDs (LNET) e Credenciais Verificáveis W3C com divulgação seletiva por zkProofs. O cidadão comprova atributos (maioridade, residência, titulação) sem expor os dados subjacentes, vinculável opcionalmente ao documento físico. Anti-Worldcoin por design: sem token de incentivo, chaves no Secure Enclave do titular, governança pública. Modelo de referência para a CELAC.",
  },
  "biometric-id-bra-equity": {
    name_en: "Digital identity with equity and right of explanation — Brazil",
    name_pt: "Identidade digital com equidade e direito à explicação — Brasil",
    pitch_en: "Deployment of federated biometric identity (state–cities) with a right to explanation, rigorous opt-out, and a public dashboard of error rates by demographic. It connects with CadÚnico + SUS + Bolsa Família. Public fairness audit. It cuts time to access services from 47 days to under 72h.",
    pitch_pt: "Implantação de identidade biométrica federada (estados-municípios) com direito à explicação, opt-out rigoroso e painel público de taxas de erro por demografia. Conecta com o CadÚnico + SUS + Bolsa Família. Auditoria pública de equidade. Reduz o tempo de acesso a serviços de 47 dias para menos de 72h.",
  },
  "renewable-host-llm-py-cl": {
    name_en: "Renewable-hosted LLM compute consortium — Paraguay/Chile",
    name_pt: "Consórcio de computação para LLMs hospedado em energia renovável — Paraguai/Chile",
    pitch_en: "Regional training cluster for open models in Spanish, Portuguese, and indigenous languages, hosted between Itaipú (PY) and Atacama (CL). Certified renewable tariff, data under binational jurisdiction, preferential access for LATAM researchers, and public-use commitments for the resulting models.",
    pitch_pt: "Cluster regional de treinamento de modelos abertos em espanhol, português e línguas indígenas, hospedado entre Itaipu (PY) e Atacama (CL). Tarifa renovável certificada, dados sob jurisdição binacional, acesso preferencial para pesquisadores latino-americanos e compromissos de uso público dos modelos resultantes.",
  },
  "defi-tokenized-credit-bra-bndes": {
    name_en: "Sovereign DeFi on Drex: tokenized SME credit and green debt — Brazil (BCB + BNDES)",
    name_pt: "DeFi soberano sobre o Drex: crédito a PMEs e dívida verde tokenizada — Brasil (BCB + BNDES)",
    pitch_en: "The Central Bank of Brazil, BNDES, and B3 assemble permissioned DeFi rails on Drex (the Central Bank's DLT) for issuance, trading, and atomic settlement of tokenized SME credit and green bonds. DvP in seconds, origination cost from 6–8% to under 1%, a liquidity pool with IDB Invest + CAF + Brazilian family offices. It narrows the SME credit gap (USD 110B; IFC 2023) by USD 480M/year at below-market rates, with on-chain traceability of use of funds to mitigate greenwashing.",
    pitch_pt: "O Banco Central do Brasil, o BNDES e a B3 montam trilhos DeFi permissionados sobre o Drex (DLT do BC) para emissão, negociação e liquidação atômica de crédito a PMEs tokenizado e títulos verdes. DvP em segundos, custo de originação de 6–8% para menos de 1%, pool de liquidez com BID Invest + CAF + family offices brasileiros. Reduz a lacuna de crédito a PMEs (US$ 110 bi; IFC 2023) em US$ 480 mi/ano a taxas abaixo do mercado, com rastreabilidade on-chain do uso dos recursos para mitigar o greenwashing.",
  },
  "epi-surveillance-cca": {
    name_en: "AI-enabled epidemiological surveillance — Central American Health Community",
    name_pt: "Vigilância epidemiológica com IA — Comunidade Sanitária Centro-Americana",
    pitch_en: "A shared platform for surveillance of dengue, chikungunya, zika, and new outbreaks across GTM, HND, SLV, NIC, CRI, and PAN. It integrates sentinel hospitals + community data + climate. Outbreak detection 4–7 days earlier than the current system. Co-governed with COMISCA + CDC LATAM. It saves 6,000 lives/year in outbreak scenarios.",
    pitch_pt: "Plataforma comum para vigilância de dengue, chikungunya, zika e novos surtos em GTM, HND, SLV, NIC, CRI e PAN. Integra hospitais sentinela + dados comunitários + clima. Detecção de surtos de 4 a 7 dias antes do sistema atual. Cogovernada com a COMISCA + CDC LATAM. Salva 6.000 vidas/ano em cenários de surto.",
  },
  "open-data-mining-pe-cl": {
    name_en: "Mining transparency with AI + civil society — Peru + Chile",
    name_pt: "Transparência mineral com IA + sociedade civil — Peru + Chile",
    pitch_en: "A binational Peru–Chile platform that integrates royalty data, environmental impacts, and mining social conflicts in real time. AI detects anomalies in environmental reports and patterns of anti-community violence. Co-governed with civil society, ICMM, and communities. It reduces conflict and improves compliance.",
    pitch_pt: "Plataforma binacional Peru–Chile que integra dados de royalties, impactos ambientais e conflitos sociais da mineração em tempo real. A IA detecta anomalias em relatórios ambientais e padrões de violência contra comunidades. Cogovernada com a sociedade civil, o ICMM e as comunidades. Reduz a conflitualidade e melhora a conformidade.",
  },
  "stablecoin-rails-arg-bcra": {
    name_en: "Regulated stablecoin rails for SME trade and remittances — Argentina (BCRA sandbox)",
    name_pt: "Trilhos regulados de stablecoins para comércio de PMEs e remessas — Argentina (sandbox do BCRA)",
    pitch_en: "The BCRA, CNV, and UIF enable a supervised sandbox for the regulated circulation of USD stablecoins (USDC, EURC, peso-pegged ARSt) in SME payments, intra-Mercosur cross-border trade, and remittances. Licensed custodians (VASPs) with reserves audited every 24h on-chain, automatic tax reporting to AFIP, and an on-chain OFAC/UIF blacklist. It cuts remittance costs from 6.2% to under 1% and formalizes ~USD 1.8B/year of FX that today circulates informally.",
    pitch_pt: "O BCRA, a CNV e a UIF habilitam um sandbox supervisionado para a circulação regulada de stablecoins em USD (USDC, EURC e a ARSt atrelada ao peso) em pagamentos de PMEs, comércio transfronteiriço intra-Mercosul e remessas. Custodiantes licenciados (PSAVs) com reservas auditadas a cada 24h on-chain, reporte fiscal automático à AFIP e lista negra OFAC/UIF on-chain. Reduz o custo das remessas de 6,2% para menos de 1% e formaliza cerca de US$ 1,8 bi/ano de câmbio que hoje circula no mercado informal.",
  },
};
