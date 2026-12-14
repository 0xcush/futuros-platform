import { useMemo } from "react";
import { Traced } from "@/components/Traced";
import { useLang, useT } from "@/i18n/I18nProvider";
import { AftershockTimeline } from "./AftershockTimeline";
import { modalBin, type PagerEstimate } from "./seismic-deep-model";
import {
  useDyfi,
  usePagerEstimates,
  useRegisterRealCitations,
  useSeismicCatalog,
} from "./useSeismicDeepData";

/**
 * The deep seismic layer of the sala: the catalogued aftershock sequence and
 * the event's instrumental signals (PAGER model estimates, DYFI crowd reports).
 *
 * Everything here is a USGS reading about the *earthquake*, kept deliberately
 * apart from the UNGRD balance about its *consequences*: PAGER numbers are
 * model output published hours after the event and the copy labels them so —
 * they must never be read against the official death toll without that label.
 */
export function SeismicSection() {
  const t = useT();
  const catalog = useSeismicCatalog();
  const pager = usePagerEstimates();
  const dyfi = useDyfi();
  useRegisterRealCitations();

  const fatality = pager.data?.estimates.find((e) => e.metric === "fatality");
  const economic = pager.data?.estimates.find((e) => e.metric === "economic");
  /** The metric flagged `summary: true` sets the event's overall alert color. */
  const overall = pager.data?.estimates.find((e) => e.drives_overall_alert) ?? fatality;
  const felt = dyfi.data?.summary[0];

  return (
    <section>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="kicker text-[var(--accent)]">{t("colombia-l.section.kicker")}</h2>
        <span className="font-mono text-[10px] text-[var(--ink-3)]">
          {t("colombia-l.section.source")}
        </span>
      </div>

      <div className="mt-2 border border-[var(--hairline)] rounded-[2px] px-4 py-3">
        <AftershockTimeline events={catalog.data?.events} />
      </div>

      {(fatality || economic || felt) && (
        <div className="mt-3 border border-[var(--hairline)] rounded-[2px] px-4 py-3">
          <h3 className="kicker">{t("colombia-l.signals.title")}</h3>
          <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {overall && (
              <PagerStat
                label={t("colombia-l.signals.pager_alert")}
                display={t(`colombia-l.alert.${overall.alert_level}`)}
                cite="col-usgs-pager-us6000tjl2"
              />
            )}
            {fatality && <PagerRangeStat label={t("colombia-l.signals.pager_fatality")} estimate={fatality} />}
            {economic && <PagerRangeStat label={t("colombia-l.signals.pager_economic")} estimate={economic} />}
            {felt && felt.responses != null && (
              <div>
                <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">
                  {t("colombia-l.signals.dyfi")}
                </div>
                <div className="text-[var(--ink)] text-xs font-mono">
                  <Traced value={felt.responses} cite="col-usgs-dyfi-us6000tjl2" />
                  {felt.max_cdi != null && (
                    <span className="text-[var(--ink-2)]">
                      {" · "}
                      {t("colombia-l.signals.dyfi_cdi", { cdi: felt.max_cdi })}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-[var(--ink-3)]">
            {t("colombia-l.signals.model_note")}
          </p>
        </div>
      )}
    </section>
  );
}

function PagerStat({ label, display, cite }: { label: string; display: string; cite: string }) {
  return (
    <div>
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</div>
      <div className="text-[var(--ink)] text-xs font-mono">
        <Traced display={display} cite={cite} />
      </div>
    </div>
  );
}

/** The metric's most probable bin, as a range — never a false point figure. */
function PagerRangeStat({ label, estimate }: { label: string; estimate: PagerEstimate }) {
  const { lang } = useLang();
  const fmt = useMemo(() => new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }), [lang]);
  const bin = modalBin(estimate.bins);
  if (!bin) return null;
  const unit = estimate.metric === "economic" ? " MUS$" : "";
  return (
    <div>
      <div className="text-[var(--ink-3)] text-[9px] uppercase tracking-wider font-mono">{label}</div>
      <div className="text-[var(--ink)] text-xs font-mono">
        <Traced
          display={`${fmt.format(bin.min)}–${fmt.format(bin.max)}${unit}`}
          cite="col-usgs-pager-us6000tjl2"
        />
      </div>
    </div>
  );
}
