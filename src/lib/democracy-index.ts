/**
 * Client loader + types for the Índice de Resiliencia Democrática (IRD),
 * baked by scripts/build-democracy-index.ts → public/data/democracy/resilience.json.
 *
 * The composite is a Futuros-derived score (transparent goalpost normalization
 * of already-cited indicators). Every contributing indicator keeps its
 * citation_id so any number on the observatory traces back to a source record.
 */

export type GoodDir = "up" | "down" | "neutral";
export type Trajectory = "mejora" | "estable" | "retroceso";
export type Confidence = "alta" | "media" | "baja";

export interface ScorePoint {
  year: number;
  score: number;
}

export interface Contributing {
  id: string;
  label: string;
  source: string;
  source_url?: string;
  citation_id?: string;
  unit?: string;
  value: number;
  year: number;
  normalized: number;
  good_direction: GoodDir;
  delta_pct?: number;
  observed: boolean;
}

export interface SubIndex {
  label_es: string;
  label_en: string;
  blurb_es: string;
  score: number | null;
  delta_5y: number | null;
  series: ScorePoint[];
  coverage: { observed: number; expected: number };
  contributing: Contributing[];
}

export interface GeoResilience {
  composite: number | null;
  composite_series: ScorePoint[];
  delta_5y: number | null;
  delta_10y: number | null;
  trajectory: Trajectory;
  binding_constraint: { subindex_key: string; label_es: string; score: number } | null;
  subindices: Record<string, SubIndex>;
  coverage: { observed: number; expected: number; ratio: number };
  confidence: Confidence;
  latest_year: number | null;
}

export interface BackslidingRow {
  geo: string;
  composite: number | null;
  delta_5y: number | null;
  trajectory: Trajectory;
  worst_indicator: {
    id: string;
    label: string;
    source: string;
    citation_id?: string;
    delta: number;
    from_year: number;
    to_year: number;
  } | null;
}

export interface SubIndexDef {
  key: string;
  label_es: string;
  label_en: string;
  blurb_es: string;
  indicators: string[];
}

export interface ResilienceData {
  generated_at: string;
  method: string;
  year_min: number;
  year_max: number;
  scope: string;
  subindices: SubIndexDef[];
  regional: {
    median: number | null;
    best: string | null;
    worst: string | null;
    n_scored: number;
    n_retroceso: number;
    n_mejora: number;
  };
  backsliding: BackslidingRow[];
  geographies: Record<string, GeoResilience>;
}

let _cache: ResilienceData | null = null;

export async function loadResilience(): Promise<ResilienceData> {
  if (_cache) return _cache;
  const res = await fetch("/data/democracy/resilience.json");
  if (!res.ok) throw new Error(`resilience.json ${res.status}`);
  _cache = (await res.json()) as ResilienceData;
  return _cache;
}

/** Semantic tone for a 0–100 resilience score. */
export function scoreTone(score: number | null): string {
  if (score == null) return "var(--ink-3)";
  if (score >= 75) return "var(--good)";
  if (score >= 55) return "var(--accent-2)";
  if (score >= 40) return "var(--warn)";
  return "var(--bad)";
}

/**
 * Trajectory / confidence labels are i18n KEYS, not text: this module cannot
 * call useT(), so the consumer (routes/governance.observatorio.tsx) resolves
 * `labelKey` with t() at the render site.
 */
export function trajectoryMeta(t: Trajectory): { glyph: string; color: string; labelKey: string } {
  switch (t) {
    case "mejora":
      return { glyph: "▲", color: "var(--good)", labelKey: "routes-governance-observatorio.traj_mejora" };
    case "retroceso":
      return { glyph: "▼", color: "var(--bad)", labelKey: "routes-governance-observatorio.traj_retroceso" };
    default:
      return { glyph: "▬", color: "var(--ink-2)", labelKey: "routes-governance-observatorio.traj_estable" };
  }
}

export function confidenceMeta(c: Confidence): { color: string; labelKey: string } {
  switch (c) {
    case "alta":
      return { color: "var(--good)", labelKey: "routes-governance-observatorio.conf_alta" };
    case "media":
      return { color: "var(--warn)", labelKey: "routes-governance-observatorio.conf_media" };
    default:
      return { color: "var(--bad)", labelKey: "routes-governance-observatorio.conf_parcial" };
  }
}
