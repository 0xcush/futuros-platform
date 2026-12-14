// Client mirrors of server/account shapes (kept separate so the SPA bundle
// never imports server code).

export type PreferenceKey = "lang" | "ui" | "chat_model" | "tour" | "pwa_install_dismissed";

export interface TourPreference {
  seen_version?: string;
  resume_at?: string | null;
  soft_closed?: boolean;
  coach_seen_version?: string;
}

export interface UiPreference {
  haptics?: boolean;
  reducedMotionOverride?: "system" | "on" | "off";
}

export type SavedKind = "watchlist" | "explore_view" | "compare_pilots" | "compare_personas" | "portfolio";
export type SingletonKind = "watchlist" | "compare_pilots" | "compare_personas";

export interface SavedItem<P = unknown> {
  id: string;
  kind: SavedKind;
  name: string;
  payload: P;
  created_at: string;
  updated_at: string;
}

export type CivicKind = "vote" | "amendment" | "consensus" | "comment" | "qvote";

export interface CivicPublicRow {
  id: string;
  kind: CivicKind;
  target: string;
  payload: Record<string, unknown>;
  created_at: string;
  mine: boolean;
  endorsements?: number;
  endorsed_by_me?: boolean;
  my_endorsement_id?: string | null;
}

export interface CivicGetResponse {
  ok: true;
  kind: CivicKind;
  target: string;
  mine?: CivicPublicRow | null;
  counts?: { support: number; concern: number; oppose: number };
  count?: number;
  vectors?: string[];
  items?: CivicPublicRow[];
}

export interface CivicSummaryRow {
  support: number;
  concern: number;
  oppose: number;
  count: number;
}
