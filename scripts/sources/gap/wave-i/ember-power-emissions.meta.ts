import type { SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * Ember power-sector emissions · wave I. Adapter:
 * scripts/sources/gap/wave-i/ember-power-emissions.ts.
 *
 * Reuses the existing EMBER registry key (src/lib/source-registry.ts), so this
 * module ships prefix rules only. EMBER's `url_template` turns
 * `ember-<concept>-<iso3>-<year>` into the per-country Ember record
 * (src/lib/registry/ember-links.ts): the country page for ARG/BRA/CHL/MEX, the
 * Electricity Data Explorer filtered to the country for the other 21 (their
 * country-page slugs redirect to /page-not-found/). Both are strictly more
 * specific than url_root. The built-in `ember-` rule would resolve these ids
 * too; the explicit rules document ownership and keep them resolving even if
 * the built-in rule is ever narrowed.
 *
 * Pruning hazard check (ingest deletes `<prefix>-*` before re-adding): none of
 * these prefixes is a leading segment of an existing Ember prefix
 * (ember-renewables-pct, ember-wind-solar-pct, ember-demand-per-capita,
 * ember-fossil-pct, ember-coal-pct, ember-hydro-pct, ember-re-capacity-gw,
 * ember-ws-capacity-gw), and vice versa.
 *
 * License: CC BY 4.0 (Ember), already recorded as `license: "cc-by"` on EMBER.
 */
export const EMBER_PE_KEY = "EMBER";

export const EMBER_PE_PREFIXES = {
  co2Intensity: "ember-co2-intensity",
  powerCo2: "ember-power-co2-mt",
  gasPct: "ember-gas-pct",
} as const;

export const SOURCES: SourceModule["SOURCES"] = {};

export const PREFIXES: SourceModule["PREFIXES"] = [
  [`${EMBER_PE_PREFIXES.co2Intensity}-`, EMBER_PE_KEY],
  [`${EMBER_PE_PREFIXES.powerCo2}-`, EMBER_PE_KEY],
  [`${EMBER_PE_PREFIXES.gasPct}-`, EMBER_PE_KEY],
];
