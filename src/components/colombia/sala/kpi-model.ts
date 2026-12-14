import type { SituationFigures, SituationReport } from "@/types/colombia";

/**
 * The KPI wall's model layer — everything the command center computes from a
 * pair of UNGRD balances, with no React in sight so it can be asserted directly.
 *
 * Two decisions are encoded here rather than in the view:
 *
 *  1. **Every counter is "up is bad".** All sixteen are damage counters, so a
 *     rise wears `--bad` and a fall wears `--good`. The field is still explicit
 *     per KPI because a future balance may add a counter that reads the other
 *     way (people rescued, homes handed back), and a hardcoded rule would then
 *     quietly paint good news red.
 *  2. **A delta is only shown against an adjacent snapshot.** Reports are
 *     compared to the one immediately before them in publication order, never to
 *     the newest — time-travelling the wall must show what was known *then*.
 */

/** Where a counter belongs on the wall. Groups are rendered in this order. */
export type KpiGroup = "personas" | "vivienda" | "infraestructura";

export interface KpiSpec {
  key: keyof SituationFigures;
  /** i18n key of the 9px uppercase tile label. */
  labelKey: string;
  group: KpiGroup;
  /** A rise in this counter is bad news. See the note above. */
  upIsBad: boolean;
  /** Rendered large and first — the stated presidential priority. */
  primary?: boolean;
}

/**
 * The sixteen counters, in the order the President read them, regrouped so the
 * missing lead. Nothing else reorders: the balance's own sequence is what a
 * cabinet reader already has in their head.
 */
export const KPI_SPECS: KpiSpec[] = [
  { key: "missing", labelKey: "colombia-a.kpi.missing", group: "personas", upIsBad: true, primary: true },
  { key: "dead", labelKey: "colombia-a.kpi.dead", group: "personas", upIsBad: true },
  { key: "injured", labelKey: "colombia-a.kpi.injured", group: "personas", upIsBad: true },
  { key: "families_affected", labelKey: "colombia-a.kpi.families_affected", group: "personas", upIsBad: true },
  { key: "people_affected", labelKey: "colombia-a.kpi.people_affected", group: "personas", upIsBad: true },
  { key: "homes_destroyed", labelKey: "colombia-a.kpi.homes_destroyed", group: "vivienda", upIsBad: true },
  { key: "homes_damaged", labelKey: "colombia-a.kpi.homes_damaged", group: "vivienda", upIsBad: true },
  { key: "buildings_collapsed", labelKey: "colombia-a.kpi.buildings_collapsed", group: "vivienda", upIsBad: true },
  { key: "schools_damaged", labelKey: "colombia-a.kpi.schools_damaged", group: "infraestructura", upIsBad: true },
  { key: "health_centers", labelKey: "colombia-a.kpi.health_centers", group: "infraestructura", upIsBad: true },
  { key: "community_centers", labelKey: "colombia-a.kpi.community_centers", group: "infraestructura", upIsBad: true },
  { key: "roads_affected", labelKey: "colombia-a.kpi.roads_affected", group: "infraestructura", upIsBad: true },
  { key: "road_bridges", labelKey: "colombia-a.kpi.road_bridges", group: "infraestructura", upIsBad: true },
  { key: "ped_bridges", labelKey: "colombia-a.kpi.ped_bridges", group: "infraestructura", upIsBad: true },
  { key: "aqueducts", labelKey: "colombia-a.kpi.aqueducts", group: "infraestructura", upIsBad: true },
  { key: "airports", labelKey: "colombia-a.kpi.airports", group: "infraestructura", upIsBad: true },
];

export const KPI_GROUPS: KpiGroup[] = ["personas", "vivienda", "infraestructura"];

/** What one tile needs to render, already resolved against the previous report. */
export interface KpiReading {
  spec: KpiSpec;
  value: number;
  /** Absolute change vs the previous report; null when there is no previous. */
  delta: number | null;
  /** Change as a share of the previous value; null when previous is 0 or absent. */
  pct: number | null;
  /** Sign of the change, or null when there is nothing to compare against. */
  direction: "up" | "down" | "flat" | null;
  /** `--bad` / `--good` / null — `upIsBad` applied to `direction`. */
  tone: "bad" | "good" | null;
}

/** Oldest → newest. The wall, the timeline and the deltas all read this order. */
export function sortReports(reports: readonly SituationReport[]): SituationReport[] {
  return [...reports].sort((a, b) => (a.published_at < b.published_at ? -1 : a.published_at > b.published_at ? 1 : 0));
}

/** The report published immediately before `reportId`, or undefined for the first. */
export function reportBefore(
  reports: readonly SituationReport[],
  reportId: string | null | undefined,
): SituationReport | undefined {
  if (!reportId) return undefined;
  const sorted = sortReports(reports);
  const i = sorted.findIndex((r) => r.report_id === reportId);
  return i > 0 ? sorted[i - 1] : undefined;
}

/** Newest report, or undefined on an empty set. */
export function newestReport(reports: readonly SituationReport[]): SituationReport | undefined {
  const sorted = sortReports(reports);
  return sorted[sorted.length - 1];
}

/** One tile's reading. `previous` absent → value with no delta, never a fake 0. */
export function readKpi(
  spec: KpiSpec,
  current: SituationReport,
  previous?: SituationReport,
): KpiReading {
  const value = current.figures[spec.key];
  if (!previous) {
    return { spec, value, delta: null, pct: null, direction: null, tone: null };
  }
  const before = previous.figures[spec.key];
  const delta = value - before;
  const direction = delta > 0 ? "up" : delta < 0 ? "down" : "flat";
  const tone =
    direction === "flat" ? null : (direction === "up") === spec.upIsBad ? "bad" : "good";
  return {
    spec,
    value,
    delta,
    pct: before === 0 ? null : delta / before,
    direction,
    tone,
  };
}

/** Every tile of the wall for one snapshot. */
export function readWall(current: SituationReport, previous?: SituationReport): KpiReading[] {
  return KPI_SPECS.map((spec) => readKpi(spec, current, previous));
}

/**
 * Change per hour in a counter between two adjacent reports.
 *
 * For the missing this is the search's actual pace — negative once people are
 * being found, positive while reports still come in faster than they are
 * resolved. The sign is never flipped to flatter the number: the fixture's
 * second day rises, and the wall says so.
 *
 * Returns null when there is no previous report or the two share a timestamp.
 */
export function hourlyRate(
  key: keyof SituationFigures,
  current: SituationReport,
  previous?: SituationReport,
): number | null {
  if (!previous) return null;
  const hours =
    (Date.parse(current.published_at) - Date.parse(previous.published_at)) / 3_600_000;
  if (!Number.isFinite(hours) || hours <= 0) return null;
  return (current.figures[key] - previous.figures[key]) / hours;
}
