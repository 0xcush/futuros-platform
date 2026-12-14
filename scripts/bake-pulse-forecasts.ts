/**
 * Pulse forecasts — short-horizon (90-day) directional forecasts per
 * (parameter × region/country) with explicit confidence band and
 * falsification criterion. Stream 8's foresight scoreboard reads from
 * this file later for retrospective scoring.
 *
 * Output: public/data/pulse/forecasts.json
 *
 * Each entry:
 *   parameter, geography_iso, prediction (direction + magnitude),
 *   horizon_days, confidence (0..1), confidence_band, falsification:
 *   "the indicator value at horizon is X" — single condition that, if met
 *   the other way, marks the forecast wrong.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "data", "pulse");

interface Forecast {
  id: string;
  parameter: string;
  geography_iso: string;
  prediction_es: string;
  prediction_en: string;
  direction: "up" | "down" | "flat";
  horizon_days: number;
  issued_at: string;
  resolves_at: string;
  confidence: number;          // 0..1
  confidence_band_low: number;
  confidence_band_high: number;
  falsification_criterion_es: string;
  falsification_criterion_en: string;
  rationale_es: string;
  rationale_en: string;
  citations: string[];
}

const NOW = new Date();
const NOW_ISO = NOW.toISOString();
function future(days: number): string {
  const d = new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000);
  return d.toISOString();
}

const FORECASTS: Forecast[] = [
  {
    id: "fc-arg-inflacion-90d",
    parameter: "trabajo-economia",
    geography_iso: "ARG",
    prediction_es: "Inflación mensual ARG cerrará en 2,0–3,5% promedio en la ventana 90 días.",
    prediction_en: "ARG monthly inflation will average 2.0–3.5% over the 90-day window.",
    direction: "down",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.62,
    confidence_band_low: 1.5,
    confidence_band_high: 4.5,
    falsification_criterion_es: "Si el promedio mensual del IPC INDEC en el trimestre supera 4,5%, la predicción se marca como FAIL.",
    falsification_criterion_en: "If the average monthly INDEC CPI in the quarter exceeds 4.5%, the prediction is marked FAIL.",
    rationale_es: "Run-rate de los últimos 4 meses sostiene la desinflación; riesgo: corrección cambiaria.",
    rationale_en: "Past-4-month run-rate sustains disinflation; risk: FX correction.",
    citations: ["indec-ipc-mar-2026", "bcra-relevamiento-mar-2026"],
  },
  {
    id: "fc-bra-selic-90d",
    parameter: "trabajo-economia",
    geography_iso: "BRA",
    prediction_es: "El Copom mantendrá la Selic estable o con un único corte de 25pb en la ventana de 90 días.",
    prediction_en: "Copom will hold Selic steady or deliver a single 25bp cut over the 90-day window.",
    direction: "flat",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.71,
    confidence_band_low: 0,
    confidence_band_high: 0.50,
    falsification_criterion_es: "Si la Selic se mueve más de 50pb (en cualquier dirección) en la ventana, la predicción se marca como FAIL.",
    falsification_criterion_en: "If Selic moves more than 50bp (either direction) in the window, prediction marked FAIL.",
    rationale_es: "Comunicado más reciente del Copom y Focus survey ambos sugieren cautela.",
    rationale_en: "Most recent Copom statement and Focus survey both signal caution.",
    citations: ["bcb-copom-mar-2026", "bcb-focus-abr-2026"],
  },
  {
    id: "fc-mex-renovables-90d",
    parameter: "medio-ambiente-clima",
    geography_iso: "MEX",
    prediction_es: "México cerrará el trimestre con generación renovable mensual entre 23–26% del SEN.",
    prediction_en: "MEX will close the quarter with monthly renewable generation 23–26% of the SEN.",
    direction: "flat",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.55,
    confidence_band_low: 22,
    confidence_band_high: 28,
    falsification_criterion_es: "Si el promedio trimestral SENER queda fuera de la banda 22–28%, la predicción se marca como FAIL.",
    falsification_criterion_en: "If the SENER quarterly average lands outside the 22–28% band, prediction marked FAIL.",
    rationale_es: "El run-rate 2024–2025 y el pipeline declarado de renovables sostienen la banda.",
    rationale_en: "2024–2025 run-rate and declared renewable pipeline sustain the band.",
    citations: ["sener-sen-2024", "cre-renovables-2025"],
  },
  {
    id: "fc-chl-cobre-90d",
    parameter: "trabajo-economia",
    geography_iso: "CHL",
    prediction_es: "Producción de cobre Chile en el trimestre se mantendrá entre 1,30 y 1,40 millones de toneladas.",
    prediction_en: "CHL copper production in the quarter will hold between 1.30 and 1.40 million tonnes.",
    direction: "flat",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.66,
    confidence_band_low: 1.25,
    confidence_band_high: 1.45,
    falsification_criterion_es: "Si COCHILCO publica producción trimestral fuera de 1,25–1,45 Mt, la predicción se marca como FAIL.",
    falsification_criterion_en: "If COCHILCO publishes quarterly output outside 1.25–1.45 Mt, prediction marked FAIL.",
    rationale_es: "Run-rate consolidado y guidance Codelco/BHP sostienen el rango.",
    rationale_en: "Consolidated run-rate and Codelco/BHP guidance sustain the range.",
    citations: ["cochilco-mensual-mar-2026"],
  },
  {
    id: "fc-col-fariana-paz-90d",
    parameter: "seguridad",
    geography_iso: "COL",
    prediction_es: "El proceso de paz total con disidencias FARC sumará al menos un acuerdo parcial regional en 90 días.",
    prediction_en: "Total-peace process with FARC dissidents will produce at least one regional partial accord within 90 days.",
    direction: "up",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.45,
    confidence_band_low: 0,
    confidence_band_high: 1,
    falsification_criterion_es: "Si no se firma ningún acuerdo regional o cese verificable en la ventana, la predicción se marca como FAIL.",
    falsification_criterion_en: "If no regional accord or verifiable ceasefire is signed in the window, prediction marked FAIL.",
    rationale_es: "Mesa de Cauca y Catatumbo activas; sesgo histórico hacia anuncios trimestrales.",
    rationale_en: "Cauca and Catatumbo tables active; historical bias to quarterly announcements.",
    citations: ["altoComisionado-paz-mar-2026"],
  },
  {
    id: "fc-pry-itaipu-tarifa-90d",
    parameter: "infraestructura",
    geography_iso: "PRY",
    prediction_es: "La tarifa Itaipú modalidad A se mantendrá entre USD 19 y USD 22/MWh durante la ventana.",
    prediction_en: "Itaipu Modalidad A tariff will hold USD 19–22/MWh through the window.",
    direction: "flat",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.74,
    confidence_band_low: 18,
    confidence_band_high: 24,
    falsification_criterion_es: "Si Itaipu publica una tarifa fuera de USD 18–24/MWh, la predicción se marca como FAIL.",
    falsification_criterion_en: "If Itaipu publishes a tariff outside USD 18–24/MWh, prediction marked FAIL.",
    rationale_es: "Acta tarifaria 2024 y agenda binacional sin renegociación inmediata anclan el rango.",
    rationale_en: "2024 tariff schedule and the absence of imminent renegotiation anchor the range.",
    citations: ["itaipu-tarifa-2024"],
  },
  {
    id: "fc-per-politica-90d",
    parameter: "gobernanza-democratica",
    geography_iso: "PER",
    prediction_es: "Perú no completará una transición presidencial ordenada en 90 días, pero el ejecutivo sobrevivirá.",
    prediction_en: "PER will not complete an orderly presidential transition in 90 days, yet the executive will survive.",
    direction: "flat",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.58,
    confidence_band_low: 0,
    confidence_band_high: 1,
    falsification_criterion_es: "Si hay una nueva juramentación presidencial en la ventana, la predicción se marca como FAIL.",
    falsification_criterion_en: "If a new presidential inauguration occurs in the window, prediction marked FAIL.",
    rationale_es: "Congreso fragmentado y desgaste sin alternativa institucional clara.",
    rationale_en: "Fragmented Congress and erosion without a clear institutional alternative.",
    citations: ["jne-per-mar-2026"],
  },
  {
    id: "fc-mex-violencia-feb-mar-90d",
    parameter: "seguridad",
    geography_iso: "MEX",
    prediction_es: "Tasa de homicidios mensual MX se ubicará entre 2.300 y 2.700 casos en la ventana.",
    prediction_en: "Monthly MX homicides will land between 2,300 and 2,700 in the window.",
    direction: "flat",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.65,
    confidence_band_low: 2200,
    confidence_band_high: 2800,
    falsification_criterion_es: "Si SESNSP reporta cualquier mes fuera del intervalo 2.200–2.800, la predicción se marca como FAIL.",
    falsification_criterion_en: "If SESNSP reports any month outside 2,200–2,800, prediction marked FAIL.",
    rationale_es: "Run-rate trimestral 2024–2026 sostiene la banda; aceleración Sinaloa observada como riesgo de cola.",
    rationale_en: "Quarterly run-rate 2024–2026 sustains the band; Sinaloa acceleration sits as tail risk.",
    citations: ["sesnsp-mex-2024"],
  },
  {
    id: "fc-bra-amazonia-90d",
    parameter: "medio-ambiente-clima",
    geography_iso: "BRA",
    prediction_es: "Alertas DETER caerán entre 5–15% interanual en la ventana.",
    prediction_en: "DETER alerts will fall 5–15% year-on-year over the window.",
    direction: "down",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.6,
    confidence_band_low: -20,
    confidence_band_high: 0,
    falsification_criterion_es: "Si DETER muestra aumento interanual o caída superior a 20%, la predicción se marca como FAIL.",
    falsification_criterion_en: "If DETER shows YoY increase or fall greater than 20%, prediction marked FAIL.",
    rationale_es: "Refuerzo de IBAMA y restricción crediticia sostienen la baja, pero la estación seca acota.",
    rationale_en: "IBAMA reinforcement and credit restrictions sustain the decline, but the dry season bounds the move.",
    citations: ["inpe-deter-h1-2024", "inpe-prodes-2024"],
  },
  {
    id: "fc-uy-elecciones-90d",
    parameter: "gobernanza-democratica",
    geography_iso: "URY",
    prediction_es: "Aprobación del gobierno de Orsi se mantendrá en 45–55% durante la ventana.",
    prediction_en: "Orsi government approval will hold 45–55% across the window.",
    direction: "flat",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.7,
    confidence_band_low: 40,
    confidence_band_high: 60,
    falsification_criterion_es: "Si dos encuestadoras consecutivas reportan aprobación fuera de 40–60%, la predicción se marca como FAIL.",
    falsification_criterion_en: "If two consecutive pollsters report approval outside 40–60%, prediction marked FAIL.",
    rationale_es: "Patrón histórico uruguayo de aprobaciones estables en el primer año.",
    rationale_en: "Historical Uruguayan pattern of stable first-year approvals.",
    citations: ["cifra-ury-mar-2026", "factum-ury-mar-2026"],
  },
  {
    id: "fc-lat-cloud-region-90d",
    parameter: "infraestructura",
    geography_iso: "LATAM",
    prediction_es: "Al menos 1 nueva región pública de hyperscaler será anunciada en LATAM en la ventana de 90 días.",
    prediction_en: "At least 1 new hyperscaler public region will be announced in LATAM during the 90-day window.",
    direction: "up",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.5,
    confidence_band_low: 0,
    confidence_band_high: 3,
    falsification_criterion_es: "Si ningún hyperscaler (AWS/Azure/GCP/Oracle) anuncia una nueva región en la ventana, la predicción se marca como FAIL.",
    falsification_criterion_en: "If no hyperscaler (AWS/Azure/GCP/Oracle) announces a new region in the window, prediction marked FAIL.",
    rationale_es: "Pipeline declarado para Mexico/Chile/Brasil + presión competitiva sostiene la base.",
    rationale_en: "Declared pipeline for Mexico/Chile/Brazil + competitive pressure sustains the base case.",
    // Re-pointed 2026-08-23: the two ids this used to cite were minted by the
    // fabricated frontier table and no longer exist. Epoch's tracker is the real
    // evidence about frontier data-centre presence in the region (0 of 83
    // worldwide), and WRI's plant-level capacity is the siting constraint.
    citations: ["epochdc-frontier-sites-latam-2026", "gppd-clean-firm-capacity-latam-2021"],
  },
  {
    id: "fc-lat-ai-policy-90d",
    parameter: "innovacion-soberania-tecnologica",
    geography_iso: "LATAM",
    prediction_es: "Al menos 2 países LATAM publicarán norma o estrategia de IA con fuerza vinculante en la ventana.",
    prediction_en: "At least 2 LATAM countries will publish binding-strength AI regulation or strategy in the window.",
    direction: "up",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.55,
    confidence_band_low: 0,
    confidence_band_high: 6,
    falsification_criterion_es: "Si menos de 2 países publican norma vinculante en la ventana, la predicción se marca como FAIL.",
    falsification_criterion_en: "If fewer than 2 countries publish binding rules in the window, prediction marked FAIL.",
    rationale_es: "Mesa CELAC + presión EU AI Act + agenda interna BRA/CHL/COL/MEX sostienen el caso.",
    rationale_en: "CELAC table + EU AI Act pressure + BRA/CHL/COL/MEX internal agendas sustain the base case.",
    // `frontier-public-ai-2025` was a citation to a Futuros "registry" of
    // public-sector AI deployments that never existed. No registry of public-sector
    // AI deployments exists anywhere; nothing replaces it.
    citations: ["celac-ia-2025"],
  },
  {
    id: "fc-cri-presupuesto-educacion-90d",
    parameter: "educacion",
    geography_iso: "CRI",
    prediction_es: "El presupuesto educativo CR se mantendrá por debajo del 8% del PIB que mandata la Constitución durante la ventana.",
    prediction_en: "CR education budget will remain below the 8% of GDP constitutional mandate during the window.",
    direction: "flat",
    horizon_days: 90,
    issued_at: NOW_ISO,
    resolves_at: future(90),
    confidence: 0.78,
    confidence_band_low: 5.5,
    confidence_band_high: 7.5,
    falsification_criterion_es: "Si la ley de presupuesto vigente reporta gasto educativo ≥ 8% del PIB en la ventana, la predicción se marca como FAIL.",
    falsification_criterion_en: "If the current budget law reports education spend ≥ 8% of GDP in the window, prediction marked FAIL.",
    rationale_es: "Tres años consecutivos de incumplimiento constitucional; sin reforma fiscal a la vista.",
    rationale_en: "Three consecutive years of constitutional non-compliance; no fiscal reform on the horizon.",
    citations: ["mep-cri-2024", "ofiscal-cri-2024"],
  },
];

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  const generated_at = NOW_ISO;
  const out = {
    generated_at,
    count: FORECASTS.length,
    horizon_default_days: 90,
    coverage_note: "Each forecast carries an explicit falsification criterion. Stream 8's foresight scoreboard scores them retrospectively at horizon.",
    forecasts: FORECASTS,
  };
  await fs.writeFile(path.join(OUT, "forecasts.json"), JSON.stringify(out, null, 2));
  console.log(`[pulse:forecasts] wrote ${FORECASTS.length} forecasts to public/data/pulse/forecasts.json`);
  return { written: FORECASTS.length };
}

if (import.meta.main) {
  main().catch((e) => { console.error("[pulse:forecasts] failed:", e); process.exit(1); });
}

export { main as bakePulseForecasts };
