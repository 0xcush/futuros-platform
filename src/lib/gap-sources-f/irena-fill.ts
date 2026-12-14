import type { SourceModule } from "./_shared";

/**
 * IRENA fill series reuse the already-registered IRENA source. Prefix rules
 * only — `irena-` already routes to IRENA; these keep the new series (and the
 * original capacity series) in GAP_PREFIX_RULES so a WB refresh cannot drop them.
 */
export const SOURCES: SourceModule["SOURCES"] = {};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["irena-re-generation-", "IRENA"],
  ["irena-re-share-gen-", "IRENA"],
  ["irena-re-share-cap-", "IRENA"],
  ["irena-", "IRENA"],
];
