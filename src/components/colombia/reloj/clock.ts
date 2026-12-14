import type { PromiseStatus, TechPromise } from "./types";

/**
 * Pure clock arithmetic and status mapping for /colombia/reloj.
 *
 * Kept free of React and of `new Date()` so every function is testable against
 * a fixed reference date — the render layer passes `new Date()` in, the tests
 * pass 2026-08-13 in, and both get the same math.
 */

/** Day 0 of the government's own 100-day clock: the 7 Aug 2026 inauguration. */
export const CLOCK_START = "2026-08-07";

export interface ClockMilestone {
  day: 30 | 60 | 100;
  /** ISO date the milestone falls on, per the published clock. */
  date: string;
}

/** The three published milestones: día 30, día 60, día 100. */
export const CLOCK_MILESTONES: readonly ClockMilestone[] = [
  { day: 30, date: "2026-09-06" },
  { day: 60, date: "2026-10-06" },
  { day: 100, date: "2026-11-15" },
] as const;

/** Parse an ISO `YYYY-MM-DD` as local midnight (avoids UTC off-by-one). */
export function isoToLocalDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

const MS_PER_DAY = 86_400_000;

/**
 * Whole days from `ref` to `dueIso`. Positive = still ahead, 0 = due today,
 * negative = overdue. Both ends snap to local midnight so the count changes
 * exactly at midnight, not at whatever hour the page loads.
 */
export function daysRemaining(dueIso: string, ref: Date): number {
  const due = isoToLocalDate(dueIso);
  const refMidnight = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  return Math.round((due.getTime() - refMidnight.getTime()) / MS_PER_DAY);
}

/**
 * Status escalation at render time: an undelivered commitment whose announced
 * date has passed is `vencido`, whatever the baked file says. The data records
 * the state at its cut-off; the clock keeps it honest afterwards without a
 * re-bake.
 */
export function effectiveStatus(p: TechPromise, ref: Date): PromiseStatus {
  if (p.status === "cumplido" || p.status === "vencido") return p.status;
  if (p.due_date !== null && daysRemaining(p.due_date, ref) < 0) return "vencido";
  return p.status;
}

/**
 * Data-status colors per STYLE_GUIDE §1: `--warn` for announced-but-empty,
 * `--bad` for overdue, `--good` for delivered. `en_curso` is deliberately
 * neutral ink — something runs, but "running" is not "delivered", and the
 * accent (brand) never marks a data status.
 */
export const STATUS_COLOR_VAR: Record<PromiseStatus, string> = {
  cumplido: "var(--good)",
  en_curso: "var(--ink-2)",
  sin_instrumento: "var(--warn)",
  sin_fecha: "var(--warn)",
  vencido: "var(--bad)",
};

export function statusColorVar(status: PromiseStatus): string {
  return STATUS_COLOR_VAR[status];
}

/** "Instrumented" = something exists beyond the announcement. */
export function isInstrumented(status: PromiseStatus): boolean {
  return status === "cumplido" || status === "en_curso";
}

export interface MilestoneStats {
  /** Commitments whose announced due date is exactly this milestone. */
  due: number;
  /** Of those, how many have an instrument (cumplido / en_curso). */
  instrumented: number;
}

/** Header-strip counts for one milestone date. */
export function milestoneStats(promises: TechPromise[], milestoneDate: string): MilestoneStats {
  const dueHere = promises.filter((p) => p.due_date === milestoneDate);
  return {
    due: dueHere.length,
    instrumented: dueHere.filter((p) => isInstrumented(p.status)).length,
  };
}

/**
 * Timeline order: by due date ascending, undated commitments last, ties broken
 * by id so the order is stable across renders and bakes.
 */
export function sortByDueDate(promises: TechPromise[]): TechPromise[] {
  return [...promises].sort((a, b) => {
    if (a.due_date === null && b.due_date === null) return a.id < b.id ? -1 : 1;
    if (a.due_date === null) return 1;
    if (b.due_date === null) return -1;
    if (a.due_date !== b.due_date) return a.due_date < b.due_date ? -1 : 1;
    return a.id < b.id ? -1 : 1;
  });
}
