import { Traced } from "@/components/Traced";
import { RevealGroup } from "@/components/colombia/shared/motion";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { Lang } from "@/i18n/I18nProvider";
import { CLOCK_MILESTONES, daysRemaining, milestoneStats } from "./clock";
import type { TechPromise } from "./types";

export const DATE_LOCALE: Record<Lang, string> = { es: "es-CO", en: "en-US", pt: "pt-BR" };

export function fmtDate(iso: string, lang: Lang): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(DATE_LOCALE[lang], {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function countdownLabel(
  t: (k: string, params?: Record<string, string | number>) => string,
  days: number,
): string {
  if (days > 1) return t("colombia-k.countdown.days_left", { n: days });
  if (days === 1) return t("colombia-k.countdown.one_day_left");
  if (days === 0) return t("colombia-k.countdown.today");
  if (days === -1) return t("colombia-k.countdown.one_day_overdue");
  return t("colombia-k.countdown.overdue", { n: -days });
}

/**
 * The three published clock dates (día 30 / 60 / 100) with, for each, the
 * count of commitments the government itself put on that date and how many of
 * those have any instrument behind them. The dates are the government's own —
 * they wear the plan's citation.
 */
export function HeaderStrip({ promises, now }: { promises: TechPromise[]; now: Date }) {
  const t = useT();
  const { lang } = useLang();

  return (
    <RevealGroup className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {CLOCK_MILESTONES.map((m) => {
        const stats = milestoneStats(promises, m.date);
        const days = daysRemaining(m.date, now);
        const gap = stats.instrumented < stats.due;
        return (
          <div
            key={m.day}
            className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] px-4 py-3"
          >
            <div className="flex items-baseline justify-between gap-2">
              <div className="kicker">{t("colombia-k.clock.day", { n: m.day })}</div>
              {/* Tabular figures: the countdown re-renders at local midnight and
                  must not nudge the card's header when 100 becomes 99. */}
              <div className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
                {countdownLabel(t, days)}
              </div>
            </div>
            <div className="mt-1 text-sm text-[var(--ink)]">
              <Traced display={fmtDate(m.date, lang)} cite="col-defensores-plan-tecnologico" />
            </div>
            <div className="border-t border-[var(--hairline-2)] mt-2 pt-2 font-mono text-[10px] text-[var(--ink-2)] tabular-nums">
              {stats.due} {t("colombia-k.clock.due")}
              <span className="text-[var(--ink-3)]"> · </span>
              <span
                className="transition-colors duration-[240ms] ease-[cubic-bezier(0.4,0,0.2,1)]"
                style={{ color: gap ? "var(--warn)" : "var(--good)" }}
              >
                {stats.instrumented} {t("colombia-k.clock.instrumented")}
              </span>
            </div>
          </div>
        );
      })}
    </RevealGroup>
  );
}
