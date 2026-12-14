import { useEffect, useState } from "react";
import type { FinancingInstrumentIndexEntry } from "@/types/financing-instrument";
import { useFinancingInstrumentsIndex } from "@/lib/queries";
import { typeLabel, TYPE_TONE, statusLabel, STATUS_TONE } from "@/lib/instrument-format";
import { useLang, useT } from "@/i18n/I18nProvider";
import { pickLocalized } from "@/lib/localize-geo";

/**
 * Renders a tight list of financing instruments associated with this pilot.
 *
 * Resolution order:
 *   1. If `slugs` is provided (from pilot.financing_instruments), show those exactly.
 *   2. Otherwise, fall back to a heuristic match: instruments whose `sectors`
 *      include `parameterSlug`, ranked by ticket overlap with the pilot capex.
 *
 * No deep links — each instrument card points to its public application URL.
 */
export function FinancingInstruments({
  slugs,
  parameterSlug,
  pilotCapex,
}: {
  slugs?: string[];
  parameterSlug: string;
  pilotCapex: number;
}) {
  const t = useT();
  const { lang } = useLang();
  const { data: index, isPending, isError } = useFinancingInstrumentsIndex();

  const [resolved, setResolved] = useState<FinancingInstrumentIndexEntry[]>([]);

  useEffect(() => {
    if (!index) { setResolved([]); return; }
    let entries: FinancingInstrumentIndexEntry[];
    if (slugs && slugs.length > 0) {
      const set = new Set(slugs);
      entries = index.filter((i) => set.has(i.slug));
    } else {
      // Heuristic: instruments whose sectors include this parameter, with
      // ticket range overlapping pilot capex. Exclude closed/suspended windows
      // so we never surface an un-applicable instrument with an apply link.
      entries = index
        .filter((i) => i.sectors.includes(parameterSlug) || i.sectors.includes("cross-cutting"))
        .filter((i) => i.status !== "closed" && i.status !== "suspended")
        .filter((i) =>
          pilotCapex >= i.ticket_min_usd * 0.5 && pilotCapex <= i.ticket_max_usd * 1.5,
        )
        .slice(0, 6);
    }
    setResolved(entries);
  }, [index, slugs, parameterSlug, pilotCapex]);

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4 md:p-5">
      <header className="flex items-center justify-between mb-4">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
          {t("components-pilot-FinancingInstruments.heading")}
        </h3>
        {!isPending && !isError && (
          <span className="text-[11px] font-mono text-[var(--ink-3)]">
            {t("components-pilot-FinancingInstruments.catalog_count", {
              count: resolved.length,
              total: index?.length ?? resolved.length,
            })}
          </span>
        )}
      </header>

      {isPending && (
        <p className="text-[11px] font-mono text-[var(--ink-3)]">{t("components-pilot-FinancingInstruments.loading")}</p>
      )}
      {isError && (
        <p className="text-[11px] font-mono text-[var(--bad)]">{t("components-pilot-FinancingInstruments.error")}</p>
      )}
      {!isPending && !isError && resolved.length === 0 && (
        <p className="text-[11px] font-mono text-[var(--ink-3)]">
          {t("components-pilot-FinancingInstruments.empty")}
        </p>
      )}
      {resolved.length > 0 && (
        <ul className="space-y-2.5">
          {resolved.map((inst) => (
            <li
              key={inst.slug}
              className="bg-[var(--paper-2)] border border-[var(--hairline-2)] rounded-[2px] p-3"
            >
              <div className="flex items-start justify-between gap-2 mb-1.5">
                {/* ES base field is `name_es`, so shim it onto pickLocalized's
                    `base` / `base_en` convention; PT falls back to ES. */}
                <div className="text-[13px] text-[var(--ink)] leading-snug">
                  {pickLocalized({ name: inst.name_es, name_en: inst.name_en }, "name", lang)}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {inst.status && (
                    <span
                      className={`inline-block px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider rounded-[2px] border ${STATUS_TONE[inst.status] ?? STATUS_TONE.closed}`}
                    >
                      {statusLabel(t, inst.status)}
                    </span>
                  )}
                  <span
                    className={`inline-block px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider rounded-[2px] border ${TYPE_TONE[inst.type] ?? TYPE_TONE["concessional-loan"]}`}
                  >
                    {typeLabel(t, inst.type)}
                  </span>
                </div>
              </div>
              <div className="text-[11px] font-mono text-[var(--ink-3)] mb-2">
                {inst.issuer} · {inst.ticket_range_label}
              </div>
              <a
                href={inst.application_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-mono text-[var(--accent-2)] hover:text-[var(--accent)] underline-offset-2 hover:underline"
              >
                {t("components-pilot-FinancingInstruments.apply_link")}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
