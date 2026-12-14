import { Link } from "@tanstack/react-router";
import { useLang, useT } from "@/i18n/I18nProvider";
import { formatCop } from "@/components/colombia/shared/CopAmount";
import { RevealGroup } from "@/components/colombia/shared/motion";
import type { ProjectRiskFlag } from "./risk-rules";
import {
  SEVERITY_COLOR,
  formatRuleParams,
  ruleDetailKey,
  ruleLabelKey,
  ruleRationaleKey,
  severityLabelKey,
} from "./labels";

/**
 * How a raised flag is allowed to look.
 *
 * The rationale line is not decoration and is not optional: a public board that
 * prints "Presupuesto atípico" over a named company, with no statement of what
 * was measured, is an accusation the platform cannot defend. Showing the rule,
 * the arithmetic and the threshold turns the same flag into a question a
 * contractor can answer and a veedor can check. That is the entire difference
 * between an anticorruption tool and a pillory, so the three lines always ship
 * together.
 *
 * Colour never carries the severity alone — every flag prints its severity word.
 */
export function RiskFlagRow({
  flag,
  /** Show which work raised it — on for the Banderas board, off on a detail page. */
  showProject = false,
  projectName,
}: {
  flag: ProjectRiskFlag;
  showProject?: boolean;
  projectName?: string;
}) {
  const t = useT();
  const { lang } = useLang();
  const params = formatRuleParams(flag.params, lang, formatCop); // @traced-sim — fixture reconstruction portfolio (demo data)

  return (
    <li className="border border-[var(--hairline)] rounded-[2px] px-4 py-3 hover:border-[var(--accent)]/60 transition-colors">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0 translate-y-[-1px]"
          style={{ backgroundColor: SEVERITY_COLOR[flag.severity] }}
          aria-hidden
        />
        <span
          className="font-mono text-[9px] uppercase tracking-[0.14em]"
          style={{ color: SEVERITY_COLOR[flag.severity] }}
        >
          {t(severityLabelKey(flag.severity))}
        </span>
        <span className="text-[13px] text-[var(--ink)]">{t(ruleLabelKey(flag.code))}</span>
        {showProject && (
          <Link
            to="/colombia/reconstruccion/$projectId"
            params={{ projectId: flag.project_id }}
            className="ml-auto font-mono text-[10px] text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors truncate max-w-[50%]"
          >
            {projectName ?? flag.project_id} ↗
          </Link>
        )}
      </div>

      <p className="mt-1.5 text-xs text-[var(--ink-2)] leading-relaxed">
        {t(ruleDetailKey(flag.code), params)}
      </p>

      <p className="mt-1.5 text-[11px] text-[var(--ink-3)] leading-relaxed border-l border-[var(--hairline)] pl-2.5">
        {t(ruleRationaleKey(flag.code))}
      </p>
    </li>
  );
}

/** The clean state. A work with no flags says so — silence is a finding too. */
export function RiskFlagList({
  flags,
  showProject = false,
  nameFor,
  emptyLabel,
}: {
  flags: readonly ProjectRiskFlag[];
  showProject?: boolean;
  nameFor?: (projectId: string) => string | undefined;
  emptyLabel: string;
}) {
  if (!flags.length) {
    return (
      <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-3">
        <div className="kicker text-[var(--good)]">◦</div>
        <p className="mt-1 text-xs text-[var(--ink-2)]">{emptyLabel}</p>
      </div>
    );
  }
  return (
    <RevealGroup as="ul" className="flex flex-col gap-1.5">
      {flags.map((f, i) => (
        <RiskFlagRow
          key={`${f.project_id}-${f.code}-${i}`}
          flag={f}
          showProject={showProject}
          projectName={nameFor?.(f.project_id)}
        />
      ))}
    </RevealGroup>
  );
}
