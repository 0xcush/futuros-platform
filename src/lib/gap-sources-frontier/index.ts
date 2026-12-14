/**
 * gap-sources-frontier/ — citation metadata for the frontier-technology corpus.
 * Same layout as gap-sources-h/: SOURCES + PREFIXES, longest prefix first.
 */
import type { SourceMeta } from "../source-registry";
import * as Frontier from "./sources";

export const GAP_FRONTIER_SOURCE_REGISTRY: Record<string, SourceMeta> = { ...Frontier.SOURCES };

/** Longest prefixes first — `inferSourceKey` takes the first match. */
export const GAP_FRONTIER_PREFIX_RULES: Array<[string, string]> = [...Frontier.PREFIXES].sort(
  (a, b) => b[0].length - a[0].length,
);
