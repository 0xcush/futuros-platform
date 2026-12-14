import type {
  ProjectSector,
  ProjectStatus,
  ReconstructionProject,
  RiskFlag,
} from "@/types/colombia";

/**
 * The reconstruction risk engine — heuristics as data, not as opinion.
 *
 * Emergency contracting under *urgencia manifiesta* is where Colombian disaster
 * money has leaked before (Mocoa 2017, San Andrés 2020): the legal shortcut that
 * makes speed possible also removes the bidding that makes prices legible. The
 * President's promise was that every peso would be exposed, so this file is the
 * part of the platform that does the exposing — automatically, on every project,
 * with the arithmetic printed next to the verdict.
 *
 * Three properties are deliberate:
 *
 *   1. **A flag is a question, never an accusation.** Every rule ships a
 *      `rationale` that the UI is required to show, and the wording says what
 *      was measured, not who is guilty. A single-bidder award under a declared
 *      emergency is lawful; it is also the single best predictor of an
 *      overpriced contract, which is why it is worth a look and nothing more.
 *   2. **The thresholds are constants in one exported object.** A veeduría that
 *      disagrees with `25 pts` can read the number, argue with it, and recompute.
 *      A hidden threshold is not a transparency tool.
 *   3. **The engine is pure and cohort-relative.** No fetching, no React, no
 *      clock unless you pass one. "Expensive" means expensive *against this
 *      sector's own portfolio*, because a hospital and a footbridge share no
 *      meaningful price scale.
 *
 * Rendering note: `label_es` / `detail_md` on the emitted {@link RiskFlag} exist
 * because the shared contract in `src/types/colombia.ts` is Spanish-only and an
 * exported flag must survive outside React. The UI does not read them — it
 * renders `colombia-f.rule.<code>.*` through `t()` with {@link ProjectRiskFlag.params},
 * so EN and PT readers get their own language.
 */

/* ─── Rule catalogue ─────────────────────────────────────────────────────── */

export type RiskCode =
  | "avance_financiero_adelantado"
  | "oferente_unico"
  | "contratista_concentrado"
  | "presupuesto_atipico"
  | "contratacion_demorada";

/**
 * Every number the engine can be argued with.
 *
 * Two of these were moved off the specification's first draft because the
 * seeded portfolio proved them degenerate; both changes are widening, never
 * loosening, and both are documented at their rule below:
 * `stalledFloorDays` and `stalledMinCohort`.
 */
export const RISK_THRESHOLDS = {
  /** Points of financial progress above physical progress that raise a flag. */
  progressGapPts: 25,
  /** A contractor holding strictly more than this many works is worth naming. */
  contractorPortfolio: 3,
  /** Standard deviations from the sector median that make a budget atypical. */
  budgetSigma: 2,
  /** Below this many works, a sector has no dispersion worth measuring. */
  budgetMinCohort: 4,
  /** Multiple of the cohort's median time-in-contracting that reads as stalled. */
  stalledMultiple: 2,
  /**
   * Absolute floor, in days, under which "stalled" is never claimed.
   *
   * Without it the rule self-destructs on a young portfolio: when most processes
   * opened on the same day the cohort median is 0, `median × 2` is 0, and every
   * process older than zero days is denounced as stalled. The floor is what
   * makes the rule survive week one of an emergency.
   */
  stalledFloorDays: 5,
  /**
   * Below this many processes, a sector's median time-in-contracting is noise,
   * so the rule falls back to the median across every process in contracting.
   * Two works do not establish a norm for their sector.
   */
  stalledMinCohort: 4,
} as const;

/**
 * A published rule.
 *
 * The three copy fields are Spanish, and no component may render them: the UI
 * reads `colombia-f.rule.<code>.*` through `t()` so EN and PT readers get their
 * own wording. They live here because the rule book has to be legible outside
 * React — in an export, in a test, in a Contraloría hand-off — and a rule that
 * only exists as a translation key cannot be argued with on paper.
 */
export interface RiskRuleMeta {
  code: RiskCode;
  severity: RiskFlag["severity"];
  /** Spanish label, mirrored into the emitted flag for non-UI consumers. */
  label: string;
  /** The one line the UI must show next to the flag: what was measured, and why it matters. */
  rationale: string;
  /** Spanish detail template; `{token}` slots are filled from `params`. */
  detail: string;
}

/**
 * The published rule book. Order is display order on the Banderas board before
 * severity sorting, and the codes are stable — they are what a Contraloría
 * export would key on.
 */
export const RISK_RULES: readonly RiskRuleMeta[] = [
  {
    code: "presupuesto_atipico",
    severity: "critical",
    label: "Presupuesto atípico para el sector",
    rationale:
      "El presupuesto se aparta más de 2σ de la mediana de su propio sector: o la obra es excepcional, o el precio no está explicado.",
    detail:
      "Presupuesto de {budget} frente a una mediana sectorial de {median} ({n} obras). La desviación equivale a {sigmas}σ del sector.",
  },
  {
    code: "avance_financiero_adelantado",
    severity: "warn",
    label: "Giros por delante de la obra",
    rationale:
      "Se ha girado bastante más plata de la que hay obra construida: el anticipo puede ser legítimo, pero el desfase debe sustentarse.",
    detail:
      "Avance financiero {financial}% contra avance físico {physical}%: {gap} puntos de diferencia, sobre un umbral de {threshold}.",
  },
  {
    code: "oferente_unico",
    severity: "warn",
    label: "Adjudicado con oferente único",
    rationale:
      "Un solo oferente no es ilegal bajo urgencia manifiesta, pero elimina la competencia que hace verificable el precio.",
    detail:
      "El proceso se adjudicó con una sola oferta. No implica irregularidad; sí exige contrastar precios unitarios contra el mercado.",
  },
  {
    code: "contratacion_demorada",
    severity: "warn",
    label: "Proceso estancado en contratación",
    rationale:
      "Lleva en contratación mucho más que sus pares: en una emergencia, la demora del proceso es demora de la obra.",
    detail:
      "{days} días en contratación, frente a un umbral de {threshold} días para su cohorte ({cohort}).",
  },
  {
    code: "contratista_concentrado",
    severity: "info",
    label: "Contratista concentra varias obras",
    rationale:
      "Concentrar la cartera en pocos contratistas es normal y también es riesgo: capacidad real de ejecución y competencia efectiva.",
    detail:
      "{contractor} figura en {count} obras de la cartera, sobre un umbral de {threshold}.",
  },
] as const;

const RULE_BY_CODE = new Map<RiskCode, RiskRuleMeta>(RISK_RULES.map((r) => [r.code, r]));

/** Look up a rule's published metadata. */
export function riskRule(code: RiskCode): RiskRuleMeta | undefined {
  return RULE_BY_CODE.get(code);
}

/** Sort weight so `critical` leads the Banderas board. */
export const SEVERITY_ORDER: Record<RiskFlag["severity"], number> = {
  critical: 0,
  warn: 1,
  info: 2,
};

/* ─── Emitted flag ───────────────────────────────────────────────────────── */

/**
 * A raised flag. Extends the shared {@link RiskFlag} so it can be written back
 * into a `ReconstructionProject`, and adds what the UI needs to say the same
 * thing in three languages plus the numbers that produced it.
 */
export interface ProjectRiskFlag extends RiskFlag {
  code: RiskCode;
  project_id: string;
  /** Interpolation values for `colombia-f.rule.<code>.detail`, pre-rounded. */
  params: Record<string, string | number>;
}

/* ─── Small statistics ───────────────────────────────────────────────────── */

export function median(values: number[]): number {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return 0;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Population standard deviation — the cohort is the whole population here, not a sample. */
export function stdev(values: number[]): number {
  const a = values.filter(Number.isFinite);
  if (a.length < 2) return 0;
  const mean = a.reduce((s, x) => s + x, 0) / a.length;
  return Math.sqrt(a.reduce((s, x) => s + (x - mean) ** 2, 0) / a.length);
}

/** Disbursed as a share of budget, in points. Zero-budget works read as 0. */
export function financialProgressPct(p: ReconstructionProject): number {
  if (!p.budget_cop || !Number.isFinite(p.budget_cop)) return 0;
  return (p.disbursed_cop / p.budget_cop) * 100;
}

/** Committed as a share of budget, in points — the middle bar of the financial trace. */
export function committedProgressPct(p: ReconstructionProject): number {
  if (!p.budget_cop || !Number.isFinite(p.budget_cop)) return 0;
  return (p.committed_cop / p.budget_cop) * 100;
}

/**
 * Days a process has been open in `contratación`, or null when it is not there.
 *
 * `start_date` is the date the process opened; a future date reads as zero
 * rather than a negative age, because "not started yet" is not "ahead of
 * schedule".
 */
export function daysInContratacion(
  p: ReconstructionProject,
  asOf: Date,
): number | null {
  if (p.status !== "contratacion" || !p.start_date) return null;
  const start = Date.parse(p.start_date);
  if (!Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((asOf.getTime() - start) / 86_400_000));
}

/**
 * The portfolio's cut-off date: the latest `start_date` it contains.
 *
 * Ages are measured against this rather than the wall clock so that the board,
 * its tests and a screenshot taken six months from now all agree. A live
 * deployment passes `asOf: new Date()` and gets real ages instead.
 */
export function portfolioCutoff(projects: readonly ReconstructionProject[]): Date {
  let latest = 0;
  for (const p of projects) {
    const t = p.start_date ? Date.parse(p.start_date) : NaN;
    if (Number.isFinite(t) && t > latest) latest = t;
  }
  return latest > 0 ? new Date(latest) : new Date();
}

/* ─── Context ────────────────────────────────────────────────────────────── */

export interface SectorBudgetStats {
  n: number;
  median: number;
  sd: number;
}

export interface RiskContext {
  asOf: Date;
  /** Budget dispersion per sector — the yardstick for `presupuesto_atipico`. */
  budgetBySector: Partial<Record<ProjectSector, SectorBudgetStats>>;
  /** How many works each named contractor holds. */
  contractorLoad: Map<string, number>;
  /** Median days-in-contracting per sector, and across the whole pipeline. */
  contratacionMedian: { bySector: Partial<Record<ProjectSector, { n: number; median: number }>>; global: number };
}

/**
 * Precompute every cohort statistic once. The whole portfolio is the reference
 * set: a rule that only saw the filtered table would change its verdict when
 * the reader changed a filter, which would be indefensible.
 */
export function buildRiskContext(
  projects: readonly ReconstructionProject[],
  opts: { asOf?: Date } = {},
): RiskContext {
  const asOf = opts.asOf ?? portfolioCutoff(projects);

  const bySector = new Map<ProjectSector, number[]>();
  const contractorLoad = new Map<string, number>();
  const contDaysBySector = new Map<ProjectSector, number[]>();
  const contDaysAll: number[] = [];

  for (const p of projects) {
    const bucket = bySector.get(p.sector) ?? [];
    bucket.push(p.budget_cop);
    bySector.set(p.sector, bucket);

    if (p.contractor) contractorLoad.set(p.contractor, (contractorLoad.get(p.contractor) ?? 0) + 1);

    const days = daysInContratacion(p, asOf);
    if (days != null) {
      const d = contDaysBySector.get(p.sector) ?? [];
      d.push(days);
      contDaysBySector.set(p.sector, d);
      contDaysAll.push(days);
    }
  }

  const budgetBySector: Partial<Record<ProjectSector, SectorBudgetStats>> = {};
  for (const [sector, budgets] of bySector) {
    budgetBySector[sector] = { n: budgets.length, median: median(budgets), sd: stdev(budgets) };
  }

  const contBySector: Partial<Record<ProjectSector, { n: number; median: number }>> = {};
  for (const [sector, days] of contDaysBySector) {
    contBySector[sector] = { n: days.length, median: median(days) };
  }

  return {
    asOf,
    budgetBySector,
    contractorLoad,
    contratacionMedian: { bySector: contBySector, global: median(contDaysAll) },
  };
}

/* ─── Evaluation ─────────────────────────────────────────────────────────── */

function flag(
  code: RiskCode,
  project_id: string,
  params: Record<string, string | number>,
): ProjectRiskFlag {
  const rule = RULE_BY_CODE.get(code)!;
  return {
    code,
    project_id,
    severity: rule.severity,
    label_es: rule.label,
    detail_md: fillTemplate(rule.detail, params),
    params,
  };
}

/** `{token}` substitution for the Spanish `detail_md` carried on the flag itself. */
export function fillTemplate(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in params ? String(params[key]) : whole,
  );
}

/**
 * The single-bidder fact does not exist as a field on
 * {@link ReconstructionProject}: SECOP II exposes the bidder count on the
 * process, and the contract has no slot for it yet. Until the ingestion
 * carries it, the portfolio declares it as a pre-existing flag on the project,
 * and this rule re-raises it with the engine's own rationale rather than
 * trusting the incoming wording.
 */
function hasDeclaredSingleBidder(p: ReconstructionProject): boolean {
  return (p.flags ?? []).some((f) => f.code === "oferente_unico");
}

/** Round to one decimal without trailing `.0` noise in the template. */
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Evaluate one project against a precomputed context. */
export function evaluateProject(
  p: ReconstructionProject,
  ctx: RiskContext,
): ProjectRiskFlag[] {
  const out: ProjectRiskFlag[] = [];

  /* 1 · Budget far from the sector's own median. Critical: a price nobody can
   *     explain is the failure mode that survives every other control. */
  const stats = ctx.budgetBySector[p.sector];
  if (stats && stats.n >= RISK_THRESHOLDS.budgetMinCohort && stats.sd > 0) {
    const sigmas = Math.abs(p.budget_cop - stats.median) / stats.sd;
    if (sigmas > RISK_THRESHOLDS.budgetSigma) {
      out.push(
        flag("presupuesto_atipico", p.project_id, {
          budget: p.budget_cop,
          median: stats.median,
          n: stats.n,
          sigmas: r1(sigmas),
          threshold: RISK_THRESHOLDS.budgetSigma,
        }),
      );
    }
  }

  /* 2 · Money moving ahead of concrete. */
  const financial = financialProgressPct(p);
  const gap = financial - p.physical_progress_pct;
  if (gap > RISK_THRESHOLDS.progressGapPts) {
    out.push(
      flag("avance_financiero_adelantado", p.project_id, {
        financial: r1(financial),
        physical: r1(p.physical_progress_pct),
        gap: r1(gap),
        threshold: RISK_THRESHOLDS.progressGapPts,
      }),
    );
  }

  /* 3 · One offer. */
  if (hasDeclaredSingleBidder(p)) {
    out.push(flag("oferente_unico", p.project_id, { contractor: p.contractor ?? "—" }));
  }

  /* 4 · Stuck in contracting relative to its cohort. */
  const days = daysInContratacion(p, ctx.asOf);
  if (days != null) {
    const sectorStats = ctx.contratacionMedian.bySector[p.sector];
    const useSector = Boolean(sectorStats && sectorStats.n >= RISK_THRESHOLDS.stalledMinCohort);
    const base = useSector ? sectorStats!.median : ctx.contratacionMedian.global;
    const threshold = Math.max(base * RISK_THRESHOLDS.stalledMultiple, RISK_THRESHOLDS.stalledFloorDays);
    if (days > threshold) {
      out.push(
        flag("contratacion_demorada", p.project_id, {
          days,
          threshold: r1(threshold),
          cohort: useSector ? p.sector : "cartera",
        }),
      );
    }
  }

  /* 5 · Portfolio concentration. Info: worth knowing, not worth alleging. */
  if (p.contractor) {
    const count = ctx.contractorLoad.get(p.contractor) ?? 0;
    if (count > RISK_THRESHOLDS.contractorPortfolio) {
      out.push(
        flag("contratista_concentrado", p.project_id, {
          contractor: p.contractor,
          count,
          threshold: RISK_THRESHOLDS.contractorPortfolio,
        }),
      );
    }
  }

  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/** Evaluate the whole portfolio. Returns flags keyed by `project_id`. */
export function evaluatePortfolio(
  projects: readonly ReconstructionProject[],
  opts: { asOf?: Date } = {},
): { ctx: RiskContext; byProject: Map<string, ProjectRiskFlag[]>; all: ProjectRiskFlag[] } {
  const ctx = buildRiskContext(projects, opts);
  const byProject = new Map<string, ProjectRiskFlag[]>();
  const all: ProjectRiskFlag[] = [];
  for (const p of projects) {
    const flags = evaluateProject(p, ctx);
    if (flags.length) {
      byProject.set(p.project_id, flags);
      all.push(...flags);
    }
  }
  all.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.project_id.localeCompare(b.project_id));
  return { ctx, byProject, all };
}

/** Count of raised flags per severity — the Banderas board header. */
export function severityCounts(flags: readonly ProjectRiskFlag[]): Record<RiskFlag["severity"], number> {
  const out: Record<RiskFlag["severity"], number> = { critical: 0, warn: 0, info: 0 };
  for (const f of flags) out[f.severity] += 1;
  return out;
}

/** Pipeline stages in order — shared by the timeline, the filters and the mini-chart. */
export const PROJECT_STATUS_ORDER: readonly ProjectStatus[] = [
  "identificado",
  "estructuracion",
  "contratacion",
  "ejecucion",
  "entregado",
] as const;
