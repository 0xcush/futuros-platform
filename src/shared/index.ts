// Shared types used by both apps/web and apps/api.
// Keep this thin — large types belong in db/src/schema.ts (DB-typed) or app-local files.

export type GeographyLevel = "region" | "country" | "state";

export interface Geography {
  id: string;
  iso_code: string | null;
  slug: string;
  name_es: string;
  name_en: string | null;
  parent_id: string | null;
  level: GeographyLevel;
  centroid: [number, number] | null; // [lon, lat]
  bounding_box: [number, number, number, number] | null; // [minLon, minLat, maxLon, maxLat]
  population: number | null;
  area_km2: number | null;
  capital_city: string | null;
}

export const PARAMETER_SLUGS = [
  "salud",
  "educacion",
  "trabajo-economia",
  "seguridad",
  "justicia-estado-derecho",
  "medio-ambiente-clima",
  "infraestructura",
  "innovacion-soberania-tecnologica",
  "cohesion-social-inclusion",
  "gobernanza-democratica",
] as const;

export type ParameterSlug = (typeof PARAMETER_SLUGS)[number];

export interface Parameter {
  id: string;
  slug: ParameterSlug;
  name_es: string;
  name_en: string;
  display_order: number;
}

// Citation / fact wire types — the data and verification layers build on these.
export interface Citation {
  id: string;
  source_name: string;
  source_url: string;
  vintage: string | null; // ISO date or year
  locale: string | null;
  language: string | null;
  notes: string | null;
}

export interface Fact {
  id: string;
  parameter_id: string;
  geography_id: string;
  indicator: string;
  value: number | null;
  unit: string | null;
  year: number | null;
  citation_id: string;
}

// Per-parameter, per-geography pre-generated content (produced by the content layer, rendered by the parameter page).
export interface ParameterPagePayload {
  overview: string; // markdown, citation_id chips inline as [[cite:...]]
  indicators: IndicatorTile[];
  heatmap: HeatmapPayload | null;
  comparison: ComparisonPayload | null;
  trends: TrendSeries[];
  governance: GovernancePayload;
  correlations: CorrelationPayload[];
  simulator: SimulatorSpec;
  sources: string[]; // citation_ids
  news: NewsItem[];
  meta: {
    parameter_slug: ParameterSlug;
    geography_id: string;
    generated_at: string;
    validator_status: "pass" | "fail" | "pending";
    red_team_status: "pass" | "critical" | "pending";
    quarantine: boolean;
    confidence: "high" | "medium" | "low";
  };
}

export interface IndicatorTile {
  key: string;
  name_es: string;
  value: number | null;
  unit: string;
  delta_pct: number | null;    // signed % change vs 3-year prior mean (matches Indicator.delta_pct)
  sparkline: { t: number; v: number }[];
  citation_id: string | null;
}

export interface HeatmapPayload {
  // values keyed by child geography id (countries when at region; states when at country)
  values: Record<string, number>;
  unit: string;
  scale: "linear" | "log";
}

export interface ComparisonPayload {
  primary_indicator: string;
  bars: { label: string; value: number; citation_id: string | null }[];
  unit: string;
}

export interface TrendSeries {
  indicator: string;
  windows: { window: "10y" | "5y" | "1y"; series: { t: number; v: number }[] }[];
  citation_id: string | null;
}

export interface GovernancePayload {
  governing_bodies: { name: string; role: string; citation_id?: string | null }[];
  capture_risk: "low" | "medium" | "high" | "unknown";
  capture_notes: string | null;
}

export interface CorrelationPayload {
  parameter_b: ParameterSlug;
  rho: number; // -1..1
  n: number;
  notes: string;
}

export interface SimulatorSpec {
  inputs: {
    key: string;
    name_es: string;
    min: number;
    max: number;
    default: number;
    unit: string;
  }[];
  outputs: { key: string; name_es: string; unit: string }[];
  // Default Monte Carlo runs
  n_runs: number;
}

export interface NewsItem {
  id: string;
  title: string;
  source: string;
  url: string;
  published_at: string;
  snippet: string;
  language: "es" | "en" | "pt" | string;
}

// API response envelope.
export interface ApiOk<T> {
  ok: true;
  data: T;
}
export interface ApiErr {
  ok: false;
  error: string;
  detail?: unknown;
}
export type ApiResponse<T> = ApiOk<T> | ApiErr;

// ─── ParameterEnvelope (M2 contract) ─────────────────────────────────────────
// Discriminated union returned by GET /api/parameter/:slug/:geography_id
// inside `data`. Frontend (M1) branches on `status`.

export interface ParameterEnvelopeReady {
  status: "ready";
  parameter: Parameter;
  geography_id: string;
  payload: ParameterPagePayload;
  validator_status: "pass" | "fail" | "pending";
  red_team_status: "pass" | "critical" | "pending";
  quarantine: boolean;
  quarantine_reason?: string | null;
  confidence: "high" | "medium" | "low" | null;
  generated_at: string;
}

export interface ParameterEnvelopeNotGenerated {
  status: "not_generated";
  parameter: Parameter;
  geography_id: string;
  payload: null;
  message: string;
}

export interface ParameterEnvelopeQuarantined {
  status: "quarantined";
  parameter: Parameter;
  geography_id: string;
  payload: ParameterPagePayload | null;
  quarantine_reason: string;
  quarantine_issue_id: string | null;
  generated_at: string | null;
}

export type ParameterEnvelope =
  | ParameterEnvelopeReady
  | ParameterEnvelopeNotGenerated
  | ParameterEnvelopeQuarantined;
