/**
 * Persona-profile contract (Named Decision-Maker Layer).
 *
 * Profiles are public-record only. Engagement state is local-only
 * (per-browser localStorage), never persisted in the JSON seed files.
 */

import type { ParameterSlug } from "@futuros/shared";

export type PersonaLayer = 1 | 2 | 3;

export type PersonaRole =
  | "presidente"
  | "vicepresidente"
  | "ministro"
  | "viceministro"
  | "consejero"
  | "legislador"
  | "alcalde"
  | "gobernador"
  | "multilateral-lead"
  | "fundador"
  | "investigador"
  | "academico"
  | "periodista"
  | "activista"
  | "empresario";

export type Sentiment = "favorable" | "neutral" | "skeptical" | "unknown";

export type EngagementState = "cold" | "introduced" | "engaged" | "champion";

export type PublicRecordKind =
  | "speech"
  | "op-ed"
  | "vote"
  | "hire"
  | "resignation"
  | "social"
  | "interview"
  | "press"
  | "policy"
  | "appointment";

export interface PublicRecordEvent {
  date: string;            // ISO yyyy-mm-dd
  kind: PublicRecordKind;
  title: string;           // ES short label
  excerpt?: string;        // 1–2 sentence excerpt of what was said/done
  source: string;          // outlet / agency name
  url?: string;            // primary-source URL when available
  parameters?: ParameterSlug[]; // tags
}

export interface StatedPosition {
  parameter: ParameterSlug;
  sentiment: Sentiment;
  excerpt: string;         // verbatim or close-paraphrase, ES
  source: string;
  url?: string;
  date?: string;
}

export interface InfluenceEdge {
  /** Slug of another persona (preferred) or a free-form name when off-platform. */
  to_slug?: string;
  to_name: string;
  to_role?: string;
  /** Plain-language relationship: "asesor de", "aliado", "presiona a", etc. */
  relation: string;
}

export interface PersonaSource {
  label: string;           // "Presidencia.gob.ar", "El País", etc.
  url: string;
  retrieved_at: string;    // ISO date
  kind?: "official" | "press" | "social" | "registry";
}

export interface PersonaProfile {
  /** url-safe id; matches the file basename in public/data/personas/<id>.json */
  id: string;
  name: string;
  /** ISO3 country code; for multilateral leads use the host country or "MUL". */
  iso3: string;
  /** "MUL" if the person operates above any single country (multilateral). */
  multilateral?: boolean;
  layer: PersonaLayer;
  role: PersonaRole;
  /** Free-form ES title — "Presidente de la Nación", "Ministra de Ciencia", etc. */
  title: string;
  agency: string;          // ES — "Presidencia", "BID", "CEPAL", "Ministerio de…"
  role_since?: string;     // ISO date when current role started
  birth_year?: number;
  bio: string;             // 1–3 sentence ES bio — public record only
  parameter_affinity: ParameterSlug[]; // top parameters this person operates on
  why_now?: string;        // most recent dated event creating an opening
  why_now_date?: string;   // ISO
  tailored_ask: {
    /** Default 1–2-sentence ES draft of what to ask them — falls back when no persona-specific override exists. */
    default: string;
    /** Optional audience-specific overrides; reserved for downstream surfaces. */
    political?: string;
    multilateral?: string;
    investor?: string;
    founder?: string;
    ngo?: string;
    journalist?: string;
  };
  public_record: PublicRecordEvent[];
  positions: StatedPosition[];
  influence: InfluenceEdge[];
  sources: PersonaSource[];
  /** Mark fields the seed could not verify from public record. */
  unknowns?: string[];
  /** Last refresh date (ISO) — separate from individual events. */
  last_updated: string;
}

export interface PersonaIndexEntry {
  id: string;
  name: string;
  iso3: string;
  multilateral?: boolean;
  layer: PersonaLayer;
  role: PersonaRole;
  title: string;
  agency: string;
  parameter_affinity: ParameterSlug[];
  /** Date of the most-recent public-record event — for sorting / display. */
  last_event_date?: string;
}

/** Shadow snapshot — computed by the autonomous daemon, baked from state/shadows/. */
export interface PersonaShadow {
  slug: string;
  name: string;
  country: string;
  layer: PersonaLayer;
  readiness: number;             // 0–100 engagement-readiness composite
  top_blocker: string | null;
  blockers: { reason: string; delta: number }[];
  boosts: { reason: string; delta: number }[];
  red_flags: string[];
  mandate_days_left: number | null;
  days_since_update: number | null;
  active_hooks: string[];
  posture_volatility: number;
  relationship_status: string;
  role: string;
  institution: string;
  computed_at: string;
}

export interface PersonaShadowIndexEntry {
  slug: string;
  name: string;
  country: string;
  layer: PersonaLayer;
  readiness: number;
  top_blocker: string | null;
  mandate_days_left: number | null;
  days_since_update: number | null;
  relationship_status: string;
  computed_at: string;
}

export interface EngagementRecord {
  state: EngagementState;
  note?: string;
  updated_at: string;      // ISO
}

export const ENGAGEMENT_STATES: EngagementState[] = [
  "cold",
  "introduced",
  "engaged",
  "champion",
];

export const ENGAGEMENT_LABELS: Record<EngagementState, { es: string; en: string }> = {
  cold:        { es: "frío",        en: "cold" },
  introduced:  { es: "presentado",  en: "introduced" },
  engaged:     { es: "comprometido", en: "engaged" },
  champion:    { es: "embajador",   en: "champion" },
};
