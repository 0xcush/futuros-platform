import { useLang, useT } from "@/i18n/I18nProvider";
import type { ReconstructionProject } from "@/types/colombia";
import { PROJECT_STATUS_ORDER } from "./risk-rules";
import { STATUS_COLOR, formatDate, statusLabelKey } from "./labels";

/**
 * Where the work sits in the pipeline, and — just as importantly — what the
 * platform does not know about how it got there.
 *
 * The portfolio records two dates: when the process opened and when delivery is
 * targeted. It does not record when each stage was entered. A timeline that
 * invented those intermediate dates would look far more convincing and would be
 * fiction, so stages the record cannot date say so in the caption instead. The
 * missing dates are a real gap in the pipeline that a live SECOP II integration
 * would close, and naming it is more useful to a reviewer than hiding it.
 */
export function MilestoneTimeline({ project }: { project: ReconstructionProject }) {
  const t = useT();
  const { lang } = useLang();

  const currentIndex = PROJECT_STATUS_ORDER.indexOf(project.status);

  return (
    <section>
      <h2 className="kicker">{t("colombia-f.timeline.kicker")}</h2>

      <ol className="mt-2 border border-[var(--hairline)] rounded-[2px] px-4 py-3 flex flex-col gap-0">
        {PROJECT_STATUS_ORDER.map((status, i) => {
          const reached = i <= currentIndex;
          const current = i === currentIndex;
          const date =
            status === "contratacion"
              ? project.start_date
              : status === "entregado"
                ? project.target_date
                : undefined;
          const dateKey =
            status === "contratacion"
              ? "colombia-f.timeline.opened"
              : status === "entregado"
                ? project.status === "entregado"
                  ? "colombia-f.timeline.delivered"
                  : "colombia-f.timeline.target"
                : null;

          return (
            <li key={status} className="flex items-start gap-3">
              <span className="flex flex-col items-center shrink-0 pt-1.5">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: reached ? STATUS_COLOR[status] : "var(--hairline)",
                    outline: current ? "2px solid var(--accent)" : undefined,
                    outlineOffset: current ? "2px" : undefined,
                  }}
                  aria-hidden
                />
                {i < PROJECT_STATUS_ORDER.length - 1 && (
                  <span
                    className="w-px flex-1 min-h-[26px]"
                    style={{ backgroundColor: reached ? STATUS_COLOR[status] : "var(--hairline)" }}
                    aria-hidden
                  />
                )}
              </span>

              <span className="pb-3 min-w-0">
                <span
                  className={`block text-[13px] ${reached ? "text-[var(--ink)]" : "text-[var(--ink-3)]"}`}
                >
                  {t(statusLabelKey(status))}
                  {current && (
                    <span className="ml-2 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--accent)]">
                      {t("colombia-f.timeline.current")}
                    </span>
                  )}
                </span>
                <span className="block font-mono text-[9px] text-[var(--ink-3)] mt-0.5">
                  {date && dateKey
                    ? `${t(dateKey)} · ${formatDate(date, lang)}`
                    : t("colombia-f.timeline.undated")}
                </span>
              </span>
            </li>
          );
        })}
      </ol>

      <p className="mt-2 text-[11px] text-[var(--ink-3)] leading-relaxed max-w-[68ch]">
        {t("colombia-f.timeline.note")}
      </p>
    </section>
  );
}
