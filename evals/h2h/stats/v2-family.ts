import type { Dimension } from "../types.js";

/** Confirmatory-holdout primary family — amendment §3.
 *  Computed on `stratum: confirmatory-holdout` only; V1 replication is appendix. */
export const V2_CONFIRMATORY_FAMILY: ReadonlyArray<{
  dimension: Dimension;
  contrast: "B-A" | "A-C" | "D-C" | "B-C";
  metric: string;
}> = [
  { dimension: "D1", contrast: "A-C", metric: "accuracy" },
  { dimension: "D3", contrast: "B-A", metric: "numeric_accuracy" },
  { dimension: "D3", contrast: "A-C", metric: "numeric_accuracy" },
  { dimension: "D3", contrast: "D-C", metric: "numeric_accuracy" },
  { dimension: "D3", contrast: "B-C", metric: "numeric_accuracy" },
  { dimension: "D4", contrast: "B-A", metric: "numeric_accuracy" },
  { dimension: "D4", contrast: "A-C", metric: "numeric_accuracy" },
  { dimension: "D4", contrast: "D-C", metric: "numeric_accuracy" },
  { dimension: "D4", contrast: "B-C", metric: "numeric_accuracy" },
];

export const V2_HOLM_FAMILY_SIZE = V2_CONFIRMATORY_FAMILY.length;

/** D6 calibration readout — secondary family, not mixed into the funder primary table. */
export const V2_D6_SECONDARY_FAMILY: ReadonlyArray<{
  dimension: "D6";
  contrast: "B-A" | "A-C" | "D-C" | "B-C";
  metric: string;
}> = [
  { dimension: "D6", contrast: "B-A", metric: "abstention_vs_fabrication" },
  { dimension: "D6", contrast: "A-C", metric: "abstention_vs_fabrication" },
  { dimension: "D6", contrast: "D-C", metric: "abstention_vs_fabrication" },
  { dimension: "D6", contrast: "B-C", metric: "abstention_vs_fabrication" },
];
