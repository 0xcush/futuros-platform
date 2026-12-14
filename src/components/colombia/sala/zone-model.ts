import type {
  AffectedZone,
  AidShipment,
  ColombiaAffectedDeptCode,
  Shelter,
  SituationFigures,
} from "@/types/colombia";

/**
 * Geography and response joins for the command center.
 *
 * The affected-zones fixture holds departments and municipalities in one array
 * (a row is a municipality exactly when it carries a `municipality_code`), so
 * every consumer here starts by splitting it. Aid shipments and shelters join on
 * the municipality NAME because that is the only key those two domains carry —
 * hence {@link municipalityKey}, which is the single place that normalisation
 * lives. If a future fixture gains DIVIPOLA codes on shipments, change the join
 * here and nowhere else.
 */

/** Accent- and case-insensitive municipality key. "Quibdó" and "QUIBDO" match. */
export function municipalityKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export interface SplitZones {
  departments: AffectedZone[];
  municipalities: AffectedZone[];
}

/** Departments and municipalities, each in fixture order. */
export function splitZones(zones: readonly AffectedZone[] | undefined): SplitZones {
  const departments: AffectedZone[] = [];
  const municipalities: AffectedZone[] = [];
  for (const z of zones ?? []) {
    if (z.municipality_code) municipalities.push(z);
    else departments.push(z);
  }
  return { departments, municipalities };
}

/** Municipalities of one department, worst-affected first, then nearest the epicenter. */
export function municipalitiesOf(
  zones: readonly AffectedZone[] | undefined,
  deptCode: ColombiaAffectedDeptCode | null,
): AffectedZone[] {
  if (!deptCode) return [];
  return splitZones(zones)
    .municipalities.filter((m) => m.dept_code === deptCode)
    .sort(
      (a, b) =>
        b.severity - a.severity ||
        (a.epicentro_km ?? Infinity) - (b.epicentro_km ?? Infinity) ||
        a.municipality!.localeCompare(b.municipality!),
    );
}

/** One counter summed across a set of zones; null when no zone reports it. */
export function sumStat(
  zones: readonly AffectedZone[],
  key: keyof SituationFigures,
): number | null {
  let total = 0;
  let seen = false;
  for (const z of zones) {
    const v = z.stats?.[key];
    if (typeof v === "number") {
      total += v;
      seen = true;
    }
  }
  return seen ? total : null;
}

/* ─── Response vs needs ──────────────────────────────────────────────────── */

/**
 * One municipality's line in the response strip.
 *
 * Every response field is `number | null` on purpose. A municipality with no
 * shipment on record is not a municipality that received zero tons — it is one
 * we have no delivery data for, and the strip renders those two states
 * differently. Writing 0 here would be the single most misleading thing this
 * page could do.
 */
export interface ResponseRow {
  key: string;
  municipality: string;
  municipality_code: string;
  dept_code: ColombiaAffectedDeptCode;
  dept_name: string;
  severity: AffectedZone["severity"];
  epicentro_km?: number;
  /** Registered affected people — the denominator a reader compares aid against. */
  people_affected: number | null;
  homes_destroyed: number | null;
  /** Tons on shipments marked `entregado`. Null when no shipment targets this municipality. */
  tons_delivered: number | null;
  /** Tons on shipments still in `acopio` or `transito`. */
  tons_pending: number | null;
  shelters: number;
  capacity: number | null;
  occupancy: number | null;
  /** occupancy / capacity, 0-1+. Null when there is no shelter on record. */
  occupancy_pct: number | null;
}

export interface ResponseInputs {
  zones: readonly AffectedZone[] | undefined;
  shipments: readonly AidShipment[] | undefined;
  shelters: readonly Shelter[] | undefined;
  /** Restrict to one department; null keeps every affected municipality. */
  deptCode?: ColombiaAffectedDeptCode | null;
}

/**
 * Joins the three domains into one row per affected municipality, worst first.
 *
 * Shipments and shelters are read-only here — those domains belong to the logistics
 * and shelter surfaces. This surface only asks the question they answer: is the response
 * keeping pace with the damage, municipality by municipality?
 */
export function buildResponseRows({
  zones,
  shipments,
  shelters,
  deptCode = null,
}: ResponseInputs): ResponseRow[] {
  const municipalities = splitZones(zones).municipalities.filter(
    (m) => !deptCode || m.dept_code === deptCode,
  );

  const delivered = new Map<string, number>();
  const pending = new Map<string, number>();
  for (const s of shipments ?? []) {
    const k = municipalityKey(s.destination_municipality);
    const bucket = s.status === "entregado" ? delivered : pending;
    bucket.set(k, (bucket.get(k) ?? 0) + (s.tons ?? 0));
  }

  const shelterAgg = new Map<string, { n: number; capacity: number; occupancy: number }>();
  for (const s of shelters ?? []) {
    const k = municipalityKey(s.municipality);
    const cur = shelterAgg.get(k) ?? { n: 0, capacity: 0, occupancy: 0 };
    cur.n += 1;
    cur.capacity += s.capacity;
    cur.occupancy += s.occupancy;
    shelterAgg.set(k, cur);
  }

  return municipalities
    .map((m): ResponseRow => {
      const k = municipalityKey(m.municipality ?? "");
      const alb = shelterAgg.get(k);
      return {
        key: m.municipality_code!,
        municipality: m.municipality!,
        municipality_code: m.municipality_code!,
        dept_code: m.dept_code,
        dept_name: m.dept_name,
        severity: m.severity,
        epicentro_km: m.epicentro_km,
        people_affected: m.stats?.people_affected ?? null,
        homes_destroyed: m.stats?.homes_destroyed ?? null,
        tons_delivered: delivered.has(k) ? round1(delivered.get(k)!) : null,
        tons_pending: pending.has(k) ? round1(pending.get(k)!) : null,
        shelters: alb?.n ?? 0,
        capacity: alb ? alb.capacity : null,
        occupancy: alb ? alb.occupancy : null,
        occupancy_pct: alb && alb.capacity > 0 ? alb.occupancy / alb.capacity : null,
      };
    })
    .sort(
      (a, b) =>
        b.severity - a.severity ||
        (b.people_affected ?? 0) - (a.people_affected ?? 0) ||
        a.municipality.localeCompare(b.municipality),
    );
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Occupancy band: over capacity, straining, or fine. Drives the only status color here. */
export function occupancyTone(pct: number | null): "bad" | "warn" | null {
  if (pct == null) return null;
  if (pct > 1) return "bad";
  if (pct > 0.85) return "warn";
  return null;
}
