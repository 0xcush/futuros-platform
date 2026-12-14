// Pilot template types — Q12+Q15 simulation layer.
// Templates are seeded as JSON in /public/data/pilots/*.json and consumed by
// src/lib/pilot-engine.ts (deterministic simulate()) plus the /pilotos UI.

import type { ParameterSlug } from "../shared";
import type { Citation } from "./parameter";

/** @deprecated On-disk only. UI uses PilotStage (idea|design|funded|piloting|scaled). */
export type PilotMaturity = "concept" | "mvp" | "scaling";
export type CapitalTier = "low" | "medium" | "high"; // $, $$, $$$
export type Readiness = "12mo" | "24mo" | "36mo";
export type RiskColor = "green" | "yellow" | "red";

/**
 * Canonical progress vocabulary. `maturity` above is a lossy
 * re-encoding of this field and is no longer read by the /pilotos UI — see
 * src/lib/pilot-stage.ts for the ordering, labels and tones.
 *
 * `scaling` was carried by 3 catalog records long before it was declared here,
 * so those cards printed the raw token instead of a localized label.
 */
export type FieldStatus =
  | "idea"
  | "designed"
  | "funded"
  | "piloting"
  | "scaling"
  | "scaled"
  | "failed";

/** Origin tag. Optional — when absent the card hides the chip. */
export type RealOrDesigned = "real" | "designed";

/** Decision-maker placeholder — filled with real names when available. */
export interface DecisionMaker {
  name: string;
  role: string;
  institution: string;
  country_iso3: string;
  layer: 1 | 2 | 3;        // Layer 1 = head of state / cabinet; 2 = senior bureaucrat; 3 = adjacent
  status?: "warm" | "cold" | "engaged";
}

/** One of the 10 (now up to 15) bankability criteria. q11..q15 are the later additions. */
export interface BankabilityCheck {
  id: string;              // q01..q15
  question: string;        // ES
  status: RiskColor;
  evidence: string;        // 1-2 lines justifying the rating
}

export interface RiskLine {
  type: "exo" | "endo" | "reputational" | "capture";
  label: string;           // ES short
  detail: string;
  severity: 1 | 2 | 3 | 4 | 5;
  mitigation: string;
}

/** Sankey edge: source bucket → vehicle → use of funds. */
export interface FinancingEdge {
  from: string;
  to: string;
  value: number;           // % share or USD
  kind?: "source" | "vehicle" | "use";
}

/** Slider definition the configurator renders. */
export interface PilotSlider {
  key: "scope" | "geo_count" | "dfi_share" | "private_share" | "public_share" | "tech_choice" | "timeline_months";
  label_es: string;
  min: number;
  max: number;
  default: number;
  step: number;
  unit?: string;
  /** For tech_choice — discrete options. */
  options?: { value: number; label: string }[];
}

/** Capex / opex / impact ranges + multipliers consumed by the engine. */
export interface PilotEconomics {
  capex_base_usd: number;       // baseline capex at default sliders, in USD
  capex_per_geo_usd: number;    // marginal capex per added country
  opex_base_usd_yr: number;     // baseline annual opex
  opex_scope_elasticity: number;// d(opex)/d(scope) — fraction
  revenue_or_savings_usd_yr: number; // baseline annual benefit
  benefit_scope_elasticity: number;
  /** Lives, jobs, students, MWh — whichever fits. Used in impact calc. */
  impact_unit: string;          // ES, e.g. "vidas/año", "empleos formales", "MWh limpios"
  impact_base: number;          // units/yr at default sliders
  impact_scope_elasticity: number;
  /** Years over which IRR is computed. */
  horizon_years: number;
  /** Discount rate used in NPV/IRR (fallback when IRR root not found). */
  discount_rate: number;        // e.g. 0.10
}

/** Lead-org block (optional). */
export interface PilotLeadOrg {
  name: string;
  type: string;             // "ministry" | "DFI" | "NGO" | "company" | "academic" | "consortium" | "foundation"
  url: string;
}

export interface PilotLeadContact {
  name: string;
  role: string;
  channel: "email" | "linkedin" | "x";
  handle?: string;          // optional address/handle (left blank in seed data)
}

export interface PilotFunder {
  name: string;
  ticket_size_usd: number;
  instrument: string;       // free-form: "grant", "concessional loan", "blended", "guarantee", "equity"
  year?: number;
}

export interface PilotGeo {
  country: string;          // ISO3
  adm1?: string;            // ISO 3166-2 admin-1 code
  coordinates?: [number, number]; // [lon, lat]
}

/**
 * Explicit geographic scope.
 *
 * Today a pilot's reach is spread across three fields that each lose something:
 * `geo` is a single ISO3, `country_alternates_iso3` is populated with "four
 * neighbours in the same sub-region" rather than a designed scope, and the real
 * statement of reach lives only in the Spanish tail of the title after " · " —
 * which is why `name_en`/`name_pt` still carry Spanish there.
 *
 * This block makes the scope a first-class, translatable field: the map can
 * highlight `countries_iso3` and the title no longer has to encode it.
 * Optional and additive — records without it keep rendering exactly as before.
 */
export interface PilotScope {
  /** One country · a designed set of countries · a bloc/region-wide programme. */
  kind: "country" | "multi-country" | "regional";
  /** Every country the pilot is designed to cover, primary first. ISO3. */
  countries_iso3: string[];
  /** Institutional bloc when the scope is defined by membership (SICA, OTCA, CARICOM…). */
  bloc?: string;
  /** Localized scope phrase, e.g. "seis países del SICA". Replaces the title suffix. */
  label_es?: string;
  label_en?: string;
  label_pt?: string;
}

export interface PilotDates {
  start?: string;           // ISO date
  end?: string;
  last_update: string;
}

export interface PilotKpisRecord {
  baseline: Record<string, number>;
  current?: Record<string, number>;
  target: Record<string, number>;
}

export interface PilotLinkedPersonas {
  sponsor?: string;         // persona slug
  signatory?: string;
  opposition?: string[];
}

export interface PilotTemplate {
  /** URL slug; matches filename in /public/data/pilots/. */
  slug: string;
  /**
   * Optional archetype reference. When set, the detail page loads the matching
   * /public/data/pilot-archetypes/<slug>.json and renders the shared deep
   * content (theory of change, value chain, comparable cases, etc.) above the
   * per-country specifics. ~55 archetypes cover the 335 per-country pilots.
   */
  archetype?: string;
  name_es: string;
  name_en?: string;
  name_pt?: string;
  /** 60-word pitch in ES. */
  pitch_es: string;
  pitch_en?: string;
  pitch_pt?: string;
  /** Primary parameter (one of 10). Secondary tags optional. */
  parameter_primary: ParameterSlug;
  parameter_tags: ParameterSlug[];
  /** Default target country (ISO3); user can re-target via slider. */
  country_primary_iso3: string;
  /** Other countries this pilot is well-suited for. */
  country_alternates_iso3: string[];
  owner: string;               // sponsoring institution / consortium
  maturity: PilotMaturity;
  capital_tier: CapitalTier;
  readiness: Readiness;
  /** Time-to-first-impact in months under default settings. */
  time_to_first_impact_months: number;
  economics: PilotEconomics;
  sliders: PilotSlider[];
  decision_makers: DecisionMaker[];
  bankability: BankabilityCheck[];   // 10 or 15 entries
  risks: RiskLine[];                 // 4 lines
  financing: FinancingEdge[];        // sankey
  /** Sources + assumptions backing the numbers. */
  methodology_notes: string;
  citations: string[];               // citation_ids

  /* ─── Extensions (all optional for backwards-compat) ─── */
  field_status?: FieldStatus;
  real_or_designed?: RealOrDesigned;
  lead_org?: PilotLeadOrg;
  lead_contact?: PilotLeadContact;
  funder?: PilotFunder;
  geo?: PilotGeo;
  scope?: PilotScope;
  dates?: PilotDates;
  kpis_record?: PilotKpisRecord;
  linked_personas?: PilotLinkedPersonas;
  linked_cases?: string[];
  source_urls?: string[];             // ≥3 required when real_or_designed === "real"
  media_urls?: string[];
  summary_es?: string;
  summary_en?: string;
  /** Optional pointers to financing instruments (slug refs in /data/financing-instruments/). */
  financing_instruments?: string[];
}

/* ─────────────────────────────────────────────────────────────────────────
 * Pilot archetypes — deep shared content, one file per archetype, referenced
 * by ~5–27 per-country pilot variants via PilotTemplate.archetype.
 * Loaded by src/lib/pilot-archetype.ts and rendered above the existing per-
 * country detail. Every field is optional — sections render only when data
 * is present.
 * ───────────────────────────────────────────────────────────────────────── */

/** One paragraph of localized prose. */
export interface ProseBlock {
  es: string;
  en?: string;
  pt?: string;
}

/** Inputs → activities → outputs → outcomes → impact. Each column ≥1 bullet. */
export interface TheoryOfChangeColumn {
  kind: "inputs" | "activities" | "outputs" | "outcomes" | "impact";
  /** Bullets, ES. EN/PT optional and rendered per active locale. */
  bullets_es: string[];
  bullets_en?: string[];
  bullets_pt?: string[];
}

/** One step in the value chain — quantified delta from previous step. */
export interface ValueChainStep {
  /** Short ES label. */
  label_es: string;
  label_en?: string;
  label_pt?: string;
  /**
   * Quantified delta vs prior step. Free-form short string, e.g.
   * "+18% utilización" or "-40% tiempo diagnóstico".
   */
  delta?: string;
  /** Optional 1-line note expanding on the mechanism. */
  note_es?: string;
  note_en?: string;
  note_pt?: string;
}

/** One stakeholder node in the network graph. */
export interface StakeholderNode {
  id: string;
  /** Display label, ES. */
  label_es: string;
  label_en?: string;
  label_pt?: string;
  /**
   * Bucket — drives column placement and color.
   * sponsor = political champion; funder = capital; implementer = ops;
   * beneficiary = end users; opposition = blockers; civic = watchdogs.
   */
  bucket: "sponsor" | "funder" | "implementer" | "beneficiary" | "opposition" | "civic";
  /** 1 = head of state / cabinet; 2 = senior bureaucrat; 3 = adjacent. */
  layer: 1 | 2 | 3;
  /** Why this actor matters, ES. */
  rationale_es?: string;
  rationale_en?: string;
  rationale_pt?: string;
}

/** Directed edge in the stakeholder graph. */
export interface StakeholderEdge {
  from: string;             // node id
  to: string;
  /** funds, blocks, accountable_to, depends_on, signs_off, implements. */
  kind: "funds" | "blocks" | "accountable_to" | "depends_on" | "signs_off" | "implements";
  /** Optional 1-line edge note. */
  note_es?: string;
}

/**
 * One headline figure that frames the problem. The metrics band is the
 * canonical home for the problem's quantitative evidence: each card carries
 * its own source caption, so prose should NOT restate these figures — the
 * lede may keep a single anchor figure, the supporting narrative stays
 * qualitative. Never introduce a value here that lacks a source.
 */
export interface ProblemMetric {
  /** Display value, kept compact: "1.55M", "0.50–0.59", "84→12", "1 / 100k". */
  value: string;
  /** Optional small suffix shown after the value, e.g. "días", "casos/año". */
  unit_es?: string;
  unit_en?: string;
  unit_pt?: string;
  /** What the value measures, ES. */
  label_es: string;
  label_en?: string;
  label_pt?: string;
  /** Optional one-line contrast/benchmark, e.g. "vs 0.30–0.40 en alto IDH". */
  context_es?: string;
  context_en?: string;
  context_pt?: string;
  /** Short source+year caption shown muted under the card, e.g. "GLOBOCAN 2022". */
  source?: string;
  /**
   * Tints the value: "bad" = a gap/burden to close (the problem),
   * "good" = an achieved benchmark, "neutral" = context. Defaults to "bad".
   */
  tone?: "bad" | "good" | "neutral";
  /** Optional resolvable citation id (citations.json) for a deep-link chip. */
  citation_id?: string;
}

/** Beneficiary tier in the impact pyramid. */
export interface BeneficiaryTier {
  tier: "direct" | "indirect" | "system";
  /** Count and unit, ES. */
  count_es: string;
  count_en?: string;
  count_pt?: string;
  /** Who they are, ES. */
  description_es: string;
  description_en?: string;
  description_pt?: string;
}

/** Real-world precedent referenced by the archetype. */
export interface ComparableCase {
  name: string;             // e.g. "Estonia X-Road"
  country: string;          // ISO3 or region code
  year_started: number;
  /** Short outcome summary, ES. */
  outcome_es: string;
  outcome_en?: string;
  outcome_pt?: string;
  /** Lessons learned, ES. */
  lesson_es: string;
  lesson_en?: string;
  lesson_pt?: string;
  url?: string;
  /** Citation id if registered in citations.json. */
  citation_id?: string;
}

/** One node in the technical architecture diagram. */
export interface ArchitectureNode {
  id: string;
  label_es: string;
  label_en?: string;
  /**
   * data = data plane; compute = inference/training;
   * interface = end-user surface; governance = audit/policy;
   * integration = external systems.
   */
  layer: "data" | "compute" | "interface" | "governance" | "integration";
  /** 1-line technology choice, e.g. "Llama 3.1 70B open-weights, vLLM serving". */
  tech_es?: string;
  tech_en?: string;
}

export interface ArchitectureEdge {
  from: string;
  to: string;
  /** Optional protocol/format label, e.g. "FHIR R4", "Parquet S3". */
  label?: string;
}

/** One milestone in the regulatory pathway. */
export interface RegulatoryStep {
  /** Sequence number 1..N. */
  step: number;
  /** Short label, ES. */
  label_es: string;
  label_en?: string;
  /** Jurisdiction(s) involved, e.g. "Min. Educación + Contraloría". */
  jurisdiction_es: string;
  jurisdiction_en?: string;
  /** Months from kickoff to clearance. */
  months_eta: number;
  /** Status — green = unblocked, yellow = pending, red = high uncertainty. */
  status: RiskColor;
  /** What this step approves / unblocks, ES. */
  detail_es: string;
  detail_en?: string;
}

/** Exit strategy — pilot → scale → handoff. */
export interface ExitPhase {
  phase: "pilot" | "scale" | "handoff";
  /** Months into the program when this phase begins. */
  starts_month: number;
  /** 1-line summary, ES. */
  summary_es: string;
  summary_en?: string;
  /** Who owns operations at the end of this phase, ES. */
  owner_es: string;
  owner_en?: string;
  /** What success looks like, ES. */
  success_es: string;
  success_en?: string;
}

/** One KPI in the monitoring plan. */
export interface MonitoringKpi {
  /** Short ES label. */
  label_es: string;
  label_en?: string;
  /** Baseline value, with unit. */
  baseline: string;
  /** Year-1 target. */
  year1_target: string;
  /** Year-3 target (steady state). */
  year3_target: string;
  /** Reporting cadence. Superset so high-frequency ops KPIs (e.g. fraud
   *  monitoring) are valid alongside the common monthly/quarterly/annual. */
  cadence: "continuous" | "daily" | "weekly" | "monthly" | "quarterly" | "annual";
  /** Who reports it, ES. */
  owner_es: string;
  /** Falsification rule — what would prove this KPI is gamed, ES. */
  falsifier_es?: string;
}

/**
 * Top-level archetype document. One file per archetype in
 * /public/data/pilot-archetypes/<slug>.json. All fields optional.
 */
export interface PilotArchetype {
  slug: string;
  name_es: string;
  name_en?: string;
  name_pt?: string;

  /** 2–4 paragraph problem framing. */
  problem_statement?: ProseBlock[];
  /**
   * 3–5 headline figures shown as a scannable stat band between the lede and
   * the supporting narrative. The band is the citation-bearing surface for
   * these figures — keep them out of `problem_statement` prose to avoid
   * duplication (the lede may anchor on one).
   */
  problem_metrics?: ProblemMetric[];
  /** 2–3 paragraph mechanism narrative — how the intervention creates value. */
  mechanism_narrative?: ProseBlock[];

  theory_of_change?: TheoryOfChangeColumn[];
  value_chain?: ValueChainStep[];

  stakeholder_graph?: {
    nodes: StakeholderNode[];
    edges: StakeholderEdge[];
  };

  beneficiaries?: BeneficiaryTier[];

  /**
   * Which slider/economic factor moves IRR/impact most. Each entry is the
   * % swing in headline KPI when the factor moves -1σ / +1σ. Renders as a
   * tornado chart sorted by absolute magnitude.
   */
  sensitivity?: {
    factor_es: string;
    factor_en?: string;
    low_swing_pct: number;   // negative
    high_swing_pct: number;  // positive
  }[];

  comparable_cases?: ComparableCase[];

  technical_architecture?: {
    nodes: ArchitectureNode[];
    edges: ArchitectureEdge[];
  };

  regulatory_pathway?: RegulatoryStep[];
  exit_strategy?: ExitPhase[];
  monitoring_plan?: MonitoringKpi[];

  /** Background reading + open questions, free-form ES. */
  open_questions?: string[];
  further_reading?: { label: string; url: string; citation_id?: string }[];

  /**
   * Source records for every citation_id referenced by this archetype
   * (verifications, comparable_cases, problem_metrics). Registered into the
   * citation registry when the detail page mounts so chips deep-link to the
   * specific source instead of degrading to plain text.
   */
  citations?: Citation[];

  /** Date the archetype content was last revised. */
  last_update?: string;

  /**
   * Per-field verification status. Each entry pins a field path inside this
   * document to a verification grade so the UI can render "verified" chips
   * with a citation link, or a "borrador" chip when content is still
   * projection.
   *
   * Examples of field paths:
   *   "value_chain[2].delta"
   *   "comparable_cases[0]"
   *   "sensitivity[1].high_swing_pct"
   *
   * Status meanings:
   *   verified  — backed by a primary source (citation_id required)
   *   modeled   — derived from a documented calculation (methodology_notes)
   *   draft     — projection / assumption, not yet sourced
   */
  verifications?: {
    path: string;
    status: "verified" | "modeled" | "draft";
    citation_id?: string;
    note_es?: string;
  }[];
}

/** Output of pilot-engine.simulate(). */
export interface PilotKpis {
  capex_usd: number;
  opex_usd_yr: number;
  total_5yr_usd: number;
  irr_pct: number | null;        // null only if no positive return exists; capped value when > IRR_MAX (see irr_capped)
  irr_capped: boolean;           // true when the true IRR exceeds the search band and irr_pct is a floor ("≥ X%")
  npv_usd: number;
  payback_years: number | null;  // null if never recovered within the horizon
  impact_per_yr: number;
  impact_unit: string;
  cost_per_impact_usd: number | null; // null when impact is zero (avoids Infinity crossing JSON)
  risk_score: number;            // 0..100, higher = riskier
  time_to_first_impact_months: number;
  bankability_score: number;     // 0..N green count (N = 10 or 15)
  bankability_max: number;       // max checks present (10 or 15)
  /** Echo of the slider state at simulation time. */
  slider_state: Record<string, number>;
}
