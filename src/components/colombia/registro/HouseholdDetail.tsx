import type { DamnificadoHousehold, ReliefProgramId } from "@/types/colombia";
import { COLOMBIA_DEPT_NAMES } from "@/types/colombia";
import { useLang, useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import { evaluateProgram, RULES_BY_PROGRAM, statusIsEligible } from "./rules";
import { PROGRAM_ORDER } from "./RegistryTable";
import { EligibilityPill, NeedTag, fmtDateTime } from "./ui";

/**
 * «¿Por qué?» — the explainability panel.
 *
 * A subsidy decision a citizen cannot interrogate is a subsidy decision that
 * gets negotiated in a mayor's office instead. This panel answers the question
 * mechanically: which conditions the rule set contains, which of them this
 * household met, and how they combine. It is the same evaluation the counts on
 * the board are made of — one engine, not a display copy of it.
 */
export function WhyPanel({
  household,
  programs = PROGRAM_ORDER,
}: {
  household: DamnificadoHousehold;
  programs?: ReliefProgramId[];
}) {
  const t = useT();
  return (
    <div className="grid gap-2">
      {programs.map((id) => {
        const set = RULES_BY_PROGRAM[id];
        const verdict = evaluateProgram(household, set);
        const recorded = household.eligibility[id];
        const divergent = statusIsEligible(recorded) !== verdict.eligible;
        return (
          <div key={id} className="border border-[var(--hairline)] rounded-[2px] px-3 py-2 bg-[var(--paper)]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[13px] text-[var(--ink)]">{t(`colombia.c.program.${id}.name`)}</span>
              <span className="flex items-center gap-1.5">
                <span
                  className={`font-mono text-[10px] uppercase tracking-[0.1em] ${
                    verdict.eligible ? "text-[var(--good)]" : "text-[var(--ink-3)]"
                  }`}
                >
                  {t(verdict.eligible ? "colombia.c.why.eligible" : "colombia.c.why.not_eligible")}
                </span>
                <EligibilityPill status={recorded} />
              </span>
            </div>

            <div className="kicker mt-1.5 text-[var(--ink-3)]">
              {t(`colombia.c.combinator.${set.combinator}`)}
            </div>

            <ul className="mt-1 grid gap-0.5">
              {verdict.outcomes.map((o) => (
                <li key={o.code} className="flex items-start gap-1.5 text-xs">
                  <span
                    aria-hidden
                    className={`font-mono text-[11px] leading-5 ${
                      o.passed ? "text-[var(--good)]" : "text-[var(--ink-3)]"
                    }`}
                  >
                    {o.passed ? "✓" : "✕"}
                  </span>
                  <span className={o.passed ? "text-[var(--ink-2)]" : "text-[var(--ink-3)]"}>
                    {t(o.label_key)}
                  </span>
                </li>
              ))}
            </ul>

            {divergent && (
              <p className="mt-1.5 text-[11px] text-[var(--warn)] leading-relaxed">
                {t("colombia.c.why.divergent")}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The household inspector.
 *
 * Deliberately thin on identity — there is no name, no document, no address to
 * show, because the type does not carry any. What an operator needs to act is
 * here: where, how many people, what the dwelling is, what the household asked
 * for, and where each of its five applications stands.
 */
export function HouseholdDetail({
  household,
  onClose,
}: {
  household: DamnificadoHousehold;
  onClose?: () => void;
}) {
  const t = useT();
  const { lang } = useLang();

  return (
    <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)]">
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[var(--hairline)]">
        <div className="min-w-0">
          <div className="kicker">{t("colombia.c.detail.kicker")}</div>
          <div className="font-mono text-sm text-[var(--ink)] mt-0.5">{household.household_id}</div>
          <div className="text-xs text-[var(--ink-2)] mt-0.5">
            {household.municipality} · {COLOMBIA_DEPT_NAMES[household.dept_code]}
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="font-mono text-[11px] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
            aria-label={t("colombia.c.detail.close")}
          >
            ✕
          </button>
        )}
      </div>

      <div className="px-4 py-3 border-b border-[var(--hairline-2)]">
        <DemoBanner variant="inline" />
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 mt-2">
          <Field label={t("colombia.c.detail.members")} value={String(household.members)} />
          <Field
            label={t("colombia.c.detail.dwelling")}
            value={t(`colombia.c.dwelling.${household.dwelling_status}`)}
          />
          <Field
            label={t("colombia.c.detail.registered")}
            value={fmtDateTime(household.registered_at, lang)}
          />
          <Field
            label={t("colombia.c.detail.shelter")}
            value={household.shelter_id ?? t("colombia.c.detail.no_shelter")}
          />
        </dl>
        <div className="mt-2">
          <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
            {t("colombia.c.detail.needs")}
          </div>
          <div className="flex flex-wrap gap-1 mt-1">
            {household.needs.length === 0 ? (
              <span className="text-xs text-[var(--ink-3)]">{t("colombia.c.detail.no_needs")}</span>
            ) : (
              household.needs.map((n) => <NeedTag key={n} tag={n} />)
            )}
          </div>
        </div>
      </div>

      <div className="px-4 py-3">
        <div className="kicker mb-2">{t("colombia.c.detail.programs")}</div>
        <WhyPanel household={household} />
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</dt>
      <dd className="font-mono text-xs text-[var(--ink)] mt-0.5">{value}</dd>
    </div>
  );
}
