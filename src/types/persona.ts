/**
 * Extended persona schema.
 *
 * Wraps `persona-profile.ts` (the original public-record contract) and adds:
 * - voting_record (where public)
 * - conflicts_of_interest (financial disclosure summary)
 * - parameter_positions (-2..+2 with citation, per parameter)
 * - engagement_strategy (best contact channel + known intermediaries)
 * - linked_pilots / linked_proposals
 * - committee / party / chamber for legislators
 * - jurisdiction / court for judiciary
 * - subnational fields
 * - private-sector fields
 * - draft flag for personas with <3 sourced facts
 *
 * Everything is optional so existing persona JSON keeps validating.
 */

import type {
  PersonaProfile,
  PersonaRole,
  PublicRecordEvent,
} from "./persona-profile";
import type { ParameterSlug } from "@futuros/shared";

export type ExtendedRole =
  | PersonaRole
  // judiciary
  | "juez-constitucional"
  | "juez-supremo"
  | "fiscal-general"
  // regulators
  | "regulador-telecom"
  | "regulador-antimonopolio"
  | "regulador-banco-central"
  | "regulador-electoral"
  | "regulador-datos"
  | "regulador-ia"
  // private sector
  | "ceo"
  // civil society
  | "lider-indigena"
  | "ong-director";

export interface VoteRecord {
  /** Bill id (preferably matching public/data/legislation/bills.json) or free-form. */
  bill_id: string;
  bill_title?: string;
  date: string;                          // ISO yyyy-mm-dd
  vote: "for" | "against" | "abstain" | "absent";
  source: string;                        // outlet / chamber roll-call URL label
  url?: string;
}

export interface ConflictOfInterest {
  kind: "asset" | "directorship" | "consulting" | "family" | "donor" | "other";
  description: string;                   // ES short summary, public-record only
  source: string;
  url?: string;
  /** ISO date of the disclosure or the report. */
  disclosed_at?: string;
}

export interface ParameterPosition {
  parameter: ParameterSlug;
  /** -2 strong opposition, -1 lean opposition, 0 neutral, +1 lean support, +2 strong support. */
  score: -2 | -1 | 0 | 1 | 2;
  /** Verbatim or close paraphrase of the public statement that anchors the score. */
  citation: string;
  source: string;
  url?: string;
  date?: string;
}

export interface EngagementStrategy {
  /** "carta-formal" | "intermediario" | "press" | "evento" | "directo" | "tercero-multilateral" etc. */
  best_channel: string;
  /** Persona ids of known intermediaries (other personas in this dataset). */
  intermediaries: string[];
  /** Short ES note on the recommended approach. */
  note?: string;
}

/* ── Deep-research biographical layer (persona-deepen pass) ──
 * Additive, public-record only. Emitted by scripts/persona-deepen-wf.js and
 * merged by scripts/apply-persona-patches.mjs. All optional. */
export interface EducationEntry {
  degree?: string;
  field?: string;
  institution: string;
  country?: string;
  year?: string | null;
}

export interface CareerEntry {
  role: string;
  organization: string;
  start?: string | null;
  end?: string | null;
  note?: string;
}

export interface AwardEntry {
  title: string;
  year?: string | null;
  organization?: string;
  source?: string;
  url?: string;
}

export interface PublicationEntry {
  title: string;
  year?: string | null;
  venue?: string;
  type?: "book" | "paper" | "article" | "report" | "dataset" | "other";
  url?: string;
}

export interface SocialMediaEntry {
  platform:
    | "x"
    | "linkedin"
    | "instagram"
    | "facebook"
    | "youtube"
    | "tiktok"
    | "threads"
    | "bluesky"
    | "github"
    | "personal_site"
    | "other";
  handle?: string;
  url?: string;
}

/** A second (or further) public office the same person concurrently holds.
 * Used when one person occupies multiple matrix slots (e.g. Chief Justice of
 * both the Supreme and Constitutional courts, or central-bank governor who is
 * also the financial regulator). Consolidated into a single profile by
 * scripts/merge-dual-roles.mjs so each person appears once with all their roles. */
export interface AdditionalRole {
  title: string;
  agency: string;
  role?: ExtendedRole;
  /** ISO date the person took on this role, if known. */
  role_since?: string;
  /** The office-slot id this role was merged from (provenance; not a live file). */
  office_id?: string;
}

export interface PersonaExtensions {
  /** Override base role with the broader extended-role taxonomy. */
  extended_role?: ExtendedRole;
  /** Further concurrent offices this person holds (beyond the primary role/title/agency). */
  additional_roles?: AdditionalRole[];
  // Legislators
  chamber?: "diputados" | "senadores" | "asamblea" | "congreso-unicameral";
  party?: string;
  party_id?: string;
  committee?: string[];                 // committee names ES
  district?: string;                    // electoral district / state
  // Judiciary
  court?: string;                       // "Corte Suprema", "Corte Constitucional" etc.
  jurisdiction?: string;
  appointment_term_ends?: string;       // ISO
  // Regulators
  regulator_agency?: string;            // ANATEL, SUBTEL, BCRA, CNV, etc.
  // Subnational
  city?: string;                        // for alcaldes
  state_region?: string;                // for gobernadores
  // Private sector
  company?: string;
  industry?: "fintech" | "saas" | "ecommerce" | "media" | "energy" | "telecom" | "banking" | "agri" | "healthtech" | "edtech" | "logistics" | "ai" | "biotech" | "other";
  // Civil society
  organization?: string;
  // Extended public record
  voting_record?: VoteRecord[];
  conflicts_of_interest?: ConflictOfInterest[];
  parameter_positions?: ParameterPosition[];
  engagement_strategy?: EngagementStrategy;
  linked_pilots?: string[];             // pilot slugs
  linked_proposals?: string[];          // proposal ids (e.g. PROP-010)
  appointed_by?: string;                // persona id
  mentored_by?: string[];               // persona ids
  /** Free-form recent public statements last-12-months (date+url). */
  public_statements?: PublicRecordEvent[];
  /** True if profile has <3 sourced facts and needs verification. */
  draft?: boolean;
  // ── Deep-research biographical layer (persona-deepen pass, all additive) ──
  /** Nicknames, maiden names, common short forms. */
  also_known_as?: string[];
  /** ES birthplace string ("Córdoba, Argentina"). */
  birth_place?: string;
  /** Spoken/working languages. */
  languages?: string[];
  /** Full education history. */
  education?: EducationEntry[];
  /** Full professional timeline, chronological. */
  career?: CareerEntry[];
  /** Awards & honors. */
  awards?: AwardEntry[];
  /** Books, key papers, landmark articles. */
  publications?: PublicationEntry[];
  /** Verified social-media / web presence. */
  social_media?: SocialMediaEntry[];
}

export type ExtendedPersona = PersonaProfile & PersonaExtensions;

export interface ExtendedPersonaIndexEntry {
  id: string;
  name: string;
  iso3: string;
  multilateral?: boolean;
  layer: 1 | 2 | 3;
  role: PersonaRole;
  extended_role?: ExtendedRole;
  title: string;
  agency: string;
  parameter_affinity: ParameterSlug[];
  party?: string;
  chamber?: string;
  committee?: string[];
  company?: string;
  draft?: boolean;
  last_event_date?: string;
}
