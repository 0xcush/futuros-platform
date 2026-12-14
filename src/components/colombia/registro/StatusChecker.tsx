import { useEffect, useMemo, useState } from "react";
import type { DamnificadoHousehold } from "@/types/colombia";
import { COLOMBIA_DEPT_NAMES } from "@/types/colombia";
import { useLang, useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import { APPLICATION_STAGES, applicationTimeline, stageIndexFor } from "./rules";
import { PROGRAM_ORDER } from "./RegistryTable";
import { WhyPanel } from "./HouseholdDetail";
import { EligibilityPill, SectionHeader, fmtDate } from "./ui";

/** Search param the checker round-trips, so a status link can be sent to a citizen. */
const PARAM = "hogar";

function readParam(): string {
  if (typeof window === "undefined") return "";
  try {
    return new URL(window.location.href).searchParams.get(PARAM) ?? "";
  } catch {
    return "";
  }
}

function writeParam(value: string): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(PARAM, value);
    else url.searchParams.delete(PARAM);
    window.history.replaceState({}, "", url.toString());
  } catch {
    // A URL we cannot rewrite is not a reason to break the lookup.
  }
}

/**
 * «Consultar mi estado» — the citizen-facing checker.
 *
 * Built as the thing you would put behind an SMS or WhatsApp link, because that
 * is how a household in Tadó would actually reach it: one input, one answer, no
 * account. The URL carries the household id (`?hogar=…`), so the link a case
 * worker sends opens straight on the answer.
 *
 * The identifier is the household id and nothing else — no document number, no
 * name — which is both the privacy posture and the reason this demo can exist at
 * all. Everything it displays is synthetic.
 */
export function StatusChecker({ households }: { households: DamnificadoHousehold[] }) {
  const t = useT();
  const { lang } = useLang();
  const [input, setInput] = useState(() => readParam());
  const [submitted, setSubmitted] = useState(() => readParam());
  const [showWhy, setShowWhy] = useState(false);

  const household = useMemo(() => {
    const id = submitted.trim().toUpperCase();
    if (!id) return null;
    return households.find((h) => h.household_id.toUpperCase() === id) ?? null;
  }, [households, submitted]);

  useEffect(() => {
    writeParam(household ? household.household_id : "");
  }, [household]);

  const sample = households[2]?.household_id ?? "HOG-2026-00003";

  return (
    <section className="mb-8">
      <SectionHeader
        kicker={t("colombia.c.checker.kicker")}
        title={t("colombia.c.checker.title")}
        note={t("colombia.c.checker.note")}
      />

      <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-4 py-3">
        <DemoBanner detail={t("colombia.c.checker.demo_detail")} />

        <form
          className="flex flex-wrap items-center gap-2 mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(input);
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={sample}
            aria-label={t("colombia.c.checker.input_label")}
            className="border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-xs font-mono text-[var(--ink)] w-[200px]"
          />
          <button
            type="submit"
            className="border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--accent-2)] transition-colors"
          >
            {t("colombia.c.checker.submit")}
          </button>
          <button
            type="button"
            onClick={() => {
              setInput(sample);
              setSubmitted(sample);
            }}
            className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
          >
            {t("colombia.c.checker.example")}
          </button>
        </form>

        {submitted.trim() && !household && (
          <p className="text-xs text-[var(--warn)] mt-3">{t("colombia.c.checker.not_found")}</p>
        )}

        {household && (
          <div className="mt-4">
            <div className="flex items-baseline justify-between gap-2 flex-wrap border-b border-[var(--hairline-2)] pb-2">
              <span className="font-mono text-sm text-[var(--ink)]">{household.household_id}</span>
              <span className="text-xs text-[var(--ink-2)]">
                {household.municipality} · {COLOMBIA_DEPT_NAMES[household.dept_code]} ·{" "}
                {t("colombia.c.checker.registered", { date: fmtDate(household.registered_at, lang) })}
              </span>
            </div>

            <ul className="grid gap-3 mt-3">
              {PROGRAM_ORDER.map((id) => {
                const status = household.eligibility[id];
                const steps = applicationTimeline(household, id);
                const reachedIdx = stageIndexFor(status);
                return (
                  <li key={id}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[13px] text-[var(--ink)]">
                        {t(`colombia.c.program.${id}.name`)}
                      </span>
                      <EligibilityPill status={status} />
                    </div>

                    {reachedIdx < 0 ? (
                      <p className="text-[11px] text-[var(--ink-3)] mt-1">
                        {t("colombia.c.checker.no_application")}
                      </p>
                    ) : (
                      <ol className="grid grid-cols-4 gap-1 mt-1.5">
                        {steps.map((step, i) => (
                          <li key={step.stage} className="min-w-0">
                            <div
                              className="h-0.5 rounded-[2px]"
                              style={{
                                backgroundColor: step.reached
                                  ? i === reachedIdx
                                    ? "var(--accent)"
                                    : "var(--accent-2)"
                                  : "var(--hairline)",
                                opacity: step.reached ? 0.85 : 1,
                              }}
                            />
                            <div
                              className={`kicker mt-1 truncate ${
                                step.reached ? "text-[var(--ink-2)]" : "text-[var(--ink-3)]"
                              }`}
                            >
                              {t(`colombia.c.stage.${APPLICATION_STAGES[i]}`)}
                            </div>
                            <div className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums">
                              {step.reached ? fmtDate(step.at, lang) : "—"}
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                );
              })}
            </ul>

            <button
              type="button"
              onClick={() => setShowWhy((v) => !v)}
              className="mt-3 font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors"
              aria-expanded={showWhy}
            >
              {showWhy ? "−" : "+"} {t("colombia.c.checker.why")}
            </button>

            {showWhy && (
              <div className="mt-2">
                <WhyPanel household={household} />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
