import type { PromiseItem } from "@/types/colombia";

/**
 * The accountability spine's model layer.
 *
 * A promise tracker is only worth building if changing a status is trivial, so
 * the pipeline is a plain ordered list and the fixture holds the state: editing
 * `"status": "anunciado"` to `"decretado"` in promises.json moves the row and
 * fills the rail, with no code change anywhere. That is the whole design.
 */

/** The pipeline, in order. Index is the progress rail's fill. */
export const PROMISE_STATUSES: PromiseItem["status"][] = [
  "anunciado",
  "en_diseno",
  "decretado",
  "operativo",
  "cumplido",
];

/** 0-1 position along the pipeline. `anunciado` is deliberately not 0: it is a step taken. */
export function statusProgress(status: PromiseItem["status"]): number {
  const i = PROMISE_STATUSES.indexOf(status);
  return i < 0 ? 0 : (i + 1) / PROMISE_STATUSES.length;
}

/** Whole days between the announcement and `now`, floored at 0. */
export function daysSince(announcedAt: string, now: Date): number {
  const then = Date.parse(announcedAt);
  if (!Number.isFinite(then)) return 0;
  return Math.max(0, Math.floor((now.getTime() - then) / 86_400_000));
}

/**
 * Share of a promise's metric that has been met, 0-1.
 *
 * Targets run both ways: "reach 25,872 families" counts up, "bring 496 missing
 * to zero" counts down. Both are the same question — how far from the target —
 * so the down case is measured against the distance still to close.
 */
export function metricProgress(metric: NonNullable<PromiseItem["metric"]>): number {
  const { current, target } = metric;
  if (target > 0) return clamp01(current / target);
  if (current <= 0) return 1;
  return 0;
}

function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

/** How many promises sit at each stage — the tracker's one-line headline. */
export function statusCounts(promises: readonly PromiseItem[]): Record<PromiseItem["status"], number> {
  const counts = {
    anunciado: 0,
    en_diseno: 0,
    decretado: 0,
    operativo: 0,
    cumplido: 0,
  } as Record<PromiseItem["status"], number>;
  for (const p of promises) counts[p.status] += 1;
  return counts;
}

/**
 * Least-advanced first, then oldest first.
 *
 * The tracker exists to surface what has not moved, so a promise that is still
 * only announced outranks one already delivered. Sorting the other way would
 * bury exactly the rows this page was built to expose.
 */
export function sortPromises(promises: readonly PromiseItem[]): PromiseItem[] {
  return [...promises].sort(
    (a, b) =>
      PROMISE_STATUSES.indexOf(a.status) - PROMISE_STATUSES.indexOf(b.status) ||
      a.announced_at.localeCompare(b.announced_at) ||
      a.promise_id.localeCompare(b.promise_id),
  );
}
