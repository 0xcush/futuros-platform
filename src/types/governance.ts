/**
 * Governance schemas.
 *
 * Covers: extended bill tracker, proposals (re-exported), elections,
 * constitutional revisions, AI governance per country, per-domain
 * transparency.
 */

import type { ParameterSlug } from "@futuros/shared";

// ─── Bills (extended) ────────────────────────────────────────────────────────

export type BillFlag = "risk" | "conflict" | "opportunity" | "watch";

export interface BillExtended {
  id: string;
  country: string;             // iso3
  bill_id: string;             // local id, e.g. "PL 1842/2026"
  date_introduced: string;     // ISO yyyy-mm-dd
  title: string;
  sponsor: string;
  status: string;
  parameters: ParameterSlug[];
  flag: BillFlag;
  flag_label?: string;
  excerpt: string;
  analysis?: {
    what_it_says: string;
    who_it_affects: string;
    what_to_watch: string;
  };
  /** Official parliament/congress URL. */
  official_url: string;
  /** [track] deep link — usually a hash anchor or filter for this bill on the chamber site. */
  track_url: string;
  /** Linked persona ids who sponsor / oppose. */
  linked_personas?: {
    sponsors?: string[];
    opposition?: string[];
  };
  draft?: boolean;
}

// ─── Elections ───────────────────────────────────────────────────────────────

export type ElectionLevel = "national-presidential" | "national-legislative" | "constitutional-referendum" | "subnational-governor" | "subnational-mayoral" | "primary";

export interface Election {
  id: string;
  iso3: string;
  level: ElectionLevel;
  /** ES short label, e.g. "Elecciones presidenciales Chile 2025" — but for 2026-2028 cycle. */
  title: string;
  /** ISO yyyy-mm-dd (first round). */
  date: string;
  /** Optional ISO yyyy-mm-dd (run-off). */
  runoff_date?: string;
  status: "scheduled" | "tentative" | "completed" | "annulled";
  body?: string;                    // "Presidencia", "Cámara de Diputados", etc.
  district?: string;
  notes?: string;
  /** Persona ids of declared candidates. */
  candidates?: string[];
  official_url?: string;
  sources: { label: string; url: string }[];
  draft?: boolean;
}

// ─── Constitutional revisions / referenda ───────────────────────────────────

export interface ConstitutionalProcess {
  id: string;
  iso3: string;
  title: string;
  kind: "constituent-assembly" | "referendum" | "amendment" | "judicial-review" | "reform-commission";
  status: "in-progress" | "proposed" | "rejected" | "ratified" | "stalled";
  start_date: string;             // ISO
  expected_end?: string;          // ISO
  summary: string;
  key_articles?: string[];
  parameters: ParameterSlug[];
  linked_personas?: string[];
  sources: { label: string; url: string }[];
  draft?: boolean;
}

// ─── AI governance per country ──────────────────────────────────────────────

export type AIRegStatus = "none" | "draft" | "proposed" | "in-effect" | "partial";

export interface AIGovernanceCountry {
  iso3: string;
  country: string;
  generated_at: string;
  data_protection: {
    status: AIRegStatus;
    law_name?: string;
    enacted?: string;             // ISO date
    authority?: string;
    summary: string;
    url?: string;
  };
  national_ai_strategy: {
    status: AIRegStatus;
    name?: string;
    published?: string;
    horizon?: string;             // "2024-2030"
    summary: string;
    url?: string;
  };
  ai_law: {
    status: AIRegStatus;
    name?: string;
    bill_ref?: string;            // matches BillExtended id when available
    summary: string;
    url?: string;
  };
  sandbox: {
    status: AIRegStatus;
    program?: string;
    summary: string;
    url?: string;
  };
  authority: {
    exists: boolean;
    name?: string;
    url?: string;
    summary?: string;
  };
  linked_personas?: string[];
  parameter: ParameterSlug;       // canonical anchor parameter
  notes?: string;
  draft?: boolean;
}

// ─── Per-domain transparency ────────────────────────────────────────────────

export type TransparencyDomain = "budget" | "procurement" | "judiciary" | "media" | "data";

export interface TransparencyCountry {
  iso3: string;
  country: string;
  generated_at: string;
  scores: Record<TransparencyDomain, {
    /** 0-100 — composite score per domain. */
    score: number;
    /** "improving" | "stable" | "deteriorating" */
    trend: "improving" | "stable" | "deteriorating";
    summary: string;
    sources: { label: string; url: string; year?: number }[];
  }>;
  draft?: boolean;
}

// ─── Counter-narrative ──────────────────────────────────────────────────────

export interface CounterNarrativeEntry {
  id: string;
  parameter: ParameterSlug;
  mainstream: string;             // the prevailing narrative (1-3 sentences)
  counter: string;                // the evidence-based counter (1-3 sentences)
  evidence: { label: string; url: string; year?: number }[];
}

export interface CounterNarrativeMatrixBundle {
  generated_at: string;
  entries: CounterNarrativeEntry[];
}
