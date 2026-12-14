/**
 * _shared.ts — the small amount of boilerplate every gap-sources-e module needs.
 *
 * Not a source module: `index.ts` never lists it. It exists so that adding a
 * source is writing *facts* (who publishes it, how, under what licence) rather
 * than re-typing the `key as SourceKey` cast and the tier/licence defaults.
 *
 * Every field below is required for a reason the build enforces or the product
 * shows:
 *   - `url_root` is the PUBLISHER'S LANDING PAGE and nothing else. The adapter's
 *     `source_url(iso3)` must be strictly more specific, because
 *     `check-source-links` is fail-closed: a citation whose url equals its
 *     source's `url_root` fails the build.
 *   - `methodology` is read by a human on the citation drawer. 50-120 words,
 *     in Spanish, saying what the publisher measures and what Futuros took from
 *     it — including the awkward parts (which denominator, which population,
 *     which years are missing). `_en` and `_pt` are not optional in practice:
 *     the i18n gate and the trilingual product both expect them.
 */
import type { SourceMeta, SourceKey } from "../source-registry";

export function srcMeta(o: {
  key: string;
  acronym: string;
  full: string;
  agency: string;
  jurisdiction: string;
  url_root: string;
  cadence: string;
  cadence_en: string;
  cadence_pt: string;
  methodology: string;
  methodology_en: string;
  methodology_pt: string;
  tier?: SourceMeta["tier"];
  license?: SourceMeta["license"];
}): SourceMeta {
  return {
    ...o,
    key: o.key as SourceKey,
    tier: o.tier ?? "primary",
    license: o.license ?? "cc-by",
  };
}

/** The shape `index.ts` merges. Every source module satisfies it. */
export interface SourceModule {
  SOURCES: Record<string, SourceMeta>;
  PREFIXES: Array<[string, string]>;
}
