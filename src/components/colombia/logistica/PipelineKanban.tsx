import { useMemo, useState } from "react";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { AffectedZone, AidShipment, ColombiaDeptCode } from "@/types/colombia";
import { COLOMBIA_DEPT_NAMES } from "@/types/colombia";
import { RevealGroup } from "@/components/colombia/shared/motion";
import { Pill, useNum } from "./ui";
import {
  NO_FILTERS,
  SHIPMENT_CATEGORIES,
  SHIPMENT_MODES,
  SHIPMENT_STATUSES,
  filterShipments,
  municipalityIndex,
  roundTons,
  summarizeFlow,
  type ShipmentFilters,
} from "./lib/logistics";

const DEPT_CODES = Object.keys(COLOMBIA_DEPT_NAMES) as ColombiaDeptCode[];

/**
 * The pipeline as it is actually run: acopio → tránsito → entregado.
 *
 * The column header carries its own tonnage subtotal, so the filtered board
 * always reconciles against the flow board above it without the reader doing
 * arithmetic — which is the point of a control tower.
 */
export function PipelineKanban({
  shipments,
  zones,
}: {
  shipments: AidShipment[];
  zones: AffectedZone[];
}) {
  const t = useT();
  const { lang } = useLang();
  const num = useNum();
  const [filters, setFilters] = useState<ShipmentFilters>(NO_FILTERS);

  const index = useMemo(() => municipalityIndex(zones), [zones]);
  const visible = useMemo(() => filterShipments(shipments, filters, index), [shipments, filters, index]);
  const summary = useMemo(() => summarizeFlow(visible), [visible]);

  const byStatus = useMemo(() => {
    const groups = Object.fromEntries(SHIPMENT_STATUSES.map((s) => [s, [] as AidShipment[]])) as Record<
      AidShipment["status"],
      AidShipment[]
    >;
    for (const s of visible) groups[s.status].push(s);
    for (const list of Object.values(groups)) {
      list.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : a.shipment_id.localeCompare(b.shipment_id)));
    }
    return groups;
  }, [visible]);

  const set = (patch: Partial<ShipmentFilters>) => setFilters((f) => ({ ...f, ...patch }));
  /** Identity of the current board — changing it re-deals each column's fade. */
  const filterKey = `${filters.category ?? ""}|${filters.mode ?? ""}|${filters.deptCode ?? ""}`;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="kicker text-[var(--ink-3)] mr-1">{t("colombia.logistica.kanban.filter_category")}</span>
        <Pill active={filters.category === null} onClick={() => set({ category: null })}>
          {t("colombia.logistica.filter.all")}
        </Pill>
        {SHIPMENT_CATEGORIES.map((c) => (
          <Pill key={c} active={filters.category === c} onClick={() => set({ category: filters.category === c ? null : c })}>
            {t(`colombia.logistica.cat.${c}`)}
          </Pill>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
        <span className="kicker text-[var(--ink-3)] mr-1">{t("colombia.logistica.kanban.filter_mode")}</span>
        <Pill active={filters.mode === null} onClick={() => set({ mode: null })}>
          {t("colombia.logistica.filter.all")}
        </Pill>
        {SHIPMENT_MODES.map((m) => (
          <Pill key={m} active={filters.mode === m} onClick={() => set({ mode: filters.mode === m ? null : m })}>
            {t(`colombia.logistica.mode.${m}`)}
          </Pill>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
        <span className="kicker text-[var(--ink-3)] mr-1">{t("colombia.logistica.kanban.filter_dept")}</span>
        <Pill active={filters.deptCode === null} onClick={() => set({ deptCode: null })}>
          {t("colombia.logistica.filter.all")}
        </Pill>
        {DEPT_CODES.map((d) => (
          <Pill key={d} active={filters.deptCode === d} onClick={() => set({ deptCode: filters.deptCode === d ? null : d })}>
            {COLOMBIA_DEPT_NAMES[d]}
          </Pill>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
        {SHIPMENT_STATUSES.map((status) => {
          const list = byStatus[status];
          const totals = summary.byStatus[status];
          return (
            <div key={status} className="border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)]">
              <div className="sticky top-0 bg-[var(--bg-2)]/95 backdrop-blur px-2.5 py-2 border-b border-[var(--hairline)]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="kicker text-[var(--ink-2)]">{t(`colombia.logistica.status.${status}`)}</span>
                  <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
                    {num(list.length)}
                  </span>
                </div>
                <div className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums mt-0.5">
                  {num(roundTons(totals.tons), 1)} t · {num(totals.units)} u
                </div>
              </div>
              {/* Filtering the board re-deals the cards: each column fades its
                  new stack in once, in place. Nothing slides between columns —
                  a shipment did not move because a filter changed. */}
              <RevealGroup
                trigger={`${filterKey}|${status}`}
                className="max-h-[460px] overflow-y-auto divide-y divide-[var(--hairline-2)]"
              >
                {list.length === 0 ? (
                  <div className="px-2.5 py-4">
                    <div className="kicker text-[var(--ink-3)]">{t("colombia.logistica.kanban.empty_kicker")}</div>
                    <p className="text-xs text-[var(--ink-3)] mt-1">{t("colombia.logistica.kanban.empty")}</p>
                  </div>
                ) : (
                  list.map((s) => <ShipmentCard key={s.shipment_id} shipment={s} lang={lang} />)
                )}
              </RevealGroup>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ShipmentCard({ shipment, lang }: { shipment: AidShipment; lang: string }) {
  const t = useT();
  const num = useNum();
  const measure =
    shipment.tons != null
      ? `${num(roundTons(shipment.tons), 1)} t`
      : shipment.units != null
        ? `${num(shipment.units)} u`
        : "—";
  return (
    <article className="px-2.5 py-2 hover:bg-[var(--paper-2)] transition-colors">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] text-[var(--ink)] truncate">
          {t(`colombia.logistica.cat.${shipment.category}`)}
        </span>
        <span className="font-mono text-[10px] text-[var(--ink-2)] tabular-nums shrink-0">{measure}</span>
      </div>
      <div className="kicker text-[var(--ink-3)] mt-0.5 truncate">
        {shipment.shipment_id} · {t(`colombia.logistica.mode.${shipment.mode}`)}
      </div>
      <div className="text-xs text-[var(--ink-2)] mt-1 truncate" title={shipment.origin_point}>
        {shipment.origin_point}
      </div>
      <div className="text-xs text-[var(--ink)] truncate">→ {shipment.destination_municipality}</div>
      <div className="flex items-baseline justify-between gap-2 mt-1">
        <span className="font-mono text-[9px] text-[var(--ink-3)] truncate">{shipment.partner ?? "—"}</span>
        <span className="font-mono text-[9px] text-[var(--ink-3)] tabular-nums shrink-0">
          {new Intl.DateTimeFormat(lang, { day: "2-digit", month: "short" }).format(new Date(shipment.ts))}
        </span>
      </div>
    </article>
  );
}
