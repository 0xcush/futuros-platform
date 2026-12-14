/**
 * Composite score access — REAL data.
 *
 * Returns the (geographyId, parameterSlug) 0–100 composite series from the
 * baked goalpost-normalized index (public/data/scores.json, built by
 * scripts/bake-composite-scores.ts). This replaces the former synthetic
 * PRNG placeholder; the function signatures are unchanged so every call site
 * (IndicatorsBlock, CountryHeroStat, CountryOverviewSection, ParameterAccordion,
 * peer-median, composite-score) now renders real, source-traceable numbers.
 *
 * The index is loaded once at bootstrap (main.tsx → loadScores()); these
 * accessors are synchronous and read the in-memory cache.
 */

import { getPillarSeries, getPillarLatest, type ScorePoint } from "./scores-data";

export type { ScorePoint };

/** Real 0–100 pillar score series (2010–2024) for a geography + parameter. */
export function compositeSeries(
  geographyId: string,
  parameterSlug: string,
): ScorePoint[] {
  return getPillarSeries(geographyId, parameterSlug);
}

/** The latest score, used for a row's headline number. */
export function latestScore(geographyId: string, parameterSlug: string): number {
  return getPillarLatest(geographyId, parameterSlug);
}
