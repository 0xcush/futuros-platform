import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FondoLedgerFile, ReconstructionProjectsFile } from "@/types/colombia";
import {
  computeTotals,
  daysSince,
  disbursedByProject,
  financialProgressPct,
  FONDO_CREATED_AT,
  reconcileDisbursed,
} from "../totals";

/**
 * The hero counter is the most quotable thing on the page — a government reads
 * "1,97 billones recaudados" off a screen in a meeting. So the arithmetic is
 * asserted against the fixture JSON itself, summed independently here: if the
 * component and this file ever disagree, one of them is lying to that meeting.
 */

const ROOT = new URL("../../../../..", import.meta.url).pathname;
const read = <T,>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), "utf8")) as T;

const ledger = read<FondoLedgerFile>("public/data/colombia/fixtures/fondo-ledger.json");
const projectsFile = read<ReconstructionProjectsFile>(
  "public/data/colombia/fixtures/reconstruction-projects.json",
);
const entries = ledger.entries;
const projects = projectsFile.projects;

describe("computeTotals over the fondo fixture", () => {
  const totals = computeTotals(entries, projects);

  test("recaudado is the sum of every `in` movement", () => {
    const expected = entries
      .filter((e) => e.direction === "in")
      .reduce((a, e) => a + e.amount_cop, 0);
    expect(totals.recaudado_cop).toBe(expected);
    expect(totals.recaudado_cop).toBe(1_974_000_000_000);
  });

  test("girado is the sum of every `out` movement", () => {
    const expected = entries
      .filter((e) => e.direction === "out")
      .reduce((a, e) => a + e.amount_cop, 0);
    expect(totals.girado_cop).toBe(expected);
    expect(totals.girado_cop).toBe(276_625_000_000);
  });

  test("comprometido comes from the project registry, not the ledger", () => {
    expect(totals.comprometido_cop).toBe(projects.reduce((a, p) => a + p.committed_cop, 0));
  });

  test("disponible = recaudado − comprometido and the fund is not over-committed", () => {
    expect(totals.disponible_cop).toBe(totals.recaudado_cop - totals.comprometido_cop);
    expect(totals.disponible_cop).toBeGreaterThan(0);
  });

  test("in_by_type partitions the intake exactly", () => {
    const sum = Object.values(totals.in_by_type).reduce((a, v) => a + v, 0);
    expect(sum).toBe(totals.recaudado_cop);
  });

  test("out_by_sector partitions the spending exactly", () => {
    const sum = [...totals.out_by_sector.values()].reduce((a, v) => a + v, 0);
    expect(sum).toBe(totals.girado_cop);
  });

  test("every disbursement resolves to a real project — no orphan spending", () => {
    const ids = new Set(projects.map((p) => p.project_id));
    const orphans = entries.filter(
      (e) => e.direction === "out" && (!e.project_id || !ids.has(e.project_id)),
    );
    expect(orphans).toHaveLength(0);
    expect(totals.out_by_sector.has(null)).toBe(false);
  });

  test("entry counts and donor count match the fixture", () => {
    expect(totals.entries_in + totals.entries_out).toBe(entries.length);
    expect(totals.donors).toBe(
      new Set(entries.filter((e) => e.direction === "in").map((e) => e.counterparty)).size,
    );
    expect(totals.donors).toBeGreaterThan(0);
  });
});

describe("reconcileDisbursed", () => {
  test("reports the delta between the two books instead of hiding it", () => {
    const r = reconcileDisbursed(entries, projects);
    expect(r.ledger_cop).toBe(276_625_000_000);
    expect(r.projects_cop).toBe(projects.reduce((a, p) => a + p.disbursed_cop, 0));
    expect(r.delta_cop).toBe(r.ledger_cop - r.projects_cop);
    expect(r.matches).toBe(r.delta_cop === 0);
  });

  test("the two books agree to within 0,01% of the disbursed total", () => {
    const r = reconcileDisbursed(entries, projects);
    expect(Math.abs(r.delta_cop) / r.ledger_cop).toBeLessThan(0.0001);
  });
});

describe("disbursedByProject", () => {
  const byProject = disbursedByProject(entries);

  test("sums per project and covers every funded project", () => {
    const total = [...byProject.values()].reduce((a, v) => a + v, 0);
    expect(total).toBe(276_625_000_000);
    expect(byProject.size).toBeGreaterThan(0);
    for (const id of byProject.keys()) {
      expect(projects.some((p) => p.project_id === id)).toBe(true);
    }
  });
});

describe("financialProgressPct", () => {
  test("is a percentage of budget, capped, and safe on a zero budget", () => {
    expect(financialProgressPct({ budget_cop: 0, disbursed_cop: 5 } as never)).toBe(0);
    expect(financialProgressPct({ budget_cop: 200, disbursed_cop: 50 } as never)).toBe(25);
    expect(financialProgressPct({ budget_cop: 100, disbursed_cop: 500 } as never)).toBe(100);
  });
});

describe("daysSince", () => {
  test("counts whole days from the fund's announcement", () => {
    expect(daysSince(FONDO_CREATED_AT, new Date("2026-08-12T00:00:00Z"))).toBe(0);
    expect(daysSince(FONDO_CREATED_AT, new Date("2026-08-28T18:00:00Z"))).toBe(16);
  });

  test("never goes negative and never throws on a bad date", () => {
    expect(daysSince(FONDO_CREATED_AT, new Date("2026-01-01T00:00:00Z"))).toBe(0);
    expect(daysSince("no-es-una-fecha", new Date())).toBe(0);
  });
});
