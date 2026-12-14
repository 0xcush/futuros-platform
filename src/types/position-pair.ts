// Per Q14 (C): every Futuros normative claim renders alongside a
// steel-manned counter-position. Both sides cite-traceable.

import type { Citation } from "./parameter";
import type { ParameterSlug } from "../shared";

export interface PositionSide {
  signed_by: string;           // "Futuros — autor + fecha" or "Contraposición — argumento más fuerte conocido"
  thesis: string;              // 1–2 sentence claim
  argument_md: string;         // longer reasoning, may contain [[cite:ID]] chips
  evidence_citation_ids: string[];
}

export interface PositionPair {
  id: string;                  // stable, e.g. "soberania-compute-renovable"
  topic: string;               // ES, e.g. "Soberanía de cómputo en renovables LATAM"
  parameters: ParameterSlug[]; // primary tag
  pilot_slugs: string[];       // optional: pilot templates this pair anchors
  case_slugs: string[];        // optional: case studies this pair anchors
  futuros_position: PositionSide;
  counter_position: PositionSide;
  authored_at: string;         // ISO date
  citations: Citation[];       // shared citation pool
}

export interface PositionPairIndex {
  generated_at: string;
  pairs: Array<Pick<PositionPair, "id" | "topic" | "parameters" | "case_slugs" | "pilot_slugs">>;
}
