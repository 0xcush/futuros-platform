import type {
  DamnificadoHousehold,
  EligibilityStatus,
  ReliefProgramId,
} from "@/types/colombia";

/**
 * The eligibility engine of the Registro Único de Damnificados.
 *
 * Every rule is DATA, not code buried in a component: a condition object with a
 * stable `code`, an i18n key for its plain-Spanish statement, and a predicate.
 * That is the whole anti-clientelism argument of this surface — a citizen who is
 * told "no" can be shown exactly which condition failed, and a comptroller can
 * read the rule set without reading React.
 *
 * The rules below are OUR reconstruction of the five measures announced on
 * 2026-08-12. No decree existed when this was written (every program in
 * relief-programs.json is still `anunciado`), so they are a working proposal to
 * be replaced by the decreed criteria — never presented as the official ones.
 */

/** How a program's conditions combine. Shown to the reader, never implicit. */
export type RuleCombinator = "todas" | "alguna";

/** One transparent condition over a household. */
export interface EligibilityRule {
  /** Stable code, referenced by the UI and by tests. */
  code: string;
  /** i18n key holding the condition in plain Spanish/English/Portuguese. */
  label_key: string;
  /** Pure predicate — no dates, no randomness, no I/O. Deterministic by design. */
  test: (h: DamnificadoHousehold) => boolean;
}

/** The rule set of one program. */
export interface ProgramRuleSet {
  program: ReliefProgramId;
  combinator: RuleCombinator;
  /** i18n key for the one-line rationale of the whole set. */
  rationale_key: string;
  rules: EligibilityRule[];
}

const damaged = (h: DamnificadoHousehold) => h.dwelling_status !== "habitable";
const needs = (h: DamnificadoHousehold, tag: string) => h.needs.includes(tag);

export const PROGRAM_RULES: ProgramRuleSet[] = [
  {
    program: "servicios_publicos",
    combinator: "alguna",
    rationale_key: "colombia.c.rules.servicios_publicos.rationale",
    rules: [
      {
        code: "vivienda_afectada",
        label_key: "colombia.c.rule.vivienda_afectada",
        test: damaged,
      },
      {
        code: "sin_agua",
        label_key: "colombia.c.rule.sin_agua",
        test: (h) => needs(h, "agua"),
      },
      {
        code: "albergado",
        label_key: "colombia.c.rule.albergado",
        test: (h) => Boolean(h.shelter_id),
      },
    ],
  },
  {
    program: "arriendo",
    combinator: "todas",
    rationale_key: "colombia.c.rules.arriendo.rationale",
    rules: [
      {
        code: "vivienda_destruida",
        label_key: "colombia.c.rule.vivienda_destruida",
        test: (h) => h.dwelling_status === "destruida",
      },
    ],
  },
  {
    program: "tributario",
    combinator: "alguna",
    rationale_key: "colombia.c.rules.tributario.rationale",
    rules: [
      {
        code: "vivienda_destruida",
        label_key: "colombia.c.rule.vivienda_destruida",
        test: (h) => h.dwelling_status === "destruida",
      },
      {
        code: "negocio_afectado",
        label_key: "colombia.c.rule.negocio_afectado",
        test: (h) => needs(h, "negocio_afectado"),
      },
    ],
  },
  {
    program: "apoyo_familias",
    combinator: "alguna",
    rationale_key: "colombia.c.rules.apoyo_familias.rationale",
    rules: [
      {
        code: "hogar_numeroso",
        label_key: "colombia.c.rule.hogar_numeroso",
        test: (h) => h.members >= 5,
      },
      {
        code: "albergado",
        label_key: "colombia.c.rule.albergado",
        test: (h) => Boolean(h.shelter_id),
      },
      {
        code: "requiere_psicosocial",
        label_key: "colombia.c.rule.requiere_psicosocial",
        test: (h) => needs(h, "atencion_psicosocial"),
      },
    ],
  },
  {
    program: "apoyo_comerciantes",
    combinator: "todas",
    rationale_key: "colombia.c.rules.apoyo_comerciantes.rationale",
    rules: [
      {
        code: "negocio_afectado",
        label_key: "colombia.c.rule.negocio_afectado",
        test: (h) => needs(h, "negocio_afectado"),
      },
    ],
  },
];

export const RULES_BY_PROGRAM: Record<ReliefProgramId, ProgramRuleSet> = Object.fromEntries(
  PROGRAM_RULES.map((r) => [r.program, r]),
) as Record<ReliefProgramId, ProgramRuleSet>;

/** What one condition did on one household. */
export interface RuleOutcome {
  code: string;
  label_key: string;
  passed: boolean;
}

/** The engine's verdict for one household × one program. */
export interface EligibilityVerdict {
  program: ReliefProgramId;
  combinator: RuleCombinator;
  eligible: boolean;
  outcomes: RuleOutcome[];
  /** Codes that carried the verdict: the passing ones under `alguna`, the failing ones under `todas`. */
  decisive: string[];
}

/** Evaluate one program against one household. Pure. */
export function evaluateProgram(
  h: DamnificadoHousehold,
  set: ProgramRuleSet,
): EligibilityVerdict {
  const outcomes = set.rules.map((r) => ({
    code: r.code,
    label_key: r.label_key,
    passed: r.test(h),
  }));
  const eligible =
    set.combinator === "todas"
      ? outcomes.every((o) => o.passed)
      : outcomes.some((o) => o.passed);
  // Under "alguna" the passing conditions are the reason; under "todas" the
  // failing ones are. A "¿por qué?" answer that lists the irrelevant half is
  // not an explanation.
  const decisive = outcomes
    .filter((o) => (set.combinator === "alguna" ? o.passed : !o.passed))
    .map((o) => o.code);
  return { program: set.program, combinator: set.combinator, eligible, outcomes, decisive };
}

/** Evaluate all five programs against one household. */
export function evaluateHousehold(h: DamnificadoHousehold): EligibilityVerdict[] {
  return PROGRAM_RULES.map((set) => evaluateProgram(h, set));
}

/** Aggregate outcome of the engine over a population, per program. */
export interface ProgramTally {
  program: ReliefProgramId;
  eligible: number;
  not_eligible: number;
  /** How many households each condition matched, for the rules panel. */
  by_rule: Record<string, number>;
  /**
   * Households where the engine and the registry's recorded status disagree —
   * engine says eligible while the registry says `no_elegible`, or the reverse.
   * Surfacing the number is the point: a rule engine nobody can audit against
   * the record it governs is decoration.
   */
  divergent: number;
}

/** The registry's recorded status collapsed to the engine's binary question. */
export function statusIsEligible(status: EligibilityStatus): boolean {
  return status !== "no_elegible";
}

/** Run the engine over a population. Deterministic — asserted in rules.test.ts. */
export function tallyPrograms(households: DamnificadoHousehold[]): ProgramTally[] {
  return PROGRAM_RULES.map((set) => {
    const tally: ProgramTally = {
      program: set.program,
      eligible: 0,
      not_eligible: 0,
      by_rule: Object.fromEntries(set.rules.map((r) => [r.code, 0])),
      divergent: 0,
    };
    for (const h of households) {
      const verdict = evaluateProgram(h, set);
      if (verdict.eligible) tally.eligible++;
      else tally.not_eligible++;
      for (const o of verdict.outcomes) if (o.passed) tally.by_rule[o.code]++;
      const recorded = h.eligibility?.[set.program];
      if (recorded && statusIsEligible(recorded) !== verdict.eligible) tally.divergent++;
    }
    return tally;
  });
}

/* ─── Application timeline (status checker) ──────────────────────────────── */

/** The four stages a relief application walks through, in order. */
export const APPLICATION_STAGES = ["solicitado", "en_revision", "aprobado", "pagado"] as const;
export type ApplicationStage = (typeof APPLICATION_STAGES)[number];

/**
 * How far the registry's recorded status places an application.
 *
 * `elegible` means the application exists and is queued — stage 0. `no_elegible`
 * has no timeline at all, which the UI must say plainly rather than drawing an
 * empty track.
 */
export function stageIndexFor(status: EligibilityStatus): number {
  switch (status) {
    case "no_elegible":
      return -1;
    case "elegible":
      return 0;
    case "en_revision":
      return 1;
    case "aprobado":
      return 2;
    case "pagado":
      return 3;
  }
}

/** One stage of one application, with the synthetic date it was reached. */
export interface TimelineStep {
  stage: ApplicationStage;
  reached: boolean;
  /** ISO date, derived deterministically from the household id. Synthetic. */
  at?: string;
}

/**
 * Deterministic small hash — the same household id must always produce the same
 * demo timeline, or a screenshot taken in a meeting stops matching the screen.
 */
function seedOf(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Build the demo timeline of one household in one program. Pure and stable. */
export function applicationTimeline(
  h: DamnificadoHousehold,
  program: ReliefProgramId,
): TimelineStep[] {
  const status = h.eligibility?.[program];
  const reachedUpTo = status ? stageIndexFor(status) : -1;
  const start = Date.parse(h.registered_at);
  const seed = seedOf(`${h.household_id}:${program}`);
  // Each stage lands 1-3 days after the previous one, spread by the seed so the
  // five programs of one household do not march in lockstep. Accumulated, never
  // recomputed per index: a timeline that can step backwards is not a timeline.
  let offsetDays = 0;
  return APPLICATION_STAGES.map((stage, i) => {
    if (i > 0) offsetDays += 1 + ((seed >> (i * 3)) % 3);
    if (i > reachedUpTo || !Number.isFinite(start)) return { stage, reached: false };
    return {
      stage,
      reached: true,
      at: new Date(start + offsetDays * 86_400_000).toISOString(),
    };
  });
}
