import { useMemo } from "react";
import { useT } from "@/i18n/I18nProvider";
import type { AidShipment } from "@/types/colombia";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import { MiniBar, useNum } from "./ui";
import { partnerLedger, roundTons } from "./lib/logistics";

/**
 * The recognition wall the private sector asks for, built as a ledger.
 *
 * Which companies are in the operation and what each one contributes is real —
 * the First Lady named them in the 2026-08-12 address. How many tons each one
 * moved is demo data, so the tonnage column wears the demo label and the
 * company column does not.
 */
export function PartnerLedger({ shipments }: { shipments: AidShipment[] }) {
  const t = useT();
  const num = useNum();
  const rows = useMemo(() => partnerLedger(shipments), [shipments]);
  const maxTons = rows.length ? Math.max(...rows.map((r) => r.tons), 1) : 1;

  return (
    <div>
      <div className="kicker text-[var(--ink-3)] flex items-center gap-2">
        {t("colombia.logistica.partners.kicker")}
        <DemoBanner variant="inline" />
      </div>
      <div className="mt-2 border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--hairline)]">
              {[
                ["colombia.logistica.partners.col_partner", "text-left"],
                ["colombia.logistica.partners.col_kind", "text-left"],
                ["colombia.logistica.partners.col_shipments", "text-right"],
                ["colombia.logistica.partners.col_delivered", "text-right"],
                ["colombia.logistica.partners.col_tons", "text-right"],
                ["colombia.logistica.partners.col_units", "text-right"],
                ["colombia.logistica.partners.col_destinations", "text-right"],
                ["colombia.logistica.partners.col_share", "text-left"],
              ].map(([key, align]) => (
                <th
                  key={key}
                  className={`text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] font-normal px-2.5 py-2 ${align}`}
                >
                  {t(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--hairline-2)]">
            {rows.map((r) => (
              <tr key={r.partner} className="hover:bg-[var(--paper-2)] transition-colors">
                <td className="px-2.5 py-2 text-[13px] text-[var(--ink)] whitespace-nowrap">{r.partner}</td>
                <td className="px-2.5 py-2">
                  <span className="px-2 py-0.5 text-[10px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] whitespace-nowrap">
                    {t(`colombia.logistica.partner_kind.${r.kind}`)}
                  </span>
                </td>
                <Num>{num(r.shipments)}</Num>
                <Num>{num(r.delivered)}</Num>
                {/* A partner that only moved units never moved zero tonnes;
                    it moved none, and a printed 0 reads as the former. */}
                <Num>{r.tons > 0 ? num(roundTons(r.tons), 1) : "—"}</Num>
                <Num>{r.units > 0 ? num(r.units) : "—"}</Num>
                <Num>{num(r.destinations)}</Num>
                <td className="px-2.5 py-2 w-[140px]">
                  <MiniBar pct={(r.tons / maxTons) * 100} />
                  <div className="font-mono text-[9px] text-[var(--ink-3)] mt-1 truncate">
                    {r.categories.map((c) => t(`colombia.logistica.cat.${c}`)).join(" · ")}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Num({ children }: { children: React.ReactNode }) {
  return (
    <td className="px-2.5 py-2 font-mono text-[11px] text-[var(--ink-2)] tabular-nums text-right whitespace-nowrap">
      {children}
    </td>
  );
}
