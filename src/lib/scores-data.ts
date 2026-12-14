/**
 * Real composite-index access layer.
 *
 * Backs src/lib/parameter-scores.ts and composite-score.ts with the baked
 * goalpost-normalized index (public/data/scores.json) produced by
 * scripts/bake-composite-scores.ts — replacing the synthetic PRNG placeholder.
 *
 * The file is loaded once at app bootstrap (see main.tsx → loadScores()). All
 * accessors are synchronous so existing render-time call sites are untouched;
 * before the load resolves they return empty/zero, which never happens in
 * practice because main.tsx awaits loadScores() before the first render.
 */

export interface ScorePoint {
  year: number;
  score: number;
}

export interface PillarScore {
  series: ScorePoint[];
  latest: number;
  n_indicators: number;
  coverage: number;
  contributing: {
    id: string;
    label?: string;
    citation_id?: string;
    good_direction?: "up" | "down" | "neutral";
  }[];
}

interface GeoScore {
  composite: number;
  composite_series: ScorePoint[];
  delta_5y: number;
  pillars: Record<string, PillarScore>;
}

export interface ScoresFile {
  generated_at: string;
  method: string;
  year_min: number;
  year_max: number;
  pillar_weight: number;
  stats: Record<string, number>;
  geographies: Record<string, GeoScore>;
}

let SCORES: ScoresFile | null = null;

/** Load the baked index once. Idempotent; safe to await repeatedly. */
export async function loadScores(): Promise<void> {
  if (SCORES) return;
  try {
    const res = await fetch("/data/scores.json");
    if (res.ok) SCORES = (await res.json()) as ScoresFile;
  } catch {
    /* leave SCORES null — accessors degrade to empty, never throw */
  }
}

/** For tests / SSR: inject a preloaded index. */
export function __setScores(s: ScoresFile | null): void {
  SCORES = s;
}

export function scoresLoaded(): boolean {
  return SCORES != null;
}

/**
 * Resolve a UI geo reference to a scores.json key. Handles ISO3 ("BRA"),
 * "g-BRA", region ids, and subnational refs ("BRA-SP" → country composite).
 */
function resolveGeo(geo: string): GeoScore | null {
  if (!SCORES) return null;
  const g = SCORES.geographies;
  if (g[geo]) return g[geo];
  if (geo.startsWith("g-") && g[geo.slice(2)]) return g[geo.slice(2)];
  const dash = geo.indexOf("-");
  if (dash > 0 && g[geo.slice(0, dash)]) return g[geo.slice(0, dash)];
  return null;
}

export function getPillar(geo: string, slug: string): PillarScore | null {
  return resolveGeo(geo)?.pillars[slug] ?? null;
}

export function getPillarSeries(geo: string, slug: string): ScorePoint[] {
  return getPillar(geo, slug)?.series ?? [];
}

export function getPillarLatest(geo: string, slug: string): number {
  return getPillar(geo, slug)?.latest ?? 0;
}

export function getCompositeSeries(geo: string): ScorePoint[] {
  return resolveGeo(geo)?.composite_series ?? [];
}

export function getComposite(geo: string): number {
  return resolveGeo(geo)?.composite ?? 0;
}

export function getCompositeDelta5y(geo: string): number {
  return resolveGeo(geo)?.delta_5y ?? 0;
}
