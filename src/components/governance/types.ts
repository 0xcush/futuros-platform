import type { ParameterSlug } from "@/shared";
import type { BillFlag } from "@/types/governance";

export interface AIProvenance {
  model: string;
  prompt: string;
  ran_at: string;
  prompt_hash?: string;
  output_hash?: string;
  agent?: string;
}

export interface PolicyProposal {
  id: string;
  slug: string;
  title: string;
  parameters: ParameterSlug[];
  country_scope: string[];
  scope_label: string;
  summary: string;
  body_md: string;
  position: string;
  counter_position: string;
  ai_provenance: AIProvenance;
}

export type FlagKind = BillFlag;

export interface BillAnalysis {
  what_it_says: string;
  who_it_affects: string;
  what_to_watch: string;
}

export interface Bill {
  id: string;
  country: string;
  bill_id: string;
  date_introduced: string;
  title: string;
  sponsor: string;
  status: string;
  parameters: ParameterSlug[];
  flag: FlagKind;
  flag_label: string;
  excerpt: string;
  analysis: BillAnalysis;
  ai_provenance: AIProvenance;
  synthetic_for_demo: boolean;
}

export interface AIRunSummary {
  window_days: number;
  total_calls: number;
  total_spend_usd: number;
  avg_latency_ms: number;
  p95_latency_ms: number;
  models_used: { model: string; calls: number; share: number }[];
  prompts_versioned: number;
  drift_events_30d: number;
  ci_truth_gate_passes_30d: number;
  ci_truth_gate_failures_30d: number;
  active_agents: number;
}

export interface AIRun {
  id: string;
  ts: string;
  model: string;
  surface: string;
  agent: string;
  prompt_hash: string;
  output_hash: string;
  trigger: string;
  latency_ms: number;
  cost_usd: number;
  tokens_in: number;
  tokens_out: number;
}

export interface DriftEvent {
  id: string;
  detected_at: string;
  agent: string;
  prompt_hash: string;
  kind: string;
  severity: "low" | "medium" | "high";
  summary: string;
  model_before: string;
  model_after: string;
  resolution: string;
}

export interface AgentStat {
  name: string;
  model: string;
  calls_7d: number;
  p95_latency_ms: number;
  drift_events: number;
}

export interface AIRunsBundle {
  summary: AIRunSummary;
  links: Record<string, string>;
  runs: AIRun[];
  drift_events: DriftEvent[];
  agents: AgentStat[];
}

/** Community amendment as rendered by AmendmentThread (civic_action kind=amendment). */
export interface Amendment {
  id: string;
  proposalId: string;
  author: string;
  text: string;
  createdAt: string;
  endorsements: number;
  endorsed: boolean;
  /** The caller's own endorsement row (to withdraw it), or null. */
  endorsementId: string | null;
  mine: boolean;
}

export type Vote = "support" | "concern" | "oppose";

// ─── institutional-design layer ──────────────────────────────────────────────

export type StructuralPosture =
  | "champion"
  | "lean-yes"
  | "neutral"
  | "lean-no"
  | "blocker"
  | "transition";

export interface CountryStatusRow {
  iso3: string;
  country: string;
  persona_id: string;
  champion_name: string;
  champion_title: string;
  role_since: string | null;
  term_ends: string | null;
  structural_posture: StructuralPosture;
  gobernanza_dem: 0 | 1;
  soberania_tec: 0 | 1;
  rationale: string;
  ventana_decision: string;
  evidence_url: string | null;
}

export interface MultilateralAnchor {
  id: string;
  name: string;
  title: string;
  role: string;
  structural_posture: string;
  rationale: string;
}

export interface CountryStatusBundle {
  generated_at: string;
  schema_version: string;
  purpose: string;
  countries: CountryStatusRow[];
  multilateral_anchors: MultilateralAnchor[];
  summary: {
    champion: string[];
    lean_yes: string[];
    neutral: string[];
    lean_no: string[];
    blocker: string[];
    transition: string[];
    founding_round_target_2027Q1: number;
    founding_round_likely_signers: string[];
    founding_round_stretch: string[];
  };
}

export interface GraveyardEvidence {
  source: string;
  url: string;
  claim: string;
}

export interface GraveyardInitiative {
  id: string;
  name: string;
  founded: number;
  treaty_in_force?: number;
  peak_year?: number;
  dormant_or_dead_year?: number | null;
  lifespan_yrs: number;
  status: "dead" | "dormant" | "stalled" | "limping" | "partial-survivor" | "active";
  peak_members?: number | null;
  peak_budget_usd_m?: number | null;
  primary_causes_of_death: string[];
  narrative: string;
  evidence: GraveyardEvidence[];
  futuros_lesson: string;
}

export interface GraveyardBundle {
  generated_at: string;
  taxonomy: Record<string, string>;
  initiatives: GraveyardInitiative[];
}

export interface MechanismFailureMode {
  id: string;
  label: string;
  examples_from_graveyard: string[];
  mechanism_id: string;
  mechanism_label: string;
  charter_clause: string;
  evidence_type: string;
  what_changes: string;
}

export interface AlianzaDesignElement {
  id: string;
  label: string;
  neutralizes: string[];
  spec_file: string;
}

export interface MechanismMapBundle {
  generated_at: string;
  schema_version: string;
  purpose: string;
  failure_modes: MechanismFailureMode[];
  alianza_design_elements: AlianzaDesignElement[];
}

export interface CounterNarrativeAxis {
  id: string;
  label: string;
  scoring: string;
  hint?: string;
}

export interface CounterNarrativeAlternative {
  id: string;
  name: string;
  is_us?: boolean;
}

export interface CounterNarrativeBundle {
  generated_at: string;
  alternatives: CounterNarrativeAlternative[];
  axes: CounterNarrativeAxis[];
  /** Per-cell rich form: { score, notes }. */
  matrix?: Record<string, Record<string, { score: number | string; notes?: string }>>;
  /** Flat renderable version for the comparison table UI. */
  summary_scores: Record<string, Record<string, number | string>>;
  alianza_dominates_on: string[];
  alianza_cannot_match: string[];
}

export interface AskNamedTarget {
  persona_id?: string;
  iso3?: string;
  agency?: string;
  ventana?: string;
}

export interface Ask {
  id: "head-of-state" | "multilateral" | "lab-funder" | "public";
  audience: string;
  headline: string;
  deadline: string;
  ask_text: string;
  downstream_unlocks: string[];
  named_targets?: AskNamedTarget[];
  objection_anticipated?: string;
  rebuttal?: string;
  next_step_artifact?: string;
  moderation_note?: string;
}

export interface AsksBundle {
  generated_at: string;
  schema_version: string;
  purpose: string;
  asks: Ask[];
}
