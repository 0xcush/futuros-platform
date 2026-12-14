import type {
  Citation,
  Indicator,
  NewsItem,
  ParameterPayload,
  ParameterSlug,
} from "../types/parameter";
import { COUNTRIES } from "../data/geographies";
import { paramBySlug } from "../data/parameters";

/**
 * Deterministic mocks. Used when the API is unavailable. NOT for production —
 * The API seed populates the real payload from the facts table. Every
 * numeric here is shaped, not real; citation IDs match the _citations.yml
 * registry so the chips wire through to real records.
 */

/**
 * ES name of an eje, from the single label authority (src/data/parameters.ts).
 * A local copy of this table used to live here and had drifted to
 * "Ambiente y Clima".
 */
const paramLabel = (slug: string): string => paramBySlug(slug)?.name ?? slug;

// Subnational regions per country, derived from COUNTRIES.states (~456 rows
// across all 25 LATAM countries). When the heatmap drills into a country, it
// filters this array by ISO3 and renders one cell per region — so the user
// sees every estado/provincia/departamento, not a sample.
const STATES: Array<{ id: string; label: string; country: string }> =
  COUNTRIES.flatMap((c) =>
    (c.states ?? []).map((s) => ({
      id: `${c.iso3}-${s.code}`,
      label: s.name,
      country: c.iso3,
    })),
  );


const COUNTRY_LABELS: Record<string, string> = {
  MEX: "México",
  BRA: "Brasil",
  ARG: "Argentina",
  COL: "Colombia",
  CHL: "Chile",
  PER: "Perú",
  ECU: "Ecuador",
  PRY: "Paraguay",
  URY: "Uruguay",
  BOL: "Bolivia",
  VEN: "Venezuela",
  CRI: "Costa Rica",
  PAN: "Panamá",
  GTM: "Guatemala",
  HND: "Honduras",
  SLV: "El Salvador",
  NIC: "Nicaragua",
  DOM: "República Dominicana",
  CUB: "Cuba",
  HTI: "Haití",
  JAM: "Jamaica",
  TTO: "Trinidad y Tobago",
  GUY: "Guyana",
  SUR: "Surinam",
  BLZ: "Belice",
};

// deterministic pseudo-random — same seed → same data
function seededRand(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return ((h >>> 0) % 10000) / 10000;
  };
}

function makeSeries(rand: () => number, base: number, drift: number, n = 10) {
  const out: { year: number; value: number }[] = [];
  let v = base;
  const start = new Date().getFullYear() - n + 1;
  for (let i = 0; i < n; i++) {
    v = Math.max(0, v + (rand() - 0.4) * drift);
    out.push({ year: start + i, value: +v.toFixed(2) });
  }
  return out;
}

const INDICATOR_SPECS: Record<ParameterSlug, Array<{ id: string; label: string; unit: string; base: number; drift: number; dir: "up" | "down" | "neutral" }>> = {
  salud: [
    { id: "life-expectancy", label: "Esperanza de vida al nacer", unit: "años", base: 75, drift: 0.4, dir: "up" },
    { id: "infant-mortality", label: "Mortalidad infantil", unit: "/1k", base: 11, drift: 0.7, dir: "down" },
    { id: "health-spend-gdp", label: "Gasto en salud (% PIB)", unit: "%", base: 6.2, drift: 0.3, dir: "up" },
    { id: "physicians-per-1k", label: "Médicos por 1k habitantes", unit: "/1k", base: 2.4, drift: 0.15, dir: "up" },
    { id: "vaccine-coverage", label: "Cobertura vacunal DTP3", unit: "%", base: 87, drift: 1.5, dir: "up" },
    { id: "out-of-pocket", label: "Gasto de bolsillo", unit: "%", base: 33, drift: 1.2, dir: "down" },
    { id: "obesity-adult", label: "Obesidad adulta", unit: "%", base: 28, drift: 0.6, dir: "down" },
    { id: "mental-health-budget", label: "Presupuesto en salud mental", unit: "% MdS", base: 2.1, drift: 0.2, dir: "up" },
    { id: "primary-care-coverage", label: "APS · cobertura territorial", unit: "%", base: 71, drift: 1.0, dir: "up" },
    { id: "maternal-mortality", label: "Mortalidad materna", unit: "/100k", base: 47, drift: 2, dir: "down" },
  ],
  educacion: [
    { id: "literacy", label: "Alfabetización adulta", unit: "%", base: 94, drift: 0.4, dir: "up" },
    { id: "secondary-completion", label: "Egreso secundaria", unit: "%", base: 72, drift: 1.2, dir: "up" },
    { id: "pisa-math", label: "PISA matemáticas", unit: "pts", base: 410, drift: 4, dir: "up" },
    { id: "tertiary-enrollment", label: "Matrícula terciaria", unit: "%", base: 41, drift: 1.5, dir: "up" },
    { id: "spending-gdp", label: "Gasto educativo (% PIB)", unit: "%", base: 4.5, drift: 0.2, dir: "up" },
    { id: "teacher-ratio", label: "Estudiantes por docente", unit: "ratio", base: 22, drift: 0.5, dir: "down" },
    { id: "neet", label: "Jóvenes NEET", unit: "%", base: 21, drift: 0.8, dir: "down" },
    { id: "digital-skills", label: "Competencias digitales", unit: "idx", base: 0.51, drift: 0.03, dir: "up" },
  ],
  "trabajo-economia": [
    { id: "gdp-pc-ppp", label: "PIB per cápita (PPA)", unit: "USD", base: 21500, drift: 800, dir: "up" },
    { id: "informality", label: "Informalidad", unit: "%", base: 53, drift: 1.5, dir: "down" },
    { id: "unemployment", label: "Desempleo", unit: "%", base: 6.8, drift: 1.2, dir: "down" },
    { id: "youth-unemployment", label: "Desempleo juvenil", unit: "%", base: 17, drift: 1.5, dir: "down" },
    { id: "gini", label: "Gini de ingresos", unit: "idx", base: 0.46, drift: 0.01, dir: "down" },
    { id: "labor-productivity", label: "Productividad laboral", unit: "USD/h", base: 18, drift: 0.6, dir: "up" },
    { id: "fdi-gdp", label: "IED (% PIB)", unit: "%", base: 2.6, drift: 0.4, dir: "up" },
    { id: "rd-spend", label: "Gasto I+D (% PIB)", unit: "%", base: 0.5, drift: 0.05, dir: "up" },
    { id: "complexity-eci", label: "ECI complejidad económica", unit: "idx", base: 0.3, drift: 0.05, dir: "up" },
  ],
  seguridad: [
    { id: "homicide", label: "Homicidios", unit: "/100k", base: 22, drift: 2, dir: "down" },
    { id: "femicide", label: "Femicidios", unit: "/100k", base: 1.6, drift: 0.2, dir: "down" },
    { id: "trust-police", label: "Confianza en policía", unit: "%", base: 38, drift: 2, dir: "up" },
    { id: "victimization", label: "Victimización", unit: "%", base: 28, drift: 1.5, dir: "down" },
    { id: "incarceration", label: "Tasa de encarcelamiento", unit: "/100k", base: 240, drift: 8, dir: "neutral" },
    { id: "extortion-rate", label: "Extorsión reportada", unit: "%", base: 6, drift: 0.8, dir: "down" },
    { id: "weapons-seizure", label: "Decomiso de armas", unit: "k", base: 12, drift: 1.5, dir: "up" },
    { id: "domestic-violence", label: "Violencia intrafamiliar", unit: "%", base: 9, drift: 0.5, dir: "down" },
  ],
  "justicia-estado-derecho": [
    { id: "rule-of-law", label: "Rule of Law (WJP)", unit: "idx", base: 0.5, drift: 0.02, dir: "up" },
    { id: "judicial-independence", label: "Independencia judicial", unit: "idx", base: 0.45, drift: 0.03, dir: "up" },
    { id: "case-backlog", label: "Atraso judicial", unit: "%", base: 47, drift: 2, dir: "down" },
    { id: "trial-length", label: "Duración promedio juicio", unit: "días", base: 540, drift: 30, dir: "down" },
    { id: "corruption-perception", label: "Percepción de corrupción (TI)", unit: "idx", base: 36, drift: 1.5, dir: "up" },
    { id: "impunity", label: "Tasa de impunidad", unit: "%", base: 92, drift: 1, dir: "down" },
    { id: "access-to-justice", label: "Acceso a justicia", unit: "idx", base: 0.42, drift: 0.02, dir: "up" },
  ],
  "medio-ambiente-clima": [
    { id: "co2-pc", label: "CO₂ per cápita", unit: "tCO₂", base: 4.2, drift: 0.15, dir: "down" },
    { id: "renewables-share", label: "Renovables en matriz", unit: "%", base: 38, drift: 2, dir: "up" },
    { id: "deforestation", label: "Deforestación neta", unit: "kha/y", base: 280, drift: 25, dir: "down" },
    { id: "air-pm25", label: "PM2.5 promedio", unit: "µg/m³", base: 17, drift: 0.8, dir: "down" },
    { id: "water-stress", label: "Estrés hídrico", unit: "%", base: 21, drift: 1.5, dir: "down" },
    { id: "protected-areas", label: "Áreas protegidas", unit: "%", base: 14, drift: 0.5, dir: "up" },
    { id: "climate-vuln", label: "Vulnerabilidad climática (ND-GAIN)", unit: "idx", base: 0.47, drift: 0.02, dir: "down" },
    { id: "energy-poverty", label: "Pobreza energética", unit: "%", base: 9, drift: 0.6, dir: "down" },
  ],
  infraestructura: [
    { id: "broadband", label: "Acceso a banda ancha", unit: "%", base: 64, drift: 3, dir: "up" },
    { id: "electricity-access", label: "Acceso a electricidad", unit: "%", base: 97, drift: 0.4, dir: "up" },
    { id: "road-quality", label: "Calidad vial (WEF)", unit: "idx", base: 3.6, drift: 0.1, dir: "up" },
    { id: "logistics-perf", label: "LPI (Banco Mundial)", unit: "idx", base: 2.8, drift: 0.05, dir: "up" },
    { id: "port-throughput", label: "Productividad portuaria", unit: "TEU/h", base: 65, drift: 4, dir: "up" },
    { id: "airport-throughput", label: "Conectividad aérea", unit: "idx", base: 0.42, drift: 0.03, dir: "up" },
    { id: "water-coverage", label: "Cobertura agua potable", unit: "%", base: 91, drift: 0.6, dir: "up" },
    { id: "sanitation", label: "Saneamiento", unit: "%", base: 73, drift: 1.5, dir: "up" },
    { id: "infra-spend", label: "Inversión en infra (% PIB)", unit: "%", base: 2.4, drift: 0.3, dir: "up" },
  ],
  "innovacion-soberania-tecnologica": [
    { id: "rd-spend", label: "Gasto I+D (% PIB)", unit: "%", base: 0.5, drift: 0.05, dir: "up" },
    { id: "patents-pc", label: "Patentes per cápita", unit: "/M hab", base: 12, drift: 1.5, dir: "up" },
    { id: "compute-gw", label: "Capacidad cómputo soberano", unit: "MW", base: 4, drift: 0.8, dir: "up" },
    { id: "researchers-pc", label: "Investigadores por mil", unit: "/1k", base: 0.7, drift: 0.05, dir: "up" },
    { id: "startup-density", label: "Densidad de startups", unit: "/M hab", base: 24, drift: 3, dir: "up" },
    { id: "ai-talent", label: "Talento IA (LinkedIn idx)", unit: "idx", base: 0.34, drift: 0.04, dir: "up" },
    { id: "open-data-idx", label: "Open data idx", unit: "idx", base: 0.55, drift: 0.03, dir: "up" },
    { id: "tech-imports", label: "Importación tecnológica neta", unit: "% PIB", base: 4.1, drift: 0.4, dir: "down" },
  ],
  "cohesion-social-inclusion": [
    { id: "poverty", label: "Pobreza monetaria", unit: "%", base: 28, drift: 1.5, dir: "down" },
    { id: "extreme-poverty", label: "Pobreza extrema", unit: "%", base: 9, drift: 0.7, dir: "down" },
    { id: "gini", label: "Gini", unit: "idx", base: 0.46, drift: 0.01, dir: "down" },
    { id: "trust-strangers", label: "Confianza interpersonal", unit: "%", base: 13, drift: 1, dir: "up" },
    { id: "indig-pop-share", label: "Población indígena cubierta", unit: "%", base: 12, drift: 0.5, dir: "up" },
    { id: "afro-inclusion", label: "Inclusión afrodescendiente", unit: "idx", base: 0.51, drift: 0.03, dir: "up" },
    { id: "gender-gap", label: "Brecha de género (WEF)", unit: "idx", base: 0.74, drift: 0.01, dir: "up" },
    { id: "social-spend", label: "Gasto social (% PIB)", unit: "%", base: 11, drift: 0.5, dir: "up" },
  ],
  "gobernanza-democratica": [
    { id: "vdem-liberal", label: "V-Dem democracia liberal", unit: "idx", base: 0.49, drift: 0.03, dir: "up" },
    { id: "vdem-electoral", label: "V-Dem democracia electoral", unit: "idx", base: 0.62, drift: 0.02, dir: "up" },
    { id: "voter-turnout", label: "Participación electoral", unit: "%", base: 64, drift: 2, dir: "up" },
    { id: "press-freedom", label: "Libertad de prensa (RSF)", unit: "idx", base: 65, drift: 2, dir: "up" },
    { id: "civil-liberties", label: "Libertades civiles", unit: "idx", base: 0.6, drift: 0.02, dir: "up" },
    { id: "executive-constraints", label: "Restricciones al ejecutivo", unit: "idx", base: 0.55, drift: 0.03, dir: "up" },
    { id: "transparency", label: "Transparencia presupuestaria", unit: "idx", base: 52, drift: 2, dir: "up" },
    { id: "trust-government", label: "Confianza en gobierno", unit: "%", base: 27, drift: 1.5, dir: "up" },
  ],
};

const SAMPLE_CITATIONS: Citation[] = [
  {
    id: "wb-wdi-2024",
    source: "World Bank · WDI",
    title: "World Development Indicators",
    url: "https://databank.worldbank.org/source/world-development-indicators",
    retrieved_at: "2026-04-15",
    year: 2024,
    excerpt: "Indicadores macro y de desarrollo, actualización abril 2026.",
  },
  {
    id: "paho-health-2024",
    source: "OPS / PAHO",
    title: "PLISA · Información en Salud para las Américas",
    url: "https://www.paho.org/es/plisa-plataforma-informacion-salud-americas",
    retrieved_at: "2026-04-12",
    year: 2024,
  },
  {
    id: "cepal-equidad-2023",
    source: "CEPAL",
    title: "Panorama Social de América Latina y el Caribe 2023",
    url: "https://www.cepal.org/es/publicaciones/ps",
    retrieved_at: "2026-03-30",
    year: 2023,
  },
  {
    id: "vdem-2024",
    source: "V-Dem Institute",
    title: "Varieties of Democracy Dataset v14",
    url: "https://www.v-dem.net/data/the-v-dem-dataset/",
    retrieved_at: "2026-03-22",
    year: 2024,
  },
  {
    id: "wjp-rol-2024",
    source: "World Justice Project",
    title: "Rule of Law Index 2024",
    url: "https://worldjusticeproject.org/rule-of-law-index/",
    retrieved_at: "2026-04-01",
    year: 2024,
  },
  {
    id: "iea-renewables-2024",
    source: "IEA",
    title: "Renewables 2024 · Latin America Tracker",
    url: "https://www.iea.org/reports/renewables-2024",
    retrieved_at: "2026-04-08",
    year: 2024,
  },
  {
    id: "ti-cpi-2024",
    source: "Transparency International",
    title: "Corruption Perceptions Index 2024",
    url: "https://www.transparency.org/en/cpi/2024",
    retrieved_at: "2026-03-18",
    year: 2024,
  },
  {
    id: "rsf-press-2024",
    source: "RSF",
    title: "World Press Freedom Index 2024",
    url: "https://rsf.org/en/index",
    retrieved_at: "2026-04-02",
    year: 2024,
  },
  {
    id: "owid-co2-2024",
    source: "Our World in Data",
    title: "CO₂ and Greenhouse Gas Emissions",
    url: "https://ourworldindata.org/co2-emissions",
    retrieved_at: "2026-04-20",
    year: 2024,
  },
  {
    id: "falsifier-2026",
    source: "Futuros · Falsifier Registry",
    title: "Falsifier check (parameter × geography)",
    retrieved_at: "2026-05-01",
    year: 2026,
    notes: "Validador adversarial; bandera de cuarentena cuando r < 0.3 ó claim sin chip.",
  },
];

export function mockParameterPayload(slug: string, geographyId: string): ParameterPayload {
  const rand = seededRand(`${slug}|${geographyId}`);
  const specs = INDICATOR_SPECS[slug as ParameterSlug] ?? INDICATOR_SPECS.salud;
  const indicators: Indicator[] = specs.map((s, i) => {
    const series = makeSeries(rand, s.base * (0.85 + rand() * 0.3), s.drift);
    const last = series[series.length - 1].value;
    const prior = series[series.length - 2].value;
    const delta = prior ? ((last - prior) / prior) * 100 : null;
    return {
      id: s.id,
      label: s.label,
      unit: s.unit,
      value: last,
      delta_pct: delta != null ? +delta.toFixed(1) : null,
      series,
      citation_id: i % 3 === 0 ? "wb-wdi-2024" : i % 3 === 1 ? "paho-health-2024" : "cepal-equidad-2023",
      good_direction: s.dir,
      benchmark: {
        oecd: +(s.base * (1 + (rand() - 0.5) * 0.4)).toFixed(2),
        sea_peers: +(s.base * (1 + (rand() - 0.5) * 0.3)).toFixed(2),
        world: +(s.base * (1 + (rand() - 0.5) * 0.2)).toFixed(2),
      },
    };
  });

  // Heatmap is now state-resolution: one cell per subnational state.
  // Drill-down rule: when a country is selected (3-letter ISO matches a known
  // country), only show that country's states. When region-level (LATAM) or
  // unknown geography, fall back to the full set so the user can scan everything.
  const countryISO = geographyId.includes("-")
    ? geographyId.slice(0, geographyId.indexOf("-"))
    : geographyId;
  const isCountryFocus = countryISO in COUNTRY_LABELS;
  const heatmapStates = isCountryFocus
    ? STATES.filter((s) => s.country === countryISO)
    : STATES;
  const heatmap = heatmapStates.map((s) => {
    const r = seededRand(`${slug}|${s.id}`);
    return {
      geography_id: s.id,
      label: s.label,
      country_id: s.country,
      value: r() < 0.05 ? null : +(specs[0].base * (0.55 + r() * 0.9)).toFixed(2),
      citation_id: "wb-wdi-2024",
    };
  });

  const benchmarkBase = specs[0].base;
  const comparison = [
    { geography_id: geographyId, label: COUNTRY_LABELS[geographyId] ?? geographyId, value: indicators[0].value, citation_id: "wb-wdi-2024" },
    { geography_id: "OECD", label: "Promedio OCDE", value: +(benchmarkBase * 1.18).toFixed(2), citation_id: "wb-wdi-2024" },
    { geography_id: "SEA", label: "Pares Sudeste Asiático", value: +(benchmarkBase * 0.94).toFixed(2), citation_id: "wb-wdi-2024" },
    { geography_id: "WORLD", label: "Promedio mundial", value: +(benchmarkBase * 0.9).toFixed(2), citation_id: "wb-wdi-2024" },
    { geography_id: "BEST", label: "Mejor regional", value: +(benchmarkBase * 1.25).toFixed(2), citation_id: "wb-wdi-2024" },
    { geography_id: "WORST", label: "Peor regional", value: rand() < 0.1 ? null : +(benchmarkBase * 0.55).toFixed(2), citation_id: "wb-wdi-2024" },
  ];

  const trendSeries = makeSeries(rand, specs[0].base, specs[0].drift, 11);
  const events = [
    { date: `${trendSeries[1].year}-10-15`, label: "Reforma sectorial", kind: "policy" as const, citation_id: "cepal-equidad-2023" },
    { date: `${trendSeries[5].year}-03-22`, label: "Elecciones generales", kind: "election" as const, citation_id: "vdem-2024" },
    { date: `${trendSeries[7].year}-08-08`, label: "Crisis sanitaria global", kind: "crisis" as const, citation_id: "paho-health-2024" },
  ];

  const otherParams = (Object.keys(INDICATOR_SPECS) as ParameterSlug[]).filter((p) => p !== slug);
  const correlations = otherParams.map((p) => {
    const r = seededRand(`corr|${slug}|${p}|${geographyId}`);
    const rho = +(r() * 1.6 - 0.6).toFixed(2);
    return {
      parameter: p,
      r: rho,
      n: 22,
      citation_id: "wb-wdi-2024",
      scatter: Object.keys(COUNTRY_LABELS).slice(0, 22).map((g) => ({
        x: +(seededRand(`x|${slug}|${g}`)() * 100).toFixed(1),
        y: +(seededRand(`y|${p}|${g}`)() * 100).toFixed(1),
        geography_id: g,
      })),
    };
  });

  const simulator = {
    sliders: [
      { id: "public-spend", label: "Inversión pública", unit: "% PIB", min: 0, max: 12, default: 4, weight: 0.4 },
      { id: "private-coinvest", label: "Co-inversión privada", unit: "x", min: 0, max: 5, default: 1.2, weight: 0.25 },
      { id: "civil-society-share", label: "Co-diseño con sociedad civil", unit: "%", min: 0, max: 100, default: 30, weight: 0.15 },
      { id: "tech-leverage", label: "Apalancamiento tecnológico", unit: "idx", min: 0, max: 1, default: 0.4, weight: 0.2 },
      { id: "horizon-years", label: "Horizonte temporal", unit: "años", min: 1, max: 15, default: 5, weight: 0.0 },
    ],
    kpis: [
      { id: "primary-indicator", label: indicators[0].label, unit: indicators[0].unit, baseline: indicators[0].value ?? 0, formula_id: "linear-weighted" },
      { id: "equity-index", label: "Índice de equidad", unit: "idx", baseline: 0.42, formula_id: "linear-weighted" },
      { id: "fiscal-cost", label: "Costo fiscal acumulado", unit: "% PIB", baseline: 0, formula_id: "linear-weighted" },
    ],
    pilot_template_id: "v1-bankability-template",
  };

  const overview_md =
    `${COUNTRY_LABELS[geographyId] ?? geographyId} muestra un desempeño ` +
    `**${indicators[0].delta_pct && indicators[0].delta_pct > 0 ? "ascendente" : "estancado"}** ` +
    `en ${paramLabel(slug)}, con ${indicators[0].label.toLowerCase()} en ` +
    `${indicators[0].value} ${indicators[0].unit} [[cite:wb-wdi-2024]]. ` +
    `La brecha frente al promedio OCDE permanece relevante [[cite:cepal-equidad-2023]] ` +
    `y los riesgos de captura institucional ameritan vigilancia [[cite:ti-cpi-2024]]. ` +
    `Las correlaciones más fuertes son con educación e infraestructura, lo cual sugiere ` +
    `palancas cruzadas en el diseño de pilotos.`;

  const validatorScore = 0.6 + rand() * 0.3;
  const quarantine = rand() < 0.07;
  const confidence: ParameterPayload["confidence"] = quarantine
    ? "quarantine"
    : validatorScore > 0.8
    ? "high"
    : validatorScore > 0.6
    ? "medium"
    : "low";

  return {
    parameter: (slug as ParameterSlug),
    parameter_label: paramLabel(slug),
    geography_id: geographyId,
    geography_label: COUNTRY_LABELS[geographyId] ?? geographyId,
    geography_level: geographyId.includes("-") ? "state" : geographyId.length === 3 ? "country" : "region",
    generated_at: new Date().toISOString(),
    validator_score: +validatorScore.toFixed(2),
    falsifier_status: quarantine ? "flagged" : "intact",
    quarantine,
    confidence,
    overview_md,
    indicators,
    heatmap,
    comparison,
    trends: { primary: trendSeries, events, primary_citation_id: "wb-wdi-2024" },
    governance: {
      ministry: slug === "salud" ? "Ministerio de Salud" : "Ministerio sectorial",
      regulator: "Agencia regulatoria sectorial",
      oversight: "Contraloría / órgano fiscalizador",
      civil_society: ["Coaliciones académicas", "Organizaciones de pacientes / usuarios", "Sindicatos"],
      capture_risk:
        rand() < 0.4
          ? { level: "medium", note: "Concentración de proveedores y rotación de funcionarios.", citation_id: "ti-cpi-2024" }
          : null,
      notes_md:
        `La gobernanza de ${paramLabel(slug).toLowerCase()} en ${COUNTRY_LABELS[geographyId] ?? geographyId} ` +
        `combina rectoría central con fragmentación operativa subnacional [[cite:cepal-equidad-2023]]. ` +
        `La supervisión externa es formal pero su enforcement varía [[cite:wjp-rol-2024]].`,
    },
    correlations,
    simulator,
    citations: SAMPLE_CITATIONS,
  };
}

export function mockNews(slug: string, geographyId: string): NewsItem[] {
  const rand = seededRand(`news|${slug}|${geographyId}`);
  const sources = ["El País", "La Nación", "O Globo", "Reuters", "AFP", "EFE", "InfoBAE", "Folha de S.Paulo"];
  const today = new Date();
  return Array.from({ length: 10 }).map((_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    return {
      id: `news-${slug}-${geographyId}-${i}`,
      title: `Avance regulatorio en ${slug.replace("-", " ")} · ${COUNTRY_LABELS[geographyId] ?? geographyId} (${i + 1})`,
      source: sources[Math.floor(rand() * sources.length)],
      date: d.toISOString(),
      snippet:
        `Reporte breve sobre el estado del parámetro ${slug} en ${COUNTRY_LABELS[geographyId] ?? geographyId}. ` +
        `Anuncio o evento relevante para el seguimiento. (mock)`,
      url: "https://example.org/news",
      parameter: slug as ParameterSlug,
      geography_id: geographyId,
      lang: "es",
    };
  });
}
