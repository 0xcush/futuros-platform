/**
 * attention.ts — types for the Civic Attention layer (Wikimedia Pageviews).
 *
 * Real Wikipedia pageviews of the DECISION-MAKERS Futuros tracks, per country: who
 * the public is actively reading about, classified by pillar, with per-figure
 * attention trajectories + rising spikes. Complements social-trends (press topics)
 * and civic (coded events). All figures are Wikimedia's own pageviews (method-tagged),
 * country-level (the persona's own country); a figure links to both the real article
 * and the tracked persona record.
 */

export type AttnTrend = "rising" | "falling" | "flat";

export interface AttnFigure {
  persona_id: string;
  name: string;
  role?: string;
  pillar: string | null;
  project: string;       // es.wikipedia / pt.wikipedia
  url: string;           // the Wikipedia article
  views: number;         // summed over the window
  trend: AttnTrend;
  velocity: number;      // z-score spike of recent vs baseline daily views
}

export interface AttnPillarShare {
  parameter: string;
  views: number;
  figures: number;
  share: number;         // share of tracked-figure attention
}

export interface AttentionData {
  geography_id: string;      // ISO3
  generated_at: string;
  window_days: number;
  total_views: number;       // across tracked figures with attention
  figures_tracked: number;   // resolvable personas with attention
  figures: AttnFigure[];     // ranked by views (capped)
  by_pillar: AttnPillarShare[];
  rising: AttnFigure[];      // sharpest attention spikes
  source: "Wikimedia Pageviews";
  method: "pageview-attention";
  note: string;
}

export interface AttnIndexEntry {
  geography_id: string;
  total_views: number;
  figures_tracked: number;
  top_figure?: string;
  top_pillar?: string;
}

export interface AttentionIndex {
  generated_at: string;
  window_days: number;
  countries: string[];
  keys: AttnIndexEntry[];
  hot: { geography_id: string; persona_id: string; name: string; pillar: string | null; velocity: number; views: number; url: string }[];
}
