/**
 * Public TypeScript contract for the parameter-page payload.
 * The API and the agent layer materialize this shape.
 * Source of truth — keep in sync with v2/docs/CONTRACTS.md.
 */

export type Confidence = "high" | "medium" | "low" | "quarantine";

export type ParameterSlug =
  | "salud"
  | "educacion"
  | "trabajo-economia"
  | "seguridad"
  | "justicia-estado-derecho"
  | "medio-ambiente-clima"
  | "infraestructura"
  | "innovacion-soberania-tecnologica"
  | "cohesion-social-inclusion"
  | "gobernanza-democratica";

export type GeographyLevel = "region" | "country" | "state";

/**
 * Privacy cost + provenance for a value that may derive from individual-level data
 * (the wearable / personal-data case — see DATA_PRIVATE_GRANULAR_PLAN.md).
 *
 * ABSENT ⇒ public official statistic, no individuals touched — today's default,
 * so every existing payload stays valid byte-for-byte. PRESENT ⇒ the value passed
 * through a privacy mechanism and MUST carry its budget. This is the honest twin of
 * a citation: a citation says where a number came from; this says what it cost.
 */
export interface PrivacyProvenance {
  /** Which layer of the granularity ladder produced this value. */
  layer: "L4-public" | "L3-enclave" | "L2-federated";
  /** How the value relates to individuals. */
  basis:
    | "official-aggregate"     // published stat, no individual data touched (default)
    | "dp-aggregate"           // differential-privacy noise added over individual records
    | "secure-agg"             // federated masked sum (usually + dp)
    | "synthetic";             // generated from a DP-fit model
  /** Differential-privacy budget spent. null ⇒ not applicable (official stat). */
  epsilon?: number | null;
  /** DP failure probability (the δ in (ε,δ)-DP). */
  delta?: number | null;
  /** Noise mechanism, when basis is dp/secure-agg. */
  mechanism?: "laplace" | "gaussian" | "secure-agg+gaussian" | "none";
  /** k-anonymity floor: min individuals contributing to this cell. Suppress below. */
  min_cohort?: number;
  /** Data-trust release id, linking to the ε-ledger audit trail when layer is L3. */
  release_id?: string;
}

export interface Citation {
  id: string;                  // citation_id, stable across surfaces
  source: string;              // "World Bank", "PAHO", "INEGI"
  title: string;
  url?: string;
  /** Wayback Machine deep link when FUTUROS_WAYBACK archival succeeded. */
  archive_url?: string;
  retrieved_at: string;        // ISO date
  year?: number;
  excerpt?: string;
  doi?: string;
  notes?: string;
  privacy?: PrivacyProvenance; // additive; absent ⇒ official aggregate (no individuals)
}

export interface IndicatorPoint {
  year: number;
  value: number;
}

export interface Indicator {
  id: string;
  label: string;               // ES
  unit: string;                // "%", "USD", "/100k", "años"
  value: number | null;
  delta_pct: number | null;    // signed % change vs 3-year prior mean (smoothed baseline; avoids COVID-era noise)
  series: IndicatorPoint[];    // last 10y
  citation_id: string;
  good_direction: "up" | "down" | "neutral";
  benchmark?: { oecd?: number; sea_peers?: number; world?: number };
  privacy?: PrivacyProvenance; // additive; absent ⇒ official aggregate (no individuals)
}

export interface ComparisonRow {
  geography_id: string;
  label: string;
  value: number | null;        // null = missing — render as gap, not zero
  citation_id: string;
}

export interface TrendEvent {
  date: string;                // ISO
  label: string;
  kind: "election" | "treaty" | "crisis" | "policy" | "other";
  citation_id: string;
}

export interface GovernanceLens {
  ministry?: string;
  regulator?: string;
  oversight?: string;
  civil_society: string[];
  capture_risk: { level: "low" | "medium" | "high"; note: string; citation_id: string } | null;
  notes_md: string;            // narrative-writer output, citation chips inline as [[cite:ID]]
}

export interface CorrelationLeaf {
  parameter: ParameterSlug;
  r: number;                   // -1..1
  n: number;
  citation_id: string;
  scatter?: { x: number; y: number; geography_id: string }[];
}

export interface SimulatorSlider {
  id: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  default: number;
  weight: number;              // contribution to KPI
}

export interface SimulatorKpi {
  id: string;
  label: string;
  unit: string;
  baseline: number;
  formula_id: string;
}

export interface SimulatorSpec {
  sliders: SimulatorSlider[];
  kpis: SimulatorKpi[];
  pilot_template_id: string | null;
}

export interface NewsItem {
  id: string;
  title: string;
  source: string;
  date: string;                // ISO
  snippet: string;
  url: string;
  parameter: ParameterSlug;
  geography_id: string;
  lang: "es" | "en" | "pt";
}

export type SourceTier = "primary" | "secondary" | "curated" | "social";

/** Multi-provider document (newspaper / RSS / gazette / search) — extends NewsItem. */
export interface DocumentItem extends NewsItem {
  provider: string;            // "gdelt" | "exa" | "rss" | "gazette"
  source_tier: SourceTier;
  entities?: string[];
}

export type SignalType =
  | "policy_announcement" | "funding" | "incident"
  | "milestone" | "risk" | "contradiction"
  // Deterministic earth-observation source (Climate TRACE / INPE) — emitted by
  // bake-earthobs-signals.ts, never by the LLM extraction pass.
  | "earth_obs";

/** Structured, cited fact extracted from a document (every figure traces to source). */
export interface Signal {
  id: string;
  type: SignalType;
  claim_es: string;
  claim_en: string;
  figure?: string;
  date: string;
  geography_id: string;
  parameter: string;
  source_url: string;
  source_name: string;
  confidence: number;
  extracted_at: string;
  doc_id: string;
}

export interface ParameterPayload {
  parameter: ParameterSlug;
  parameter_label: string;
  geography_id: string;
  geography_label: string;
  geography_level: GeographyLevel;
  generated_at: string;
  /** Vintage tag of the narrative (overview_md*), e.g. "v2.0-2026-05". Data
   *  refreshes can advance indicators/citations WITHOUT regenerating the
   *  narrative, so this may trail generated_at — the UI must label the
   *  narrative with this date, not with generated_at. */
  narrative_version?: string;
  validator_score: number;     // 0..1
  falsifier_status: "intact" | "flagged" | "broken";
  quarantine: boolean;
  confidence: Confidence;

  // Block 1
  overview_md: string;         // narrative with [[cite:ID]] chips
  overview_md_es?: string;     // localized variants when available
  overview_md_en?: string;
  overview_md_pt?: string;
  // Block 2
  indicators: Indicator[];
  // Block 3
  heatmap: { geography_id: string; label?: string; country_id?: string; value: number | null; citation_id: string }[];
  // Block 4
  comparison: ComparisonRow[];
  // Block 5
  trends: { primary: IndicatorPoint[]; events: TrendEvent[]; primary_citation_id: string };
  // Block 6
  governance: GovernanceLens;
  // Block 7
  correlations: CorrelationLeaf[];
  // Block 8
  simulator: SimulatorSpec;
  // Block 9
  citations: Citation[];       // deduplicated, all referenced from blocks above
  // Block 10 hydrated client-side; payload may include first page
  news?: NewsItem[];
}
