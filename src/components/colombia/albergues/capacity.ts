import type { AffectedZone, ColombiaAffectedDeptCode, Shelter } from "@/types/colombia";

/**
 * Shelter-network arithmetic: how full the network is, and where the next
 * shelter has to open.
 *
 * Everything here is deliberately a pure function over the two fixtures, with
 * the formula written out in one place, because the planner's output is a
 * recommendation about where to spend public money. A coordinator who is told
 * "open shelters in Pueblo Rico next" will reasonably ask why; the answer has
 * to be a subtraction they can redo on paper, not a model.
 */

/* ─── Network state ──────────────────────────────────────────────────────── */

/** Occupancy above this is crowded: the network still holds, but it has no slack. */
export const OCCUPANCY_WARN_PCT = 85;
/** Above this a shelter is over its own declared capacity — people are sleeping in corridors. */
export const OCCUPANCY_CRITICAL_PCT = 100;

export type OccupancyTone = "ok" | "warn" | "bad";

/**
 * Occupancy is a load, not a verdict, but past 100% it is a verdict.
 *
 * `warn`/`bad` are the platform's status tokens rather than the accent, per
 * STYLE_GUIDE §1: a full shelter is a data status, not a brand state.
 */
export function occupancyTone(pct: number): OccupancyTone {
  if (pct > OCCUPANCY_CRITICAL_PCT) return "bad";
  if (pct >= OCCUPANCY_WARN_PCT) return "warn";
  return "ok";
}

export function occupancyPct(shelter: Shelter): number {
  return shelter.capacity > 0 ? (shelter.occupancy / shelter.capacity) * 100 : 0;
}

export interface NetworkStats {
  shelters: number;
  capacity: number;
  occupancy: number;
  /** Occupied places as a share of declared capacity, network-wide. */
  occupancy_pct: number;
  /** Places still free, counting only shelters that are not already over capacity. */
  free_places: number;
  /** Shelters at or over {@link OCCUPANCY_CRITICAL_PCT}. */
  over_capacity: number;
  /** Shelters between the warn and critical thresholds. */
  crowded: number;
}

export function networkStats(shelters: Shelter[]): NetworkStats {
  const capacity = shelters.reduce((s, x) => s + x.capacity, 0);
  const occupancy = shelters.reduce((s, x) => s + x.occupancy, 0);
  return {
    shelters: shelters.length,
    capacity,
    occupancy,
    occupancy_pct: capacity > 0 ? (occupancy / capacity) * 100 : 0,
    free_places: shelters.reduce((s, x) => s + Math.max(0, x.capacity - x.occupancy), 0),
    over_capacity: shelters.filter((x) => occupancyPct(x) > OCCUPANCY_CRITICAL_PCT).length,
    crowded: shelters.filter((x) => {
      const p = occupancyPct(x);
      return p >= OCCUPANCY_WARN_PCT && p <= OCCUPANCY_CRITICAL_PCT;
    }).length,
  };
}

export interface DeptRollup {
  dept_code: ColombiaAffectedDeptCode;
  dept_name: string;
  shelters: number;
  capacity: number;
  occupancy: number;
  occupancy_pct: number;
}

/** People sheltered per department, ordered by how many people are in them. */
export function byDepartment(shelters: Shelter[], zones: AffectedZone[]): DeptRollup[] {
  const names = new Map<string, string>();
  for (const z of zones) names.set(z.dept_code, z.dept_name);

  const acc = new Map<ColombiaAffectedDeptCode, DeptRollup>();
  for (const s of shelters) {
    const row = acc.get(s.dept_code) ?? {
      dept_code: s.dept_code,
      dept_name: names.get(s.dept_code) ?? s.dept_code,
      shelters: 0,
      capacity: 0,
      occupancy: 0,
      occupancy_pct: 0,
    };
    row.shelters += 1;
    row.capacity += s.capacity;
    row.occupancy += s.occupancy;
    acc.set(s.dept_code, row);
  }
  return [...acc.values()]
    .map((r) => ({ ...r, occupancy_pct: r.capacity > 0 ? (r.occupancy / r.capacity) * 100 : 0 }))
    .sort((a, b) => b.occupancy - a.occupancy);
}

/* ─── Capacity planner ───────────────────────────────────────────────────── */

/**
 * People per destroyed home, when a municipality's own figures cannot say.
 *
 * The national balance read on 2026-08-12 registers 53.816 people in 25.872
 * families, so 2,08 is the official household size for this emergency rather
 * than a demographic assumption of ours.
 */
export const FALLBACK_PEOPLE_PER_HOME = 53816 / 25872;

export interface CapacityGap {
  dept_code: ColombiaAffectedDeptCode;
  dept_name: string;
  municipality: string;
  municipality_code: string;
  severity: AffectedZone["severity"];
  homes_destroyed: number;
  /** Household size used for this municipality, from its own registered families. */
  people_per_home: number;
  /** Homes destroyed × household size: people with nowhere to return to. */
  demand: number;
  shelters: number;
  installed_capacity: number;
  /** Places free tonight, ignoring shelters already over capacity. */
  free_places: number;
  /** demand − free_places. Positive is a shortfall. */
  deficit: number;
  /** free_places / demand, capped at 100. */
  coverage_pct: number;
  /** True when the municipality has destroyed homes and no shelter at all. */
  no_shelters: boolean;
}

/**
 * Rank municipalities by how many displaced people the shelter network cannot
 * take tonight.
 *
 *     demanda   = viviendas destruidas × personas por hogar
 *     capacidad = Σ (capacidad − ocupación) de los albergues del municipio
 *     déficit   = demanda − capacidad
 *
 * Three deliberate choices, all of which make the number more pessimistic and
 * all of which are visible on the page:
 *
 *  - only *destroyed* homes count. A damaged home is a housing problem; a
 *    destroyed one is a bed problem tonight.
 *  - free places are counted per shelter and floored at zero, so a shelter at
 *    112% cannot lend its overflow to a neighbour that has room.
 *  - household size comes from the municipality's own registered families where
 *    the fixture has both counters, so a municipality of large households is
 *    not flattened to a national average.
 *
 * Municipalities with no shortfall are still returned — a planner needs to see
 * the whole list to trust the top of it — but they sort last.
 */
export function capacityGaps(zones: AffectedZone[], shelters: Shelter[]): CapacityGap[] {
  const byMunicipality = new Map<string, Shelter[]>();
  for (const s of shelters) {
    const list = byMunicipality.get(s.municipality) ?? [];
    list.push(s);
    byMunicipality.set(s.municipality, list);
  }

  const rows: CapacityGap[] = [];
  for (const z of zones) {
    if (!z.municipality || !z.municipality_code) continue; // department rows
    const homesDestroyed = z.stats?.homes_destroyed ?? 0;
    if (homesDestroyed <= 0) continue;

    const families = z.stats?.families_affected ?? 0;
    const people = z.stats?.people_affected ?? 0;
    const peoplePerHome = families > 0 && people > 0 ? people / families : FALLBACK_PEOPLE_PER_HOME;
    const demand = Math.round(homesDestroyed * peoplePerHome);

    const local = byMunicipality.get(z.municipality) ?? [];
    const installed = local.reduce((s, x) => s + x.capacity, 0);
    const free = local.reduce((s, x) => s + Math.max(0, x.capacity - x.occupancy), 0);

    rows.push({
      dept_code: z.dept_code,
      dept_name: z.dept_name,
      municipality: z.municipality,
      municipality_code: z.municipality_code,
      severity: z.severity,
      homes_destroyed: homesDestroyed,
      people_per_home: peoplePerHome,
      demand,
      shelters: local.length,
      installed_capacity: installed,
      free_places: free,
      deficit: demand - free,
      coverage_pct: demand > 0 ? Math.min(100, (free / demand) * 100) : 100,
      no_shelters: local.length === 0,
    });
  }

  return rows.sort(
    (a, b) => b.deficit - a.deficit || a.municipality.localeCompare(b.municipality),
  );
}

/** Households currently assigned to a shelter, for the detail drawer. */
export function householdsByShelter(
  households: { shelter_id?: string; members: number }[],
): Map<string, { households: number; people: number }> {
  const acc = new Map<string, { households: number; people: number }>();
  for (const h of households) {
    if (!h.shelter_id) continue;
    const row = acc.get(h.shelter_id) ?? { households: 0, people: 0 };
    row.households += 1;
    row.people += h.members;
    acc.set(h.shelter_id, row);
  }
  return acc;
}
