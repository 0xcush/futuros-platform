import { useT } from "@/i18n/I18nProvider";
import { useBarGrow } from "@/components/colombia/shared/motion";
import type { HonestyMeter as Meter, SectorSummary } from "./services";

/**
 * The top strip of the board: what share of the listed assets actually carries
 * a sourced status, versus honest `sin_datos` holes. Displaying the gap this
 * prominently is the product decision — an invented 100% board exists in every
 * press release; a 73%-sourced board with its holes named does not.
 *
 * Coverage is a magnitude, not a good/bad data status, so the bar uses the
 * standard mini-bar accent treatment (accent at 60% over a hairline track),
 * per STYLE_GUIDE §5.
 */
export function HonestyMeter({ meter, sectors }: { meter: Meter; sectors: SectorSummary[] }) {
  const t = useT();
  const grow = useBarGrow(meter.pct);
  return (
    <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-3">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <div className="kicker">{t("colombia-n.honesty.kicker")}</div>
        <div className="font-mono text-[10px] text-[var(--ink-3)]">
          {meter.withData}/{meter.total} {t("colombia-n.honesty.withSource")}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className="font-mono text-lg text-[var(--ink)] shrink-0">{meter.pct}%</span>
        <div className="h-1 flex-1 bg-[var(--hairline)] rounded-[2px] overflow-hidden" ref={grow.ref}>
          <div
            className={`h-full bg-[var(--accent)] opacity-60 ${grow.className}`}
            style={grow.style}
          />
        </div>
        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">
          {meter.sinDatos} {t("colombia-n.honesty.noSource")}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {sectors.map((s) => (
          <span key={s.sector} className="font-mono text-[10px] text-[var(--ink-2)]">
            {t(`colombia-n.sector.${s.sector}`)}{" "}
            <span className={s.withData === 0 ? "text-[var(--bad)]" : "text-[var(--ink-3)]"}>
              {s.withData}/{s.total}
            </span>
          </span>
        ))}
      </div>
      <p className="mt-2 text-[10px] leading-relaxed text-[var(--ink-3)] max-w-[92ch]">
        {t("colombia-n.honesty.note")}
      </p>
    </div>
  );
}
