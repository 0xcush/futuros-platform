import type {
  ProjectSector,
  ProjectStatus,
  ReconstructionProject,
  SituationFigures,
} from "@/types/colombia";
import { PROJECT_STATUS_ORDER } from "./risk-rules";

/**
 * The sector scoreboard — and the gap it refuses to hide.
 *
 * The UNGRD balance counts damage in things: 1.819 sedes educativas, 179 centros
 * de salud, 11.347 viviendas destruidas. The portfolio counts works. Those are
 * different units, and a platform that divides one by the other to print a
 * reassuring "12% reconstruido" is lying with arithmetic — one project can
 * rebuild forty houses or half a hospital.
 *
 * So this module computes the two sides and never a ratio between them:
 *
 *   · `need` — the official damage counter for the sector, real and citable.
 *   · `pipeline` — how many works exist, and how far along they are.
 *
 * The only percentage it will produce is `stageCompletionPct`, which measures
 * the portfolio against itself (what share of identified works reached
 * execution or delivery). The honest headline is the gap between 14.249 damaged
 * assets and 83 works identified, and it is the number a minister should be
 * asked about first.
 */

/**
 * Which official counter answers "how much is broken" for each sector.
 *
 * `puentes` is the one sum: the balance reports vehicle bridges and the single
 * fallen pedestrian bridge separately, and a rebuild programme treats them as
 * one line of work.
 */
export const SECTOR_NEED_FIGURES: Record<ProjectSector, readonly (keyof SituationFigures)[]> = {
  salud: ["health_centers"],
  educacion: ["schools_damaged"],
  vivienda: ["homes_destroyed"],
  vias: ["roads_affected"],
  puentes: ["road_bridges", "ped_bridges"],
  acueductos: ["aqueducts"],
  aeropuertos: ["airports"],
  comunitario: ["community_centers"],
};

/** Display order: heaviest human need first, then infrastructure by scale. */
export const SECTOR_ORDER: readonly ProjectSector[] = [
  "vivienda",
  "educacion",
  "salud",
  "vias",
  "comunitario",
  "acueductos",
  "puentes",
  "aeropuertos",
] as const;

export interface SectorRow {
  sector: ProjectSector;
  /** Official damage count for the sector, summed from `SECTOR_NEED_FIGURES`. */
  need: number;
  /** Counter keys behind `need` — what the citation is attached to. */
  needFigures: readonly (keyof SituationFigures)[];
  /** Every work in the sector, whatever its stage. */
  identified: number;
  byStatus: Record<ProjectStatus, number>;
  /** `ejecucion` — works with a shovel in the ground. */
  inExecution: number;
  /** `entregado` — works handed over. */
  delivered: number;
  /** Share of the sector's own portfolio that reached execution or delivery, 0-100. */
  stageCompletionPct: number;
  budget_cop: number;
  committed_cop: number;
  disbursed_cop: number;
  /** Mean physical progress across the sector's works, 0-100. */
  avgPhysicalPct: number;
}

export interface ScoreboardTotals {
  need: number;
  identified: number;
  inExecution: number;
  delivered: number;
  budget_cop: number;
  committed_cop: number;
  disbursed_cop: number;
}

function emptyStatusCounts(): Record<ProjectStatus, number> {
  return {
    identificado: 0,
    estructuracion: 0,
    contratacion: 0,
    ejecucion: 0,
    entregado: 0,
  };
}

/**
 * Build one row per sector, always all eight — a sector with zero works is the
 * most important row on the board, so it must not be filtered away by a
 * `groupBy` that only sees what exists.
 */
export function buildScoreboard(
  projects: readonly ReconstructionProject[],
  figures: SituationFigures | undefined,
): SectorRow[] {
  return SECTOR_ORDER.map((sector) => {
    const rows = projects.filter((p) => p.sector === sector);
    const byStatus = emptyStatusCounts();
    let budget = 0;
    let committed = 0;
    let disbursed = 0;
    let physical = 0;
    for (const p of rows) {
      byStatus[p.status] += 1;
      budget += p.budget_cop;
      committed += p.committed_cop;
      disbursed += p.disbursed_cop;
      physical += p.physical_progress_pct;
    }
    const needFigures = SECTOR_NEED_FIGURES[sector];
    const need = figures ? needFigures.reduce((s, k) => s + (figures[k] ?? 0), 0) : 0;
    const advanced = byStatus.ejecucion + byStatus.entregado;
    return {
      sector,
      need,
      needFigures,
      identified: rows.length,
      byStatus,
      inExecution: byStatus.ejecucion,
      delivered: byStatus.entregado,
      stageCompletionPct: rows.length ? (advanced / rows.length) * 100 : 0,
      budget_cop: budget,
      committed_cop: committed,
      disbursed_cop: disbursed,
      avgPhysicalPct: rows.length ? physical / rows.length : 0,
    };
  });
}

/** Column totals. Sums the rows, so the board can never disagree with its own footer. */
export function scoreboardTotals(rows: readonly SectorRow[]): ScoreboardTotals {
  return rows.reduce<ScoreboardTotals>(
    (acc, r) => ({
      need: acc.need + r.need,
      identified: acc.identified + r.identified,
      inExecution: acc.inExecution + r.inExecution,
      delivered: acc.delivered + r.delivered,
      budget_cop: acc.budget_cop + r.budget_cop,
      committed_cop: acc.committed_cop + r.committed_cop,
      disbursed_cop: acc.disbursed_cop + r.disbursed_cop,
    }),
    { need: 0, identified: 0, inExecution: 0, delivered: 0, budget_cop: 0, committed_cop: 0, disbursed_cop: 0 },
  );
}

/** Portfolio-wide count per pipeline stage — the distribution strip above the table. */
export function statusDistribution(
  projects: readonly ReconstructionProject[],
): { status: ProjectStatus; count: number; pct: number }[] {
  const counts = emptyStatusCounts();
  for (const p of projects) counts[p.status] += 1;
  const total = projects.length || 1;
  return PROJECT_STATUS_ORDER.map((status) => ({
    status,
    count: counts[status],
    pct: (counts[status] / total) * 100,
  }));
}
