/**
 * The risk engine's contract with the portfolio.
 *
 * Two things are asserted here and they matter for different reasons:
 *
 *   · **Every rule fires on the seeded portfolio.** A rule that never triggers
 *     is indistinguishable from a rule that is broken, and the Banderas board is
 *     the surface a Contraloría reviewer would open first. If a fixture change
 *     silences a rule, this suite says so before the demo does.
 *   · **No rule fires on everything.** A board where every work is flagged is a
 *     board nobody reads. Each rule is checked to stay a minority verdict.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReconstructionProject } from "../../../types/colombia";
import {
  RISK_RULES,
  RISK_THRESHOLDS,
  buildRiskContext,
  daysInContratacion,
  evaluatePortfolio,
  evaluateProject,
  fillTemplate,
  financialProgressPct,
  median,
  portfolioCutoff,
  severityCounts,
  stdev,
  type RiskCode,
} from "./risk-rules";

const FIXTURE = join(
  import.meta.dir,
  "../../../../public/data/colombia/fixtures/reconstruction-projects.json",
);
const projects: ReconstructionProject[] = JSON.parse(readFileSync(FIXTURE, "utf8")).projects;

const { all, byProject, ctx } = evaluatePortfolio(projects);
const codesRaised = new Set(all.map((f) => f.code));

describe("statistics helpers", () => {
  test("median handles both parities", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
  });

  test("stdev is the population form and is zero for a single value", () => {
    expect(stdev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2, 10);
    expect(stdev([7])).toBe(0);
  });

  test("financial progress is disbursed over budget, and safe at zero budget", () => {
    const base = projects[0];
    expect(financialProgressPct({ ...base, budget_cop: 1000, disbursed_cop: 250 })).toBe(25);
    expect(financialProgressPct({ ...base, budget_cop: 0, disbursed_cop: 250 })).toBe(0);
  });

  test("a process that has not opened yet reads as zero days, never negative", () => {
    const p: ReconstructionProject = {
      ...projects[0],
      status: "contratacion",
      start_date: "2026-09-01",
    };
    expect(daysInContratacion(p, new Date("2026-08-13T00:00:00Z"))).toBe(0);
    expect(daysInContratacion(p, new Date("2026-09-11T00:00:00Z"))).toBe(10);
  });

  test("a project outside contratación has no age in contratación", () => {
    const p: ReconstructionProject = { ...projects[0], status: "ejecucion", start_date: "2026-01-01" };
    expect(daysInContratacion(p, new Date("2026-08-13T00:00:00Z"))).toBeNull();
  });

  test("the cut-off is the portfolio's latest start_date, so the board is reproducible", () => {
    const latest = projects
      .map((p) => p.start_date)
      .filter((d): d is string => Boolean(d))
      .sort()
      .at(-1);
    expect(portfolioCutoff(projects).toISOString().slice(0, 10)).toBe(latest!.slice(0, 10));
  });
});

describe("each published rule fires on the seeded portfolio", () => {
  for (const rule of RISK_RULES) {
    test(`${rule.code} raises at least one flag`, () => {
      const hits = all.filter((f) => f.code === rule.code);
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0].severity).toBe(rule.severity);
    });
  }

  test("the rule book and the raised codes are the same set", () => {
    expect([...codesRaised].sort()).toEqual(RISK_RULES.map((r) => r.code).sort());
  });

  test("no rule is so loose that it flags a majority of the portfolio", () => {
    for (const rule of RISK_RULES) {
      const hits = all.filter((f) => f.code === rule.code).length;
      expect(hits).toBeLessThan(projects.length / 2);
    }
  });
});

describe("presupuesto_atipico", () => {
  test("fires on the education work budgeted an order of magnitude above its peers", () => {
    const flags = byProject.get("PRJ-EDU-004") ?? [];
    const hit = flags.find((f) => f.code === "presupuesto_atipico");
    expect(hit).toBeDefined();
    expect(hit!.severity).toBe("critical");
    expect(Number(hit!.params.sigmas)).toBeGreaterThan(RISK_THRESHOLDS.budgetSigma);
  });

  test("stays silent on a sector cohort too small to have a dispersion", () => {
    const tiny: ReconstructionProject[] = projects
      .filter((p) => p.sector === "aeropuertos")
      .slice(0, RISK_THRESHOLDS.budgetMinCohort - 1)
      .map((p, i) => ({ ...p, project_id: `TINY-${i}`, budget_cop: i === 0 ? 9e12 : 1e9 }));
    const flags = evaluatePortfolio(tiny).all.filter((f) => f.code === "presupuesto_atipico");
    expect(flags).toHaveLength(0);
  });

  test("the reported deviation is recomputable from the published threshold", () => {
    const p = projects.find((x) => x.project_id === "PRJ-EDU-004")!;
    const stats = ctx.budgetBySector.educacion!;
    const sigmas = Math.abs(p.budget_cop - stats.median) / stats.sd;
    const hit = byProject.get("PRJ-EDU-004")!.find((f) => f.code === "presupuesto_atipico")!;
    expect(Number(hit.params.sigmas)).toBeCloseTo(Math.round(sigmas * 10) / 10, 6);
    expect(hit.params.median).toBe(stats.median);
  });
});

describe("avance_financiero_adelantado", () => {
  test("fires where money ran ahead of the concrete", () => {
    const hit = (byProject.get("PRJ-COM-067") ?? []).find(
      (f) => f.code === "avance_financiero_adelantado",
    );
    expect(hit).toBeDefined();
    expect(Number(hit!.params.gap)).toBeGreaterThan(RISK_THRESHOLDS.progressGapPts);
  });

  test("every flagged work really does exceed the published gap", () => {
    for (const f of all.filter((x) => x.code === "avance_financiero_adelantado")) {
      const p = projects.find((x) => x.project_id === f.project_id)!;
      expect(financialProgressPct(p) - p.physical_progress_pct).toBeGreaterThan(
        RISK_THRESHOLDS.progressGapPts,
      );
    }
  });

  test("a work exactly at the threshold is not flagged", () => {
    const p: ReconstructionProject = {
      ...projects[0],
      project_id: "EDGE-1",
      budget_cop: 1000,
      disbursed_cop: 250,
      physical_progress_pct: 0,
    };
    const flags = evaluateProject(p, buildRiskContext([p])).filter(
      (f) => f.code === "avance_financiero_adelantado",
    );
    expect(flags).toHaveLength(0);
  });
});

describe("oferente_unico", () => {
  test("re-raises the declared single-bidder awards with the engine's own rationale", () => {
    const hits = all.filter((f) => f.code === "oferente_unico");
    expect(hits.map((f) => f.project_id).sort()).toEqual([
      "PRJ-ACU-057",
      "PRJ-VIA-055",
      "PRJ-VIA-056",
    ]);
    expect(hits[0].detail_md).toContain("una sola oferta");
  });
});

describe("contratacion_demorada", () => {
  test("fires on the two processes that opened before the rest of the pipeline", () => {
    const hits = all.filter((f) => f.code === "contratacion_demorada");
    expect(hits.map((f) => f.project_id).sort()).toEqual(["PRJ-VIA-055", "PRJ-VIA-056"]);
    for (const h of hits) {
      expect(Number(h.params.days)).toBeGreaterThan(Number(h.params.threshold));
    }
  });

  test("the floor keeps a same-day portfolio from denouncing itself", () => {
    const sameDay = projects
      .filter((p) => p.status === "contratacion")
      .map((p) => ({ ...p, start_date: "2026-08-19" }));
    const hits = evaluatePortfolio(sameDay, { asOf: new Date("2026-08-20T00:00:00Z") }).all.filter(
      (f) => f.code === "contratacion_demorada",
    );
    expect(hits).toHaveLength(0);
  });

  test("a sector with enough processes is judged against its own median, not the pipeline's", () => {
    const cohort = projects
      .filter((p) => p.sector === "acueductos" && p.status === "contratacion")
      .map((p, i) => ({ ...p, start_date: i === 0 ? "2026-01-01" : "2026-08-01" }));
    expect(cohort.length).toBeGreaterThanOrEqual(RISK_THRESHOLDS.stalledMinCohort);
    const hit = evaluatePortfolio(cohort, { asOf: new Date("2026-08-20T00:00:00Z") }).all.find(
      (f) => f.code === "contratacion_demorada",
    );
    expect(hit).toBeDefined();
    expect(hit!.params.cohort).toBe("acueductos");
  });
});

describe("contratista_concentrado", () => {
  test("names only contractors holding more works than the published threshold", () => {
    const hits = all.filter((f) => f.code === "contratista_concentrado");
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) {
      expect(Number(h.params.count)).toBeGreaterThan(RISK_THRESHOLDS.contractorPortfolio);
      expect(ctx.contractorLoad.get(String(h.params.contractor))).toBe(Number(h.params.count));
    }
  });

  test("a work without a contractor is never concentrated", () => {
    const unassigned = projects.filter((p) => !p.contractor).map((p) => p.project_id);
    expect(unassigned.length).toBeGreaterThan(0);
    for (const id of unassigned) {
      expect((byProject.get(id) ?? []).some((f) => f.code === "contratista_concentrado")).toBe(false);
    }
  });
});

describe("board mechanics", () => {
  test("flags on a project are sorted with the gravest first", () => {
    for (const flags of byProject.values()) {
      const weights = flags.map((f) => ({ critical: 0, warn: 1, info: 2 })[f.severity]);
      expect([...weights].sort((a, b) => a - b)).toEqual(weights);
    }
  });

  test("severity counts add up to the raised flags", () => {
    const counts = severityCounts(all);
    expect(counts.critical + counts.warn + counts.info).toBe(all.length);
    expect(counts.critical).toBeGreaterThan(0);
  });

  test("every raised code has published metadata the UI can render", () => {
    const known = new Set<RiskCode>(RISK_RULES.map((r) => r.code));
    for (const f of all) expect(known.has(f.code)).toBe(true);
  });

  test("every rule ships a rationale — a flag without one is an accusation", () => {
    for (const rule of RISK_RULES) {
      expect(rule.rationale.length).toBeGreaterThan(40);
      expect(rule.detail.length).toBeGreaterThan(20);
    }
  });

  test("the detail template leaves no unfilled slot on any raised flag", () => {
    for (const f of all) expect(f.detail_md).not.toMatch(/\{\w+\}/);
  });

  test("an unknown token is left visible rather than printed as undefined", () => {
    expect(fillTemplate("a {x} b {y}", { x: 1 })).toBe("a 1 b {y}");
  });
});
