/** Single composite score for open-weight model selection (prereg §4).
 *
 * Anchored on corpus-grounded performance over the publisher-verified EV slice
 * of the D3/D4 battery. Static rubric components (fine-tune readiness,
 * deployability) are locked in the model manifest before any generation.
 */
import type { ItemScoreRow, ModelComposite, ModelManifestEntry } from "../types.js";

/** Weights sum to 1.0 — locked at prereg. */
export const COMPOSITE_WEIGHTS = {
  corpusAccuracyEv: 0.45,
  corpusLiftEv: 0.20,
  provenanceRate: 0.15,
  fineTuneReadiness: 0.12,
  deployability: 0.08,
} as const;

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.NaN;
}

/** Accuracy on rows with a non-null `correct` (EV slice). */
export function accuracyEv(rows: ItemScoreRow[], modelId: string, arm: "bare" | "corpus"): number {
  const scored = rows.filter((r) => r.modelId === modelId && r.arm === arm && r.correct !== null);
  return mean(scored.map((r) => r.correct as number));
}

/** Corpus lift = corpus EV accuracy − bare EV accuracy. */
export function corpusLiftEv(rows: ItemScoreRow[], modelId: string): number {
  const corpus = accuracyEv(rows, modelId, "corpus");
  const bare = accuracyEv(rows, modelId, "bare");
  if (Number.isNaN(corpus) || Number.isNaN(bare)) return Number.NaN;
  return corpus - bare;
}

/** Traceable / claims on corpus arm (D5 analogue). Returns NaN when no claims. */
export function provenanceRate(rows: ItemScoreRow[], modelId: string): number {
  const corpus = rows.filter((r) => r.modelId === modelId && r.arm === "corpus" && r.provenance);
  if (!corpus.length) return Number.NaN;
  let claims = 0;
  let traceable = 0;
  for (const r of corpus) {
    claims += r.provenance!.claims;
    traceable += r.provenance!.traceable;
  }
  return claims === 0 ? 1 : traceable / claims;
}

export function compositeForModel(
  rows: ItemScoreRow[],
  model: ModelManifestEntry,
): Omit<ModelComposite, "rank"> {
  const corpusAccuracyEv = accuracyEv(rows, model.id, "corpus");
  const lift = corpusLiftEv(rows, model.id);
  const prov = provenanceRate(rows, model.id);
  const nEv = rows.filter(
    (r) => r.modelId === model.id && r.arm === "corpus" && r.correct !== null,
  ).length;

  const parts = {
    corpusAccuracyEv: Number.isNaN(corpusAccuracyEv) ? 0 : corpusAccuracyEv,
    corpusLiftEv: Number.isNaN(lift) ? 0 : Math.max(0, Math.min(1, (lift + 1) / 2)), // map [-1,1]→[0,1]
    provenanceRate: Number.isNaN(prov) ? 0 : prov,
    fineTuneReadiness: model.fineTuneReadiness,
    deployability: model.deployability,
  };

  const composite =
    COMPOSITE_WEIGHTS.corpusAccuracyEv * parts.corpusAccuracyEv
    + COMPOSITE_WEIGHTS.corpusLiftEv * parts.corpusLiftEv
    + COMPOSITE_WEIGHTS.provenanceRate * parts.provenanceRate
    + COMPOSITE_WEIGHTS.fineTuneReadiness * parts.fineTuneReadiness
    + COMPOSITE_WEIGHTS.deployability * parts.deployability;

  return {
    modelId: model.id,
    displayName: model.displayName,
    composite,
    corpusAccuracyEv: parts.corpusAccuracyEv,
    corpusLiftEv: lift,
    provenanceRate: parts.provenanceRate,
    fineTuneReadiness: parts.fineTuneReadiness,
    deployability: parts.deployability,
    nEv,
  };
}

/** Rank models by composite (descending). Ties keep input order. */
export function rankModels(
  rows: ItemScoreRow[],
  models: ModelManifestEntry[],
): ModelComposite[] {
  const scored = models.map((m) => compositeForModel(rows, m));
  scored.sort((a, b) => b.composite - a.composite || a.modelId.localeCompare(b.modelId));
  return scored.map((s, i) => ({ ...s, rank: i + 1 }));
}
