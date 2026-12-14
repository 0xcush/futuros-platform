import { useT, useLang } from "@/i18n/I18nProvider";
import type { FinancingStackEntry, CapitalRequired } from "@/lib/strategy";
import { instrumentName, usd, ParamChip } from "./shared";

/**
 * FinancingStack — eligible financing instruments matched to the country's
 * priority-gap sectors, against the aggregate pilot-side financing need.
 *
 * Each row shows the instrument issuer, type, native ticket range, and which
 * priority-gap sectors it covers. The "need" figure is the summed capex of the
 * matched pilots (the lib's financingNeed), shown so a reader sees the gap
 * between demand and the available instruments — no new number is computed.
 */
export function FinancingStack({
  stack,
  need,
}: {
  stack: FinancingStackEntry[];
  need: CapitalRequired;
}) {
  const t = useT();
  const { lang } = useLang();

  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <div className="kicker text-[var(--ink-3)]">{t("estrategia.financing.kicker")}</div>
        <div className="flex items-baseline gap-1.5">
          <span className="font-mono text-[10px] text-[var(--ink-3)] uppercase">
            {t("estrategia.financing.need")}
          </span>
          <span className="font-mono text-[13px] text-[var(--ink-2)]">{usd(need.totalCapexUsd)}</span>
        </div>
      </div>

      {stack.length === 0 ? (
        <p className="text-[12px] text-[var(--ink-3)] border border-dashed border-[var(--hairline)] rounded-[2px] px-2.5 py-2">
          {t("estrategia.financing.empty")}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {stack.map((inst) => (
            <div
              key={inst.slug}
              className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-3 hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)] transition-colors"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] text-[var(--ink)] truncate">{instrumentName(inst, lang)}</span>
                {inst.type && (
                  <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">{inst.type}</span>
                )}
              </div>
              {inst.issuer && (
                <div className="kicker text-[var(--ink-3)] mt-0.5 truncate normal-case">{inst.issuer}</div>
              )}
              <div className="border-t border-[var(--hairline-2)] pt-2 mt-2 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {inst.matchedGapSlugs.map((s) => (
                    <ParamChip key={s} slug={s} lang={lang} />
                  ))}
                </div>
                <span className="font-mono text-[10px] text-[var(--ink-2)] shrink-0">
                  {inst.ticketRangeLabel ??
                    (inst.ticketMinUsd != null || inst.ticketMaxUsd != null
                      ? `${usd(inst.ticketMinUsd)} – ${usd(inst.ticketMaxUsd)}`
                      : "—")}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
