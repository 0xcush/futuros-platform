import { useState } from "react";
import { Traced } from "@/components/Traced";
import { useLang } from "@/i18n/I18nProvider";
import type { CatDdoTerm } from "@/types/colombia-pledges";

/**
 * The CAT DDO terms drawer — the only piece of the international package with
 * complete financial terms on the record, so it gets the full table: amount,
 * ceiling, rate, grace, maturity, drawdown deadline, scope and the Art. 215
 * condition. Collapsed by default (quiet density); every value wears its
 * citation when opened.
 */
export function CatDdoPanel({ terms, t }: { terms: readonly CatDdoTerm[]; t: (key: string) => string }) {
  const { lang } = useLang();
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-[2px] border border-[var(--hairline)] bg-[var(--paper)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-baseline justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-[var(--paper-2)]"
      >
        <span>
          <span className="kicker">{t("colombia-o.intl.catddo.kicker")}</span>
          <span className="mt-0.5 block text-sm text-[var(--ink)]">{t("colombia-o.intl.catddo.title")}</span>
        </span>
        <span className="font-mono text-[10px] text-[var(--ink-3)]">
          {open ? "−" : "+"} {t(open ? "colombia-o.intl.catddo.close" : "colombia-o.intl.catddo.open")}
        </span>
      </button>
      {open && (
        <div className="border-t border-[var(--hairline-2)] px-4 py-3">
          <p className="max-w-[68ch] text-[11px] leading-relaxed text-[var(--ink-2)]">
            {t("colombia-o.intl.catddo.note")}
          </p>
          <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {terms.map((term) => {
              const numeric = typeof term.value === "number";
              const display = numeric
                ? `${term.currency ? `${term.currency} ` : ""}${new Intl.NumberFormat(lang).format(term.value as number)}${term.unit === "millones" ? " M" : term.unit ? ` ${t(`colombia-o.intl.catddo.unit.${term.unit}`)}` : ""}` // @traced-display — rendered via <Traced display={display}/> below
                : String(term.value);
              return (
                <div key={term.term_id} className="border-b border-[var(--hairline-2)] pb-1.5">
                  <dt className="font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">
                    {t(`colombia-o.intl.catddo.term.${term.term_id}`)}
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs tabular-nums text-[var(--ink)]">
                    <Traced display={display} cite={term.citations[0]} />
                  </dd>
                  {term.detail_es && (
                    <dd className="mt-0.5 text-[10px] leading-relaxed text-[var(--ink-3)]">{term.detail_es}</dd>
                  )}
                </div>
              );
            })}
          </dl>
        </div>
      )}
    </div>
  );
}
