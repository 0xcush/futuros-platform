import type { SourceModule } from "./_shared";

/**
 * Ember fill series reuse the already-registered EMBER source. Prefix rules
 * only — `ember-` already routes to EMBER in inferSourceKey; these longer
 * prefixes own the gap-sources-f citation namespace so a WB refresh cannot drop them.
 */
export const SOURCES: SourceModule["SOURCES"] = {};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["ember-fossil-pct-", "EMBER"],
  ["ember-coal-pct-", "EMBER"],
  ["ember-hydro-pct-", "EMBER"],
  ["ember-re-capacity-gw-", "EMBER"],
  ["ember-ws-capacity-gw-", "EMBER"],
  ["ember-", "EMBER"],
];
