import { Traced } from "@/components/Traced";
import { CiteRef } from "@/components/citations/CiteRef";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { PledgeCurrency } from "@/types/colombia-pledges";
import { Chip, Section } from "../ui";
import { CatDdoPanel } from "./CatDdoPanel";
import { CONTEXT_FIGURES, DOSSIER_CITE, IFRC_CITE, TRM_CITE } from "./context";
import { copToUsd, formatBaseInMillions } from "./math";
import { PledgesTable } from "./PledgesTable";
import { TotalsStrip } from "./TotalsStrip";
import {
  useCatDdoTerms,
  usePledges,
  useRealSitreps,
  useRegisterRealCitations,
  useTrm,
} from "./useInternationalData";

/**
 * «Respuesta internacional» — the one section of the Fondo Milagro page that
 * runs on REAL data (`public/data/colombia/real/`), while everything above it
 * is the synthetic demo ledger behind the DemoBanner. The section states that
 * split explicitly, and then makes its own, harder split the headline:
 * **offers are not receipts.** USD 1.3bn circulates in coverage as if it were
 * money; itemized and split by status, nothing multilateral or bilateral has
 * verifiably reached the State.
 *
 * Every figure wears `<Traced/>` against `citations-real.json`; COP→USD
 * equivalences use only the certified TRM rate baked in `real/trm.json`, and
 * disappear (rather than fall back to a constant) when that file is
 * unavailable.
 */
export function InternationalSection() {
  const t = useT();
  const { lang } = useLang();
  useRegisterRealCitations();

  const pledgesQ = usePledges();
  const termsQ = useCatDdoTerms();
  const trmQ = useTrm();
  const sitrepsQ = useRealSitreps();

  const loading = pledgesQ.isLoading || termsQ.isLoading || trmQ.isLoading;
  const failed = pledgesQ.isError || termsQ.isError;

  const pledges = pledgesQ.data?.pledges ?? [];
  const terms = termsQ.data?.terms ?? [];
  const trm = trmQ.data?.rates?.[0] ?? null;
  const trmRate = trm?.cop_per_usd ?? null;
  const appeal = sitrepsQ.data?.entries.find((e) => e.kind === "ifrc_appeal");
  const offersTotal = CONTEXT_FIGURES.find((f) => f.id === "ofertas-total");

  return (
    <Section
      id="respuesta-internacional"
      kicker={t("colombia-o.intl.kicker")}
      title={t("colombia-o.intl.title")}
      note={
        <>
          <CiteRef id={DOSSIER_CITE}>{t("colombia-o.intl.note")}</CiteRef>
        </>
      }
      actions={<Chip tone="good">{t("colombia-o.intl.real_chip")}</Chip>}
    >
      {loading && <p className="font-mono text-[11px] text-[var(--ink-3)]">{t("colombia-o.intl.loading")}</p>}
      {failed && <p className="font-mono text-[11px] text-[var(--bad)]">{t("colombia-o.intl.load_error")}</p>}

      {!loading && !failed && (
        <>
          {/* The headline figure, immediately disciplined by the status split below it. */}
          {offersTotal && (
            <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--ink)]">
              <Traced
                display={formatBaseInMillions(offersTotal.amount * 1e6, offersTotal.currency, lang)}
                cite={offersTotal.cite}
              />{" "}
              {t("colombia-o.intl.headline")}
            </p>
          )}

          <div className="mt-4">
            <TotalsStrip pledges={pledges} trmRate={trmRate} citeId={DOSSIER_CITE} t={t} />
          </div>

          {/* IFRC appeal — live corroboration of the receipts side. */}
          {appeal && (
            <p className="mt-3 max-w-[68ch] text-xs leading-relaxed text-[var(--ink-2)]">
              {t("colombia-o.intl.appeal.lead")}{" "}
              <Traced
                display={`${appeal.currency ?? "CHF"} ${new Intl.NumberFormat(lang).format(appeal.amount_requested ?? 0)}`}
                cite={IFRC_CITE}
              />{" "}
              {t("colombia-o.intl.appeal.requested")}{" "}
              <Traced
                display={`${appeal.currency ?? "CHF"} ${new Intl.NumberFormat(lang).format(appeal.amount_funded ?? 0)}`}
                cite={IFRC_CITE}
              />{" "}
              {t("colombia-o.intl.appeal.funded")}
            </p>
          )}

          <div className="mt-5">
            <PledgesTable pledges={pledges} t={t} />
          </div>

          <div className="mt-4">
            <CatDdoPanel terms={terms} t={t} />
          </div>

          {/* Context figures: the aggregates and domestic lines that are NOT pledge rows.
              The offers headline already rendered above, so it is not repeated here. */}
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {CONTEXT_FIGURES.filter((f) => f.id !== "ofertas-total").map((figure) => {
              const base = figure.amount * 1e6;
              const usd = figure.currency === "COP" ? copToUsd(base, trmRate) : null;
              return (
                <div key={figure.id} className="rounded-[2px] border border-[var(--hairline)] bg-[var(--paper)] px-4 py-3">
                  <div className="font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">
                    {t(`colombia-o.context.${figure.labelKey}`)}
                  </div>
                  <div className="mt-1.5 font-mono text-xs tabular-nums text-[var(--ink)]">
                    <Traced
                      display={formatBaseInMillions(base, figure.currency as PledgeCurrency, lang)}
                      cite={figure.cite}
                    />
                    {usd !== null && (
                      <span className="ml-1.5 font-mono text-[9px] text-[var(--ink-3)]">
                        ≈ <Traced display={formatBaseInMillions(usd, "USD", lang)} cite={TRM_CITE} />
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-[10px] leading-relaxed text-[var(--ink-3)]">
                    {t(`colombia-o.context.${figure.labelKey}_note`)}
                  </div>
                </div>
              );
            })}
          </div>

          {/* The 48-hour coordination gap — one cited sentence, nothing more. */}
          <p className="mt-5 max-w-[68ch] border-l-2 border-[var(--hairline)] pl-3 text-xs leading-relaxed text-[var(--ink-2)]">
            <CiteRef id={DOSSIER_CITE}>{t("colombia-o.intl.coordination_gap")}</CiteRef>
          </p>

          {/* Conversion provenance: the one admissible rate, or the stated gap. */}
          <p className="mt-3 font-mono text-[10px] text-[var(--ink-3)]">
            {trm ? (
              <>
                {t("colombia-o.intl.trm.note")}{" "}
                <Traced
                  display={`${new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(trm.cop_per_usd)} COP/USD · ${trm.valid_from}`}
                  cite={TRM_CITE}
                />
              </>
            ) : (
              t("colombia-o.intl.trm.unavailable")
            )}
          </p>
        </>
      )}
    </Section>
  );
}
