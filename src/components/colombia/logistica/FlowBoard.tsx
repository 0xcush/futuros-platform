import { useT } from "@/i18n/I18nProvider";
import { Traced } from "@/components/Traced";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import { RevealGroup } from "@/components/colombia/shared/motion";
import { MiniBar, StatTile, useNum } from "./ui";
import { SHIPMENT_CATEGORIES, SHIPMENT_STATUSES, roundTons, type FlowSummary } from "./lib/logistics";

/** Citation id of the 2026-08-12 presidential address, where the real totals were read. */
const ADDRESS_CITE = "col-adle-alocucion-2026-08-12";

/**
 * The flow board — the two layers of this page's honesty, side by side.
 *
 * Row one is what the First Lady's office actually announced: 1.500 t of food
 * and humanitarian aid, 120.000 L of water, 150 t of rescue kits. Real, cited,
 * unrounded by us. Row two is the synthetic per-shipment ledger that lets the
 * control tower demonstrate a pipeline, and it says so in its own label rather
 * than borrowing the credibility of row one.
 */
export function FlowBoard({ summary }: { summary: FlowSummary }) {
  const t = useT();
  const num = useNum();

  const maxCategoryTons = Math.max(...SHIPMENT_CATEGORIES.map((c) => summary.byCategory[c].tons), 1);

  return (
    <div>
      <div className="kicker text-[var(--ink-3)]">{t("colombia.logistica.flow.official_kicker")}</div>
      <RevealGroup className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-2">
        <StatTile
          label={t("colombia.logistica.flow.official_food")}
          value={
            <Traced
              display={`${num(1500)} t`}
              cite={ADDRESS_CITE}
              year={2026}
            />
          }
          sub={t("colombia.logistica.flow.more_than")}
        />
        <StatTile
          label={t("colombia.logistica.flow.official_water")}
          value={<Traced display={`${num(120000)} L`} cite={ADDRESS_CITE} year={2026} />}
          sub={t("colombia.logistica.flow.more_than")}
        />
        <StatTile
          label={t("colombia.logistica.flow.official_kits")}
          value={<Traced display={`${num(150)} t`} cite={ADDRESS_CITE} year={2026} />}
          sub={t("colombia.logistica.flow.more_than")}
        />
        <StatTile
          label={t("colombia.logistica.flow.official_hub")}
          value={<Traced display="Cali" cite={ADDRESS_CITE} year={2026} />}
          sub={t("colombia.logistica.flow.official_hub_sub")}
        />
      </RevealGroup>

      <div className="kicker text-[var(--ink-3)] mt-6 flex items-center gap-2">
        {t("colombia.logistica.flow.pipeline_kicker")}
        <DemoBanner variant="inline" />
      </div>
      <RevealGroup className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-2">
        {SHIPMENT_STATUSES.map((status) => {
          const totals = summary.byStatus[status];
          return (
            <StatTile
              key={status}
              label={t(`colombia.logistica.status.${status}`)}
              value={`${num(roundTons(totals.tons), 1)} t`}
              sub={t("colombia.logistica.flow.units_and_count", {
                units: num(totals.units),
                count: num(totals.count),
              })}
              tone={status === "entregado" ? "good" : status === "transito" ? "warn" : "ink"}
            />
          );
        })}
        <StatTile
          label={t("colombia.logistica.flow.total")}
          value={`${num(roundTons(summary.total.tons), 1)} t`}
          sub={t("colombia.logistica.flow.units_and_count", {
            units: num(summary.total.units),
            count: num(summary.total.count),
          })}
        />
      </RevealGroup>

      <div className="kicker text-[var(--ink-3)] mt-6">{t("colombia.logistica.flow.by_category")}</div>
      <div className="mt-2 border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] divide-y divide-[var(--hairline-2)]">
        {SHIPMENT_CATEGORIES.map((category) => {
          const totals = summary.byCategory[category];
          const tonsOnly = totals.tons > 0;
          return (
            <div key={category} className="grid grid-cols-[minmax(0,1fr)_72px_minmax(0,120px)] items-center gap-3 px-2.5 py-2">
              <div className="min-w-0">
                <div className="text-[13px] text-[var(--ink)] truncate">
                  {t(`colombia.logistica.cat.${category}`)}
                </div>
                <div className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums mt-0.5">
                  {tonsOnly
                    ? t("colombia.logistica.flow.shipments_n", { count: num(totals.count) })
                    : t("colombia.logistica.flow.units_only", {
                        units: num(totals.units),
                        count: num(totals.count),
                      })}
                </div>
              </div>
              <div className="font-mono text-[11px] text-[var(--ink-2)] tabular-nums text-right">
                {tonsOnly ? `${num(roundTons(totals.tons), 1)} t` : `${num(totals.units)} u`}
              </div>
              <MiniBar pct={tonsOnly ? (totals.tons / maxCategoryTons) * 100 : 0} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
