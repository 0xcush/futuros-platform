import type { Shelter } from "@/types/colombia";

/**
 * The occupancy history a shelter drawer shows.
 *
 * The fixture stores one occupancy reading per shelter — the current one —
 * because that is what a real municipal report gives you on day three. A
 * coordinator's actual question is not "how full is it" but "is it filling",
 * so the drawer needs a series. This module derives one, and is explicit that
 * it is derived: {@link SYNTHETIC_SERIES_NOTE} is rendered next to every chart
 * this produces.
 *
 * The shape is not arbitrary. Shelters fill fastest in the 48 hours after a
 * quake, as people exhaust the "stay with family" option, then plateau at
 * whatever the building holds. The curve below encodes that and lands exactly
 * on the fixture's reading, so the last point of the chart and the number in
 * the table can never disagree.
 */

/** i18n key for the caveat every occupancy chart carries. */
export const SYNTHETIC_SERIES_NOTE = "colombia.d.shelter.series_note";

/** Day 0 of the emergency: the M7.4 event. */
const QUAKE_DAY = "2026-08-10";

/**
 * Share of today's occupancy reached on each day since the quake.
 *
 * Anchored at 1.0 on the last day: the series ends on the observed value rather
 * than near it.
 */
const FILL_CURVE = [0.34, 0.63, 0.86, 1];

/** Small deterministic spread so 42 shelters do not draw 42 identical lines. */
function jitter(seed: string, day: number): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h = Math.imul(h ^ day, 16777619);
  // ±7%, stable per (shelter, day).
  return 1 + (((h >>> 0) % 141) - 70) / 1000;
}

export interface OccupancyPoint {
  /** ISO date of the reading. */
  date: string;
  /** Numeric x for the sparkline: days since the quake. */
  day: number;
  occupancy: number;
  capacity: number;
  pct: number;
}

/**
 * Occupancy per day since 2026-08-10, ending on the shelter's recorded reading.
 *
 * Values are clamped at zero and rounded to whole people — a shelter census is
 * a headcount, and a chart that says 143,7 personas invites the reader to
 * believe a precision the underlying data never had.
 */
export function occupancySeries(shelter: Shelter): OccupancyPoint[] {
  const base = Date.parse(`${QUAKE_DAY}T12:00:00Z`);
  const lastIndex = FILL_CURVE.length - 1;
  return FILL_CURVE.map((share, day) => {
    const raw = shelter.occupancy * share * (day === lastIndex ? 1 : jitter(shelter.shelter_id, day));
    const occupancy = Math.max(0, Math.round(raw));
    return {
      date: new Date(base + day * 86_400_000).toISOString().slice(0, 10),
      day,
      occupancy,
      capacity: shelter.capacity,
      pct: shelter.capacity > 0 ? (occupancy / shelter.capacity) * 100 : 0,
    };
  });
}

/**
 * Services a shelter is missing out of the set the emergency response committed
 * to. Free medical, psychosocial and funeral support were announced from the
 * podium, so a shelter without `salud` or `psicosocial` is a gap against a
 * public promise, not against our opinion of what a shelter should have.
 */
export const EXPECTED_SERVICES = [
  "agua",
  "energia",
  "salud",
  "psicosocial",
  "cocina",
  "sanitarios",
  "conectividad",
] as const;

export function missingServices(shelter: Shelter): string[] {
  const has = new Set(shelter.services);
  return EXPECTED_SERVICES.filter((s) => !has.has(s));
}
