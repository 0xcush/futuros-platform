/**
 * The scoreboard's arithmetic, and the honesty rule it enforces.
 *
 * The board's job is to put 14.249 damaged assets next to 83 works and let the
 * distance speak. These tests pin the sums (a board that disagrees with its own
 * footer is worse than no board) and pin the refusal to divide one unit by the
 * other — the "reconstruido %" that a reader would take at face value and that
 * the data cannot support.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ReconstructionProject,
  SituationReport,
  SituationFigures,
} from "../../../types/colombia";
import {
  SECTOR_NEED_FIGURES,
  SECTOR_ORDER,
  buildScoreboard,
  scoreboardTotals,
  statusDistribution,
} from "./scoreboard";
import { PROJECT_STATUS_ORDER } from "./risk-rules";

const DIR = join(import.meta.dir, "../../../../public/data/colombia/fixtures");
const projects: ReconstructionProject[] = JSON.parse(
  readFileSync(join(DIR, "reconstruction-projects.json"), "utf8"),
).projects;
const reports: SituationReport[] = JSON.parse(
  readFileSync(join(DIR, "situation-reports.json"), "utf8"),
).reports;

const official = reports.find((r) => r.provenance === "oficial_transcrito")!;
const figures: SituationFigures = official.figures;
const rows = buildScoreboard(projects, figures);
const totals = scoreboardTotals(rows);

describe("sector rows", () => {
  test("all eight sectors are present even when a sector has no works", () => {
    expect(rows.map((r) => r.sector)).toEqual([...SECTOR_ORDER]);
    expect(rows).toHaveLength(8);
  });

  test("identified counts partition the portfolio exactly once", () => {
    expect(totals.identified).toBe(projects.length);
    for (const r of rows) {
      expect(r.identified).toBe(projects.filter((p) => p.sector === r.sector).length);
    }
  });

  test("status counts within a sector sum to its identified count", () => {
    for (const r of rows) {
      const sum = PROJECT_STATUS_ORDER.reduce((s, st) => s + r.byStatus[st], 0);
      expect(sum).toBe(r.identified);
    }
  });

  test("execution and delivery read straight off the status counts", () => {
    for (const r of rows) {
      expect(r.inExecution).toBe(r.byStatus.ejecucion);
      expect(r.delivered).toBe(r.byStatus.entregado);
    }
  });

  test("money columns sum to the portfolio's own totals", () => {
    const sum = (k: "budget_cop" | "committed_cop" | "disbursed_cop") =>
      projects.reduce((s, p) => s + p[k], 0);
    expect(totals.budget_cop).toBe(sum("budget_cop"));
    expect(totals.committed_cop).toBe(sum("committed_cop"));
    expect(totals.disbursed_cop).toBe(sum("disbursed_cop"));
  });

  test("a fund cannot disburse more than it committed, nor commit more than it budgeted", () => {
    expect(totals.disbursed_cop).toBeLessThanOrEqual(totals.committed_cop);
    expect(totals.committed_cop).toBeLessThanOrEqual(totals.budget_cop);
  });
});

describe("the need side is the official balance, unmodified", () => {
  test("each sector's need is the sum of its mapped counters", () => {
    for (const r of rows) {
      const expected = SECTOR_NEED_FIGURES[r.sector].reduce((s, k) => s + figures[k], 0);
      expect(r.need).toBe(expected);
      expect(r.needFigures).toEqual(SECTOR_NEED_FIGURES[r.sector]);
    }
  });

  test("puentes is the only sector that sums two counters", () => {
    const multi = SECTOR_ORDER.filter((s) => SECTOR_NEED_FIGURES[s].length > 1);
    expect(multi).toEqual(["puentes"]);
    expect(rows.find((r) => r.sector === "puentes")!.need).toBe(
      figures.road_bridges + figures.ped_bridges,
    );
  });

  test("the headline gap is the whole point: need dwarfs the portfolio", () => {
    expect(totals.need).toBe(14_249);
    expect(totals.identified).toBeLessThan(totals.need / 100);
  });

  test("no counter is double-counted across sectors", () => {
    const used = SECTOR_ORDER.flatMap((s) => [...SECTOR_NEED_FIGURES[s]]);
    expect(new Set(used).size).toBe(used.length);
  });

  test("without a balance the need side is zero rather than invented", () => {
    const blind = buildScoreboard(projects, undefined);
    expect(scoreboardTotals(blind).need).toBe(0);
    expect(scoreboardTotals(blind).identified).toBe(projects.length);
  });
});

describe("completion is measured against the portfolio, never against the damage", () => {
  test("stage completion is the share of a sector's works in execution or delivered", () => {
    for (const r of rows) {
      const expected = r.identified
        ? ((r.byStatus.ejecucion + r.byStatus.entregado) / r.identified) * 100
        : 0;
      expect(r.stageCompletionPct).toBeCloseTo(expected, 10);
      expect(r.stageCompletionPct).toBeLessThanOrEqual(100);
    }
  });

  test("an empty sector reads 0% rather than dividing by zero", () => {
    const empty = buildScoreboard([], figures);
    for (const r of empty) {
      expect(r.stageCompletionPct).toBe(0);
      expect(r.avgPhysicalPct).toBe(0);
      expect(r.need).toBeGreaterThan(0);
    }
  });

  test("average physical progress is the mean over the sector's works", () => {
    for (const r of rows) {
      const inSector = projects.filter((p) => p.sector === r.sector);
      const mean = inSector.length
        ? inSector.reduce((s, p) => s + p.physical_progress_pct, 0) / inSector.length
        : 0;
      expect(r.avgPhysicalPct).toBeCloseTo(mean, 10);
    }
  });
});

describe("status distribution", () => {
  test("counts partition the portfolio and percentages close to 100", () => {
    const dist = statusDistribution(projects);
    expect(dist.map((d) => d.status)).toEqual([...PROJECT_STATUS_ORDER]);
    expect(dist.reduce((s, d) => s + d.count, 0)).toBe(projects.length);
    expect(dist.reduce((s, d) => s + d.pct, 0)).toBeCloseTo(100, 10);
  });

  test("an empty portfolio produces zeros, not NaN", () => {
    for (const d of statusDistribution([])) {
      expect(d.count).toBe(0);
      expect(Number.isFinite(d.pct)).toBe(true);
    }
  });
});
