import type { SourceModule } from "./_shared";

/**
 * UIS tertiary GER uses the already-registered UIS source key. Prefix rules
 * only — `uis-` already routes to UIS in inferSourceKey; these longer prefixes
 * own the gap-sources-f citation namespace so a WB refresh cannot drop them.
 */
export const SOURCES: SourceModule["SOURCES"] = {};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["uis-ger-5t8-f-", "UIS"],
  ["uis-ger-5t8-m-", "UIS"],
  ["uis-ger-5t8-", "UIS"],
];
