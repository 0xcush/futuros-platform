import type { SourceModule } from "../../../../src/lib/gap-sources-e/_shared";

/**
 * CEPALSTAT time use and unpaid care work reuses the built-in ECLAC source.
 * Prefix rules only: these stems own the wave-G time-use citation namespace and
 * are not a leading segment of any existing cepal-* id (cepal-mujeres-*,
 * cepal-lfpr-*, cepal-mat-* and the demographic stems are untouched).
 *
 * ECLAC's url_template returns the bare portal for prefixes it does not map,
 * so ingest falls back to the adapter's per-indicator dashboard link
 * (scripts/sources/gap/wave-g/cepal-time-use.ts, `cepalTimeUseUrl`).
 */
export const SOURCES: SourceModule["SOURCES"] = {};

export const PREFIXES: SourceModule["PREFIXES"] = [
  ["cepal-inactcuidado-", "ECLAC"],
  ["cepal-tnrprop-", "ECLAC"],
  ["cepal-tnrbrecha-", "ECLAC"],
];
