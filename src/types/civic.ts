/**
 * civic.ts — types for the Civic Pulse layer (GDELT Events / CAMEO).
 *
 * A machine-coded civic-activity signal per country (and state/ADM1): protest and
 * unrest intensity, a Goldstein-based cooperation↔conflict "climate index", event-
 * type mix, and cited sample events. Complements the topic-based social-trends
 * (src/types/trends.ts). All figures are derived from GDELT's coded events and are
 * directional/method-tagged — never presented as authoritative counts.
 */

export type CivicDirection = "rising" | "falling" | "flat";

export interface CivicCategory {
  root: number;          // CAMEO EventRootCode 1..20
  label_es: string;
  label_en: string;
  events: number;        // event count
  articles: number;      // total article salience
}

export interface CivicSample {
  url: string;
  day: string;
  category_es: string;
  category_en: string;
  goldstein: number;     // −10..+10
  articles: number;
}

export interface CivicAdm1 {
  code: string;
  name: string;
  events: number;
  protest: number;       // protest-event count (CAMEO root 14)
  unrest: number;        // protest + coerce/assault/fight/mass-violence
  climate: number;       // article-weighted mean Goldstein (−10..+10)
  share: number;         // share of national events
}

export interface CivicDailyPoint {
  date: string;
  events: number;
  unrest: number;
  climate: number | null;  // mean Goldstein that day
}

export interface CivicData {
  geography_id: string;      // ISO3
  generated_at: string;
  window_days: number;
  total_events: number;
  /** Article-weighted mean Goldstein (−10 conflict … +10 cooperation). */
  climate_index: number;
  climate_label: "conflictivo" | "tenso" | "mixto" | "estable" | "cooperativo";
  /** false when too few events (<12) for the climate label to be meaningful. */
  climate_sufficient: boolean;
  coop_share: number;        // share of events that are cooperation (QuadClass 1–2)
  conflict_share: number;    // share that are conflict (QuadClass 3–4)
  protest_events: number;
  unrest_events: number;
  unrest_velocity: number;   // z-score spike of recent unrest volume
  unrest_trend: CivicDirection;
  series: CivicDailyPoint[];
  top_categories: CivicCategory[];
  adm1: CivicAdm1[];
  sample_events: CivicSample[];
  source: "GDELT Events (CAMEO)";
  method: "machine-coded";
}

export interface CivicIndexEntry {
  geography_id: string;
  total_events: number;
  climate_index: number;
  climate_label: CivicData["climate_label"];
  protest_events: number;
  unrest_events: number;
  unrest_velocity: number;
}

export interface CivicIndex {
  generated_at: string;
  window_days: number;
  countries: string[];
  keys: CivicIndexEntry[];
  /** Countries with the sharpest unrest spikes (velocity desc). */
  hot: CivicIndexEntry[];
}
