// Row and input types for the per-user workspace. Timestamps are ISO
// strings at this boundary; the Drizzle store converts Date <-> string so the
// handlers and tests never touch driver types.

export type Locale = "es" | "en" | "pt";

/** The profile slice the account endpoints need beyond the session user. */
export interface AccountUser {
  id: string;
  email: string;
  name: string | null;
  locale: Locale;
  image: string | null;
  deletedAt: string | null;
  createdAt: string | null;
}

export interface PreferenceEntry {
  key: string;
  value: unknown;
}

export const SAVED_KINDS = ["watchlist", "explore_view", "compare_pilots", "compare_personas", "portfolio"] as const;
export type SavedKind = (typeof SAVED_KINDS)[number];

export interface SavedItemRow {
  id: string;
  owner_user_id: string | null;
  organization_id: string | null;
  kind: SavedKind;
  name: string;
  payload: unknown;
  visibility: "private" | "org";
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface SavedItemInsert {
  owner_user_id: string;
  kind: SavedKind;
  name: string;
  payload: unknown;
}

export const CIVIC_KINDS = ["vote", "amendment", "consensus", "comment", "qvote"] as const;
export type CivicKind = (typeof CIVIC_KINDS)[number];

export interface CivicRow {
  id: string;
  user_id: string;
  kind: CivicKind;
  target_id: string;
  payload: Record<string, unknown>;
  created_at: string;
  revoked_at: string | null;
}

export interface CivicInsert {
  user_id: string;
  kind: CivicKind;
  target_id: string;
  payload: Record<string, unknown>;
}

/** One group of a SQL tally: how many live rows carry `value` on `target_id`. */
export interface CivicTallyRow {
  target_id: string;
  value: string | null;
  n: number;
}

export type CivicTallyScope = { target: string } | { prefix: string };

export interface AuditExportRow {
  id: string;
  action: string;
  target: string | null;
  ua_class: string | null;
  meta: Record<string, unknown>;
  created_at: string;
}

export interface ConversationRow {
  id: string;
  owner_user_id: string | null;
  organization_id: string | null;
  title: string;
  visibility: "private" | "org";
  last_message_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  seq: number;
  role: "user" | "assistant";
  content: string;
  citations: unknown;
  viz: unknown;
  followups: unknown;
  generation_id: string | null;
  model: string | null;
  truncated: boolean;
  created_at: string;
}
