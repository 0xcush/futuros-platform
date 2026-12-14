import type { SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * EM-DAT country profiles (CRED / UCLouvain), read through CRED's keyless HDX
 * mirror. Adapter: scripts/sources/gap/wave-i/emdat-hdx-profiles.ts.
 *
 * Reuses the existing built-in "EMDAT" key in src/lib/source-registry.ts (same
 * database, same publisher), so no new SourceMeta is declared here. Only the
 * adapter's citation prefixes are routed to it, so the gap rules resolve them
 * before the built-in "emdat-" fallback. Per-country citations deep-link the
 * HDX country-profile dataset (emdat-country-profiles-<iso3>), strictly more
 * specific than the EMDAT url_root (https://www.emdat.be).
 *
 * Licence posture: EM-DAT Conditions of Use, non-commercial use with
 * attribution; Futuros ships country-year aggregates only.
 */
export const SOURCES: SourceModule["SOURCES"] = {};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["emdat-hdx-affected-", "EMDAT"],
  ["emdat-hdx-climate-", "EMDAT"],
  ["emdat-hdx-deaths-", "EMDAT"],
  ["emdat-hdx-events-", "EMDAT"],
];
