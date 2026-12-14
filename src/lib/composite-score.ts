/**
 * Composite Futuros score — weighted mean of the 10 parameter scores.
 *
 * Default weighting is equal (0.10 each) so the score is a transparent average
 * across the ten lenses. To bias the score toward outcome-pillars (e.g. weight
 * Salud + Educación + Economía heavier than Gobernanza) edit WEIGHTS below.
 * Weights must sum to 1.0; the function normalizes if they don't.
 */

import { latestScore, compositeSeries } from "./parameter-scores";
import { PARAMETERS } from "../data/parameters";

export const PARAM_WEIGHTS: Record<string, number> = {
  "salud": 0.10,
  "educacion": 0.10,
  "trabajo-economia": 0.10,
  "seguridad": 0.10,
  "justicia-estado-derecho": 0.10,
  "medio-ambiente-clima": 0.10,
  "infraestructura": 0.10,
  "innovacion-soberania-tecnologica": 0.10,
  "cohesion-social-inclusion": 0.10,
  "gobernanza-democratica": 0.10,
};

export interface CompositeBreakdown {
  slug: string;
  name: string;
  score: number;
  weight: number;
}

function normalize(weights: Record<string, number>): Record<string, number> {
  const sum = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  const out: Record<string, number> = {};
  for (const k of Object.keys(weights)) out[k] = weights[k] / sum;
  return out;
}

export function compositeScore(geographyId: string): number {
  const w = normalize(PARAM_WEIGHTS);
  let total = 0;
  for (const p of PARAMETERS) {
    total += latestScore(geographyId, p.slug) * (w[p.slug] ?? 0);
  }
  return Math.round(total);
}

export function compositeBreakdown(geographyId: string): CompositeBreakdown[] {
  const w = normalize(PARAM_WEIGHTS);
  return PARAMETERS.map((p) => ({
    slug: p.slug,
    name: p.name,
    score: latestScore(geographyId, p.slug),
    weight: w[p.slug] ?? 0,
  }));
}

export function compositeDeltaVs5y(geographyId: string): number {
  const w = normalize(PARAM_WEIGHTS);
  let now = 0;
  let then = 0;
  for (const p of PARAMETERS) {
    const series = compositeSeries(geographyId, p.slug);
    if (!series.length) continue;
    const wgt = w[p.slug] ?? 0;
    now += series[series.length - 1].score * wgt;
    const fiveYearsAgo = series[Math.max(0, series.length - 6)];
    then += fiveYearsAgo.score * wgt;
  }
  return Math.round(now - then);
}
