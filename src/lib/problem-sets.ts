/**
 * Problem-set taxonomy.
 *
 * The 24 frontier-tech pilots in /public/data/pilots/ are *answers*. The
 * problem sets are the *questions* — the canonical regional challenges that
 * Futuros frames the platform around. Each problem set:
 *   • is concrete (movable indicator, not aspiration)
 *   • is regional (≥2 countries affected)
 *   • is leapfroggable (frontier tech meaningfully changes the trajectory)
 *
 * The mapping pilots→problem-set is by `parameter_primary` + slug heuristics.
 * Each pilot may belong to one primary problem set; secondary tags surface as
 * cross-cutting links from /simulaciones.
 */

import type { ParameterSlug } from "../shared";

export interface ProblemSet {
  id: string;                   // slug
  title_es: string;
  title_en: string;
  title_pt?: string;
  parameters: ParameterSlug[];  // which of the 10 dimensions this touches
  /** Human framing: "what's broken, why frontier tech can move it". */
  framing_es: string;
  framing_en: string;
  /** Indicators a successful intervention should move (Indicator.id from payloads). */
  target_indicators: string[];
  /** ~10–25-word phrase that names the regional opportunity (for headlines). */
  opportunity_es: string;
  /** Dominant frontier-tech levers — used for chip filtering. */
  frontier_levers: FrontierLever[];
  /** Pilot slugs that primarily address this problem set. Source of truth. */
  pilot_slugs: string[];
}

export type FrontierLever =
  | "ai-clinical"
  | "ai-language"
  | "ai-vision"
  | "ai-tabular"
  | "ai-governance"
  | "compute-sovereign"
  | "satellite-earth-obs"
  | "satellite-broadband"
  | "edge-iot"
  | "biometric-id"
  | "renewable-microgrid"
  | "digital-twin";

export const PROBLEM_SETS: ProblemSet[] = [
  {
    id: "salud-cobertura",
    title_es: "Cobertura y calidad sanitaria desigual",
    title_en: "Uneven health coverage and quality",
    title_pt: "Cobertura sanitária desigual",
    parameters: ["salud"],
    framing_es:
      "La distancia entre la cápita pública y el OECD se ensancha en zonas rurales y comunidades indígenas. La frontera (LLM clínicos en español + lenguas locales, IA de tamizaje, vigilancia epi en tiempo real) puede cerrar la brecha sin esperar 20 años de formación de personal.",
    framing_en:
      "The gap between regional per-capita performance and OECD widens in rural and indigenous communities. Frontier tech (clinical LLMs in Spanish/indigenous languages, screening AI, real-time epi surveillance) can close it without waiting 20 years for new workforce.",
    target_indicators: ["sp_dyn_le00_in", "sh_imm_idpt", "sp_dyn_imrt_in", "sh_sta_mmrt", "sh_dyn_mort"],
    opportunity_es: "Reducir mortalidad materna e infantil en regiones rurales y elevar cobertura preventiva.",
    frontier_levers: ["ai-clinical", "ai-language", "ai-vision", "edge-iot"],
    pilot_slugs: ["ai-cds-rural-bolivia", "ai-clinical-cancer-cl", "epi-surveillance-cca"],
  },
  {
    id: "educacion-aprendizaje",
    title_es: "Aprendizaje insuficiente y monolingüe",
    title_en: "Insufficient and monolingual learning",
    title_pt: "Aprendizagem insuficiente e monolíngue",
    parameters: ["educacion", "cohesion-social-inclusion"],
    framing_es:
      "Una década perdida de aprendizaje post-COVID + brechas históricas en lenguas indígenas. Tutores IA offline-first y modelos en lenguas locales pueden materializar +0.4σ verificable a costo marginal.",
    framing_en:
      "A lost decade of post-COVID learning + historical gaps in indigenous languages. Offline-first AI tutors and indigenous-language models can deliver verified +0.4σ at marginal cost.",
    target_indicators: ["se_prm_cmpt_zs", "se_sec_enrr", "se_ter_enrr", "se_adt_litr_zs", "se_xpd_totl_gd_zs"],
    opportunity_es: "Cerrar brechas de aprendizaje en zonas rurales y comunidades indígenas.",
    frontier_levers: ["ai-language", "ai-clinical"],
    pilot_slugs: ["edu-ai-tutor-rural-mx", "language-llm-indigenous"],
  },
  {
    id: "trabajo-formalidad",
    title_es: "Informalidad masiva y crédito caro",
    title_en: "Mass informality and costly credit",
    title_pt: "Informalidade massiva e crédito caro",
    parameters: ["trabajo-economia", "cohesion-social-inclusion"],
    framing_es:
      "≈55% del empleo regional es informal y la mayoría de los productores rurales paga 80–180% APR a habilitadores. Scoring crediticio mobile-first y matching laboral con micro-credenciales bajan el costo de originación y formalizan ingresos.",
    framing_en:
      "~55% of regional employment is informal and most rural producers pay 80–180% APR to informal lenders. Mobile-first credit scoring and skill-matching with micro-credentials cut origination cost and formalise income.",
    target_indicators: ["ny_gdp_pcap_cd"],
    opportunity_es: "Formalizar 1M+ empleos juveniles y dar primer crédito formal a 380k productores rurales/año.",
    frontier_levers: ["ai-tabular", "biometric-id"],
    pilot_slugs: ["informal-credit-scoring-co", "youth-employment-bra-mx", "credit-cooperative-py-bo", "stablecoin-rails-arg-bcra", "defi-tokenized-credit-bra-bndes"],
  },
  {
    id: "seguridad-violencia",
    title_es: "Violencia letal y femicidio",
    title_en: "Lethal violence and femicide",
    title_pt: "Violência letal e feminicídio",
    parameters: ["seguridad", "justicia-estado-derecho"],
    framing_es:
      "LATAM concentra 8 de las 10 ciudades más violentas del mundo y registra los peores índices globales de femicidio. Plataformas de inteligencia con salvaguardas (no predictive policing) + redes de respuesta para órdenes de protección pueden bajar mortalidad sin replicar el modelo de vigilancia masiva.",
    framing_en:
      "LATAM hosts 8 of the world's 10 most violent cities and the worst global femicide rates. Intelligence platforms with safeguards (not predictive policing) + protective-order response networks can cut lethality without replicating mass-surveillance models.",
    target_indicators: [],
    opportunity_es: "Bajar tasa de homicidios y femicidios con plataformas auditables y redes de respuesta.",
    frontier_levers: ["ai-tabular", "ai-governance"],
    pilot_slugs: ["police-deconfliction-cca", "femicide-prevention-net"],
  },
  {
    id: "justicia-mora",
    title_es: "Mora judicial y opacidad",
    title_en: "Judicial backlog and opacity",
    parameters: ["justicia-estado-derecho", "gobernanza-democratica"],
    framing_es:
      "Tiempos procesales de 4–8 años son norma; el ciudadano abandona el reclamo. IA de gestión + transparencia ciudadana abierta reduce mora sin tocar la independencia del juez.",
    framing_en:
      "4–8-year case durations are the norm; citizens give up. Case-management AI + open citizen transparency cuts arrears without touching judicial independence.",
    target_indicators: [],
    opportunity_es: "Cortar mora judicial 18% y publicar dashboards ciudadanos.",
    frontier_levers: ["ai-language", "ai-governance"],
    pilot_slugs: ["open-source-courts-ar"],
  },
  {
    id: "clima-resiliencia",
    title_es: "Vulnerabilidad climática y deforestación",
    title_en: "Climate vulnerability and deforestation",
    title_pt: "Vulnerabilidade climática e desmatamento",
    parameters: ["medio-ambiente-clima", "infraestructura"],
    framing_es:
      "El Caribe lleva el peor índice climático per cápita del mundo y la Amazonía sigue perdiendo 1M ha/año. Earth-obs + IA bajan tiempo de detección a <72h y alertas tempranas alcanzan a 28M de personas con cadencia operativa.",
    framing_en:
      "The Caribbean carries the world's worst per-capita climate-risk index, and the Amazon keeps losing 1M ha/yr. Earth-obs + AI cut detection latency to <72h and early-warning reaches 28M people on operational cadence.",
    target_indicators: [],
    opportunity_es: "480k ha protegidas por respuesta temprana + 28M con alerta operativa.",
    frontier_levers: ["satellite-earth-obs", "edge-iot", "ai-vision"],
    pilot_slugs: ["amazon-deforestation-radar", "disaster-early-warning-cca"],
  },
  {
    id: "infra-conectividad",
    title_es: "Brecha digital y déficit logístico",
    title_en: "Digital divide and logistics deficit",
    title_pt: "Brecha digital e déficit logístico",
    parameters: ["infraestructura", "cohesion-social-inclusion"],
    framing_es:
      "El 28% de los habitantes rurales carece de banda ancha; los puertos LATAM pierden US$340M/año en demurrage. Satélite NGSO + microredes + IA portuaria son sustituciones de infraestructura, no parches.",
    framing_en:
      "28% of rural residents lack broadband; LATAM ports lose US$340M/yr in demurrage. NGSO satellite + microgrids + port AI are infrastructure substitutions, not patches.",
    target_indicators: ["it_net_user_zs"],
    opportunity_es: "4.2M nuevas conexiones banda ancha + 800 microredes + 12 puertos optimizados.",
    frontier_levers: ["satellite-broadband", "renewable-microgrid", "ai-tabular", "digital-twin"],
    pilot_slugs: ["rural-broadband-meso", "smart-grid-andean", "port-throughput-ai-eclac", "digital-twin-water-mx"],
  },
  {
    id: "compute-soberano",
    title_es: "Dependencia hyperscaler y compute soberano",
    title_en: "Hyperscaler dependency and sovereign compute",
    title_pt: "Dependência hyperscaler e computação soberana",
    parameters: ["innovacion-soberania-tecnologica", "infraestructura"],
    framing_es:
      "Casi todo el cómputo público crítico LATAM está alojado fuera de la región y entrenado en idiomas/contextos no-locales. Cluster de entrenamiento renovable + nube soberana federada cierran ese vacío con tarifas competitivas.",
    framing_en:
      "Nearly all critical LATAM public compute is hosted outside the region and trained on non-local languages/contexts. A renewable training cluster + federated sovereign cloud closes the gap at competitive tariffs.",
    target_indicators: [],
    opportunity_es: "280k MWh/año entrenamiento limpio + 180 agencias migradas a nube soberana.",
    frontier_levers: ["compute-sovereign", "renewable-microgrid"],
    pilot_slugs: ["renewable-host-llm-py-cl", "sovereign-cloud-cone-sur"],
  },
  {
    id: "gobernanza-fiscal",
    title_es: "Captura fiscal y opacidad de compras",
    title_en: "Fiscal leakage and procurement opacity",
    title_pt: "Captura fiscal e opacidade de compras",
    parameters: ["gobernanza-democratica", "trabajo-economia"],
    framing_es:
      "Evasión fiscal + colusión en compras públicas drenan 3–8% del PIB regional. IA fiscal anti-evasión + detección de cartel en compras públicas bajan la fuga con dashboards ciudadanos en tiempo real.",
    framing_en:
      "Tax evasion + procurement collusion drain 3–8% of regional GDP. Anti-evasion fiscal AI + cartel detection in public procurement cut leakage with real-time citizen dashboards.",
    target_indicators: [],
    opportunity_es: "ROI fiscal 12:1 + ahorro 6–8% del gasto público licitable.",
    frontier_levers: ["ai-tabular", "ai-governance"],
    pilot_slugs: ["tax-ai-revenue-uy", "open-procurement-cl", "open-data-mining-pe-cl"],
  },
  {
    id: "id-equidad",
    title_es: "Identidad digital con equidad",
    title_en: "Digital identity with equity",
    title_pt: "Identidade digital com equidade",
    parameters: ["gobernanza-democratica", "cohesion-social-inclusion"],
    framing_es:
      "47 días promedio para acceder a un servicio social. ID biométrica federada con derecho de explicación + auditoría de fairness reduce eso a <72h sin rendirse a vendor lock-in.",
    framing_en:
      "47 days on average to access a social service. Federated biometric ID with right of explanation + fairness audit cuts that to <72h without surrendering to vendor lock-in.",
    target_indicators: [],
    opportunity_es: "18M con acceso digital nuevo a servicios sociales/año.",
    frontier_levers: ["biometric-id", "ai-governance"],
    pilot_slugs: ["biometric-id-bra-equity", "zk-identity-ury-agesic"],
  },
  {
    id: "ai-governance-regional",
    title_es: "Gobernanza algorítmica regional",
    title_en: "Regional algorithmic governance",
    parameters: ["gobernanza-democratica", "justicia-estado-derecho"],
    framing_es:
      "El AI Act EU asume capacidad regulatoria que no existe en LATAM. Una autoridad regional inspirada en CADE+AEPD, basada en tradiciones legales propias, audita y sanciona algoritmos en servicios públicos.",
    framing_en:
      "The EU AI Act assumes regulatory capacity LATAM lacks. A regional authority inspired by CADE+AEPD, built on local legal traditions, audits and sanctions algorithms in public services.",
    target_indicators: [],
    opportunity_es: "240 auditorías algorítmicas anuales con co-gobernanza 7 países.",
    frontier_levers: ["ai-governance"],
    pilot_slugs: ["ai-ethics-regulator-meso"],
  },
];

/**
 * Build a reverse lookup: pilot-slug → problem-set ids the pilot belongs to.
 */
export function problemSetsForPilot(slug: string): ProblemSet[] {
  return PROBLEM_SETS.filter((ps) => ps.pilot_slugs.includes(slug));
}

/**
 * Filter problem sets that touch a given parameter (for SimulatorBlock to
 * surface "applicable simulations" alongside its Monte Carlo).
 */
export function problemSetsForParameter(slug: ParameterSlug): ProblemSet[] {
  return PROBLEM_SETS.filter((ps) => ps.parameters.includes(slug));
}
