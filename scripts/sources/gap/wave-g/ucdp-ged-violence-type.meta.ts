import type { SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * UCDP GED by violence type reuses the built-in UCDP source (same dataset,
 * same country-page url_template). Prefix rules only.
 */
export const SOURCES: SourceModule["SOURCES"] = {};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["ucdp-ns-deaths-", "UCDP"],
  ["ucdp-os-deaths-", "UCDP"],
  ["ucdp-civ-deaths-", "UCDP"],
  ["ucdp-sb-deaths-", "UCDP"],
];
