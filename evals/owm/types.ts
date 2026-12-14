/** Open-weight model selection study — shared types. */

export type OwmArm = "bare" | "corpus";
export type OwmRoute = "openrouter" | "sovereign";

export interface ModelManifestEntry {
  id: string;
  displayName: string;
  huggingFaceId: string;
  openRouterSlug: string | null;
  /** Served name on a sovereign vLLM/LiteLLM gateway. */
  sovereignModelName: string;
  license: string;
  contextTokens: number;
  /** Static fine-tune readiness rubric (0–1), locked at prereg. */
  fineTuneReadiness: number;
  /** Static deployability rubric (0–1): 2×H100 fit, license, ops maturity. */
  deployability: number;
  /** Notes for tier-1 eligibility caveats (e.g. weights not public). */
  tier1Notes?: string;
}

export interface ModelRunResult {
  modelId: string;
  arm: OwmArm;
  itemId: string;
  dimension: "D3" | "D4";
  text: string;
  truncated: boolean;
  hadDone: boolean;
  returnedIds: string[];
  /** Serialized for cache — rehydrated at score time. */
  sourceValues: Array<[string, number[]]>;
  tools: string[];
  evidence: string;
  error?: string;
}

export interface ItemScoreRow {
  modelId: string;
  arm: OwmArm;
  itemId: string;
  dimension: "D3" | "D4";
  correct: 0 | 1 | null;
  unmatchedFigures: number;
  materialFigures: number;
  provenance?: {
    claims: number;
    traceable: number;
    valuesConfirmed: number;
    valuesChecked: number;
  };
}

export interface ModelComposite {
  modelId: string;
  displayName: string;
  /** Weighted composite (0–1), higher is better. */
  composite: number;
  corpusAccuracyEv: number;
  corpusLiftEv: number;
  provenanceRate: number;
  fineTuneReadiness: number;
  deployability: number;
  nEv: number;
  rank: number;
}
