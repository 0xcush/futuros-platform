/**
 * Pulse contradictions surface — pairs of statements/numbers in the public
 * record that contradict each other (between sources, or between a
 * stakeholder claim and official data). Curated, dated, cited.
 *
 * Output: public/data/pulse/contradictions.json
 *
 * Each entry carries:
 *   - claim_a + claim_b (text, source, date)
 *   - delta             (the size of the disagreement)
 *   - parameter         (the Futuros parameter slug it lands in)
 *   - geography_iso     (where the conflict shows up)
 *   - cite_a / cite_b   (citation IDs flowing into citations.json)
 *   - resolution_status: "open" | "partially_resolved" | "stale"
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data", "pulse");

interface Contradiction {
  id: string;
  parameter: string;
  geography_iso: string;
  claim_a: { text: string; source: string; date: string; cite_id: string };
  claim_b: { text: string; source: string; date: string; cite_id: string };
  delta: string;
  why_it_matters_es: string;
  why_it_matters_en: string;
  resolution_status: "open" | "partially_resolved" | "stale";
  detected_at: string;
}

const ENTRIES: Contradiction[] = [
  {
    id: "contra-arg-pobreza-2024",
    parameter: "trabajo-economia",
    geography_iso: "ARG",
    claim_a: { text: "Pobreza nacional 41,7% (S1 2024)", source: "INDEC EPH", date: "2024-09-26", cite_id: "indec-pobreza-s1-2024" },
    claim_b: { text: "Pobreza estimada 53% en pico de 2024", source: "UCA Observatorio Deuda Social", date: "2024-04-15", cite_id: "uca-pobreza-q1-2024" },
    delta: "11.3 puntos porcentuales",
    why_it_matters_es: "La diferencia entre la línea oficial y la canasta UCA condiciona la lectura del programa de estabilización 2024–2025 y el dimensionado de cualquier piloto social.",
    why_it_matters_en: "The gap between the official line and the UCA basket conditions any reading of the 2024–2025 stabilisation programme and the sizing of any social pilot.",
    resolution_status: "partially_resolved",
    detected_at: "2026-04-12",
  },
  {
    id: "contra-mex-renovables-meta",
    parameter: "medio-ambiente-clima",
    geography_iso: "MEX",
    claim_a: { text: "Meta 35% energía limpia para 2024", source: "Ley de Transición Energética 2015", date: "2015-12-24", cite_id: "mex-lte-2015" },
    claim_b: { text: "Generación limpia real 23,7% en 2024", source: "SENER Sistema Eléctrico Nacional", date: "2025-02-28", cite_id: "sener-sen-2024" },
    delta: "11.3 puntos porcentuales",
    why_it_matters_es: "El compromiso renovable subdimensiona la huella de cómputo proyectada por hyperscalers en BC y NL; un piloto Futuros debe asumir la brecha.",
    why_it_matters_en: "The renewable commitment under-sizes the projected hyperscaler compute footprint in BC and NL; any Futuros pilot must price in the gap.",
    resolution_status: "open",
    detected_at: "2026-03-04",
  },
  {
    id: "contra-bra-amazonia-deforestacion-2024",
    parameter: "medio-ambiente-clima",
    geography_iso: "BRA",
    claim_a: { text: "Deforestación Amazonia legal cayó 30,6% en 2024", source: "INPE PRODES", date: "2024-08-07", cite_id: "inpe-prodes-2024" },
    claim_b: { text: "Alertas DETER subieron 12% en H1 2024", source: "INPE DETER (alertas en tiempo real)", date: "2024-07-10", cite_id: "inpe-deter-h1-2024" },
    delta: "Direcciones opuestas en el mismo año",
    why_it_matters_es: "Política pública festeja PRODES mientras DETER preserva señal de alerta — un piloto MRV serio debe integrar ambos sistemas.",
    why_it_matters_en: "Policy celebrates PRODES while DETER preserves an alert signal — any serious MRV pilot must integrate both systems.",
    resolution_status: "open",
    detected_at: "2025-08-15",
  },
  {
    id: "contra-chl-litio-produccion",
    parameter: "innovacion-soberania-tecnologica",
    geography_iso: "CHL",
    claim_a: { text: "Producción de litio crecerá 70% al 2030", source: "Estrategia Nacional del Litio", date: "2023-04-21", cite_id: "chl-enl-2023" },
    claim_b: { text: "Producción 2024 cayó 5,2% interanual", source: "COCHILCO Anuario", date: "2025-03-30", cite_id: "cochilco-anuario-2024" },
    delta: "Delta acumulada de 75 puntos",
    why_it_matters_es: "La trayectoria estratégica diverge del run-rate observado; los pilotos de soberanía tecnológica que dependan de litio doméstico deben ajustar su pipeline.",
    why_it_matters_en: "The strategic trajectory diverges from the observed run-rate; tech-sovereignty pilots dependent on domestic lithium must re-baseline their pipeline.",
    resolution_status: "open",
    detected_at: "2026-04-06",
  },
  {
    id: "contra-col-homicidios-2024",
    parameter: "seguridad",
    geography_iso: "COL",
    claim_a: { text: "Tasa de homicidios 25,1/100k en 2023, en descenso", source: "Min. Defensa Colombia", date: "2024-01-23", cite_id: "mindef-col-2023" },
    claim_b: { text: "Medicina Legal contabiliza 26,8/100k para 2023", source: "Instituto Nacional de Medicina Legal", date: "2024-04-30", cite_id: "inmlcf-col-2023" },
    delta: "1.7 / 100k habitantes",
    why_it_matters_es: "La inconsistencia entre fuentes operativas y forenses afecta la línea de base usada por cualquier piloto de seguridad ciudadana.",
    why_it_matters_en: "The inconsistency between operational and forensic sources affects the baseline used by any citizen-security pilot.",
    resolution_status: "open",
    detected_at: "2025-12-09",
  },
  {
    id: "contra-pry-itaipu-precio",
    parameter: "infraestructura",
    geography_iso: "PRY",
    claim_a: { text: "Tarifa Itaipú modalidad A: USD 19,28/MWh durante 2024", source: "Itaipu Binacional Tarifa 2024", date: "2024-01-15", cite_id: "itaipu-tarifa-2024" },
    claim_b: { text: "Costo retail ANDE para industrial: USD 60–90/MWh", source: "ANDE pliego tarifario industrial", date: "2024-03-22", cite_id: "ande-tarifa-industrial-2024" },
    delta: "USD 41/MWh implícitos en margen retail",
    why_it_matters_es: "El gap entre Modalidad A binacional y la tarifa industrial ANDE define la viabilidad financiera de pilotos de cómputo soberano y debe negociarse caso por caso.",
    why_it_matters_en: "The gap between binational Modalidad A and ANDE industrial retail defines the financial viability of sovereign-compute pilots and must be negotiated case by case.",
    resolution_status: "open",
    detected_at: "2026-02-18",
  },
  {
    id: "contra-mex-seg-yucatan",
    parameter: "seguridad",
    geography_iso: "MEX",
    claim_a: { text: "Yucatán mantiene la tasa de homicidios más baja de México (~2,1/100k)", source: "SESNSP", date: "2025-01-20", cite_id: "sesnsp-mex-2024" },
    claim_b: { text: "INEGI ENVIPE registra percepción de inseguridad superior al 33% en Yucatán", source: "INEGI ENVIPE 2024", date: "2024-09-19", cite_id: "inegi-envipe-2024" },
    delta: "Brecha entre dato objetivo y percepción de 25 puntos",
    why_it_matters_es: "Pilotos de seguridad ciudadana deben balancear la métrica oficial con la percepción para evitar comunicación contraproducente.",
    why_it_matters_en: "Citizen-security pilots must balance the official metric against perception to avoid counter-productive communication.",
    resolution_status: "partially_resolved",
    detected_at: "2025-11-02",
  },
  {
    id: "contra-per-pobreza-monetaria",
    parameter: "trabajo-economia",
    geography_iso: "PER",
    claim_a: { text: "Pobreza monetaria nacional 29,0% en 2023", source: "INEI ENAHO", date: "2024-05-15", cite_id: "inei-enaho-2023" },
    claim_b: { text: "Banco Mundial reporta 30,9% para Perú en 2023", source: "World Bank LAC Equity Lab", date: "2024-10-04", cite_id: "wb-lac-equity-2023" },
    delta: "1.9 puntos porcentuales",
    why_it_matters_es: "La metodología de canasta vs. ajuste por equivalencia altera la elegibilidad para programas y la dimensión de cualquier piloto de transferencias.",
    why_it_matters_en: "Basket methodology vs. equivalence adjustment changes programme eligibility and the sizing of any cash-transfer pilot.",
    resolution_status: "open",
    detected_at: "2025-10-19",
  },
  {
    id: "contra-ven-pib-2024",
    parameter: "trabajo-economia",
    geography_iso: "VEN",
    claim_a: { text: "Gobierno reporta PIB +9% en 2024", source: "BCV nota oficial", date: "2025-01-10", cite_id: "bcv-pib-2024" },
    claim_b: { text: "FMI estima PIB +3% en 2024 con sesgo a la baja", source: "IMF WEO Octubre 2024", date: "2024-10-22", cite_id: "imf-weo-2024" },
    delta: "6 puntos del PIB",
    why_it_matters_es: "La discrepancia macro distorsiona toda lectura sectorial; cualquier pilot Futuros en Venezuela debe usar la banda FMI como cota inferior.",
    why_it_matters_en: "The macro discrepancy distorts every sectoral reading; any Futuros pilot in Venezuela must treat the IMF band as a lower bound.",
    resolution_status: "open",
    detected_at: "2026-01-25",
  },
  {
    id: "contra-cri-cobertura-internet",
    parameter: "infraestructura",
    geography_iso: "CRI",
    claim_a: { text: "Penetración de Internet 91% en 2024", source: "MICITT Costa Rica", date: "2024-10-30", cite_id: "micitt-cri-2024" },
    claim_b: { text: "ITU reporta 84,5% para 2024", source: "ITU DataHub", date: "2025-02-12", cite_id: "itu-cri-2024" },
    delta: "6.5 puntos porcentuales",
    why_it_matters_es: "El gap reduce la confianza en proyecciones de adopción digital y afecta la línea de base para pilotos de gobierno digital.",
    why_it_matters_en: "The gap reduces confidence in digital-adoption projections and affects the baseline for digital-government pilots.",
    resolution_status: "open",
    detected_at: "2026-03-22",
  },
  {
    id: "contra-bol-litio-reservas",
    parameter: "innovacion-soberania-tecnologica",
    geography_iso: "BOL",
    claim_a: { text: "Bolivia certifica 23 millones de toneladas de reservas de litio", source: "YLB / Min. de Hidrocarburos", date: "2024-07-18", cite_id: "ylb-reservas-2024" },
    claim_b: { text: "USGS reporta 21 millones de recursos pero 0,8 M de reservas probadas", source: "USGS Mineral Commodity Summaries 2025", date: "2025-01-31", cite_id: "usgs-mcs-2025" },
    delta: "Reservas vs. recursos no son métricas equivalentes; la brecha probada es 22+ M",
    why_it_matters_es: "La diferencia entre recursos identificados y reservas probadas define la capacidad efectiva de monetización para pilotos de soberanía tecnológica.",
    why_it_matters_en: "The difference between identified resources and proven reserves defines effective monetisation capacity for tech-sovereignty pilots.",
    resolution_status: "open",
    detected_at: "2026-02-04",
  },
  {
    id: "contra-cl-eduacion-pisa",
    parameter: "educacion",
    geography_iso: "CHL",
    claim_a: { text: "Discurso oficial: Chile lidera la región en educación", source: "MINEDUC comunicación oficial", date: "2024-09-10", cite_id: "mineduc-chl-2024" },
    claim_b: { text: "PISA 2022 muestra retroceso de 9 puntos en matemáticas vs. 2018", source: "OECD PISA 2022 Country Notes", date: "2023-12-05", cite_id: "oecd-pisa-2022" },
    delta: "Mensaje político vs. evidencia comparada",
    why_it_matters_es: "La narrativa oficial atenúa la urgencia post-pandemia; cualquier piloto educativo debe partir del nivel PISA y no del comunicado.",
    why_it_matters_en: "The official narrative softens post-pandemic urgency; education pilots must baseline against PISA, not press releases.",
    resolution_status: "partially_resolved",
    detected_at: "2025-09-12",
  },
  {
    id: "contra-uy-violencia-genero",
    parameter: "cohesion-social-inclusion",
    geography_iso: "URY",
    claim_a: { text: "Femicidios cayeron a 25 casos en 2023", source: "Min. del Interior Uruguay", date: "2024-01-08", cite_id: "minint-ury-2023" },
    claim_b: { text: "Encuesta Mujeres Aún Caminamos eleva el conteo a 38 si se incluyen tentativas", source: "Cotidiano Mujer informe 2023", date: "2024-03-08", cite_id: "cotidiano-ury-2023" },
    delta: "13 casos contabilizados de manera diferente",
    why_it_matters_es: "La definición operativa de femicidio determina la cobertura de cualquier programa de protección y debe acordarse antes del piloto.",
    why_it_matters_en: "The operational definition of femicide determines coverage of any protection programme and must be agreed before the pilot.",
    resolution_status: "open",
    detected_at: "2025-12-28",
  },
];

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  const generated_at = new Date().toISOString();
  const out = {
    generated_at,
    count: ENTRIES.length,
    coverage_note: "Curated by Futuros editorial — every claim cites a primary source. Re-runs may add or refine entries; never silently drops.",
    entries: ENTRIES,
  };
  await fs.writeFile(path.join(OUT, "contradictions.json"), JSON.stringify(out, null, 2));
  console.log(`[pulse:contradictions] wrote ${ENTRIES.length} entries to public/data/pulse/contradictions.json`);
  return { written: ENTRIES.length };
}

if (import.meta.main) {
  main().catch((e) => { console.error("[pulse:contradictions] failed:", e); process.exit(1); });
}

export { main as bakePulseContradictions };
