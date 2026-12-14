/**
 * Peer-median deltas for a country.
 *
 * "Peers" = the other 24 LATAM countries in the COUNTRIES roster. The median
 * of all-peer scores is the comparison anchor for each parameter; the chip
 * rendered next to a parameter row shows (this country) − (peer median) in
 * absolute score points (0–100 scale).
 *
 * Computation lives in the browser — driven by the same deterministic mock
 * series that powers ParameterAccordion, so chips remain stable across reloads
 * until a real API replaces parameter-scores.ts.
 */

import { COUNTRIES } from "../data/geographies";
import { latestScore } from "./parameter-scores";

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export function peerMedianScore(parameterSlug: string, excludeIso?: string): number {
  const scores: number[] = [];
  for (const c of COUNTRIES) {
    if (excludeIso && c.iso3 === excludeIso) continue;
    scores.push(latestScore(c.iso3, parameterSlug));
  }
  return median(scores);
}

export function deltaVsPeerMedian(iso3: string, parameterSlug: string): number {
  const own = latestScore(iso3, parameterSlug);
  const peer = peerMedianScore(parameterSlug, iso3);
  return Math.round(own - peer);
}
