import type { ProjectSector, ProjectStatus } from "@/types/colombia";
import type { RiskFlag } from "@/types/colombia";

/**
 * Naming and colour for the reconstruction surfaces.
 *
 * Two rules live here so no component has to remember them:
 *
 *   · **Nothing on screen is a Spanish string from a data file.** The shared
 *     contract stores sector, status and rule wording in Spanish only, so every
 *     label is looked up as an i18n key instead and EN/PT readers get their own
 *     copy. `t(sectorLabelKey(p.sector))`, never `p.sector`.
 *   · **The pipeline is an ordinal scale, not a set of categories.** Going from
 *     identificado to entregado is progress along one axis, so it rides the
 *     monotone `--toc-*` ramp (STYLE_GUIDE §5) rather than the categorical
 *     `--series-*` wheel, which would suggest five unrelated things.
 *
 * Severity is the exception that stays on `--good/--warn/--bad`: a flag means
 * something is off, which is a status, and status never wears the brand accent.
 */

export const sectorLabelKey = (s: ProjectSector) => `colombia-f.sector.${s}`;
export const statusLabelKey = (s: ProjectStatus) => `colombia-f.status.${s}`;
/** Unit the sector's need is counted in — "sedes", "viviendas", "tramos". */
export const sectorUnitKey = (s: ProjectSector) => `colombia-f.unit.${s}`;
export const severityLabelKey = (s: RiskFlag["severity"]) => `colombia-f.severity.${s}`;
export const ruleLabelKey = (code: string) => `colombia-f.rule.${code}.label`;
export const ruleRationaleKey = (code: string) => `colombia-f.rule.${code}.rationale`;
export const ruleDetailKey = (code: string) => `colombia-f.rule.${code}.detail`;

/** Monotone ordinal ramp, one step per pipeline stage. */
export const STATUS_COLOR: Record<ProjectStatus, string> = {
  identificado: "var(--toc-input)",
  estructuracion: "var(--toc-activity)",
  contratacion: "var(--toc-output)",
  ejecucion: "var(--toc-outcome)",
  entregado: "var(--toc-impact)",
};

/** A flag is a data status, so it wears the status tokens and never the accent. */
export const SEVERITY_COLOR: Record<RiskFlag["severity"], string> = {
  critical: "var(--bad)",
  warn: "var(--warn)",
  info: "var(--ink-3)",
};

/** The citation behind every official damage counter on the need column. */
export const UNGRD_CITATION = "col-ungrd-balance-2026-08-12";

/**
 * Locale-aware integer. Every count on these surfaces goes through it, because
 * `check-i18n` fails the build on a pinned locale and a reader who picked PT
 * should see PT grouping.
 */
export function formatCount(n: number, lang: string): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(n);
}

/** One decimal, for percentages that would otherwise read as a false integer. */
export function formatPct(n: number, lang: string, digits = 0): string {
  return new Intl.NumberFormat(lang, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

/**
 * Prepare a rule's raw parameters for interpolation into its translated detail.
 *
 * The engine emits unformatted numbers on purpose — it has no locale and no
 * business having one. Money becomes a peso string here, everything else
 * becomes a grouped number, and strings (contractor, cohort) pass through
 * untouched so a company name is never mangled by a number formatter.
 */
export function formatRuleParams(
  params: Record<string, string | number>,
  lang: string,
  formatMoney: (cop: number, lang: string) => string,
): Record<string, string | number> {
  const MONEY = new Set(["budget", "median"]);
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params)) {
    if (typeof v !== "number") {
      out[k] = v;
    } else if (MONEY.has(k)) {
      out[k] = formatMoney(v, lang);
    } else {
      out[k] = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(v);
    }
  }
  return out;
}

/** ISO date rendered in the reader's language, day-month-year, no invented time. */
export function formatDate(iso: string | undefined, lang: string): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "—";
  return new Intl.DateTimeFormat(lang, { year: "numeric", month: "short", day: "2-digit" }).format(
    new Date(t),
  );
}
