/** D5 provenance scoring — arm B only. Arms A, C and D have no citation
 *  mechanism at all, so a zero there is a CAPABILITY GAP, not a failure: the
 *  scorer marks them `applicable: false` and the report must never average
 *  them into the head-to-head score. */
import { confirmValues, verifyGrounding } from "../../../server/chat/faithfulness.js";
import type { ArmResult } from "../arms/ab.js";
import type { Arm } from "../types.js";

export interface ProvenanceScore {
  /** false for arms A/C/D — they have no citation mechanism at all. A zero here
   *  is a CAPABILITY GAP and must never be averaged into the head-to-head score. */
  applicable: boolean;
  claims: number;
  traceable: number;
  valuesConfirmed: number;
  valuesChecked: number;
  unverifiedIds: string[];
  uncitedFigures: number;
}

// Shared zero template; unverifiedIds is overridden with a fresh array per call
// so no two scores share one mutable reference.
const EMPTY: Omit<ProvenanceScore, "applicable"> = {
  claims: 0, traceable: 0, valuesConfirmed: 0, valuesChecked: 0,
  unverifiedIds: [], uncitedFigures: 0,
};

export function scoreProvenance(
  r: Pick<ArmResult, "text" | "returnedIds" | "sourceValues">,
  arm: Arm,
): ProvenanceScore {
  if (arm !== "B") return { applicable: false, ...EMPTY, unverifiedIds: [] };
  const g = verifyGrounding(r.text, r.returnedIds);
  const v = confirmValues(r.text, r.sourceValues);
  return {
    applicable: true,
    claims: g.claims,
    traceable: g.traceable,
    valuesConfirmed: v.values_confirmed,
    valuesChecked: v.values_checked,
    unverifiedIds: g.unverified_ids,
    uncitedFigures: g.uncited_figures,
  };
}
