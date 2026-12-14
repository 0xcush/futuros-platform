import { Traced } from "@/components/Traced";
import { useLang } from "@/i18n/I18nProvider";
import type { PledgeCurrency, PledgeRow, PledgeStatus } from "@/types/colombia-pledges";
import { StatTile } from "../ui";
import {
  copToUsd,
  formatBaseInMillions,
  inKindByStatus,
  STATUS_ORDER,
  totalsByStatus,
  unquantified,
} from "./math";
import { TRM_CITE } from "./context";

/**
 * The honesty split, as the section's headline: what was OFFERED is not what
 * was CONFIRMED is not what was DISBURSED. One tile per status, totals kept
 * per currency (never merged across currencies without a cited rate), plus the
 * quantified in-kind lines and a count of unquantified offers.
 *
 * Deliberate sobriety in the palette: only `desembolsado` wears `--good` —
 * received is the only status that means money moved — and `denegado` wears
 * `--bad`. Offers and confirmations stay neutral ink.
 */

const STATUS_TONE: Record<PledgeStatus, string> = {
  ofrecido: "text-[var(--ink)]",
  confirmado: "text-[var(--ink)]",
  desembolsado: "text-[var(--good)]",
  denegado: "text-[var(--bad)]",
};

const CURRENCY_ORDER: readonly PledgeCurrency[] = ["USD", "COP", "EUR", "CHF"];

export function TotalsStrip({
  pledges,
  trmRate,
  citeId,
  t,
}: {
  pledges: readonly PledgeRow[];
  /** Certified COP-per-USD rate from real/trm.json, or null when unavailable. */
  trmRate: number | null;
  /** Citation id backing the pledge rows (every figure here wears it). */
  citeId: string;
  t: (key: string) => string;
}) {
  const { lang } = useLang();
  const totals = totalsByStatus(pledges);
  const inKind = inKindByStatus(pledges);

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {STATUS_ORDER.map((status) => {
        const monetary = CURRENCY_ORDER.filter((c) => (totals[status][c] ?? 0) > 0);
        const physical = Object.entries(inKind[status]).filter(([, v]) => (v ?? 0) > 0);
        const unquantifiedRows = unquantified(pledges, status);
        const count = pledges.filter((r) => r.status === status).length;
        const empty = monetary.length === 0 && physical.length === 0 && unquantifiedRows.length === 0;
        return (
          <StatTile
            key={status}
            label={`${t(`colombia-o.intl.status.${status}`)} · ${count}`}
            note={status === "desembolsado" ? t("colombia-o.intl.totals.disbursed_note") : undefined}
          >
            <div className="flex flex-col gap-0.5">
              {monetary.map((currency) => {
                const base = totals[status][currency] ?? 0;
                const usd = currency === "COP" ? copToUsd(base, trmRate) : null;
                return (
                  <div key={currency} className={`font-mono text-sm tabular-nums ${STATUS_TONE[status]}`}>
                    <Traced display={formatBaseInMillions(base, currency, lang)} cite={citeId} />
                    {usd !== null && (
                      <span className="ml-1.5 font-mono text-[9px] text-[var(--ink-3)]">
                        ≈ <Traced display={formatBaseInMillions(usd, "USD", lang)} cite={TRM_CITE} />
                      </span>
                    )}
                  </div>
                );
              })}
              {physical.map(([unit, value]) => (
                <div key={unit} className={`font-mono text-xs tabular-nums ${STATUS_TONE[status]}`}>
                  <Traced
                    display={`${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(value ?? 0)} ${t(`colombia-o.intl.unit.${unit}`)}`}
                    cite={citeId}
                  />
                </div>
              ))}
              {unquantifiedRows.length > 0 && (
                <div className="font-mono text-[10px] text-[var(--ink-3)]">
                  {`${unquantifiedRows.length} ${t("colombia-o.intl.totals.unquantified")}`}
                </div>
              )}
              {empty && <div className="font-mono text-xs text-[var(--ink-3)]">—</div>}
            </div>
          </StatTile>
        );
      })}
    </div>
  );
}
