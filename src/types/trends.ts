/**
 * Public contract for the social-trends ("pulse") layer.
 *
 * Baked by scripts/bake-trends.ts to:
 *   - public/data/social-trends/<pillar>__<ISO3>.json → TrendData (per pillar×country)
 *   - public/data/social/<ISO3>.json                  → SocialRollup (country, cross-pillar)
 *   - public/data/social-trends/_index.json           → TrendsIndex (manifest + hot board)
 *
 * Honesty: every figure is a DERIVED aggregate (mention volume, average tone) over
 * cited sample posts; sentiment carries its method; per-state volume is a
 * nearest-centroid assignment of geo-located mentions (never polygon containment).
 */

export type TrendDirection = "rising" | "flat" | "falling";
export type SentimentMethod = "gdelt_tone" | "llm_rubric" | null;

export interface TrendSamplePost {
  url: string;
  title: string;
  source: string;          // outlet / subreddit / channel
  date: string;            // ISO; "" if unknown
  platform: string;        // "gdelt" | "reddit" | "youtube" | "googletrends"
  lang: "es" | "en" | "pt";
  score?: number;          // engagement when available
}

export interface TrendTopic {
  id: string;
  label_es: string;
  label_en: string;
  keywords: string[];
  volume: number;          // posts matching this topic in the window
  trend: TrendDirection;   // recent half vs older half of the window
  sentiment: number | null;        // -1..1; null unless the LLM pass ran
  sentiment_method: SentimentMethod;
  platforms: string[];     // contributing providers
  sample_posts: TrendSamplePost[];
}

export interface TrendAdm1Cell {
  code: string;            // ISO 3166-2 subdivision code (atlas state id)
  name: string;
  volume: number;          // nearest-centroid mention count
  share: number;           // 0..1 of the country total
}

export interface TrendDailyPoint {
  date: string;            // YYYY-MM-DD
  volume: number;
  tone: number | null;     // mean tone that day, normalized -1..1
}

export interface TrendData {
  parameter: string;       // pillar slug
  geography_id: string;    // ISO3
  generated_at: string;
  window_days: number;
  total_volume: number;
  velocity: number;        // z-score of recent volume vs trailing baseline
  trend: TrendDirection;
  mean_sentiment: number | null;
  sentiment_method: SentimentMethod;
  series: TrendDailyPoint[];
  topics: TrendTopic[];
  adm1: TrendAdm1Cell[];   // per-state breakdown (empty when no geo provider)
  platforms: string[];     // providers that contributed this cell
  sources: string[];       // registry SourceKeys backing it (e.g. ["GDELT"])
}

export interface SocialPillarCell {
  parameter: string;
  volume: number;
  velocity: number;
  trend: TrendDirection;
  mean_sentiment: number | null;
  top_topic?: { label_es: string; label_en: string; volume: number };
}

export interface SocialRollup {
  geography_id: string;    // ISO3
  generated_at: string;
  window_days: number;
  total_volume: number;
  mean_sentiment: number | null;
  platforms: string[];
  by_pillar: SocialPillarCell[];
  adm1: TrendAdm1Cell[];                 // cross-pillar per-state mention volume
  top_topics: (TrendTopic & { parameter: string })[]; // hottest topics across pillars
}

export interface TrendsIndexEntry {
  parameter: string;
  geography_id: string;
  volume: number;
  velocity: number;
  trend: TrendDirection;
  mean_sentiment: number | null;
  top_topic?: string;      // label_es of the lead topic
}

export interface TrendsIndex {
  generated_at: string;
  window_days: number;
  platforms: string[];
  countries: string[];     // ISO3s with a rollup
  keys: TrendsIndexEntry[];          // every (pillar×country) cell baked
  hot: TrendsIndexEntry[];           // top rising cells across the platform
}
