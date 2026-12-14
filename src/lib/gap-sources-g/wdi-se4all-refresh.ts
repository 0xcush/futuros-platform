import type { SourceModule } from "./_shared";

/**
 * WDI SE4ALL refresh reuses the built-in WB source. Prefix rules only —
 * `wdi-*` must resolve to WB before any broader rule; these own the gap-sources-g
 * citation namespace so a Data360 SE4ALL refresh cannot steal them via
 * `se4all-*` → WB_SE4ALL.
 */
export const SOURCES: SourceModule["SOURCES"] = {};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["wdi-elecrur-", "WB"],
  ["wdi-cleancook-", "WB"],
  ["wdi-elecurb-", "WB"],
  ["wdi-", "WB"],
];
