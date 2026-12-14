import { useT } from "@/i18n/I18nProvider";
import type { CapitalRequired } from "@/lib/strategy";
import { usd } from "./shared";

/**
 * CapitalSummary — a data-forward strip of the total capital the matched-pilot
 * portfolio requires: aggregate capex, annual opex, and the annual
 * revenue/savings the pilots themselves quote (never modeled here).
 *
 * EVIDENCE DISCIPLINE: each figure is a pure sum of the matched pilots' own
 * cited economics (CapitalRequired from the synthesis lib). pilotCount frames
 * the denominator so the totals read as an aggregation, not a forecast.
 */

function StatBig({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="px-4 py-3">
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</div>
      <div
        className="font-mono text-[20px] leading-none mt-1"
        style={{ color: accent ? "var(--accent)" : "var(--ink)" }}
      >
        {value}
      </div>
    </div>
  );
}

export function CapitalSummary({ capital }: { capital: CapitalRequired }) {
  const t = useT();
  return (
    <section className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)]">
      <div className="grid grid-cols-2 md:grid-cols-4 divide-x divide-[var(--hairline-2)]">
        <StatBig label={t("estrategia.capital.capex")} value={usd(capital.totalCapexUsd)} accent />
        <StatBig label={t("estrategia.capital.opex")} value={`${usd(capital.totalOpexUsdYr)}/yr`} />
        <StatBig label={t("estrategia.capital.benefit")} value={`${usd(capital.totalBenefitUsdYr)}/yr`} />
        <StatBig label={t("estrategia.capital.pilots")} value={String(capital.pilotCount)} />
      </div>
    </section>
  );
}
