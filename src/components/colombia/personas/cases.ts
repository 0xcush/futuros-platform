import type { MissingPersonCase } from "@/types/colombia";

/**
 * Search, counters and the resolution trend for the Person Finder.
 *
 * Kept out of the components for two reasons: the search has to run on every
 * keystroke over the whole case list without a network round trip (a family in
 * Quibdó on a saturated 3G cell cannot wait for a server), and the counters
 * feed both this route and a bun test.
 */

export interface CaseFilters {
  /** Free text over case id, municipality and initials. */
  q: string;
  status: MissingPersonCase["status"] | "todos";
  municipality: string | "todos";
  age_range: string | "todos";
  sex: MissingPersonCase["sex"] | "todos";
}

export const EMPTY_FILTERS: CaseFilters = {
  q: "",
  status: "todos",
  municipality: "todos",
  age_range: "todos",
  sex: "todos",
};

/** Accent- and case-insensitive, so "Tado" finds "Tadó" and "des-2026-1" finds the case. */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Filter the case list.
 *
 * Free text deliberately searches the id, the municipality and the initials and
 * nothing else. There is no name field to search — a Person Finder that indexes
 * names becomes a directory of vulnerable people the moment it is scraped, and
 * the demo should model the posture we would actually deploy.
 */
export function filterCases(cases: MissingPersonCase[], f: CaseFilters): MissingPersonCase[] {
  const q = fold(f.q);
  return cases.filter((c) => {
    if (f.status !== "todos" && c.status !== f.status) return false;
    if (f.municipality !== "todos" && c.municipality !== f.municipality) return false;
    if (f.age_range !== "todos" && c.age_range !== f.age_range) return false;
    if (f.sex !== "todos" && c.sex !== f.sex) return false;
    if (!q) return true;
    return (
      fold(c.case_id).includes(q) ||
      fold(c.municipality).includes(q) ||
      fold(c.initials ?? "").includes(q)
    );
  });
}

export interface CaseStats {
  total: number;
  desaparecido: number;
  localizado_vivo: number;
  confirmado_fallecido: number;
  /** Resolved (either way) as a share of all cases opened. */
  resolution_pct: number;
}

export function caseStats(cases: MissingPersonCase[]): CaseStats {
  const s: CaseStats = {
    total: cases.length,
    desaparecido: 0,
    localizado_vivo: 0,
    confirmado_fallecido: 0,
    resolution_pct: 0,
  };
  for (const c of cases) s[c.status] += 1;
  const resolved = s.localizado_vivo + s.confirmado_fallecido;
  s.resolution_pct = s.total > 0 ? (resolved / s.total) * 100 : 0;
  return s;
}

/** Distinct values for the filter selects, sorted for a stable UI. */
export function facets(cases: MissingPersonCase[]): {
  municipalities: string[];
  age_ranges: string[];
} {
  const m = new Set<string>();
  const a = new Set<string>();
  for (const c of cases) {
    m.add(c.municipality);
    a.add(c.age_range);
  }
  return {
    municipalities: [...m].sort((x, y) => x.localeCompare(y, "es")),
    age_ranges: [...a].sort(),
  };
}

export interface TrendPoint {
  /** Bucket end, ISO-8601. */
  ts: string;
  /** Numeric x for the sparkline: hours since the first report. */
  x: number;
  /** Cases resolved up to this point, cumulatively. */
  resolved: number;
}

/**
 * Cumulative resolutions over time, bucketed.
 *
 * Cumulative rather than per-bucket because the question a crisis room asks at
 * 6am is "how many have we closed", and because a per-bucket bar over a
 * three-day window is mostly zeros. The line flattening is the signal: it is
 * what "the search is stalling" looks like before anyone says it out loud.
 */
export function resolutionTrend(cases: MissingPersonCase[], bucketHours = 6): TrendPoint[] {
  const resolvedAt = cases
    .map((c) => c.resolved_at)
    .filter((x): x is string => Boolean(x))
    .map((x) => Date.parse(x))
    .sort((a, b) => a - b);
  if (!resolvedAt.length) return [];

  const start = Math.min(...cases.map((c) => Date.parse(c.reported_at)));
  const end = resolvedAt[resolvedAt.length - 1];
  const step = bucketHours * 3_600_000;

  const points: TrendPoint[] = [];
  for (let t = start + step; t <= end + step; t += step) {
    points.push({
      ts: new Date(t).toISOString(),
      x: Math.round((t - start) / 3_600_000),
      resolved: resolvedAt.filter((r) => r <= t).length,
    });
  }
  return points;
}

/** Hours elapsed between the report and its resolution, for the "tiempo a resolución" line. */
export function medianHoursToResolution(cases: MissingPersonCase[]): number | null {
  const spans = cases
    .filter((c) => c.resolved_at)
    .map((c) => (Date.parse(c.resolved_at as string) - Date.parse(c.reported_at)) / 3_600_000)
    .sort((a, b) => a - b);
  if (!spans.length) return null;
  const mid = Math.floor(spans.length / 2);
  return spans.length % 2 === 0 ? (spans[mid - 1] + spans[mid]) / 2 : spans[mid];
}
