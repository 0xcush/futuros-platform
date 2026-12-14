import { useMemo, useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import type { AffectedZone, AidShipment, Shelter } from "@/types/colombia";
import { SeverityDot } from "@/components/colombia/shared/SeverityDot";
import { MiniBar, Pill, useNum } from "./ui";
import { GAP_PARAMS, needsGap, roundTons } from "./lib/logistics";

const PREVIEW_ROWS = 12;

/**
 * Where the aid is short — the board that decides the next dispatch.
 *
 * The formula is printed above the table on purpose. A ranking that a mayor
 * cannot reproduce is a ranking a mayor will not accept, and «la ayuda va donde
 * dicen los datos» only means something if the data's rule is on screen next to
 * the ranking it produced.
 */
export function NeedsMatchBoard({
  zones,
  shelters,
  shipments,
}: {
  zones: AffectedZone[];
  shelters: Shelter[];
  shipments: AidShipment[];
}) {
  const t = useT();
  const num = useNum();
  const [expanded, setExpanded] = useState(false);

  const rows = useMemo(() => needsGap(zones, shelters, shipments), [zones, shelters, shipments]);
  // Municipalities without a people_affected figure have no need denominator:
  // needsGap() excludes them from the ranking so they never read as zero-need /
  // fully served. They still belong on the board — as explicit "sin datos"
  // rows, unranked and unscored, rather than silently absent.
  const unscored = useMemo(
    () =>
      zones.filter(
        (z) => z.municipality_code && z.municipality && z.stats?.people_affected == null,
      ),
    [zones],
  );
  const visible = expanded ? rows : rows.slice(0, PREVIEW_ROWS);
  const maxGap = rows.length ? rows[0].gap_tons : 1;

  return (
    <div>
      <div className="border border-[var(--hairline)] rounded-[2px] bg-[var(--bg-soft)] px-4 py-3">
        <div className="kicker text-[var(--ink-3)]">{t("colombia.logistica.gap.formula_kicker")}</div>
        <pre className="font-mono text-[11px] text-[var(--ink)] mt-1.5 whitespace-pre-wrap leading-relaxed">
{`necesidad_t = (personas_afectadas × ${GAP_PARAMS.kg_per_affected_person} kg + personas_albergadas × ${GAP_PARAMS.kg_per_sheltered_person} kg) / 1000
entregado_t = Σ toneladas de envíos con estado "entregado"
brecha_t    = max(0, necesidad_t − entregado_t)
cobertura   = entregado_t / necesidad_t`}
        </pre>
        <p className="text-xs text-[var(--ink-2)] mt-2 leading-relaxed max-w-[78ch]">
          {t("colombia.logistica.gap.formula_note")}
        </p>
      </div>

      <div className="mt-3 border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--hairline)]">
              {[
                "colombia.logistica.gap.col_municipality",
                "colombia.logistica.gap.col_people",
                "colombia.logistica.gap.col_sheltered",
                "colombia.logistica.gap.col_need",
                "colombia.logistica.gap.col_delivered",
                "colombia.logistica.gap.col_transit",
                "colombia.logistica.gap.col_coverage",
                "colombia.logistica.gap.col_gap",
              ].map((key, i) => (
                <th
                  key={key}
                  className={`text-[9px] uppercase tracking-wider font-mono text-[var(--ink-3)] font-normal px-2.5 py-2 ${
                    i === 0 ? "text-left" : "text-right"
                  }`}
                >
                  {t(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--hairline-2)]">
            {visible.map((r) => (
              <tr key={`${r.dept_code}-${r.municipality}`} className="hover:bg-[var(--paper-2)] transition-colors">
                <td className="px-2.5 py-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <SeverityDot severity={r.severity} />
                    <span className="text-[13px] text-[var(--ink)] truncate">{r.municipality}</span>
                    <span className="font-mono text-[9px] text-[var(--ink-3)] truncate">{r.dept_name}</span>
                    {!r.has_shipments && (
                      <span className="font-mono text-[9px] text-[var(--warn)] shrink-0">
                        {t("colombia.logistica.gap.no_shipments")}
                      </span>
                    )}
                  </div>
                </td>
                <Num>{num(r.people_affected)}</Num>
                <Num>{num(r.sheltered)}</Num>
                <Num>{num(roundTons(r.need_tons), 1)}</Num>
                <Num>{num(roundTons(r.delivered_tons), 1)}</Num>
                <Num>{r.in_transit_tons > 0 ? num(roundTons(r.in_transit_tons), 1) : "—"}</Num>
                <td className="px-2.5 py-2 w-[110px]">
                  {r.coverage == null ? (
                    <span className="font-mono text-[10px] text-[var(--warn)]">
                      {t("colombia.logistica.gap.no_data")}
                    </span>
                  ) : (
                    <>
                      <div className="font-mono text-[10px] text-[var(--ink-2)] tabular-nums text-right">
                        {num(r.coverage * 100, 1)}%
                      </div>
                      <MiniBar
                        pct={r.coverage * 100}
                        tone={r.coverage >= 0.75 ? "good" : r.coverage >= 0.25 ? "warn" : "bad"}
                      />
                    </>
                  )}
                </td>
                <td className="px-2.5 py-2 w-[120px]">
                  <div className="font-mono text-[11px] text-[var(--ink)] tabular-nums text-right">
                    {num(roundTons(r.gap_tons), 1)} t
                  </div>
                  <MiniBar pct={maxGap > 0 ? (r.gap_tons / maxGap) * 100 : 0} tone="bad" />
                </td>
              </tr>
            ))}
            {unscored.map((z) => (
              <tr
                key={`${z.dept_code}-${z.municipality}`}
                className="hover:bg-[var(--paper-2)] transition-colors"
              >
                <td className="px-2.5 py-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <SeverityDot severity={z.severity} />
                    <span className="text-[13px] text-[var(--ink)] truncate">{z.municipality}</span>
                    <span className="font-mono text-[9px] text-[var(--ink-3)] truncate">{z.dept_name}</span>
                  </div>
                </td>
                <td colSpan={7} className="px-2.5 py-2 font-mono text-[10px] text-[var(--warn)] text-right">
                  {t("colombia.logistica.gap.no_data")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {rows.length > PREVIEW_ROWS && (
        <div className="mt-2">
          <Pill active={false} onClick={() => setExpanded((v) => !v)}>
            {expanded
              ? t("colombia.logistica.gap.show_less")
              : t("colombia.logistica.gap.show_all", { count: num(rows.length) })}
          </Pill>
        </div>
      )}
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
