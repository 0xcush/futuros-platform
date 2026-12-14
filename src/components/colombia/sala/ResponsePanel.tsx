import { useMemo } from "react";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import { SeverityDot } from "@/components/colombia/shared/SeverityDot";
import { useLang, useT } from "@/i18n/I18nProvider";
import type { AffectedZone, AidShipment, ColombiaAffectedDeptCode, Shelter } from "@/types/colombia";
import { buildResponseRows, occupancyTone, type ResponseRow } from "./zone-model";

/**
 * Response vs needs, municipality by municipality.
 *
 * The damage columns are official; the aid and shelter columns are read from the
 * logistics and shelter fixtures, which are synthetic demo data owned by other
 * streams. This surface only consumes them, and it never blends the two into a
 * single score — a reader has to be able to see which half of the row is real.
 *
 * A municipality with no shipment on record shows «sin datos» in `--warn`, not a
 * zero. On a page whose whole claim is provenance, a fabricated zero in a
 * delivery column is worse than an empty cell: it would read as "we went there
 * and delivered nothing".
 */
export function ResponsePanel({
  zones,
  shipments,
  shelters,
  deptCode,
}: {
  zones: readonly AffectedZone[] | undefined;
  shipments: readonly AidShipment[] | undefined;
  shelters: readonly Shelter[] | undefined;
  deptCode: ColombiaAffectedDeptCode | null;
}) {
  const t = useT();
  const { lang } = useLang();
  const num = useMemo(() => new Intl.NumberFormat(lang), [lang]);
  const tons = useMemo(
    () => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }),
    [lang],
  );
  const pctFmt = useMemo(
    () => new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 0 }),
    [lang],
  );

  const rows = useMemo(
    () => buildResponseRows({ zones, shipments, shelters, deptCode }),
    [zones, shipments, shelters, deptCode],
  );

  return (
    <section aria-labelledby="sala-response-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="sala-response-title" className="kicker text-[var(--accent)]">
          {t("colombia-a.response.title")}
        </h2>
        <span className="font-mono text-[10px] text-[var(--ink-3)] tabular-nums">
          {t("colombia-a.response.showing", { n: rows.length })}
        </span>
      </div>
      <p className="mt-1 text-xs text-[var(--ink-3)] leading-relaxed max-w-[68ch]">
        {t("colombia-a.response.lede")}
      </p>

      <div className="mt-3 border border-[var(--hairline)] rounded-[2px] overflow-x-auto">
        <table className="w-full min-w-[46rem] border-collapse">
          <thead>
            <tr className="border-b border-[var(--hairline)]">
              <Th>{t("colombia-a.response.col_municipality")}</Th>
              <Th>{t("colombia-a.response.col_severity")}</Th>
              <Th align="right">{t("colombia-a.response.col_people")}</Th>
              <Th align="right" synthetic>
                {t("colombia-a.response.col_aid")}
              </Th>
              <Th align="right" synthetic>
                {t("colombia-a.response.col_pending")}
              </Th>
              <Th align="right" synthetic>
                {t("colombia-a.response.col_shelters")}
              </Th>
              <Th align="right" synthetic>
                {t("colombia-a.response.col_occupancy")}
              </Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Row
                key={r.key}
                row={r}
                num={num}
                tons={tons}
                pctFmt={pctFmt}
                noData={t("colombia-a.response.no_data")}
                tonsLabel={(n) => t("colombia-a.response.tons", { n })}
              />
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-2 text-[11px] text-[var(--ink-3)] leading-relaxed max-w-[68ch]">
        {t("colombia-a.response.synthetic_note")}
      </p>
    </section>
  );
}

function Row({
  row,
  num,
  tons,
  pctFmt,
  noData,
  tonsLabel,
}: {
  row: ResponseRow;
  num: Intl.NumberFormat;
  tons: Intl.NumberFormat;
  pctFmt: Intl.NumberFormat;
  noData: string;
  tonsLabel: (n: string) => string;
}) {
  const tone = occupancyTone(row.occupancy_pct);
  return (
    <tr className="group/row border-b border-[var(--hairline-2)] last:border-b-0 hover:bg-[var(--paper-2)] transition-colors">
      <td className="px-2.5 py-1.5 align-top">
        <div className="text-[13px] text-[var(--ink)] truncate">{row.municipality}</div>
        <div className="font-mono text-[9px] text-[var(--ink-3)]">
          {row.municipality_code} · {row.dept_name}
        </div>
        {/* Reserved line: the demo marker for the synthetic half of this row. */}
        <div className="h-[13px] opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 transition-opacity">
          <DemoBanner variant="inline" />
        </div>
      </td>
      <td className="px-2.5 py-1.5 align-top">
        <SeverityDot severity={row.severity} withLabel />
      </td>
      <Td>{row.people_affected == null ? <NoData label={noData} /> : num.format(row.people_affected) /* @traced-sim — fixture zone stats (demo reparto) */}</Td>
      <Td>
        {row.tons_delivered == null ? (
          <NoData label={noData} />
        ) : (
          tonsLabel(tons.format(row.tons_delivered)) /* @traced-sim — synthetic logistics/shelter fixture (demo data) */
        )}
      </Td>
      <Td>
        {row.tons_pending == null ? (
          <NoData label={noData} />
        ) : (
          tonsLabel(tons.format(row.tons_pending)) /* @traced-sim — synthetic logistics/shelter fixture (demo data) */
        )}
      </Td>
      <Td>{row.capacity == null ? <NoData label={noData} /> : num.format(row.shelters) /* @traced-sim — synthetic logistics/shelter fixture (demo data) */}</Td>
      <Td>
        {row.occupancy_pct == null ? (
          <NoData label={noData} />
        ) : (
          <span
            style={{
              color: tone === "bad" ? "var(--bad)" : tone === "warn" ? "var(--warn)" : undefined,
            }}
          >
            {pctFmt.format(row.occupancy_pct) /* @traced-sim — synthetic logistics/shelter fixture (demo data) */}
          </span>
        )}
      </Td>
    </tr>
  );
}

function Th({
  children,
  align = "left",
  synthetic,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
  synthetic?: boolean;
}) {
  return (
    <th
      scope="col"
      className={`px-2.5 py-2 text-[9px] uppercase tracking-wider font-mono font-normal ${
        synthetic ? "text-[var(--warn)]" : "text-[var(--ink-3)]"
      } ${align === "right" ? "text-right" : "text-left"}`}
    >
      {children}
    </th>
  );
}

function Td({ children }: { children: React.ReactNode }) {
  return (
    <td className="px-2.5 py-1.5 align-top text-right font-mono text-[11px] text-[var(--ink)] tabular-nums">
      {children}
    </td>
  );
}

function NoData({ label }: { label: string }) {
  return <span className="text-[var(--warn)]">{label}</span>;
}
