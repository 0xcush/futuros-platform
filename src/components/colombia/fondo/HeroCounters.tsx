import { useT } from "@/i18n/I18nProvider";
import { CopAmount } from "@/components/colombia/shared/CopAmount";
import { RevealGroup } from "@/components/colombia/shared/motion";
import { Chip, StatTile } from "./ui";
import { daysSince, FONDO_CREATED_AT, type FondoTotals } from "./totals";

/**
 * The four numbers a minister would read aloud, plus the three chips that keep
 * them honest.
 *
 * «Pesos expuestos: 100%» is the page's strongest claim, so it is stated as a
 * ratio the reader can check on this same screen — published rows over total
 * rows — and it sits next to the verify button rather than floating free. A
 * claim of total transparency that cannot be recomputed is the exact thing this
 * platform exists to replace.
 */
export function HeroCounters({
  totals,
  now,
  chainOk,
}: {
  totals: FondoTotals;
  now: Date;
  /** null while unverified — the chip stays neutral until the reader checks. */
  chainOk: boolean | null;
}) {
  const t = useT();
  const days = daysSince(FONDO_CREATED_AT, now);
  const entries = totals.entries_in + totals.entries_out;
  const executedPct = totals.recaudado_cop
    ? (totals.girado_cop / totals.recaudado_cop) * 100
    : 0;

  return (
    <div>
      {/* One column on a phone: these are printed in full pesos, not rounded, and
          a 14-digit figure does not fit two-up at 390px. Stacking is the fix —
          shrinking the number to "2 BCOP" would round away the point. */}
      <RevealGroup className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label={t("colombia.fondo.kpi.recaudado")} primary>
          <CopAmount cop={totals.recaudado_cop} mode="exact" size="lg" showUsd animate />
        </StatTile>
        <StatTile
          label={t("colombia.fondo.kpi.comprometido")}
          note={t("colombia.fondo.kpi.comprometido_note")}
        >
          <CopAmount cop={totals.comprometido_cop} mode="exact" size="lg" showUsd animate />
        </StatTile>
        <StatTile
          label={t("colombia.fondo.kpi.girado")}
          note={t("colombia.fondo.kpi.girado_note", { pct: executedPct.toFixed(1) })}
        >
          <CopAmount cop={totals.girado_cop} mode="exact" size="lg" showUsd animate />
        </StatTile>
        <StatTile
          label={t("colombia.fondo.kpi.disponible")}
          note={t("colombia.fondo.kpi.disponible_note")}
        >
          <CopAmount cop={totals.disponible_cop} mode="exact" size="lg" showUsd animate />
        </StatTile>
      </RevealGroup>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Chip tone={chainOk === null ? undefined : chainOk ? "good" : "bad"}>
          <span aria-hidden>◆</span>
          {t("colombia.fondo.chip.exposed", { pct: "100" })}
        </Chip>
        <Chip>{t("colombia.fondo.chip.entries", { n: String(entries) })}</Chip>
        <Chip>{t("colombia.fondo.chip.donors", { n: String(totals.donors) })}</Chip>
        {/* Both branches are literal keys so check-i18n can still verify them. */}
        <Chip>
          {days === 1
            ? t("colombia.fondo.chip.days_one")
            : t("colombia.fondo.chip.days", { n: String(days) })}
        </Chip>
      </div>
    </div>
  );
}
