// Case-study payload contract for /casos. Per Q13 (D), the library spans
// LATAM successes, LATAM failures, and global benchmarks translated to
// LATAM context. All numeric outcomes carry a citation_id traceable via
// the CitationChip / MarkdownWithCitations ([[cite:ID]]).

import type { Citation } from "./parameter";
import type { ParameterSlug } from "../shared";

export type CaseStudyTab = "exitos-latam" | "fracasos-latam" | "benchmarks-globales";

export type Outcome = "positivo" | "mixto" | "negativo";

export interface CaseOutcomeMetric {
  label: string;
  value: string;          // free-form: "+22 M personas", "-37% homicidios"
  citation_id: string;
  good_direction?: "up" | "down" | "neutral";
}

export interface DecisionMakerNode {
  role: string;            // "Presidente", "Ministro de Hacienda"
  who?: string;            // optional named individual or institution
  leverage: "high" | "medium" | "low";
  note?: string;
}

export interface LatamTranslationNote {
  iso3: string;            // target country
  what_changes: string;    // 1-2 sentences specific to that country
  feasibility: 1 | 2 | 3 | 4 | 5;
}

export interface CaseStudy {
  slug: string;
  tab: CaseStudyTab;
  name: string;
  geography: {
    iso3: string;          // primary country (or "GLOBAL"/source country)
    label: string;         // ES label, e.g. "Brasil", "Estonia"
  };
  year_start: number;
  year_end?: number;
  outcome: Outcome;
  parameters: ParameterSlug[]; // primary tags
  sectors: string[];           // free-form, e.g. "fintech", "transporte"
  one_liner: string;           // <= 140 chars
  outcome_metrics: CaseOutcomeMetric[]; // 2–4 numeric headlines
  replicability: {
    score: 1 | 2 | 3 | 4 | 5;
    rationale: string;        // 1 paragraph
  };
  // Long-form prose (800–1200 words total when concatenated). Each key is a
  // markdown chunk that may include [[cite:ID]] tokens.
  body: {
    contexto: string;
    intervencion: string;
    mecanismos: string;
    resultados: string;        // numeric, traceable
    lo_que_no_funciono: string;
    traduccion_latam: string;  // generic; per-country deltas in latam_translation[]
  };
  latam_translation: LatamTranslationNote[];
  decision_makers: DecisionMakerNode[];
  linked_pilot_templates: string[]; // pilot slugs from the pilot catalogue (may not exist yet)
  position_pair_ids: string[];      // PositionCounter ids relevant to this case
  citations: Citation[];
  photo_placeholder?: string;        // descriptive alt text for missing image
  authored_by: string;
  authored_at: string;               // ISO date
}

export interface CaseStudyIndex {
  generated_at: string;
  cases: Array<Pick<CaseStudy,
    "slug" | "tab" | "name" | "geography" | "year_start" | "year_end" |
    "outcome" | "parameters" | "sectors" | "one_liner" | "replicability" |
    "outcome_metrics" | "photo_placeholder">>;
}
