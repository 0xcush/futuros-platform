import type {
  AffectedZone,
  ColombiaAffectedDeptCode,
  DamnificadoHousehold,
  SituationReport,
} from "@/types/colombia";

/**
 * Registry coverage — the honest denominator.
 *
 * The registry holds a synthetic sample; the UNGRD balance says 25,872 families
 * are affected. Every number on the registro console is therefore a fraction of
 * a real total, and the surface says so rather than implying the census is done.
 * These helpers are pure so the claim on screen is testable.
 */

export interface DeptCoverage {
  dept_code: ColombiaAffectedDeptCode;
  dept_name: string;
  /** Households present in the registry for this department. */
  registered: number;
  /** People covered by those households. */
  people: number;
  /** Official affected-family count for the department, from affected-zones. */
  official_families?: number;
  /** registered / official_families, or null when the official figure is absent. */
  coverage_pct: number | null;
}

export interface DwellingCoverage {
  destruida: number;
  danada: number;
  habitable: number;
  /** Official counters from the latest situation report, for the honest gap. */
  official_destroyed?: number;
  official_damaged?: number;
}

export interface RegistryCoverage {
  households: number;
  people: number;
  /** Official family count of the latest report — the denominator. */
  official_families?: number;
  coverage_pct: number | null;
  by_dept: DeptCoverage[];
  dwellings: DwellingCoverage;
  /** Households already linked to a shelter. */
  sheltered: number;
  /** ISO timestamp of the most recent registration in the file. */
  last_registered_at?: string;
}

/** Department-level rows of the affected-zones file, keyed by DIVIPOLA code. */
export function departmentZones(zones: AffectedZone[]): Map<ColombiaAffectedDeptCode, AffectedZone> {
  const out = new Map<ColombiaAffectedDeptCode, AffectedZone>();
  for (const z of zones) if (!z.municipality_code) out.set(z.dept_code, z);
  return out;
}

export function computeCoverage(
  households: DamnificadoHousehold[],
  zones: AffectedZone[] | undefined,
  latest: SituationReport | undefined,
): RegistryCoverage {
  const depts = departmentZones(zones ?? []);
  const byDept = new Map<ColombiaAffectedDeptCode, DeptCoverage>();

  let people = 0;
  let sheltered = 0;
  let last: string | undefined;
  const dwellings: DwellingCoverage = { destruida: 0, danada: 0, habitable: 0 };

  for (const h of households) {
    people += h.members;
    if (h.shelter_id) sheltered++;
    dwellings[h.dwelling_status]++;
    if (!last || h.registered_at > last) last = h.registered_at;

    let row = byDept.get(h.dept_code);
    if (!row) {
      const zone = depts.get(h.dept_code);
      row = {
        dept_code: h.dept_code,
        dept_name: zone?.dept_name ?? h.dept_code,
        registered: 0,
        people: 0,
        official_families: zone?.stats?.families_affected,
        coverage_pct: null,
      };
      byDept.set(h.dept_code, row);
    }
    row.registered++;
    row.people += h.members;
  }

  for (const row of byDept.values()) {
    row.coverage_pct =
      row.official_families && row.official_families > 0
        ? (row.registered / row.official_families) * 100
        : null;
  }

  dwellings.official_destroyed = latest?.figures.homes_destroyed;
  dwellings.official_damaged = latest?.figures.homes_damaged;

  const officialFamilies = latest?.figures.families_affected;
  return {
    households: households.length,
    people,
    official_families: officialFamilies,
    coverage_pct:
      officialFamilies && officialFamilies > 0
        ? (households.length / officialFamilies) * 100
        : null,
    by_dept: [...byDept.values()].sort((a, b) => b.registered - a.registered),
    dwellings,
    sheltered,
    last_registered_at: last,
  };
}

/** Municipalities present in the registry, sorted, for the filter control. */
export function municipalitiesOf(households: DamnificadoHousehold[], lang: string): string[] {
  const set = new Set(households.map((h) => h.municipality));
  return [...set].sort((a, b) => a.localeCompare(b, lang));
}

/** Every needs tag present in the registry, most frequent first. */
export function needsHistogram(
  households: DamnificadoHousehold[],
): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const h of households) {
    for (const tag of h.needs) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
