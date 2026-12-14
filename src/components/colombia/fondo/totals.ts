import type {
  CounterpartyType,
  FondoLedgerEntry,
  ProjectSector,
  ReconstructionProject,
} from "@/types/colombia";

/**
 * Every aggregate the Fondo page shows, derived in one place from the two
 * fixtures — so the hero counter, the flow diagram and the allocation table can
 * never disagree with each other, and a test can assert the arithmetic against
 * the raw JSON without rendering anything.
 *
 * The one accounting decision worth stating: `comprometido` comes from the
 * PROJECTS file (what the fund has signed itself up for) while `girado` comes
 * from the LEDGER (what actually moved). They are two different books, and the
 * page reconciles them out loud rather than picking the flattering one — see
 * {@link reconcileDisbursed}.
 */

/** The day the fund was announced in the presidential address. */
export const FONDO_CREATED_AT = "2026-08-12";

export interface FondoTotals {
  /** Σ of `in` movements — contributions actually received. */
  recaudado_cop: number;
  /** Σ of project `committed_cop` — signed obligations, paid or not. */
  comprometido_cop: number;
  /** Σ of `out` movements — money that left the fund. */
  girado_cop: number;
  /** Received minus committed. Negative would mean the fund is over-committed. */
  disponible_cop: number;
  /** Distinct counterparties on the `in` side. */
  donors: number;
  entries_in: number;
  entries_out: number;
  /** Contributions by counterparty class, for the flow diagram's left column. */
  in_by_type: Record<CounterpartyType, number>;
  /** Disbursements by project sector. Entries without a project land in `null`. */
  out_by_sector: Map<ProjectSector | null, number>;
  first_ts: string | null;
  last_ts: string | null;
}

const EMPTY_BY_TYPE: Record<CounterpartyType, number> = {
  nacion: 0,
  privado: 0,
  internacional: 0,
  multilateral: 0,
  persona: 0,
};

export function computeTotals(
  entries: FondoLedgerEntry[],
  projects: ReconstructionProject[],
): FondoTotals {
  const sectorOf = new Map(projects.map((p) => [p.project_id, p.sector]));
  const totals: FondoTotals = {
    recaudado_cop: 0,
    comprometido_cop: projects.reduce((a, p) => a + p.committed_cop, 0),
    girado_cop: 0,
    disponible_cop: 0,
    donors: 0,
    entries_in: 0,
    entries_out: 0,
    in_by_type: { ...EMPTY_BY_TYPE },
    out_by_sector: new Map(),
    first_ts: null,
    last_ts: null,
  };
  const donors = new Set<string>();

  for (const e of entries) {
    if (totals.first_ts === null || e.ts < totals.first_ts) totals.first_ts = e.ts;
    if (totals.last_ts === null || e.ts > totals.last_ts) totals.last_ts = e.ts;
    if (e.direction === "in") {
      totals.recaudado_cop += e.amount_cop;
      totals.entries_in += 1;
      totals.in_by_type[e.counterparty_type] += e.amount_cop;
      donors.add(e.counterparty);
    } else {
      totals.girado_cop += e.amount_cop;
      totals.entries_out += 1;
      const sector = (e.project_id ? sectorOf.get(e.project_id) : undefined) ?? null;
      totals.out_by_sector.set(sector, (totals.out_by_sector.get(sector) ?? 0) + e.amount_cop);
    }
  }

  totals.donors = donors.size;
  totals.disponible_cop = totals.recaudado_cop - totals.comprometido_cop;
  return totals;
}

/**
 * The two books on disbursement, side by side.
 *
 * `delta` is what the fund would have to explain: money the projects register as
 * paid but the ledger never recorded leaving (or the reverse). Showing it is the
 * whole difference between a transparency page and a marketing page.
 */
export function reconcileDisbursed(
  entries: FondoLedgerEntry[],
  projects: ReconstructionProject[],
): { ledger_cop: number; projects_cop: number; delta_cop: number; matches: boolean } {
  const ledger = entries
    .filter((e) => e.direction === "out")
    .reduce((a, e) => a + e.amount_cop, 0);
  const fromProjects = projects.reduce((a, p) => a + p.disbursed_cop, 0);
  const delta = ledger - fromProjects;
  return {
    ledger_cop: ledger,
    projects_cop: fromProjects,
    delta_cop: delta,
    matches: delta === 0,
  };
}

/** Whole days between two ISO dates, floored at 0. `now` is injected so this is testable. */
export function daysSince(isoDate: string, now: Date): number {
  const start = Date.parse(isoDate.length <= 10 ? `${isoDate}T00:00:00Z` : isoDate);
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((now.getTime() - start) / 86_400_000));
}

/** Disbursement per project id — the join the allocation table needs. */
export function disbursedByProject(entries: FondoLedgerEntry[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    if (e.direction !== "out" || !e.project_id) continue;
    out.set(e.project_id, (out.get(e.project_id) ?? 0) + e.amount_cop);
  }
  return out;
}

/** Financial execution as a share of budget, 0-100, guarded against a zero budget. */
export function financialProgressPct(project: ReconstructionProject): number {
  if (!project.budget_cop) return 0;
  return Math.min(100, (project.disbursed_cop / project.budget_cop) * 100);
}
