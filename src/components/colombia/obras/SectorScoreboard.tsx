import { useLang, useT } from "@/i18n/I18nProvider";
import { Traced } from "@/components/Traced";
import { CopAmount } from "@/components/colombia/shared/CopAmount";
import type { SectorRow, ScoreboardTotals } from "./scoreboard";
import {
  STATUS_COLOR,
  UNGRD_CITATION,
  formatCount,
  formatPct,
  sectorLabelKey,
  sectorUnitKey,
} from "./labels";

/**
 * The sector scoreboard — need on the left, portfolio on the right, and the
 * distance between them left in plain sight.
 *
 * The temptation on a page like this is a single reassuring percentage. There
 * isn't one to give: 1.819 damaged school sites and 18 identified works are
 * counted in different units, and any ratio between them would be a number the
 * platform invented. So the board reports both columns, prints the shortfall as
 * a count rather than a share, and confines its only progress bar to a claim it
 * can defend — how far the identified works themselves have travelled.
 *
 * Every figure in the need column is real and carries the UNGRD citation. Every
 * figure in the portfolio columns is synthetic and carries none, which is why
 * the page mounts a DemoBanner above this component.
 */
export function SectorScoreboard({
  rows,
  totals,
  hasOfficialFigures,
}: {
  rows: readonly SectorRow[];
  totals: ScoreboardTotals;
  /** False until the situation report loads — the need column stays blank, never zero. */
  hasOfficialFigures: boolean;
}) {
  const t = useT();
  const { lang } = useLang();

  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="kicker">{t("colombia-f.scoreboard.kicker")}</h2>
        <p className="text-[11px] text-[var(--ink-3)]">{t("colombia-f.scoreboard.units_note")}</p>
      </div>

      <div className="mt-2 border border-[var(--hairline)] rounded-[2px] overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--hairline)]">
              <Th align="left">{t("colombia-f.scoreboard.col_sector")}</Th>
              <Th>{t("colombia-f.scoreboard.col_need")}</Th>
              <Th>{t("colombia-f.scoreboard.col_identified")}</Th>
              <Th>{t("colombia-f.scoreboard.col_execution")}</Th>
              <Th>{t("colombia-f.scoreboard.col_delivered")}</Th>
              <Th align="left">{t("colombia-f.scoreboard.col_stage")}</Th>
              <Th>{t("colombia-f.scoreboard.col_budget")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.sector}
                className="border-b border-[var(--hairline-2)] last:border-b-0 hover:bg-[var(--paper-2)] transition-colors"
              >
                <td className="px-2.5 py-2 text-[13px] text-[var(--ink)] whitespace-nowrap">
                  {t(sectorLabelKey(r.sector))}
                  <span className="ml-1.5 font-mono text-[9px] text-[var(--ink-3)]">
                    {t(sectorUnitKey(r.sector))}
                  </span>
                </td>

                <td className="px-2.5 py-2 text-right font-mono text-xs tabular-nums text-[var(--ink)]">
                  {hasOfficialFigures ? (
                    <Traced
                      value={r.need}
                      display={formatCount(r.need, lang)}
                      cite={UNGRD_CITATION}
                      year={2026}
                    />
                  ) : (
                    <span className="text-[var(--ink-3)]">—</span>
                  )}
                </td>

                <td className="px-2.5 py-2 text-right font-mono text-xs tabular-nums text-[var(--ink)]">
                  {formatCount(r.identified, lang) /* @traced-sim — synthetic works portfolio (demo data) */}
                </td>
                <td className="px-2.5 py-2 text-right font-mono text-xs tabular-nums text-[var(--ink-2)]">
                  {formatCount(r.inExecution, lang) /* @traced-sim — synthetic works portfolio (demo data) */}
                </td>
                <td className="px-2.5 py-2 text-right font-mono text-xs tabular-nums text-[var(--ink-2)]">
                  {formatCount(r.delivered, lang) /* @traced-sim — synthetic works portfolio (demo data) */}
                </td>

                <td className="px-2.5 py-2">
                  <StageBar row={r} />
                </td>

                <td className="px-2.5 py-2 text-right">
                  <CopAmount cop={r.budget_cop} className="items-end" />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-[var(--hairline)] bg-[var(--bg-soft)]">
              <td className="px-2.5 py-2 kicker text-[var(--ink-2)]">
                {t("colombia-f.scoreboard.total")}
              </td>
              <td className="px-2.5 py-2 text-right font-mono text-xs tabular-nums text-[var(--ink)]">
                {hasOfficialFigures ? formatCount(totals.need, lang) : "—" /* @traced-axis — sum of the adjacently cited UNGRD need figures */}
              </td>
              <td className="px-2.5 py-2 text-right font-mono text-xs tabular-nums text-[var(--ink)]">
                {formatCount(totals.identified, lang) /* @traced-sim — synthetic works portfolio (demo data) */}
              </td>
              <td className="px-2.5 py-2 text-right font-mono text-xs tabular-nums text-[var(--ink-2)]">
                {formatCount(totals.inExecution, lang) /* @traced-sim — synthetic works portfolio (demo data) */}
              </td>
              <td className="px-2.5 py-2 text-right font-mono text-xs tabular-nums text-[var(--ink-2)]">
                {formatCount(totals.delivered, lang) /* @traced-sim — synthetic works portfolio (demo data) */}
              </td>
              <td className="px-2.5 py-2" />
              <td className="px-2.5 py-2 text-right">
                <CopAmount cop={totals.budget_cop} className="items-end" />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {hasOfficialFigures && (
        <p className="mt-2 text-xs text-[var(--ink-2)] leading-relaxed max-w-[68ch]">
          {t("colombia-f.scoreboard.gap_note", {
            need: formatCount(totals.need, lang), // @traced-axis — sum of the adjacently cited UNGRD need figures
            identified: formatCount(totals.identified, lang), // @traced-sim — synthetic works portfolio (demo data)
          })}
        </p>
      )}
    </section>
  );
}

function Th({ children, align = "right" }: { children: React.ReactNode; align?: "left" | "right" }) {
  return (
    <th
      scope="col"
      className={`px-2.5 py-2 font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)] font-normal ${
        align === "left" ? "text-left" : "text-right"
      }`}
    >
      {children}
    </th>
  );
}

/**
 * Stage progress within the sector's own portfolio, segmented by pipeline stage.
 *
 * Read left to right it is a funnel: how the sector's works are distributed
 * across identificado → entregado. The filled share is what reached execution
 * or delivery, printed as a number next to the bar so the bar never has to be
 * measured by eye.
 */
function StageBar({ row }: { row: SectorRow }) {
  const t = useT();
  const { lang } = useLang();

  if (!row.identified) {
    return (
      <span className="font-mono text-[10px] text-[var(--ink-3)]">
        {t("colombia-f.scoreboard.no_projects")}
      </span>
    );
  }

  const segments = (
    [
      ["identificado", row.byStatus.identificado],
      ["estructuracion", row.byStatus.estructuracion],
      ["contratacion", row.byStatus.contratacion],
      ["ejecucion", row.byStatus.ejecucion],
      ["entregado", row.byStatus.entregado],
    ] as const
  ).filter(([, n]) => n > 0);

  return (
    <div className="flex items-center gap-2 min-w-[140px]">
      <div className="flex-1 flex h-1 gap-px bg-[var(--hairline)]" aria-hidden>
        {segments.map(([status, n]) => (
          <span
            key={status}
            style={{
              width: `${(n / row.identified) * 100}%`,
              backgroundColor: STATUS_COLOR[status],
            }}
          />
        ))}
      </div>
      <span className="font-mono text-[10px] text-[var(--ink-2)] tabular-nums shrink-0">
        {formatPct(row.stageCompletionPct, lang) /* @traced-sim — synthetic works portfolio (demo data) */}%
      </span>
    </div>
  );
}
