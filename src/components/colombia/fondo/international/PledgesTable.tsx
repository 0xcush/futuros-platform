import { Traced } from "@/components/Traced";
import { useLang } from "@/i18n/I18nProvider";
import type { PledgeRow, PledgeStatus } from "@/types/colombia-pledges";
import { formatPledgeAmount } from "./math";

/**
 * The itemized pledge list. Every amount rides `<Traced/>` with its citation;
 * status is a pill whose tone follows the same sober rule as the totals strip
 * (only received = good, refused = bad). A `denegado` row renders exactly like
 * the others — cited, with its note — because an offer refused entry is part
 * of the record, not a footnote to soften.
 */

const PILL: Record<PledgeStatus, string> = {
  ofrecido: "border-[var(--hairline)] text-[var(--ink-2)]",
  confirmado: "border-[var(--accent)]/40 text-[var(--accent-2)]",
  desembolsado: "border-[var(--good)]/40 text-[var(--good)]",
  denegado: "border-[var(--bad)]/40 text-[var(--bad)]",
};

function StatusPill({ status, t }: { status: PledgeStatus; t: (k: string) => string }) {
  return (
    <span
      className={`inline-flex items-center rounded-[2px] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${PILL[status]}`}
    >
      {t(`colombia-o.intl.status.${status}`)}
    </span>
  );
}

export function PledgesTable({ pledges, t }: { pledges: readonly PledgeRow[]; t: (key: string) => string }) {
  const { lang } = useLang();
  return (
    <div className="overflow-x-auto rounded-[2px] border border-[var(--hairline)]">
      <table className="w-full min-w-[640px] border-collapse text-left">
        <thead>
          <tr className="border-b border-[var(--hairline)]">
            {(["donor", "type", "amount", "status"] as const).map((col) => (
              <th
                key={col}
                className={`px-3 py-2 font-mono text-[9px] font-normal uppercase tracking-wider text-[var(--ink-3)] ${col === "amount" ? "text-right" : ""}`}
              >
                {t(`colombia-o.intl.table.${col}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pledges.map((row) => {
            const amount = formatPledgeAmount(row, lang); // @traced-display — rendered via <Traced display={display}/> below
            const display =
              amount === null
                ? null
                : row.currency === null && row.unit !== null
                  ? `${amount} ${t(`colombia-o.intl.unit.${row.unit}`)}`
                  : amount;
            return (
              <tr key={row.pledge_id} className="border-b border-[var(--hairline-2)] align-top last:border-b-0">
                <td className="px-3 py-2">
                  <div className="text-[13px] text-[var(--ink)]">{row.donor}</div>
                  <div className="mt-0.5 max-w-[42ch] text-[11px] leading-relaxed text-[var(--ink-2)]">
                    {row.detail_es}
                  </div>
                  {row.conditions_es && (
                    <div className="mt-1 max-w-[42ch] text-[10px] leading-relaxed text-[var(--warn)]">
                      {row.conditions_es}
                    </div>
                  )}
                  {row.note_es && (
                    <div className="mt-1 max-w-[42ch] text-[10px] leading-relaxed text-[var(--ink-3)]">
                      {row.note_es}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-[10px] text-[var(--ink-2)]">
                  {t(`colombia-o.intl.type.${row.type}`)}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-xs tabular-nums text-[var(--ink)]">
                  {display === null ? (
                    <span className="text-[var(--ink-3)]" title={t("colombia-o.intl.table.no_amount")}>
                      —<span className="sr-only">{t("colombia-o.intl.table.no_amount")}</span>
                    </span>
                  ) : (
                    <Traced display={display} cite={row.citations[0]} />
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  <StatusPill status={row.status} t={t} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
