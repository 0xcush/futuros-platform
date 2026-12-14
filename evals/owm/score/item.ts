// Score one model run against h2h scorers.

import { scoreItem } from "../../h2h/score/accuracy.js";
import { scoreProvenance } from "../../h2h/score/provenance.js";
import type { JobTask } from "../../h2h/types.js";
import type { ItemScoreRow, ModelRunResult } from "../types.js";

export function scoreRun(
  run: ModelRunResult,
  task: JobTask,
): ItemScoreRow {
  const expected = task.expectedValues[0];
  const numeric = scoreItem(run.text, expected);
  const prov =
    run.arm === "corpus" && !run.error
      ? scoreProvenance(
          {
            text: run.text,
            returnedIds: new Set(run.returnedIds),
            sourceValues: new Map(run.sourceValues),
          },
          "B",
        )
      : null;

  return {
    modelId: run.modelId,
    arm: run.arm,
    itemId: run.itemId,
    dimension: task.dimension as "D3" | "D4",
    correct: run.error ? null : numeric.correct,
    unmatchedFigures: numeric.unmatchedFigures,
    materialFigures: numeric.materialFigures,
    provenance: prov?.applicable
      ? {
          claims: prov.claims,
          traceable: prov.traceable,
          valuesConfirmed: prov.valuesConfirmed,
          valuesChecked: prov.valuesChecked,
        }
      : undefined,
  };
}
