import { useState } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import { RISK_RULES, severityCounts, type ProjectRiskFlag } from "./risk-rules";
import { RiskFlagList } from "./RiskFlagList";
import {
  SEVERITY_COLOR,
  formatCount,
  ruleLabelKey,
  ruleRationaleKey,
  severityLabelKey,
} from "./labels";

/**
 * «Banderas» — the Contraloría and veeduría surface.
 *
 * Every flag the engine raised across the whole portfolio, gravest first,
 * regardless of what the reader filtered the table to. That is the difference
 * between an oversight board and a dashboard: an auditor should not have to
 * guess which filter reveals the problem.
 *
 * The rule book sits underneath, collapsed, with every threshold printed. A
 * transparency tool whose detection logic is a secret has the same credibility
 * problem as the spending it is watching, so the numbers that decide who gets
 * flagged are published next to the flags themselves.
 */
export function FlagsBoard({
  flags,
  nameFor,
}: {
  flags: readonly ProjectRiskFlag[];
  nameFor: (projectId: string) => string | undefined;
}) {
  const t = useT();
  const { lang } = useLang();
  const [showRules, setShowRules] = useState(false);
  const counts = severityCounts(flags);
  const flaggedProjects = new Set(flags.map((f) => f.project_id)).size;

  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="kicker">{t("colombia-f.flags.kicker")}</h2>
        <button
          type="button"
          onClick={() => setShowRules((v) => !v)}
          className="font-mono text-[10px] text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
        >
          {showRules ? t("colombia-f.flags.hide_rules") : t("colombia-f.flags.show_rules")}
        </button>
      </div>

      <p className="mt-1 text-xs text-[var(--ink-2)] leading-relaxed max-w-[68ch]">
        {t("colombia-f.flags.intro", {
          flags: formatCount(flags.length, lang), // @traced-sim — fixture reconstruction portfolio (demo data)
          projects: formatCount(flaggedProjects, lang), // @traced-sim — fixture reconstruction portfolio (demo data)
        })}
      </p>

      <div className="mt-2 flex gap-3 flex-wrap">
        {(["critical", "warn", "info"] as const).map((s) => (
          <div key={s} className="flex items-baseline gap-1.5">
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: SEVERITY_COLOR[s] }}
              aria-hidden
            />
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-3)]">
              {t(severityLabelKey(s))}
            </span>
            <span className="font-mono text-xs text-[var(--ink)] tabular-nums">
              {formatCount(counts[s], lang) /* @traced-sim — fixture reconstruction portfolio (demo data) */}
            </span>
          </div>
        ))}
      </div>

      {showRules && (
        <ul className="mt-3 border border-[var(--hairline)] rounded-[2px] divide-y divide-[var(--hairline-2)]">
          {RISK_RULES.map((rule) => (
            <li key={rule.code} className="px-4 py-2.5">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span
                  className="font-mono text-[9px] uppercase tracking-[0.14em]"
                  style={{ color: SEVERITY_COLOR[rule.severity] }}
                >
                  {t(severityLabelKey(rule.severity))}
                </span>
                <span className="text-[13px] text-[var(--ink)]">{t(ruleLabelKey(rule.code))}</span>
                <code className="ml-auto font-mono text-[9px] text-[var(--ink-3)]">{rule.code}</code>
              </div>
              <p className="mt-1 text-[11px] text-[var(--ink-2)] leading-relaxed">
                {t(ruleRationaleKey(rule.code))}
              </p>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3">
        <RiskFlagList
          flags={flags}
          showProject
          nameFor={nameFor}
          emptyLabel={t("colombia-f.flags.empty")}
        />
      </div>
    </section>
  );
}
