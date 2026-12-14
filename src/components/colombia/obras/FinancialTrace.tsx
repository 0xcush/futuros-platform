import { useLang, useT } from "@/i18n/I18nProvider";
import type { FondoLedgerEntry, ReconstructionProject } from "@/types/colombia";
import { CopAmount } from "@/components/colombia/shared/CopAmount";
import { committedProgressPct, financialProgressPct } from "./risk-rules";
import { formatDate, formatPct } from "./labels";

/**
 * Budget → committed → disbursed, and then the individual transfers behind the
 * last of those three.
 *
 * The three bars are nested rather than side by side because they are nested
 * facts: you cannot disburse what you did not commit, and you cannot commit
 * what was not budgeted. Drawn that way, an over-commitment or an advance that
 * outran the contract shows up as a bar breaking its container instead of as a
 * number the reader has to compare by hand.
 *
 * Below them, every Fondo Milagro row that names this project, with its hash.
 * This is where emergency spending either survives the review the Constitution
 * triggers automatically or does not: a total is a claim, a list of
 * hash-chained transfers with counterparties and dates is evidence. The ledger
 * file is read-only here — the fund owns it, this page only cross-references it.
 */
export function FinancialTrace({
  project,
  entries,
  ledgerLoading,
}: {
  project: ReconstructionProject;
  /** Ledger rows whose `project_id` is this project, newest first. */
  entries: readonly FondoLedgerEntry[];
  ledgerLoading: boolean;
}) {
  const t = useT();
  const { lang } = useLang();

  const committedPct = committedProgressPct(project);
  const disbursedPct = financialProgressPct(project);
  const ledgerTotal = entries.reduce((s, e) => s + e.amount_cop, 0);
  const reconciles = Math.abs(ledgerTotal - project.disbursed_cop) < 1;

  return (
    <section>
      <h2 className="kicker">{t("colombia-f.finance.kicker")}</h2>

      <div className="mt-2 border border-[var(--hairline)] rounded-[2px] px-4 py-3">
        <div className="grid grid-cols-3 gap-4">
          <Figure label={t("colombia-f.finance.budget")} cop={project.budget_cop} />
          <Figure
            label={t("colombia-f.finance.committed")}
            cop={project.committed_cop}
            note={`${formatPct(committedPct, lang)}%` /* @traced-sim — fixture reconstruction portfolio (demo data) */}
          />
          <Figure
            label={t("colombia-f.finance.disbursed")}
            cop={project.disbursed_cop}
            note={`${formatPct(disbursedPct, lang)}%` /* @traced-sim — fixture reconstruction portfolio (demo data) */}
          />
        </div>

        <div className="mt-3 border-t border-[var(--hairline-2)] pt-3">
          <div className="h-3 bg-[var(--hairline)] relative" role="img" aria-label={t("colombia-f.finance.bars_alt")}>
            <span
              className="absolute inset-y-0 left-0"
              style={{ width: `${Math.min(100, committedPct)}%`, backgroundColor: "var(--seq-4)" }}
            />
            <span
              className="absolute inset-y-0 left-0"
              style={{ width: `${Math.min(100, disbursedPct)}%`, backgroundColor: "var(--seq-9)" }}
            />
            <span
              className="absolute inset-y-0 border-l border-[var(--ink-3)]"
              style={{ left: `${Math.min(100, project.physical_progress_pct)}%` }}
              title={t("colombia-f.finance.physical_marker")}
            />
          </div>
          <p className="mt-1.5 font-mono text-[9px] text-[var(--ink-3)] uppercase tracking-wider">
            {t("colombia-f.finance.bars_legend", {
              physical: formatPct(project.physical_progress_pct, lang), // @traced-sim — fixture reconstruction portfolio (demo data)
            })}
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-baseline justify-between gap-3 flex-wrap">
        <h3 className="kicker">{t("colombia-f.finance.ledger_kicker")}</h3>
        {!ledgerLoading && entries.length > 0 && (
          <span
            className="font-mono text-[10px]"
            style={{ color: reconciles ? "var(--good)" : "var(--warn)" }}
          >
            {reconciles
              ? t("colombia-f.finance.reconciles")
              : t("colombia-f.finance.reconcile_gap", {
                  ledger: new Intl.NumberFormat(lang, { notation: "compact" }).format(ledgerTotal), // @traced-sim — fixture reconstruction portfolio (demo data)
                })}
          </span>
        )}
      </div>

      {ledgerLoading ? (
        <p className="mt-1.5 text-xs text-[var(--ink-3)]">{t("colombia-f.finance.ledger_loading")}</p>
      ) : entries.length === 0 ? (
        <p className="mt-1.5 text-xs text-[var(--ink-3)]">{t("colombia-f.finance.ledger_empty")}</p>
      ) : (
        <ul className="mt-1.5 flex flex-col">
          {entries.map((e) => (
            <li
              key={e.id}
              className="border border-[var(--hairline)] rounded-[2px] px-2.5 py-2 -mt-px first:mt-0"
            >
              <div className="flex items-baseline justify-between gap-2 flex-wrap">
                <span className="font-mono text-[10px] text-[var(--ink-3)]">{e.id}</span>
                <span className="text-[13px] text-[var(--ink)] flex-1 min-w-[160px]">
                  {e.counterparty}
                </span>
                <CopAmount cop={e.amount_cop} usd={e.amount_usd} mode="exact" showUsd className="items-end" />
              </div>
              <div className="mt-1 flex items-baseline gap-2 flex-wrap font-mono text-[9px] text-[var(--ink-3)]">
                <span>{formatDate(e.ts, lang)}</span>
                <span>·</span>
                <span>{e.instrument}</span>
                {e.doc_url && (
                  <>
                    <span>·</span>
                    <a
                      href={e.doc_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
                    >
                      {t("colombia-f.finance.doc")} ↗
                    </a>
                  </>
                )}
                <span className="ml-auto truncate max-w-[220px]" title={e.hash}>
                  sha256 {e.hash.slice(0, 12)}…
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Figure({ label, cop, note }: { label: string; cop: number; note?: string }) {
  return (
    <div>
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</div>
      <CopAmount cop={cop} size="lg" showUsd />
      {note && <div className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums">{note}</div>}
    </div>
  );
}
