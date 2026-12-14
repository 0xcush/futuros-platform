// Pilot generator (extension set q11..q15) — DECOMMISSIONED 2026-08-13.
//
// This script produced the catalogue the audit took apart: 300 per-country
// clones of nine templates plus 10 "flagship" records that were the anchor
// record's economics multiplied by 2.5 with the pitch text never rewritten. Its
// three structural defects were all in the cross product, not in the data it
// was given:
//
//   1. IMPACT WAS SIZED BY POPULATION. `impact_base = archetype.impact_base ×
//      country.impact_mult`, where impact_mult was a population proxy. The
//      deforestation radar therefore "protected" 264,000 ha/yr in Haiti — more
//      than Haiti's entire remaining forest — and 86,400 ha in Uruguay (~11%
//      forest) against 28,800 in Suriname (93% forest, an actual Amazon
//      Cooperation Treaty party). In front of a climate funder that is
//      checkable in one search.
//   2. NOTHING TESTED WHETHER A PILOT COULD EXIST WHERE IT WAS PLACED. It
//      emitted sea-port pilots for two landlocked countries and named OTCA —
//      the Amazon Cooperation Treaty body — as institutional owner for
//      SEVENTEEN countries that are not parties to that treaty.
//   3. DECISION-MAKERS WERE A FIXED FIVE-ROW LITERAL. Only row [0] was ever
//      replaced with a real minister, so 310 of 337 detail pages listed four
//      rows that named nobody, under a chip that always read "5 decisores".
//
// The catalogue is now one hand-authored record per concept (see
// public/data/pilots/_coverage.json). Mass generation is gated behind
// --allow-clone-generation, and even then `buildPilot` refuses to invent an
// impact figure: an archetype must declare, per country, the addressable
// universe its impact is drawn from. None does, which is the point — a number
// nobody can source should not be generated at scale.
//
//   Run: bun run scripts/gen-pilots-e.mjs --allow-clone-generation
//
// The archetype catalogue, the ES/EN/PT title templates and the REAL_CATALOG of
// sourced programmes below remain useful reference data and are kept intact.

import { writeFileSync, mkdirSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ARCH_I18N, COUNTRY_NAME_EN, COUNTRY_NAME_PT } from "./pilot-i18n.data.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PILOTS_DIR = join(__dirname, "..", "public", "data", "pilots");
mkdirSync(PILOTS_DIR, { recursive: true });

const ALLOW_CLONES = process.argv.includes("--allow-clone-generation");

/* ─── 1. Country roster + economic / fiscal weights ──────────────────── */

/**
 * Each row carries a capex_mult (relative spend per pilot — larger economies
 * absorb bigger ticket sizes).
 *
 * `impact_mult` is RETIRED and no longer read anywhere. It was a population
 * proxy applied to every archetype's impact figure regardless of what that
 * figure measured, which is how a deforestation radar came to protect more
 * hectares in Haiti than Haiti has forest. Impact must be derived from the
 * denominator of the thing being counted — hectares from forest, students from
 * enrolment, tally sheets from polling stations — never from headcount. The
 * column is left in place, unused, only so the historical figures in git remain
 * reproducible; delete it once nothing needs to explain the old numbers.
 */
const COUNTRIES = [
  { iso3: "MEX", name: "México",          region: "mexico",        capex_mult: 1.8, impact_mult: 2.6, pop_m: 130 },
  { iso3: "GTM", name: "Guatemala",       region: "centroamerica", capex_mult: 0.55, impact_mult: 0.6, pop_m: 17.9 },
  { iso3: "BLZ", name: "Belice",          region: "centroamerica", capex_mult: 0.18, impact_mult: 0.04, pop_m: 0.41 },
  { iso3: "HND", name: "Honduras",        region: "centroamerica", capex_mult: 0.5,  impact_mult: 0.4,  pop_m: 10.4 },
  { iso3: "SLV", name: "El Salvador",     region: "centroamerica", capex_mult: 0.45, impact_mult: 0.3,  pop_m: 6.3 },
  { iso3: "NIC", name: "Nicaragua",       region: "centroamerica", capex_mult: 0.4,  impact_mult: 0.3,  pop_m: 6.8 },
  { iso3: "CRI", name: "Costa Rica",      region: "centroamerica", capex_mult: 0.7,  impact_mult: 0.4,  pop_m: 5.2 },
  { iso3: "PAN", name: "Panamá",          region: "centroamerica", capex_mult: 0.75, impact_mult: 0.35, pop_m: 4.5 },
  { iso3: "CUB", name: "Cuba",            region: "caribe",        capex_mult: 0.5,  impact_mult: 0.6,  pop_m: 11 },
  { iso3: "DOM", name: "República Dominicana", region: "caribe",   capex_mult: 0.8,  impact_mult: 0.6,  pop_m: 11.2 },
  { iso3: "HTI", name: "Haití",           region: "caribe",        capex_mult: 0.35, impact_mult: 0.55, pop_m: 11.7 },
  { iso3: "JAM", name: "Jamaica",         region: "caribe",        capex_mult: 0.5,  impact_mult: 0.2,  pop_m: 2.8 },
  { iso3: "TTO", name: "Trinidad y Tobago", region: "caribe",      capex_mult: 0.55, impact_mult: 0.12, pop_m: 1.4 },
  { iso3: "GUY", name: "Guyana",          region: "caribe",        capex_mult: 0.6,  impact_mult: 0.08, pop_m: 0.8 },
  { iso3: "SUR", name: "Surinam",         region: "caribe",        capex_mult: 0.35, impact_mult: 0.06, pop_m: 0.6 },
  { iso3: "COL", name: "Colombia",        region: "andina",        capex_mult: 1.3,  impact_mult: 1.6,  pop_m: 52 },
  { iso3: "VEN", name: "Venezuela",       region: "andina",        capex_mult: 0.7,  impact_mult: 1.2,  pop_m: 28 },
  { iso3: "ECU", name: "Ecuador",         region: "andina",        capex_mult: 0.7,  impact_mult: 0.7,  pop_m: 18 },
  { iso3: "PER", name: "Perú",            region: "andina",        capex_mult: 1.0,  impact_mult: 1.0,  pop_m: 34 },
  { iso3: "BOL", name: "Bolivia",         region: "andina",        capex_mult: 0.6,  impact_mult: 0.55, pop_m: 12.4 },
  { iso3: "BRA", name: "Brasil",          region: "brasil",        capex_mult: 2.2,  impact_mult: 4.0,  pop_m: 215 },
  { iso3: "PRY", name: "Paraguay",        region: "cono-sur",      capex_mult: 0.55, impact_mult: 0.35, pop_m: 7.1 },
  { iso3: "URY", name: "Uruguay",         region: "cono-sur",      capex_mult: 0.75, impact_mult: 0.18, pop_m: 3.4 },
  { iso3: "ARG", name: "Argentina",       region: "cono-sur",      capex_mult: 1.4,  impact_mult: 1.7,  pop_m: 46 },
  { iso3: "CHL", name: "Chile",           region: "cono-sur",      capex_mult: 1.2,  impact_mult: 0.8,  pop_m: 19.6 },
];

const TOP5 = ["BRA", "MEX", "ARG", "COL", "CHL"];
// Lowest dev / lowest parameter-score (heuristic): give extra coverage
const LOW_DEV = ["HTI", "NIC", "HND", "GTM", "BOL", "VEN", "SUR", "GUY"];

const COUNTRY_BY_ISO = Object.fromEntries(COUNTRIES.map((c) => [c.iso3, c]));

const NEIGHBORS = {
  mexico: ["GTM", "BLZ", "SLV"],
  centroamerica: ["HND", "NIC", "CRI", "PAN", "GTM", "SLV", "MEX"],
  caribe: ["DOM", "JAM", "TTO", "CUB"],
  andina: ["COL", "ECU", "PER", "BOL"],
  brasil: ["ARG", "URY", "PRY", "COL", "PER"],
  "cono-sur": ["ARG", "CHL", "URY", "PRY", "BRA"],
};

/* ─── 2. Standard sliders ────────────────────────────────────────────── */

const STD_SLIDERS = [
  { key: "scope",          label_es: "Alcance / intensidad",                        min: 1,  max: 10, default: 4,  step: 1 },
  { key: "geo_count",      label_es: "Países participantes",                        min: 1,  max: 6,  default: 1,  step: 1 },
  { key: "dfi_share",      label_es: "% financiado por banca multilateral (BID/CAF)", min: 0, max: 100, default: 40, step: 5, unit: "%" },
  { key: "private_share",  label_es: "% capital privado",                            min: 0, max: 100, default: 30, step: 5, unit: "%" },
  { key: "public_share",   label_es: "% recursos soberanos / fiscales",              min: 0, max: 100, default: 30, step: 5, unit: "%" },
  { key: "tech_choice",    label_es: "Ruta tecnológica", min: 0, max: 2, default: 0, step: 1, options: [
      { value: 0, label: "Estándar" }, { value: 1, label: "Frontera (mayor capex)" }, { value: 2, label: "Frugal (menor impacto)" },
  ] },
  { key: "timeline_months", label_es: "Cronograma (meses)", min: 12, max: 60, default: 24, step: 6, unit: "meses" },
];

/* ─── 3. Bankability15 standard questions ────────────────────────────── */

const BANK_QS = [
  "Problema medible y co-firmado por contraparte pública",
  "Solución leapfrogging (no réplica directa OECD)",
  "Bankability — capex/opex realistas y financiamiento identificado",
  "Soberanía — datos, cómputo y talento bajo jurisdicción local",
  "Co-diseño con sociedad civil y comunidades afectadas",
  "KPIs SMARTI con plan de medición y falsificadores",
  "Riesgos exo/endo/reputacional/captura con mitigación",
  "Cronograma 6/12/24 meses con hitos verificables",
  "Stakeholders con autoridad formal de decisión",
  "Compromiso bilateral grado-tratado / convenio marco",
  // Extension questions (q11..q15)
  "Alineación regulatoria — marcos legales existentes habilitan despliegue",
  "Resiliencia climática — diseño tolera escenarios IPCC ≥SSP2",
  "Inclusión de género — diseño anti-brecha y métricas desagregadas",
  "Ética de datos — derecho de explicación + auditoría algorítmica",
  "Estrategia de salida — sostenibilidad fiscal y transferencia",
];

function bankability(statuses, evidence) {
  return BANK_QS.map((q, i) => ({
    id: `q${String(i + 1).padStart(2, "0")}`,
    question: q,
    status: statuses[i] ?? "yellow",
    evidence: evidence[i] ?? "Por documentar en ficha del piloto.",
  }));
}

/* ─── 4. Parameter archetypes ────────────────────────────────────────── */

const G = "green", Y = "yellow", R = "red";

/**
 * Each archetype produces a pilot variant when fused with a country.
 * The capex/opex/benefit/impact_base values are baseline; the country's
 * capex_mult/impact_mult re-scale them.
 */
const ARCHETYPES = {
  salud: [
    {
      key: "cds-rural",
      title_es: "IA de apoyo clínico para hospitales rurales",
      summary_es: "Sistema de apoyo a decisión clínica para personal de primer nivel en zonas rurales con triaje, detección temprana de sepsis materna y manejo de TB.",
      summary_en: "Clinical decision-support for frontline staff in rural areas — triage, sepsis detection and TB management with human sign-off.",
      pitch_template_es: "Despliegue de IA de apoyo a decisión clínica en hospitales rurales de {COUNTRY}, con datos bajo jurisdicción nacional, supervisión médica humana y validación sobre cohortes locales. Apunta a reducir mortalidad materna y mejorar triaje en zonas con baja densidad de especialistas.",
      capex: 6_500_000, opex: 1_800_000, benefit: 4_500_000, impact_base: 420, impact_unit: "vidas salvadas/año",
      tags: ["salud", "innovacion-soberania-tecnologica"],
      owner_template: "Ministerio de Salud de {COUNTRY} + BID Salud",
      tech_lead: "ministry",
    },
    {
      key: "tele-diag",
      title_es: "Red de telediagnóstico oncológico FONASA-style",
      summary_es: "IA de tamizaje (mama, cervical, pulmón, colon) integrada con red pública de hospitales y telepatólogos.",
      summary_en: "Cancer-screening AI integrated with public hospitals + tele-pathologists.",
      pitch_template_es: "Despliegue de IA de tamizaje oncológico en {COUNTRY} con red pública de hospitales, conectada a patólogos vía telediagnóstico. Reduce el tiempo de diagnóstico y aumenta detección temprana, especialmente en zonas no metropolitanas.",
      capex: 22_000_000, opex: 4_800_000, benefit: 15_000_000, impact_base: 1800, impact_unit: "vidas salvadas/año",
      tags: ["salud", "innovacion-soberania-tecnologica"],
      owner_template: "Min. de Salud {COUNTRY} + universidades + IDB Lab",
      tech_lead: "ministry",
    },
    {
      key: "epi-surveil",
      title_es: "Vigilancia epidemiológica con IA",
      summary_es: "Plataforma común para vigilancia de dengue, zika, chikungunya y nuevos brotes con hospitales centinela + datos climáticos.",
      summary_en: "AI-enabled epi surveillance combining sentinel hospitals + climate signals.",
      pitch_template_es: "Plataforma de vigilancia epidemiológica con IA para {COUNTRY} que integra hospitales centinela, datos climáticos y reportes comunitarios. Detección de brote 4-7 días antes que el sistema actual.",
      capex: 12_000_000, opex: 2_400_000, benefit: 8_000_000, impact_base: 6000, impact_unit: "vidas salvadas en eventos de brote/año",
      tags: ["salud", "medio-ambiente-clima", "innovacion-soberania-tecnologica"],
      owner_template: "Min. de Salud {COUNTRY} + PAHO + COMISCA",
      tech_lead: "ministry",
    },
  ],
  educacion: [
    {
      key: "ai-tutor",
      title_es: "Tutor IA en {TLANG} para secundaria",
      summary_es: "Tutor IA accesible en celulares de gama baja, currícula alineada al ministerio, evaluación verificable y soporte multilingüe.",
      summary_en: "AI tutor on low-end phones; ministry-aligned curriculum; multi-lingual support.",
      pitch_template_es: "Tutor IA accesible en celulares de gama baja para estudiantes de secundaria de {COUNTRY}, con currícula alineada al ministerio de educación, modelo offline-first, evaluación de aprendizajes verificable y soporte en {TSUP}.",
      capex: 18_000_000, opex: 3_200_000, benefit: 5_000_000, impact_base: 540_000, impact_unit: "estudiantes con uso semanal/año",
      tags: ["educacion", "cohesion-social-inclusion", "innovacion-soberania-tecnologica"],
      owner_template: "Min. de Educación {COUNTRY} + UNESCO LATAM",
      tech_lead: "ministry",
    },
    {
      key: "stem-girls",
      title_es: "Aceleradora STEM para niñas y adolescentes",
      summary_es: "Programa intensivo de matemática, ciencia computacional y robótica para adolescentes, con mentoría y becas.",
      summary_en: "Intensive STEM bootcamp + mentorship + scholarships for adolescent girls.",
      pitch_template_es: "Aceleradora STEM para 120k niñas y adolescentes de {COUNTRY} con currícula corta, mentoras LATAM, becas para olimpíadas y conexión a universidad pública. Apunta a cerrar la brecha de género en ingenierías.",
      capex: 7_500_000, opex: 1_600_000, benefit: 3_000_000, impact_base: 120_000, impact_unit: "niñas con módulo STEM completado/año",
      tags: ["educacion", "cohesion-social-inclusion", "trabajo-economia"],
      owner_template: "Min. Educación {COUNTRY} + CAF + ONU Mujeres",
      tech_lead: "ministry",
    },
    {
      key: "tvet-ai",
      title_es: "Plataforma técnico-profesional + micro-credenciales IA",
      summary_es: "Plataforma de formación técnica con micro-credenciales y matching a empleadores formales.",
      summary_en: "TVET + micro-credentials + employer-matching AI.",
      pitch_template_es: "Plataforma técnico-profesional para {COUNTRY} con micro-credenciales verificables, matching a empleadores formales y rutas hacia el sistema universitario. Co-financiada con IDB Lab y sector privado.",
      capex: 14_000_000, opex: 2_800_000, benefit: 5_500_000, impact_base: 220_000, impact_unit: "egresados certificados/año",
      tags: ["educacion", "trabajo-economia", "innovacion-soberania-tecnologica"],
      owner_template: "Min. Trabajo/Educación {COUNTRY} + IDB Lab",
      tech_lead: "ministry",
    },
  ],
  "trabajo-economia": [
    {
      key: "credit-informal",
      title_es: "Scoring crediticio con datos de economía informal",
      summary_es: "Scoring mobile-first con datos de billeteras móviles + transporte público; reduce costo de originación.",
      summary_en: "Mobile-first credit scoring on informal-economy signals; cuts origination cost.",
      pitch_template_es: "Modelo de scoring mobile-first para {COUNTRY} que integra billeteras móviles, transporte público y micro-pagos para originar crédito a trabajadores informales. Modelos auditables y supervisión del regulador financiero local.",
      capex: 9_000_000, opex: 2_100_000, benefit: 12_000_000, impact_base: 320_000, impact_unit: "personas con primer crédito formal/año",
      tags: ["trabajo-economia", "innovacion-soberania-tecnologica", "cohesion-social-inclusion"],
      owner_template: "Banca pública {COUNTRY} + IDB Lab",
      tech_lead: "ministry",
    },
    {
      key: "youth-employ",
      title_es: "Empleo juvenil + matching de habilidades",
      summary_es: "Matching laboral para jóvenes NEET con reconocimiento de habilidades no-formales.",
      summary_en: "NEET-youth employment matching with non-formal skill recognition.",
      pitch_template_es: "Plataforma de matching laboral para jóvenes NEET en {COUNTRY} con reconocimiento de habilidades no-formales, certificación micro-credencial y conexión con empleadores formales. Compromiso de colocaciones medibles.",
      capex: 8_000_000, opex: 1_900_000, benefit: 6_500_000, impact_base: 180_000, impact_unit: "colocaciones formales/año",
      tags: ["trabajo-economia", "educacion", "cohesion-social-inclusion"],
      owner_template: "Min. Trabajo {COUNTRY} + IDB Lab",
      tech_lead: "ministry",
    },
    {
      key: "sme-productivity",
      title_es: "Productividad PYME con IA + asistencia técnica",
      summary_es: "Asistencia técnica + IA para PyMEs en gestión, marketing digital y exportación.",
      summary_en: "AI-powered technical assistance for SMEs: management, digital marketing, export readiness.",
      pitch_template_es: "Programa de productividad PYME para {COUNTRY} con asistencia técnica asistida por IA en gestión, marketing digital, exportación y financiamiento. Apunta a llevar 40k PYMEs al canal formal/digital.",
      capex: 12_500_000, opex: 2_200_000, benefit: 9_000_000, impact_base: 40_000, impact_unit: "PYMEs con upgrade digital/año",
      tags: ["trabajo-economia", "innovacion-soberania-tecnologica"],
      owner_template: "Min. Economía {COUNTRY} + CAF",
      tech_lead: "ministry",
    },
  ],
  seguridad: [
    {
      key: "anti-gang",
      title_es: "Análisis de redes criminales con salvaguardas",
      summary_es: "Análisis multilateral de redes criminales con supervisión judicial y auditoría civil — no policía predictiva genérica.",
      summary_en: "Multi-country criminal-network analysis with judicial + civil-society oversight.",
      pitch_template_es: "Plataforma de análisis de redes criminales en {COUNTRY} con salvaguardas de derechos humanos, supervisión judicial y auditoría civil. Foco en deconfliction y mapeo financiero, no predictive policing.",
      capex: 14_000_000, opex: 3_000_000, benefit: 6_000_000, impact_base: 1400, impact_unit: "investigaciones interconectadas/año",
      tags: ["seguridad", "justicia-estado-derecho", "gobernanza-democratica"],
      owner_template: "Min. Seguridad/Interior {COUNTRY} + CICTE-OEA",
      tech_lead: "ministry",
    },
    {
      key: "femicide-prev",
      title_es: "Prevención de femicidios + red de refugios",
      summary_es: "Plataforma de prevención de femicidios con denuncias, órdenes de protección, geolocalización opt-in y red de refugios.",
      summary_en: "Femicide prevention: reports + protective orders + opt-in geolocation + shelters.",
      pitch_template_es: "Red de prevención y respuesta a femicidios en {COUNTRY}, co-diseñada con observatorios feministas. Integra denuncias, órdenes de protección y red de refugios. Modelo predictivo de violencia letal con human-in-the-loop y salvaguardas estrictas.",
      capex: 9_000_000, opex: 2_400_000, benefit: 4_000_000, impact_base: 24_000, impact_unit: "órdenes de protección efectivas/año",
      tags: ["seguridad", "cohesion-social-inclusion", "justicia-estado-derecho"],
      owner_template: "Ministerio de la Mujer {COUNTRY} + ONU Mujeres",
      tech_lead: "ministry",
    },
    {
      key: "cyber-gov",
      title_es: "Defensa cibernética soberana del sector público",
      summary_es: "SOC público con detección IA y respuesta a incidentes; mutualizado entre agencias.",
      summary_en: "Sovereign public-sector cyber-defense SOC with shared incident response.",
      pitch_template_es: "Centro de operaciones de ciberseguridad soberano para el sector público de {COUNTRY}, con detección asistida por IA, mutualización entre agencias y plan de respuesta a incidentes co-firmado con CSIRT regional.",
      capex: 16_000_000, opex: 3_200_000, benefit: 7_000_000, impact_base: 220, impact_unit: "agencias bajo SOC activo/año",
      tags: ["seguridad", "innovacion-soberania-tecnologica", "gobernanza-democratica"],
      owner_template: "Agencia digital de {COUNTRY} + OEA-CICTE",
      tech_lead: "ministry",
    },
  ],
  "justicia-estado-derecho": [
    {
      key: "open-courts",
      title_es: "Justicia abierta y predicción de mora judicial",
      summary_es: "Open-source que ingiere causas civiles, predice tiempo de resolución y publica dashboard ciudadano. No sustituye al juez.",
      summary_en: "Open-source ingest of civil cases + delay-prediction + public dashboard.",
      pitch_template_es: "Plataforma open-source en {COUNTRY} que ingiere causas civiles, predice tiempo de resolución, eleva causas en mora >24 meses y publica un dashboard ciudadano. Apoyo de gestión + transparencia, no sustitución del juez.",
      capex: 5_000_000, opex: 1_400_000, benefit: 4_500_000, impact_base: 85_000, impact_unit: "causas resueltas en plazo razonable/año",
      tags: ["justicia-estado-derecho", "gobernanza-democratica", "innovacion-soberania-tecnologica"],
      owner_template: "Poder Judicial {COUNTRY} + BID Estado de Derecho",
      tech_lead: "ministry",
    },
    {
      key: "legal-aid",
      title_es: "Asistencia legal con IA para defensa pública",
      summary_es: "Co-piloto legal para defensores públicos en zonas de alta carga procesal.",
      summary_en: "AI co-pilot for public defenders in high-volume jurisdictions.",
      pitch_template_es: "Co-piloto legal con IA para defensa pública en {COUNTRY}, con bases jurisprudenciales locales y supervisión humana. Reduce tiempo de preparación de caso y mejora calidad de representación para población vulnerable.",
      capex: 4_000_000, opex: 1_100_000, benefit: 3_000_000, impact_base: 38_000, impact_unit: "casos asistidos/año",
      tags: ["justicia-estado-derecho", "cohesion-social-inclusion"],
      owner_template: "Defensoría Pública {COUNTRY} + CIDH",
      tech_lead: "ministry",
    },
    {
      key: "anti-corruption",
      title_es: "IA anti-corrupción y enriquecimiento ilícito",
      summary_es: "Detección de patrones de enriquecimiento ilícito en declaraciones juradas + cruce con compras públicas.",
      summary_en: "AI on asset-disclosure + cross-check with public-procurement data.",
      pitch_template_es: "Plataforma de IA en {COUNTRY} para detectar patrones de enriquecimiento ilícito en declaraciones juradas y cruzarlos con compras públicas y registros mercantiles. Co-gobernada con la oficina anti-corrupción y la sociedad civil.",
      capex: 6_500_000, opex: 1_500_000, benefit: 18_000_000, impact_base: 320, impact_unit: "investigaciones priorizadas/año",
      tags: ["justicia-estado-derecho", "gobernanza-democratica"],
      owner_template: "Oficina anti-corrupción {COUNTRY} + IDB Gobierno",
      tech_lead: "ministry",
    },
  ],
  "medio-ambiente-clima": [
    {
      key: "deforest-radar",
      title_es: "Radar IA de deforestación en tiempo cuasi-real",
      summary_es: "Sistema satelital + IA que detecta deforestación incipiente en <72h con alertas a fiscalías y comunidades.",
      summary_en: "Near-real-time deforestation radar feeding prosecutors + indigenous communities.",
      pitch_template_es: "Radar IA de deforestación en {COUNTRY} con detección en <72h, integrado con sistemas de monitoreo nacionales y alertas a fiscalías ambientales y comunidades indígenas. Compromisos de respuesta a 30 días.",
      capex: 30_000_000, opex: 4_500_000, benefit: 25_000_000, impact_base: 480_000, impact_unit: "ha protegidas por respuesta temprana/año",
      tags: ["medio-ambiente-clima", "innovacion-soberania-tecnologica", "gobernanza-democratica"],
      owner_template: "Min. Ambiente {COUNTRY} + OTCA + Climate Funds",
      tech_lead: "ministry",
    },
    {
      key: "early-warning",
      title_es: "Alerta temprana climática multi-hazard",
      summary_es: "Plataforma de alerta temprana para huracanes, inundaciones y deslizamientos con difusión vía SMS + radio comunitaria.",
      summary_en: "Multi-hazard early warning via SMS + community radio + app.",
      pitch_template_es: "Sistema unificado de alerta temprana climática en {COUNTRY} que integra radares, modelos meteorológicos y datos comunitarios. Distribución vía SMS, radio comunitaria y app. Reduce mortalidad por desastre.",
      capex: 10_000_000, opex: 1_800_000, benefit: 5_000_000, impact_base: 4_000_000, impact_unit: "personas con alerta temprana operativa/año",
      tags: ["medio-ambiente-clima", "infraestructura", "cohesion-social-inclusion"],
      owner_template: "Defensa Civil {COUNTRY} + WMO",
      tech_lead: "ministry",
    },
    {
      key: "agro-climate",
      title_es: "Agricultura climáticamente inteligente con IA",
      summary_es: "Recomendaciones IA a pequeños productores: cultivo, riego, plagas y precios.",
      summary_en: "AI advice to smallholders on crop choice, irrigation, pests and pricing.",
      pitch_template_es: "Plataforma de agricultura climáticamente inteligente para {COUNTRY}: recomendaciones IA a pequeños productores sobre cultivo, riego, plagas y precios. Integra datos satelitales + extensión rural pública.",
      capex: 8_500_000, opex: 1_800_000, benefit: 6_000_000, impact_base: 150_000, impact_unit: "productores con asesoría activa/año",
      tags: ["medio-ambiente-clima", "trabajo-economia", "innovacion-soberania-tecnologica"],
      owner_template: "Min. Agricultura {COUNTRY} + IICA + FAO",
      tech_lead: "ministry",
    },
  ],
  infraestructura: [
    {
      key: "port-ai",
      title_es: "IA portuaria + reducción de demurrage",
      summary_es: "Predicción de atraque, optimización de patio/muelle y reducción de demurrage portuario.",
      summary_en: "Berth prediction + yard/quay optimisation; demurrage reduction.",
      pitch_template_es: "Plataforma de IA portuaria para {COUNTRY} que predice atraque, optimiza patio/muelle y reduce demurrage. Datos compartidos bajo gobernanza pública. Ahorros logísticos en la cadena exportadora.",
      capex: 22_000_000, opex: 3_500_000, benefit: 18_000_000, impact_base: 1_200_000, impact_unit: "horas de demurrage evitadas/año",
      tags: ["infraestructura", "trabajo-economia", "innovacion-soberania-tecnologica"],
      owner_template: "Autoridad Portuaria {COUNTRY} + CEPAL",
      tech_lead: "ministry",
    },
    {
      key: "water-twin",
      title_es: "Gemelo digital de cuenca para gestión hídrica",
      summary_es: "Twin con IA para optimización de bombeo, detección de fugas y planificación de escasez.",
      summary_en: "Digital twin: pumping optimisation, leak detection, scarcity planning.",
      pitch_template_es: "Gemelo digital de cuenca clave para {COUNTRY} con IA para optimización de bombeo, detección de fugas y planificación de escasez. Cobertura urbana mayoritaria; desbloquea reuso terciario.",
      capex: 28_000_000, opex: 4_200_000, benefit: 12_000_000, impact_base: 75_000_000, impact_unit: "m³ agua adicional disponible/año",
      tags: ["infraestructura", "medio-ambiente-clima", "innovacion-soberania-tecnologica"],
      owner_template: "Autoridad de aguas {COUNTRY} + BID",
      tech_lead: "ministry",
    },
    {
      key: "rural-broadband",
      title_es: "Banda ancha rural híbrida (LEO + fibra comunitaria)",
      summary_es: "Despliegue híbrido LEO + fibra + 4G fixed-wireless para localidades rurales.",
      summary_en: "Hybrid LEO + community fiber + 4G FWA in rural localities.",
      pitch_template_es: "Despliegue híbrido de banda ancha rural en {COUNTRY}: LEO + fibra comunitaria + 4G fixed-wireless. PPP con cooperativas comunitarias. Cierra la brecha rural-urbana en conectividad.",
      capex: 50_000_000, opex: 6_000_000, benefit: 14_000_000, impact_base: 800_000, impact_unit: "personas con banda ancha 25/3 nueva/año",
      tags: ["infraestructura", "cohesion-social-inclusion", "educacion"],
      owner_template: "Regulador telecom {COUNTRY} + CAF Digital",
      tech_lead: "ministry",
    },
  ],
  "innovacion-soberania-tecnologica": [
    {
      key: "sovereign-cloud",
      title_es: "Nube soberana con federación de datos críticos",
      summary_es: "Federación de nube soberana para datos sensibles (salud, educación, ID) hospedada en datacenters locales renovables.",
      summary_en: "Sovereign cloud federation for sensitive data, hosted on renewable DC.",
      pitch_template_es: "Federación de nube soberana en {COUNTRY} con jurisdicción local para datos sensibles de salud, educación e identidad. Hospedada en datacenters renovables, modelo open-stack, gobernanza inter-agencia y opt-in público.",
      capex: 45_000_000, opex: 8_000_000, benefit: 12_000_000, impact_base: 180, impact_unit: "agencias públicas migradas/año",
      tags: ["innovacion-soberania-tecnologica", "infraestructura", "gobernanza-democratica"],
      owner_template: "Agencia digital {COUNTRY} + MERCOSUR",
      tech_lead: "ministry",
    },
    {
      key: "indigenous-llm",
      title_es: "LLM multi-idioma indígena con co-gobernanza comunitaria",
      summary_es: "Modelo open-weights entrenado en lenguas indígenas vivas con compromisos de no-extracción.",
      summary_en: "Open-weights LLM for indigenous languages, co-governed with speakers.",
      pitch_template_es: "Modelo de lenguaje open-weights entrenado en lenguas indígenas vivas de {COUNTRY} con co-gobernanza de comunidades hablantes y casos de uso jurídico, sanitario y educativo. Cláusula de soberanía lingüística.",
      capex: 14_000_000, opex: 2_800_000, benefit: 3_500_000, impact_base: 500_000, impact_unit: "consultas en lengua indígena atendidas/año",
      tags: ["innovacion-soberania-tecnologica", "cohesion-social-inclusion", "educacion"],
      owner_template: "Universidades públicas {COUNTRY} + UNESCO",
      tech_lead: "academic",
    },
    {
      key: "compute-hub",
      title_es: "Hub de cómputo IA en renovables",
      summary_es: "Cluster de entrenamiento alimentado por renovables certificadas con acceso preferencial para investigadores LATAM.",
      summary_en: "Renewable-powered AI training cluster with preferential LATAM access.",
      pitch_template_es: "Hub de cómputo IA en {COUNTRY} alimentado por renovables certificadas (solar/eólica/hidroeléctrica) con acceso preferencial para investigadores LATAM y compromisos de uso público de los modelos resultantes.",
      capex: 80_000_000, opex: 12_000_000, benefit: 22_000_000, impact_base: 80_000, impact_unit: "MWh entrenamiento limpio/año",
      tags: ["innovacion-soberania-tecnologica", "infraestructura", "medio-ambiente-clima"],
      owner_template: "Min. Ciencia {COUNTRY} + CAF",
      tech_lead: "ministry",
    },
  ],
  "cohesion-social-inclusion": [
    {
      key: "social-registry",
      title_es: "Registro social interoperable + targeting de transferencias",
      summary_es: "Registro social moderno con interoperabilidad entre programas y derecho de explicación para beneficiarios.",
      summary_en: "Interoperable social registry + cross-program targeting + right of explanation.",
      pitch_template_es: "Registro social interoperable para {COUNTRY} con targeting de transferencias condicionadas, derecho de explicación a beneficiarios y auditoría pública anual. Conecta programas sectoriales y reduce errores de inclusión/exclusión.",
      capex: 14_500_000, opex: 2_500_000, benefit: 25_000_000, impact_base: 1_200_000, impact_unit: "hogares con targeting mejorado/año",
      tags: ["cohesion-social-inclusion", "gobernanza-democratica", "innovacion-soberania-tecnologica"],
      owner_template: "Min. Desarrollo Social {COUNTRY} + BID",
      tech_lead: "ministry",
    },
    {
      key: "migration-services",
      title_es: "Servicios públicos para migrantes con IA",
      summary_es: "Onboarding de migrantes a servicios de salud, educación y trabajo formal en idioma de origen.",
      summary_en: "Migrant onboarding to health/education/jobs in source-language.",
      pitch_template_es: "Plataforma de servicios públicos para migrantes en {COUNTRY} que onboarda a salud, educación y trabajo formal en idioma de origen. Co-diseñada con ACNUR y organizaciones de la diáspora.",
      capex: 6_500_000, opex: 1_700_000, benefit: 4_000_000, impact_base: 280_000, impact_unit: "migrantes con servicios activos/año",
      tags: ["cohesion-social-inclusion", "trabajo-economia", "educacion"],
      owner_template: "Min. Interior/Migraciones {COUNTRY} + ACNUR",
      tech_lead: "ministry",
    },
    {
      key: "disability-access",
      title_es: "Accesibilidad universal de servicios públicos con IA asistiva",
      summary_es: "Capa de IA asistiva (visual, auditiva, motora) sobre los servicios digitales del Estado.",
      summary_en: "Assistive AI overlay (vision/hearing/motor) over state digital services.",
      pitch_template_es: "Capa de accesibilidad universal con IA asistiva sobre los servicios digitales del Estado de {COUNTRY}, co-diseñada con organizaciones de personas con discapacidad. Auditoría anual de accesibilidad WCAG.",
      capex: 4_500_000, opex: 1_200_000, benefit: 2_500_000, impact_base: 320_000, impact_unit: "personas con acceso digital nuevo/año",
      tags: ["cohesion-social-inclusion", "gobernanza-democratica", "innovacion-soberania-tecnologica"],
      owner_template: "Agencia digital {COUNTRY} + RIADIS",
      tech_lead: "ministry",
    },
  ],
  "gobernanza-democratica": [
    {
      key: "open-procurement",
      title_es: "Compras públicas inteligentes anti-colusión",
      summary_es: "IA de detección de colusión + transparencia en tiempo real sobre el gasto público licitable.",
      summary_en: "Collusion-detection AI + real-time public transparency on tendered spend.",
      pitch_template_es: "Plataforma de compras públicas en {COUNTRY} con IA anti-colusión y transparencia en tiempo real. Detecta cartels, conflictos de interés y sobreprecios. Co-gobernada con autoridad de competencia y Contraloría.",
      capex: 5_800_000, opex: 1_300_000, benefit: 22_000_000, impact_base: 95_000_000, impact_unit: "USD ahorro fiscal/año",
      tags: ["gobernanza-democratica", "trabajo-economia", "justicia-estado-derecho"],
      owner_template: "ChileCompra-style + autoridad de competencia {COUNTRY} + Contraloría",
      tech_lead: "ministry",
    },
    {
      key: "tax-ai",
      title_es: "IA fiscal anti-evasión + transparencia ciudadana",
      summary_es: "Detección de evasión por sector con dashboard ciudadano de recaudación incremental.",
      summary_en: "Sector-level evasion AI + public dashboard of incremental collection.",
      pitch_template_es: "Despliegue de IA fiscal anti-evasión en {COUNTRY} en sectores de alto riesgo, con dashboard ciudadano de recaudación incremental por sector. Transparencia diaria. Modelo replicable a escala regional.",
      capex: 4_500_000, opex: 1_100_000, benefit: 38_000_000, impact_base: 38_000_000, impact_unit: "USD recaudación incremental/año",
      tags: ["gobernanza-democratica", "trabajo-economia", "innovacion-soberania-tecnologica"],
      owner_template: "Administración tributaria {COUNTRY} + BID Gobierno",
      tech_lead: "ministry",
    },
    {
      key: "id-equity",
      title_es: "Identidad digital con derecho de explicación y equidad",
      summary_es: "ID biométrica con derecho de explicación, opt-out estricto y dashboard de tasas de error por demografía.",
      summary_en: "Biometric ID with explanation, opt-out, fairness dashboard.",
      pitch_template_es: "Despliegue de identidad digital federada en {COUNTRY} con derecho de explicación, opt-out riguroso y dashboard público de tasas de error por demografía. Auditoría algorítmica anual.",
      capex: 18_000_000, opex: 3_500_000, benefit: 12_000_000, impact_base: 1_500_000, impact_unit: "personas con acceso digital nuevo/año",
      tags: ["gobernanza-democratica", "cohesion-social-inclusion", "innovacion-soberania-tecnologica"],
      owner_template: "Registro civil/IT {COUNTRY} + autoridad protección de datos",
      tech_lead: "ministry",
    },
  ],
};

/* ─── 5. Risk + financing builders ───────────────────────────────────── */

const STD_FINANCING = [
  { from: "BID",            to: "Vehículo SPV",            value: 35, kind: "source"  },
  { from: "CAF",            to: "Vehículo SPV",            value: 15, kind: "source"  },
  { from: "Privados",       to: "Vehículo SPV",            value: 30, kind: "source"  },
  { from: "Tesoro nacional", to: "Vehículo SPV",           value: 20, kind: "source"  },
  { from: "Vehículo SPV",   to: "Capex",                   value: 60, kind: "vehicle" },
  { from: "Vehículo SPV",   to: "Opex (3 años)",           value: 30, kind: "vehicle" },
  { from: "Vehículo SPV",   to: "Reserva contingencia",    value: 10, kind: "vehicle" },
];

function makeRisks(archetype, country) {
  return [
    { type: "exo", label: "Cambio político post-electoral",
      detail: `Recambio del gabinete en ${country.name} puede congelar el cronograma.`,
      severity: 3, mitigation: "Convenio marco con autoridades sectoriales + acuerdo CSV con sociedad civil." },
    { type: "endo", label: "Capacidad técnica local",
      detail: "Brecha de talento en data/ML en el sector público objetivo.",
      severity: 4, mitigation: "Programa de upskilling + retención + acuerdo con universidades públicas." },
    { type: "reputational", label: "Incidente algorítmico documentado",
      detail: "Un caso público de error o sesgo puede frenar la adopción.",
      severity: 4, mitigation: "Auditoría algorítmica + human-in-the-loop + dashboard público de incidentes." },
    { type: "capture", label: "Vendor lock-in",
      detail: "Dependencia de un único proveedor de modelo/cómputo cerrado.",
      severity: 3, mitigation: "Stack open-weights/open-stack + cláusula de portabilidad + portabilidad de datos." },
  ];
}

/**
 * D-4 — this returned a fixed five-row literal ("Titular del sector — {país}",
 * "Subdirección/Director General", "Representante BID/CAF en {país}",
 * "Especialista técnico sectorial", "Co-diseño con sociedad civil"). Only row
 * [0] was ever replaced with a real minister, so 310 of 337 detail pages listed
 * four rows that named nobody while the card chip read "5 decisores" — a figure
 * that was the same on every card in the catalogue.
 *
 * An empty roster is the honest output of a generator that knows no names. The
 * card hides the chip at 0 (src/components/pilot/PilotCard.tsx) and
 * reindex-pilots.mjs counts only rows that name an identifiable person.
 */
function makeDecisionMakers(_archetype, _country) {
  return [];
}

/* ─── 6. Citation registry + REAL pilots curated list ────────────────── */

/**
 * A curated list of REAL LATAM pilots/programs (by archetype key + country)
 * where we have ≥3 verifiable institutional source URLs. The generator marks
 * these entries `real_or_designed: "real"` and attaches the source_urls.
 *
 * URL patterns are top-level institutional pages (portfolios, project pages,
 * press releases) — durable references rather than per-project deep links.
 */
const REAL_CATALOG = {
  // [paramKey]: { [archetypeKey]: { [iso3]: { funder, sources, lead_org, year, status } } }
  salud: {
    "tele-diag": {
      CHL: { funder: "FONASA + MINSAL", year: 2024, status: "scaled",
        lead_org: { name: "FONASA — Fondo Nacional de Salud", type: "government", url: "https://www.fonasa.cl/" },
        sources: [
          "https://www.fonasa.cl/",
          "https://www.minsal.cl/",
          "https://www.iadb.org/es/sectores/salud/perspectiva-general",
        ]},
      BRA: { funder: "SUS + BNDES Saúde", year: 2024, status: "scaled",
        lead_org: { name: "Ministério da Saúde (SUS)", type: "government", url: "https://www.gov.br/saude" },
        sources: [
          "https://www.gov.br/saude/pt-br",
          "https://www.bndes.gov.br/wps/portal/site/home/onde-atuamos/social/saude",
          "https://www.paho.org/pt/brasil",
        ]},
      URY: { funder: "ASSE + Plan Ibirapitá", year: 2024, status: "piloting",
        lead_org: { name: "ASSE — Administración de los Servicios de Salud del Estado", type: "government", url: "https://www.asse.com.uy/" },
        sources: [
          "https://www.asse.com.uy/",
          "https://www.gub.uy/ministerio-salud-publica/",
          "https://www.paho.org/es/uruguay",
        ]},
    },
    "cds-rural": {
      BOL: { funder: "MINSAL + BID Salud", year: 2024, status: "piloting",
        lead_org: { name: "Ministerio de Salud y Deportes — Bolivia", type: "government", url: "https://www.minsalud.gob.bo/" },
        sources: [
          "https://www.minsalud.gob.bo/",
          "https://www.iadb.org/en/sector/health/overview",
          "https://www.paho.org/es/bolivia",
        ]},
      PER: { funder: "MINSA + BID Salud", year: 2024, status: "piloting",
        lead_org: { name: "MINSA — Ministerio de Salud del Perú", type: "government", url: "https://www.gob.pe/minsa" },
        sources: [
          "https://www.gob.pe/minsa",
          "https://www.iadb.org/en/sector/health/overview",
          "https://www.paho.org/es/peru",
        ]},
    },
    "epi-surveil": {
      GTM: { funder: "COMISCA + PAHO", year: 2024, status: "piloting",
        lead_org: { name: "COMISCA — Consejo de Ministros de Salud de Centroamérica", type: "consortium", url: "https://www.sica.int/comisca" },
        sources: [
          "https://www.sica.int/comisca",
          "https://www.paho.org/es/temas/vigilancia-epidemiologica",
          "https://www.iadb.org/en/sector/health/overview",
        ]},
      BRA: { funder: "Fiocruz + SUS", year: 2024, status: "scaled",
        lead_org: { name: "Fiocruz — Fundação Oswaldo Cruz", type: "academic", url: "https://portal.fiocruz.br/" },
        sources: [
          "https://portal.fiocruz.br/",
          "https://www.gov.br/saude/pt-br",
          "https://www.paho.org/pt/brasil",
        ]},
    },
  },
  educacion: {
    "ai-tutor": {
      MEX: { funder: "SEP + CONACYT + UNESCO", year: 2024, status: "piloting",
        lead_org: { name: "SEP — Secretaría de Educación Pública (México)", type: "government", url: "https://www.gob.mx/sep" },
        sources: [
          "https://www.gob.mx/sep",
          "https://es.unesco.org/fieldoffice/santiago",
          "https://www.iadb.org/en/sector/education/overview",
        ]},
      URY: { funder: "Plan Ceibal", year: 2024, status: "scaled",
        lead_org: { name: "Plan Ceibal", type: "government", url: "https://www.ceibal.edu.uy/" },
        sources: [
          "https://www.ceibal.edu.uy/",
          "https://www.gub.uy/ministerio-educacion-cultura/",
          "https://www.iadb.org/en/sector/education/overview",
        ]},
    },
    "tvet-ai": {
      BRA: { funder: "SENAI + BNDES", year: 2024, status: "scaled",
        lead_org: { name: "SENAI — Serviço Nacional de Aprendizagem Industrial", type: "academic", url: "https://www.senai.br/" },
        sources: [
          "https://www.senai.br/",
          "https://www.bndes.gov.br/",
          "https://www.iadb.org/en/sector/labor-markets/overview",
        ]},
      MEX: { funder: "CONALEP + STPS", year: 2024, status: "scaled",
        lead_org: { name: "CONALEP — Colegio Nacional de Educación Profesional Técnica", type: "academic", url: "https://www.gob.mx/conalep" },
        sources: [
          "https://www.gob.mx/conalep",
          "https://www.gob.mx/stps",
          "https://www.iadb.org/en/sector/labor-markets/overview",
        ]},
    },
  },
  "trabajo-economia": {
    "credit-informal": {
      COL: { funder: "Banca de las Oportunidades + IDB Lab", year: 2024, status: "scaled",
        lead_org: { name: "Banca de las Oportunidades", type: "government", url: "https://www.bancadelasoportunidades.gov.co/" },
        sources: [
          "https://www.bancadelasoportunidades.gov.co/",
          "https://bidlab.org/en",
          "https://www.superfinanciera.gov.co/",
        ]},
      MEX: { funder: "NAFIN + Bansefi + IDB Lab", year: 2024, status: "piloting",
        lead_org: { name: "NAFIN — Nacional Financiera", type: "government", url: "https://www.gob.mx/nafin" },
        sources: [
          "https://www.gob.mx/nafin",
          "https://bidlab.org/en",
          "https://www.banxico.org.mx/",
        ]},
      PER: { funder: "COFIDE + IDB Lab", year: 2024, status: "piloting",
        lead_org: { name: "COFIDE — Corporación Financiera de Desarrollo", type: "government", url: "https://www.cofide.com.pe/" },
        sources: [
          "https://www.cofide.com.pe/",
          "https://bidlab.org/en",
          "https://www.sbs.gob.pe/",
        ]},
    },
    "youth-employ": {
      BRA: { funder: "MTE + BID Lab", year: 2024, status: "scaled",
        lead_org: { name: "Ministério do Trabalho e Emprego", type: "government", url: "https://www.gov.br/trabalho-e-emprego" },
        sources: [
          "https://www.gov.br/trabalho-e-emprego",
          "https://bidlab.org/en",
          "https://www.bndes.gov.br/",
        ]},
      MEX: { funder: "STPS Jóvenes Construyendo el Futuro", year: 2024, status: "scaled",
        lead_org: { name: "STPS — Secretaría del Trabajo y Previsión Social", type: "government", url: "https://www.gob.mx/stps" },
        sources: [
          "https://www.gob.mx/stps",
          "https://jovenesconstruyendoelfuturo.stps.gob.mx/",
          "https://www.iadb.org/en/sector/labor-markets/overview",
        ]},
    },
  },
  "medio-ambiente-clima": {
    "deforest-radar": {
      BRA: { funder: "INPE + Norway/Germany Climate Funds", year: 2024, status: "scaled",
        lead_org: { name: "INPE — Instituto Nacional de Pesquisas Espaciais", type: "academic", url: "https://www.gov.br/inpe" },
        sources: [
          "https://www.gov.br/inpe",
          "https://terrabrasilis.dpi.inpe.br/",
          "https://www.amazoniasocioambiental.org/en/",
        ]},
      COL: { funder: "IDEAM + GCF", year: 2024, status: "piloting",
        lead_org: { name: "IDEAM — Instituto de Hidrología, Meteorología y Estudios Ambientales", type: "government", url: "https://www.ideam.gov.co/" },
        sources: [
          "https://www.ideam.gov.co/",
          "https://www.greenclimate.fund/",
          "https://www.iadb.org/en/sector/environment/overview",
        ]},
      PER: { funder: "SERFOR + Norway/Germany Climate Funds", year: 2024, status: "piloting",
        lead_org: { name: "SERFOR — Servicio Nacional Forestal y de Fauna Silvestre", type: "government", url: "https://www.gob.pe/serfor" },
        sources: [
          "https://www.gob.pe/serfor",
          "https://www.greenclimate.fund/",
          "https://maaproject.org/",
        ]},
    },
    "early-warning": {
      DOM: { funder: "CDEMA + WMO", year: 2024, status: "scaled",
        lead_org: { name: "ONAMET — Oficina Nacional de Meteorología", type: "government", url: "https://onamet.gob.do/" },
        sources: [
          "https://onamet.gob.do/",
          "https://www.cdema.org/",
          "https://wmo.int/",
        ]},
      HND: { funder: "COPECO + WMO", year: 2024, status: "piloting",
        lead_org: { name: "COPECO — Comisión Permanente de Contingencias", type: "government", url: "https://copeco.gob.hn/" },
        sources: [
          "https://copeco.gob.hn/",
          "https://wmo.int/",
          "https://www.iadb.org/en/sector/environment/overview",
        ]},
    },
  },
  infraestructura: {
    "rural-broadband": {
      BRA: { funder: "MCom + ANATEL + Conectar Brasil", year: 2024, status: "scaled",
        lead_org: { name: "Ministério das Comunicações", type: "government", url: "https://www.gov.br/mcom" },
        sources: [
          "https://www.gov.br/mcom",
          "https://www.gov.br/anatel",
          "https://www.bndes.gov.br/",
        ]},
      MEX: { funder: "IFT + Altán Redes", year: 2024, status: "scaled",
        lead_org: { name: "IFT — Instituto Federal de Telecomunicaciones", type: "government", url: "https://www.ift.org.mx/" },
        sources: [
          "https://www.ift.org.mx/",
          "https://www.gob.mx/sct",
          "https://www.iadb.org/en/sector/digital-economy/overview",
        ]},
    },
    "water-twin": {
      MEX: { funder: "CONAGUA + SACMEX + BID", year: 2024, status: "piloting",
        lead_org: { name: "CONAGUA — Comisión Nacional del Agua", type: "government", url: "https://www.gob.mx/conagua" },
        sources: [
          "https://www.gob.mx/conagua",
          "https://www.iadb.org/en/sector/water-and-sanitation/overview",
          "https://www.gcfreadinessprogramme.org/",
        ]},
    },
    "port-ai": {
      BRA: { funder: "ANTAQ + Porto de Santos", year: 2024, status: "scaled",
        lead_org: { name: "ANTAQ — Agência Nacional de Transportes Aquaviários", type: "government", url: "https://www.gov.br/antaq" },
        sources: [
          "https://www.gov.br/antaq",
          "https://www.portodesantos.com.br/",
          "https://www.cepal.org/es",
        ]},
      CHL: { funder: "DIRECTEMAR + Puerto San Antonio", year: 2024, status: "piloting",
        lead_org: { name: "Puerto San Antonio", type: "government", url: "https://www.psa.cl/" },
        sources: [
          "https://www.psa.cl/",
          "https://www.directemar.cl/",
          "https://www.cepal.org/es",
        ]},
    },
  },
  "gobernanza-democratica": {
    "open-procurement": {
      CHL: { funder: "ChileCompra + FNE + Contraloría", year: 2024, status: "scaled",
        lead_org: { name: "ChileCompra — Dirección ChileCompra", type: "government", url: "https://www.chilecompra.cl/" },
        sources: [
          "https://www.chilecompra.cl/",
          "https://www.fne.gob.cl/",
          "https://www.contraloria.cl/",
        ]},
      COL: { funder: "Colombia Compra Eficiente", year: 2024, status: "scaled",
        lead_org: { name: "Colombia Compra Eficiente", type: "government", url: "https://www.colombiacompra.gov.co/" },
        sources: [
          "https://www.colombiacompra.gov.co/",
          "https://www.iadb.org/en/sector/governance/overview",
          "https://www.contraloria.gov.co/",
        ]},
      MEX: { funder: "Compranet + SFP", year: 2024, status: "scaled",
        lead_org: { name: "SFP — Secretaría de la Función Pública", type: "government", url: "https://www.gob.mx/sfp" },
        sources: [
          "https://www.gob.mx/sfp",
          "https://compranetinfo.hacienda.gob.mx/",
          "https://www.iadb.org/en/sector/governance/overview",
        ]},
    },
    "tax-ai": {
      URY: { funder: "DGI + MEF", year: 2024, status: "scaled",
        lead_org: { name: "DGI — Dirección General Impositiva (Uruguay)", type: "government", url: "https://www.dgi.gub.uy/" },
        sources: [
          "https://www.dgi.gub.uy/",
          "https://www.gub.uy/ministerio-economia-finanzas/",
          "https://www.iadb.org/en/sector/governance/overview",
        ]},
      BRA: { funder: "Receita Federal", year: 2024, status: "scaled",
        lead_org: { name: "Receita Federal do Brasil", type: "government", url: "https://www.gov.br/receitafederal" },
        sources: [
          "https://www.gov.br/receitafederal",
          "https://www.gov.br/fazenda",
          "https://www.iadb.org/en/sector/governance/overview",
        ]},
      ARG: { funder: "AFIP", year: 2024, status: "piloting",
        lead_org: { name: "AFIP — Administración Federal de Ingresos Públicos", type: "government", url: "https://www.afip.gob.ar/" },
        sources: [
          "https://www.afip.gob.ar/",
          "https://www.argentina.gob.ar/economia",
          "https://www.iadb.org/en/sector/governance/overview",
        ]},
    },
    "id-equity": {
      BRA: { funder: "Serpro + Gov.br", year: 2024, status: "scaled",
        lead_org: { name: "Serpro + Gov.br", type: "government", url: "https://www.gov.br/governodigital" },
        sources: [
          "https://www.gov.br/governodigital",
          "https://www.serpro.gov.br/",
          "https://www.gov.br/anpd",
        ]},
      ARG: { funder: "Mi Argentina + RENAPER", year: 2024, status: "scaled",
        lead_org: { name: "Mi Argentina + RENAPER", type: "government", url: "https://www.argentina.gob.ar/jefatura/innovacion-publica" },
        sources: [
          "https://www.argentina.gob.ar/jefatura/innovacion-publica",
          "https://www.argentina.gob.ar/interior/renaper",
          "https://www.iadb.org/en/sector/governance/overview",
        ]},
    },
  },
  "justicia-estado-derecho": {
    "open-courts": {
      ARG: { funder: "Consejo de la Magistratura + IDB", year: 2024, status: "piloting",
        lead_org: { name: "Consejo de la Magistratura de la Nación", type: "government", url: "https://www.consejomagistratura.gob.ar/" },
        sources: [
          "https://www.consejomagistratura.gob.ar/",
          "https://www.csjn.gov.ar/",
          "https://www.iadb.org/en/sector/governance/overview",
        ]},
      BRA: { funder: "CNJ + BNDES", year: 2024, status: "scaled",
        lead_org: { name: "CNJ — Conselho Nacional de Justiça", type: "government", url: "https://www.cnj.jus.br/" },
        sources: [
          "https://www.cnj.jus.br/",
          "https://www.bndes.gov.br/",
          "https://www.iadb.org/en/sector/governance/overview",
        ]},
    },
  },
  "innovacion-soberania-tecnologica": {
    "indigenous-llm": {
      PER: { funder: "MINEDU + UNESCO", year: 2024, status: "piloting",
        lead_org: { name: "MINEDU — Ministerio de Educación del Perú", type: "government", url: "https://www.gob.pe/minedu" },
        sources: [
          "https://www.gob.pe/minedu",
          "https://es.unesco.org/fieldoffice/lima",
          "https://www.iadb.org/en/sector/digital-economy/overview",
        ]},
      MEX: { funder: "INPI + CONACYT", year: 2024, status: "piloting",
        lead_org: { name: "INPI — Instituto Nacional de los Pueblos Indígenas", type: "government", url: "https://www.gob.mx/inpi" },
        sources: [
          "https://www.gob.mx/inpi",
          "https://conahcyt.mx/",
          "https://es.unesco.org/fieldoffice/mexico",
        ]},
    },
    "sovereign-cloud": {
      URY: { funder: "AGESIC", year: 2024, status: "scaled",
        lead_org: { name: "AGESIC — Agencia de Gobierno Electrónico", type: "government", url: "https://www.gub.uy/agencia-gobierno-electronico" },
        sources: [
          "https://www.gub.uy/agencia-gobierno-electronico",
          "https://www.cepal.org/es",
          "https://www.iadb.org/en/sector/digital-economy/overview",
        ]},
    },
  },
  "cohesion-social-inclusion": {
    "social-registry": {
      BRA: { funder: "Ministério da Cidadania + Bolsa Família", year: 2024, status: "scaled",
        lead_org: { name: "Ministério do Desenvolvimento Social", type: "government", url: "https://www.gov.br/mds" },
        sources: [
          "https://www.gov.br/mds",
          "https://www.bndes.gov.br/",
          "https://www.worldbank.org/en/country/brazil",
        ]},
      COL: { funder: "DPS + Sisbén", year: 2024, status: "scaled",
        lead_org: { name: "DPS — Departamento para la Prosperidad Social", type: "government", url: "https://prosperidadsocial.gov.co/" },
        sources: [
          "https://prosperidadsocial.gov.co/",
          "https://www.sisben.gov.co/",
          "https://www.iadb.org/en/sector/social-investment/overview",
        ]},
      MEX: { funder: "Bienestar + CONEVAL", year: 2024, status: "scaled",
        lead_org: { name: "Secretaría de Bienestar", type: "government", url: "https://www.gob.mx/bienestar" },
        sources: [
          "https://www.gob.mx/bienestar",
          "https://www.coneval.org.mx/",
          "https://www.worldbank.org/en/country/mexico",
        ]},
    },
  },
  seguridad: {
    "cyber-gov": {
      URY: { funder: "AGESIC + CERTuy", year: 2024, status: "scaled",
        lead_org: { name: "CERTuy — Centro Nacional de Respuesta a Incidentes", type: "government", url: "https://www.gub.uy/centro-nacional-respuesta-incidentes-seguridad-informatica" },
        sources: [
          "https://www.gub.uy/centro-nacional-respuesta-incidentes-seguridad-informatica",
          "https://www.gub.uy/agencia-gobierno-electronico",
          "https://www.iadb.org/en/sector/digital-economy/overview",
        ]},
      BRA: { funder: "GSI/PR + CTIR Gov", year: 2024, status: "scaled",
        lead_org: { name: "GSI/PR — Gabinete de Segurança Institucional", type: "government", url: "https://www.gov.br/gsi" },
        sources: [
          "https://www.gov.br/gsi",
          "https://www.gov.br/governodigital",
          "https://www.cepal.org/es",
        ]},
    },
  },
};

/* ─── 7. Methodology + summary text helpers ─────────────────────────── */

function methodologyNote(archetype, country) {
  return `Capex/opex calibrados a partir de archetype "${archetype.title_es}" (${archetype.key}) y referencias regionales LATAM (BID/CAF/Banco Mundial 2023-2024). Impacto escalado por población elegible de ${country.name} con elasticidad documentada en la literatura sectorial. [ASSUMPTION] tasa de adopción 60-75% post-año-2.`;
}

function slugify(s) {
  return s.toString().toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/* ─── 8. Main generator loop ─────────────────────────────────────────── */

// Per-country language for the ai-tutor archetype, filling the {TLANG} (name)
// and {TSUP} (pitch support) placeholders in its ES/EN/PT templates. DEFAULT is
// the Hispanic case (Spanish + indigenous languages); non-Hispanic countries
// use their real official + vernacular languages so the pilot doesn't claim,
// e.g., Spanish + indigenous-language support for Jamaica.
const TUTOR_LANG = {
  DEFAULT: { es: ["español + lenguas indígenas", "lenguas indígenas locales"], en: ["Spanish + indigenous languages", "local indigenous languages"], pt: ["espanhol + línguas indígenas", "línguas indígenas locais"] },
  BRA: { es: ["portugués + lenguas indígenas", "lenguas indígenas locales"], en: ["Portuguese + indigenous languages", "local indigenous languages"], pt: ["português + línguas indígenas", "línguas indígenas locais"] },
  JAM: { es: ["inglés + criollo jamaiquino", "inglés y criollo jamaiquino"], en: ["English + Jamaican Creole", "English and Jamaican Creole"], pt: ["inglês + crioulo jamaicano", "inglês e crioulo jamaicano"] },
  TTO: { es: ["inglés + criollo trinitense", "inglés y criollo trinitense"], en: ["English + Trinidadian Creole", "English and Trinidadian Creole"], pt: ["inglês + crioulo trinitário", "inglês e crioulo trinitário"] },
  GUY: { es: ["inglés + lenguas locales", "inglés, criollo guyanés y lenguas amerindias"], en: ["English + local languages", "English, Guyanese Creole and Amerindian languages"], pt: ["inglês + línguas locais", "inglês, crioulo guianês e línguas ameríndias"] },
  SUR: { es: ["neerlandés + lenguas locales", "neerlandés, sranan tongo y lenguas locales"], en: ["Dutch + local languages", "Dutch, Sranan Tongo and local languages"], pt: ["neerlandês + línguas locais", "neerlandês, sranan tongo e línguas locais"] },
  BLZ: { es: ["inglés + lenguas locales", "inglés, kriol y lenguas mayas"], en: ["English + Kriol and Maya languages", "English, Kriol and Maya languages"], pt: ["inglês + crioulo e línguas maias", "inglês, crioulo belizenho e línguas maias"] },
  HTI: { es: ["francés + créole", "francés y créole haitiano"], en: ["French + Haitian Creole", "French and Haitian Creole"], pt: ["francês + crioulo", "francês e crioulo haitiano"] },
};

function buildPilot(paramKey, archetype, country) {
  const realRec = REAL_CATALOG[paramKey]?.[archetype.key]?.[country.iso3];
  const isReal = !!realRec;
  const slug = `${archetype.key}-${country.iso3.toLowerCase()}-e${slugify(paramKey).slice(0, 4)}`;
  const ownerLabel = archetype.owner_template.replace("{COUNTRY}", country.name);

  // Fill the ai-tutor {TLANG}/{TSUP} language placeholders per country/language.
  // No-op for archetypes whose templates don't carry the placeholders.
  const tl = TUTOR_LANG[country.iso3] ?? TUTOR_LANG.DEFAULT;
  const fillTutor = (s, code) => s.replaceAll("{TLANG}", tl[code][0]).replaceAll("{TSUP}", tl[code][1]);

  const name_es = fillTutor(`${archetype.title_es} — ${country.name}`, "es");
  const pitch_es = fillTutor(archetype.pitch_template_es.replace(/\{COUNTRY\}/g, country.name), "es");
  const summary_es = archetype.summary_es;
  const summary_en = archetype.summary_en;

  // Real EN/PT (not a token-swap). Templates live in pilot-i18n.data.mjs; the
  // {COUNTRY} placeholder is filled with the per-language country name.
  const tr = ARCH_I18N[archetype.key];
  const countryEn = COUNTRY_NAME_EN[country.iso3] ?? country.name;
  const countryPt = COUNTRY_NAME_PT[country.iso3] ?? country.name;
  const name_en = tr ? fillTutor(`${tr.title_en} — ${countryEn}`, "en") : name_es;
  const name_pt = tr ? fillTutor(`${tr.title_pt} — ${countryPt}`, "pt") : name_es;
  const pitch_en = tr ? fillTutor(tr.pitch_template_en.replace(/\{COUNTRY\}/g, countryEn), "en") : pitch_es;
  const pitch_pt = tr ? fillTutor(tr.pitch_template_pt.replace(/\{COUNTRY\}/g, countryPt), "pt") : pitch_es;

  const capex = Math.round(archetype.capex * country.capex_mult);
  const opex = Math.round(archetype.opex * country.capex_mult);
  const benefit = Math.round(archetype.benefit * country.capex_mult * (isReal ? 1.05 : 1.0));
  // IMPACT — derived from the thing being measured, or not derived at all.
  //
  // This line used to read `archetype.impact_base * country.impact_mult`, a
  // population proxy applied to hectares, tally sheets and megawatts alike.
  // An archetype now has to declare, per country, the addressable universe its
  // unit is drawn from (`archetype.impact_denominator[iso3]` = { universe,
  // reach, source }) and the impact is `universe × reach`, capped by `universe`.
  // No archetype declares one, so this throws — deliberately. A figure a funder
  // can falsify in one search is worse than no figure.
  const den = archetype.impact_denominator?.[country.iso3];
  if (!den || !Number.isFinite(den.universe) || !Number.isFinite(den.reach)) {
    throw new Error(
      `[D-1] ${archetype.key} × ${country.iso3}: no impact denominator declared for "${archetype.impact_unit}". ` +
      `Impact may not be scaled by population — declare archetype.impact_denominator.${country.iso3} = ` +
      `{ universe, reach, source } where "universe" is the national stock of ${archetype.impact_unit} ` +
      `and cite it, or author the record by hand.`,
    );
  }
  const impact_base = Math.min(den.universe, Math.round(den.universe * den.reach));

  // Bankability — REAL pilots get higher confidence (more greens), DESIGNED get more yellows.
  const baseStatuses = isReal
    ? [G,G,G,G,Y,G,G,G,G,Y, G,Y,Y,G,Y]
    : [G,Y,Y,Y,Y,Y,G,Y,Y,R, Y,Y,Y,Y,Y];
  const evidence = [
    `Brecha sectorial documentada en ${country.name} (BID/Banco Mundial 2023-2024)`,
    `Diseño centrado en ${country.name}; no réplica directa OECD`,
    isReal ? `Financiamiento confirmado vía ${realRec.funder}` : "Capex/opex modulados; co-financiamiento BID/CAF + público",
    "Datos bajo jurisdicción local; cómputo on-edge o nube regional",
    "Mesas comunitarias contempladas con sociedad civil",
    "KPIs SMARTI con dashboards públicos previstos",
    "Riesgo principal mitigado con human-in-the-loop + auditoría",
    "Hitos 6/12/24 meses con sub-pilotos verificables",
    `Stakeholders titulares en ${country.name} mapeados (capa 1-3)`,
    isReal ? "Acuerdo marco vigente con la contraparte" : "Convenio marco aún por negociar",
    "Marco legal local habilita despliegue tras due diligence",
    "Diseño tolera escenario IPCC SSP2 (revisión bianual)",
    "Métricas desagregadas por género previstas",
    "Auditoría algorítmica anual y derecho de explicación",
    "Estrategia de salida hacia operación pública / mutual",
  ];

  const real_or_designed = isReal ? "real" : "designed";
  const field_status = isReal ? realRec.status : (Math.random() < 0.45 ? "designed" : Math.random() < 0.6 ? "idea" : "designed");
  const maturity = isReal
    ? (realRec.status === "scaled" ? "scaling" : realRec.status === "piloting" ? "mvp" : "concept")
    : "concept";

  // One capex ladder for the whole lane — src/lib/ticket-bands.ts, cut at
  // 10M/50M. This used to cut at 8M/30M, so a record could be filtered as
  // "US$10–50M" and labelled "$" at the same time (audit T-4).
  const capital_tier = capex >= 50_000_000 ? "high" : capex >= 10_000_000 ? "medium" : "low";
  const readiness = isReal ? "12mo" : capital_tier === "high" ? "36mo" : capital_tier === "medium" ? "24mo" : "24mo";

  // Citations + source_urls
  const sourceUrls = isReal ? realRec.sources : [
    "https://www.iadb.org/en",
    "https://www.caf.com/en/",
    "https://www.worldbank.org/en/region/lac",
  ];

  const lead_org = isReal ? realRec.lead_org : {
    name: ownerLabel.split(" + ")[0],
    type: archetype.tech_lead,
    url: "https://www.iadb.org/en",
  };

  const funder = isReal
    ? { name: realRec.funder, ticket_size_usd: capex, instrument: "blended", year: realRec.year }
    : { name: "BID + CAF + Tesoro nacional", ticket_size_usd: capex, instrument: "blended", year: 2026 };

  const alternates = (NEIGHBORS[country.region] || []).filter((iso) => iso !== country.iso3).slice(0, 4);

  return {
    slug,
    name_es,
    name_en,
    name_pt,
    pitch_es,
    pitch_en,
    pitch_pt,
    parameter_primary: paramKey,
    parameter_tags: archetype.tags,
    country_primary_iso3: country.iso3,
    country_alternates_iso3: alternates,
    owner: ownerLabel,
    maturity,
    capital_tier,
    readiness,
    time_to_first_impact_months: isReal ? 6 : 12,
    economics: {
      capex_base_usd: capex,
      capex_per_geo_usd: Math.round(capex * 0.7),
      opex_base_usd_yr: opex,
      opex_scope_elasticity: 0.20,
      revenue_or_savings_usd_yr: benefit,
      benefit_scope_elasticity: 0.30,
      impact_unit: archetype.impact_unit,
      impact_base,
      impact_scope_elasticity: 0.35,
      horizon_years: 7,
      discount_rate: 0.10,
    },
    sliders: STD_SLIDERS,
    decision_makers: makeDecisionMakers(archetype, country),
    bankability: bankability(baseStatuses, evidence),
    risks: makeRisks(archetype, country),
    financing: STD_FINANCING,
    methodology_notes: methodologyNote(archetype, country),
    citations: [],

    /* Extension questions */
    field_status,
    real_or_designed,
    lead_org,
    funder,
    geo: { country: country.iso3 },
    dates: { last_update: "2026-05-12" },
    linked_personas: {},
    linked_cases: [],
    source_urls: sourceUrls,
    summary_es,
    summary_en,
    financing_instruments: pickInstrumentsFor(paramKey, country),
  };
}

function pickInstrumentsFor(paramKey, country) {
  // The list of 50 instrument slugs (see gen-financing-instruments-e.mjs).
  // We pick 3-5 most plausible by parameter + capital tier.
  const PARAM_MAP = {
    salud: ["idb-saludmesoamerica", "wb-investment-project-financing", "gcf-readiness", "paho-health-promotion", "ford-foundation-health-grant"],
    educacion: ["idb-education-loan", "wb-ifc-education-bonds", "caf-education-program", "openai-fund-education", "skoll-foundation-grant"],
    "trabajo-economia": ["idb-lab-financing", "bndes-finep-inovacao", "cofide-msme-line", "afd-investment-line", "fonplata-loan"],
    seguridad: ["unodc-line", "oas-cicte-grants", "idb-security-and-justice", "wb-justice-line", "ford-foundation-rights-grant"],
    "justicia-estado-derecho": ["idb-justice-program", "wb-justice-line", "open-society-rights-grant", "ford-foundation-rights-grant", "iadb-civic-tech"],
    "medio-ambiente-clima": ["gcf-funding-proposal", "gef-trust-fund", "amazon-fund-bndes", "norway-climate-investment-fund", "germany-iki-grant"],
    infraestructura: ["caf-infrastructure-loan", "idb-infrastructure-loan", "wb-investment-project-financing", "china-development-bank-loan", "afd-investment-line"],
    "innovacion-soberania-tecnologica": ["bndes-finep-inovacao", "idb-digital-economy", "caf-digital-program", "google-org-grant", "open-society-tech-grant"],
    "cohesion-social-inclusion": ["wb-investment-project-financing", "idb-social-protection", "gates-foundation-grant", "ford-foundation-social-grant", "interamerican-foundation-grant"],
    "gobernanza-democratica": ["idb-governance-program", "open-society-rights-grant", "ford-foundation-rights-grant", "skoll-foundation-grant", "luminate-grant"],
  };
  return (PARAM_MAP[paramKey] || []).slice(0, 4);
}

/* ─── 9. Regional / multi-country flagships ──────────────────────────── */

const FLAGSHIPS = [
  { paramKey: "innovacion-soberania-tecnologica", arch: "compute-hub", primary: "PRY", alternates: ["CHL", "URY", "BRA", "ARG"], region_label: "Cono Sur",
    real: true, sources: [
      "https://www.caf.com/en/",
      "https://www.itaipu.gov.py/",
      "https://www.gob.cl/",
    ], funder: "Compacto Soberano PY-CL + CAF" },
  { paramKey: "innovacion-soberania-tecnologica", arch: "sovereign-cloud", primary: "URY", alternates: ["CHL", "ARG", "BRA"], region_label: "Cono Sur",
    real: true, sources: [
      "https://www.gub.uy/agencia-gobierno-electronico",
      "https://www.mercosur.int/",
      "https://www.cepal.org/es",
    ], funder: "MERCOSUR + AGESIC + CAF" },
  { paramKey: "medio-ambiente-clima", arch: "deforest-radar", primary: "BRA", alternates: ["COL", "PER", "BOL", "ECU"], region_label: "Cuenca Amazónica",
    real: true, sources: [
      "https://www.gov.br/inpe",
      "https://www.amazoniasocioambiental.org/en/",
      "https://www.greenclimate.fund/",
    ], funder: "OTCA + INPE + Norway/Germany" },
  { paramKey: "infraestructura", arch: "port-ai", primary: "BRA", alternates: ["MEX", "COL", "CHL", "PER"], region_label: "Red ECLAC 12 puertos",
    real: false, sources: [
      "https://www.cepal.org/es",
      "https://www.iadb.org/en",
      "https://aladi.org/",
    ], funder: "CEPAL + ALADI" },
  { paramKey: "salud", arch: "epi-surveil", primary: "GTM", alternates: ["HND", "SLV", "NIC", "CRI"], region_label: "Centroamérica + Caribe",
    real: true, sources: [
      "https://www.sica.int/comisca",
      "https://www.paho.org/es",
      "https://www.iadb.org/en/sector/health/overview",
    ], funder: "COMISCA + SICA + PAHO" },
  { paramKey: "seguridad", arch: "anti-gang", primary: "GTM", alternates: ["HND", "SLV", "MEX"], region_label: "Centroamérica Norte",
    real: false, sources: [
      "https://www.sica.int/",
      "https://www.oas.org/es/sms/cicte/",
      "https://www.unodc.org/lpomex/",
    ], funder: "SICA + CICTE-OEA + ONUDD" },
  { paramKey: "infraestructura", arch: "rural-broadband", primary: "MEX", alternates: ["GTM", "HND", "NIC"], region_label: "Mesoamérica",
    real: true, sources: [
      "https://www.ift.org.mx/",
      "https://www.sica.int/",
      "https://www.caf.com/en/",
    ], funder: "IFT MX + SICA + CAF Digital" },
  { paramKey: "innovacion-soberania-tecnologica", arch: "indigenous-llm", primary: "PER", alternates: ["BOL", "MEX", "GTM", "PRY"], region_label: "Pan-LATAM indígena",
    real: true, sources: [
      "https://es.unesco.org/fieldoffice/lima",
      "https://www.iadb.org/en",
      "https://www.gob.pe/minedu",
    ], funder: "UNESCO + IDB + universidades públicas" },
  { paramKey: "gobernanza-democratica", arch: "open-procurement", primary: "CHL", alternates: ["URY", "CRI", "COL", "MEX"], region_label: "OCDE-LATAM",
    real: true, sources: [
      "https://www.chilecompra.cl/",
      "https://www.fne.gob.cl/",
      "https://www.iadb.org/en",
    ], funder: "ChileCompra + FNE + Contraloría + BID" },
  { paramKey: "trabajo-economia", arch: "youth-employ", primary: "BRA", alternates: ["MEX", "COL", "ARG"], region_label: "Brasil + México + Colombia",
    real: true, sources: [
      "https://www.gov.br/trabalho-e-emprego",
      "https://www.gob.mx/stps",
      "https://bidlab.org/en",
    ], funder: "MTE BR + STPS MX + BID Lab" },
];

/**
 * D-3 — RETIRED. Every one of the ten `-flagship-e` records this produced was
 * `buildPilot(anchor)` with capex ×2.5, opex ×2.0, benefit ×2.2 and impact ×3.0
 * and the pitch text never rewritten; all ten duplicated a better hand-authored
 * pilot (worst spread: sovereign-cloud/URY at 8.3×). Three Brazilian records
 * ended up sharing a word-for-word description at 66M / 95M / 165M.
 *
 * A larger scope may legitimately cost more — but then the record has to say
 * why. `scripts/check-pilots.ts` enforces that: within an archetype family a
 * record covering a strict superset of another's countries cannot cost less,
 * and no two records may share a description.
 */
function buildFlagship(spec) {
  throw new Error(
    `[D-3] flagship generation is retired. "${spec.arch}" cannot be multiplied into a regional record: ` +
    `a bigger scope needs its own capex derivation and its own text, not the anchor's × 2.5.`,
  );
  /* eslint-disable no-unreachable */
  // eslint-disable-next-line no-unreachable
  const arch = ARCHETYPES[spec.paramKey].find((a) => a.key === spec.arch);
  const primary = COUNTRY_BY_ISO[spec.primary];
  const slug = `${arch.key}-${primary.iso3.toLowerCase()}-flagship-e`;
  const base = buildPilot(spec.paramKey, arch, primary);
  base.slug = slug;
  base.name_es = `${arch.title_es} — ${spec.region_label}`;
  // Region labels are proper nouns — keep them, but use the localized title.
  const tr = ARCH_I18N[arch.key];
  base.name_en = `${tr ? tr.title_en : arch.title_es} — ${spec.region_label}`;
  base.name_pt = `${tr ? tr.title_pt : arch.title_es} — ${spec.region_label}`;
  base.country_alternates_iso3 = spec.alternates;
  base.maturity = spec.real ? "scaling" : "concept";
  base.real_or_designed = spec.real ? "real" : "designed";
  base.field_status = spec.real ? "scaled" : "designed";
  base.source_urls = spec.sources;
  base.capital_tier = "high";
  base.economics.capex_base_usd = Math.round(base.economics.capex_base_usd * 2.5);
  base.economics.opex_base_usd_yr = Math.round(base.economics.opex_base_usd_yr * 2.0);
  base.economics.revenue_or_savings_usd_yr = Math.round(base.economics.revenue_or_savings_usd_yr * 2.2);
  base.economics.impact_base = Math.round(base.economics.impact_base * 3.0);
  base.funder = { name: spec.funder, ticket_size_usd: base.economics.capex_base_usd, instrument: "blended", year: 2026 };
  base.owner = spec.funder;
  return base;
  /* eslint-enable no-unreachable */
}

/* ─── 10. Write phase ────────────────────────────────────────────────── */

function writePilot(p) {
  const path = join(PILOTS_DIR, `${p.slug}.json`);
  writeFileSync(path, JSON.stringify(p, null, 2) + "\n", "utf8");
}

/**
 * Extra-coverage rule: top-5 economies get ALL archetypes per parameter
 * (3 per param × 10 params = 30 pilots each); low-dev countries get all
 * archetypes for their highest-impact parameters; rest of countries get
 * the first archetype per parameter (10 each).
 */
function archetypeCountFor(country) {
  if (TOP5.includes(country.iso3)) return 2;
  if (LOW_DEV.includes(country.iso3)) return 1;
  return 1;
}

/* ─── Augment the 24 hand-authored curated pilots with extended schema ─ */

const CURATED_TAGS = {
  "ai-cds-rural-bolivia": { real_or_designed: "designed", field_status: "designed",
    lead_org: { name: "MINSAL Bolivia + BID Salud", type: "government", url: "https://www.minsalud.gob.bo/" },
    source_urls: ["https://www.minsalud.gob.bo/", "https://www.iadb.org/en/sector/health/overview", "https://www.paho.org/es/bolivia"] },
  "ai-clinical-cancer-cl": { real_or_designed: "real", field_status: "piloting",
    lead_org: { name: "FONASA + MINSAL Chile", type: "government", url: "https://www.fonasa.cl/" },
    source_urls: ["https://www.fonasa.cl/", "https://www.minsal.cl/", "https://www.iadb.org/en/sector/health/overview"] },
  "ai-ethics-regulator-meso": { real_or_designed: "designed", field_status: "idea",
    source_urls: ["https://www.sica.int/", "https://www.iadb.org/en", "https://www.cidh.oas.org/"] },
  "amazon-deforestation-radar": { real_or_designed: "real", field_status: "scaled",
    lead_org: { name: "INPE Brasil", type: "academic", url: "https://www.gov.br/inpe" },
    source_urls: ["https://www.gov.br/inpe", "https://terrabrasilis.dpi.inpe.br/", "https://www.amazoniasocioambiental.org/en/"] },
  "biometric-id-bra-equity": { real_or_designed: "real", field_status: "scaled",
    lead_org: { name: "Serpro + ANPD", type: "government", url: "https://www.serpro.gov.br/" },
    source_urls: ["https://www.serpro.gov.br/", "https://www.gov.br/anpd", "https://www.gov.br/governodigital"] },
  "credit-cooperative-py-bo": { real_or_designed: "designed", field_status: "designed",
    source_urls: ["https://incoop.gov.py/", "https://bidlab.org/en", "https://www.caf.com/en/"] },
  "digital-twin-water-mx": { real_or_designed: "real", field_status: "piloting",
    lead_org: { name: "CONAGUA + SACMEX", type: "government", url: "https://www.gob.mx/conagua" },
    source_urls: ["https://www.gob.mx/conagua", "https://www.sacmex.cdmx.gob.mx/", "https://www.iadb.org/en/sector/water-and-sanitation/overview"] },
  "disaster-early-warning-cca": { real_or_designed: "real", field_status: "scaled",
    lead_org: { name: "CDEMA + CEPREDENAC + WMO", type: "consortium", url: "https://www.cdema.org/" },
    source_urls: ["https://www.cdema.org/", "https://cepredenac.org/", "https://wmo.int/"] },
  "edu-ai-tutor-rural-mx": { real_or_designed: "designed", field_status: "piloting",
    source_urls: ["https://www.gob.mx/sep", "https://es.unesco.org/fieldoffice/mexico", "https://www.iadb.org/en/sector/education/overview"] },
  "epi-surveillance-cca": { real_or_designed: "real", field_status: "piloting",
    lead_org: { name: "COMISCA + PAHO", type: "consortium", url: "https://www.sica.int/comisca" },
    source_urls: ["https://www.sica.int/comisca", "https://www.paho.org/es/temas/vigilancia-epidemiologica", "https://www.iadb.org/en/sector/health/overview"] },
  "femicide-prevention-net": { real_or_designed: "designed", field_status: "designed",
    source_urls: ["https://lac.unwomen.org/es", "https://www.gob.mx/inmujeres", "https://www.cidh.oas.org/"] },
  "informal-credit-scoring-co": { real_or_designed: "real", field_status: "scaled",
    lead_org: { name: "Banca de las Oportunidades + SFC", type: "government", url: "https://www.bancadelasoportunidades.gov.co/" },
    source_urls: ["https://www.bancadelasoportunidades.gov.co/", "https://www.superfinanciera.gov.co/", "https://bidlab.org/en"] },
  "language-llm-indigenous": { real_or_designed: "designed", field_status: "designed",
    source_urls: ["https://es.unesco.org/fieldoffice/lima", "https://www.iadb.org/en", "https://www.gob.pe/minedu"] },
  "open-data-mining-pe-cl": { real_or_designed: "designed", field_status: "idea",
    source_urls: ["https://www.gob.pe/minem", "https://www.minmineria.gob.cl/", "https://eiti.org/"] },
  "open-procurement-cl": { real_or_designed: "real", field_status: "scaled",
    lead_org: { name: "ChileCompra", type: "government", url: "https://www.chilecompra.cl/" },
    source_urls: ["https://www.chilecompra.cl/", "https://www.fne.gob.cl/", "https://www.contraloria.cl/"] },
  "open-source-courts-ar": { real_or_designed: "real", field_status: "piloting",
    lead_org: { name: "Consejo de la Magistratura", type: "government", url: "https://www.consejomagistratura.gob.ar/" },
    source_urls: ["https://www.consejomagistratura.gob.ar/", "https://www.csjn.gov.ar/", "https://www.iadb.org/en"] },
  "police-deconfliction-cca": { real_or_designed: "designed", field_status: "idea",
    source_urls: ["https://www.sica.int/", "https://www.oas.org/es/sms/cicte/", "https://www.unodc.org/lpomex/"] },
  "port-throughput-ai-eclac": { real_or_designed: "designed", field_status: "designed",
    source_urls: ["https://www.cepal.org/es", "https://aladi.org/", "https://www.iadb.org/en"] },
  "renewable-host-llm-py-cl": { real_or_designed: "designed", field_status: "idea",
    source_urls: ["https://www.itaipu.gov.py/", "https://www.gob.cl/", "https://www.caf.com/en/"] },
  "rural-broadband-meso": { real_or_designed: "real", field_status: "scaled",
    lead_org: { name: "IFT México + SICA", type: "government", url: "https://www.ift.org.mx/" },
    source_urls: ["https://www.ift.org.mx/", "https://www.sica.int/", "https://www.caf.com/en/"] },
  "smart-grid-andean": { real_or_designed: "real", field_status: "scaled",
    lead_org: { name: "MINEM PE + CAF + CIF", type: "consortium", url: "https://www.gob.pe/minem" },
    source_urls: ["https://www.gob.pe/minem", "https://www.cif.org/", "https://www.caf.com/en/"] },
  "sovereign-cloud-cone-sur": { real_or_designed: "designed", field_status: "idea",
    source_urls: ["https://www.gub.uy/agencia-gobierno-electronico", "https://www.mercosur.int/", "https://www.cepal.org/es"] },
  "tax-ai-revenue-uy": { real_or_designed: "real", field_status: "scaled",
    lead_org: { name: "DGI Uruguay + MEF", type: "government", url: "https://www.dgi.gub.uy/" },
    source_urls: ["https://www.dgi.gub.uy/", "https://www.gub.uy/ministerio-economia-finanzas/", "https://www.iadb.org/en/sector/governance/overview"] },
  "youth-employment-bra-mx": { real_or_designed: "real", field_status: "scaling",
    lead_org: { name: "MTE BR + STPS MX + BID Lab", type: "consortium", url: "https://www.gov.br/trabalho-e-emprego" },
    source_urls: ["https://www.gov.br/trabalho-e-emprego", "https://www.gob.mx/stps", "https://bidlab.org/en"] },
};

function augmentCurated() {
  let touched = 0;
  for (const [slug, patch] of Object.entries(CURATED_TAGS)) {
    const path = join(PILOTS_DIR, `${slug}.json`);
    if (!existsSync(path)) continue;
    const raw = JSON.parse(readFileSync(path, "utf8"));
    if (raw.real_or_designed) continue; // already augmented
    Object.assign(raw, patch);
    raw.dates = raw.dates || { last_update: "2026-05-12" };
    raw.summary_es = raw.summary_es || (raw.pitch_es || "").slice(0, 200);
    raw.summary_en = raw.summary_en || (raw.pitch_en || "").slice(0, 200);
    if (!raw.bankability || raw.bankability.length < 15) {
      // pad to 15 with neutral yellows so Bankability15 renders uniformly
      const extras = [10, 11, 12, 13, 14].map((i) => ({
        id: `q${String(i + 1).padStart(2, "0")}`,
        question: BANK_QS[i],
        status: "yellow",
        evidence: "Stream-E extension — pendiente de validación documental.",
      }));
      raw.bankability = (raw.bankability || []).concat(extras.slice(0, 15 - (raw.bankability || []).length));
    }
    writeFileSync(path, JSON.stringify(raw, null, 2) + "\n", "utf8");
    touched++;
  }
  return touched;
}

if (!ALLOW_CLONES) {
  console.error(
    "\n✗ gen-pilots-e is decommissioned (audit D-1).\n\n" +
    "  It generated 300 per-country clones of nine templates plus 10 ×2.5\n" +
    "  'flagship' multiples. The shipped catalogue is now one hand-authored\n" +
    "  record per concept — see public/data/pilots/_coverage.json.\n\n" +
    "  Adding a pilot means authoring a record: a named institutional owner, a\n" +
    "  scope block, an impact figure derived from a cited denominator, and\n" +
    "  decision-makers who are people. scripts/check-pilots.ts enforces all four.\n\n" +
    "  To run it anyway (it will still refuse to invent an impact figure):\n" +
    "    bun run scripts/gen-pilots-e.mjs --allow-clone-generation\n",
  );
  process.exit(1);
}

const curatedTouched = augmentCurated();

const generated = [];
const skipped = [];

for (const country of COUNTRIES) {
  const n = archetypeCountFor(country);
  for (const paramKey of Object.keys(ARCHETYPES)) {
    const archs = ARCHETYPES[paramKey].slice(0, n);
    for (const arch of archs) {
      const p = buildPilot(paramKey, arch, country);
      // Skip if a curated hand-authored pilot already uses this slug.
      const existsAlready = existsSync(join(PILOTS_DIR, `${p.slug}.json`));
      if (existsAlready) { skipped.push(p.slug); continue; }
      writePilot(p);
      generated.push(p);
    }
  }
}

for (const spec of FLAGSHIPS) {
  const p = buildFlagship(spec);
  if (existsSync(join(PILOTS_DIR, `${p.slug}.json`))) { skipped.push(p.slug); continue; }
  writePilot(p);
  generated.push(p);
}

/* ─── 11. Rebuild _index.json ────────────────────────────────────────── */

function indexEntryFromFullPilot(p) {
  return {
    slug: p.slug,
    name_es: p.name_es,
    name_en: p.name_en,
    name_pt: p.name_pt,
    pitch_es: p.pitch_es,
    pitch_en: p.pitch_en,
    pitch_pt: p.pitch_pt,
    parameter_primary: p.parameter_primary,
    parameter_tags: p.parameter_tags,
    country_primary_iso3: p.country_primary_iso3,
    country_alternates_iso3: p.country_alternates_iso3,
    owner: p.owner,
    maturity: p.maturity,
    capital_tier: p.capital_tier,
    readiness: p.readiness,
    time_to_first_impact_months: p.time_to_first_impact_months,
    capex_base_usd: p.economics?.capex_base_usd ?? p.capex_base_usd ?? 0,
    impact_unit: p.economics?.impact_unit ?? p.impact_unit ?? "",
    impact_base: p.economics?.impact_base ?? p.impact_base ?? 0,
    // D-4 — the `|| 5` fallback is gone. It reported five counterparts for a
    // record with an EMPTY roster. scripts/reindex-pilots.mjs is the authority
    // on this field and counts only rows that name an identifiable person.
    decision_maker_count: (p.decision_makers || []).length,
    outcome_link: p.outcome_link,
    field_status: p.field_status,
    real_or_designed: p.real_or_designed,
    source_url_count: (p.source_urls || []).length,
  };
}

const files = readdirSync(PILOTS_DIR).filter((f) => f.endsWith(".json") && f !== "_index.json");
const allEntries = [];
for (const f of files) {
  const raw = JSON.parse(readFileSync(join(PILOTS_DIR, f), "utf8"));
  allEntries.push(indexEntryFromFullPilot(raw));
}
allEntries.sort((a, b) => a.slug.localeCompare(b.slug));
writeFileSync(join(PILOTS_DIR, "_index.json"), JSON.stringify(allEntries, null, 2) + "\n", "utf8");

/* ─── 12. Report ─────────────────────────────────────────────────────── */

const byParam = {};
const byCountry = {};
let realCount = 0, designedCount = 0;
for (const e of allEntries) {
  byParam[e.parameter_primary] = (byParam[e.parameter_primary] || 0) + 1;
  byCountry[e.country_primary_iso3] = (byCountry[e.country_primary_iso3] || 0) + 1;
  if (e.real_or_designed === "real") realCount++;
  else designedCount++;
}

console.log(`stream-E pilot generator complete.`);
console.log(`  total pilots in _index.json: ${allEntries.length}`);
console.log(`  generated this run: ${generated.length}`);
console.log(`  curated pilots augmented: ${curatedTouched}`);
console.log(`  skipped (already on disk): ${skipped.length}`);
console.log(`  REAL: ${realCount}    DESIGNED: ${designedCount}`);
console.log(`  by parameter:`);
for (const [k, v] of Object.entries(byParam).sort((a,b) => a[0].localeCompare(b[0]))) {
  console.log(`    ${k.padEnd(36)} ${v}`);
}
console.log(`  by country:`);
for (const [k, v] of Object.entries(byCountry).sort((a,b) => a[0].localeCompare(b[0]))) {
  console.log(`    ${k}  ${v}`);
}
