import { useMemo, useState } from "react";
import type { FondoLedgerEntry, ReconstructionProject } from "@/types/colombia";
import { COLOMBIA_DEPT_NAMES } from "@/types/colombia";
import { useT } from "@/i18n/I18nProvider";
import { CopAmount } from "@/components/colombia/shared/CopAmount";
import { Bar, Chip, CrossStreamLink, Pill } from "./ui";
import { disbursedByProject, reconcileDisbursed } from "./totals";

/**
 * Where the disbursed money landed, project by project.
 *
 * The table shows financial execution and physical progress side by side
 * because the gap between them is the earliest signal of a work in trouble —
 * money out ahead of concrete poured. The risk engine formalizes that;
 * here it is simply visible, and the row links through to the full works file.
 *
 * The reconciliation line at the top is not decoration: the ledger and the
 * project registry are two books, and a fund that only shows the friendlier one
 * is doing accounting, not transparency.
 */
export function ProjectAllocation({
  entries,
  projects,
}: {
  entries: FondoLedgerEntry[];
  projects: ReconstructionProject[];
}) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);

  const funded = useMemo(() => {
    const byProject = disbursedByProject(entries);
    return projects
      .filter((p) => byProject.has(p.project_id))
      .map((p) => ({ project: p, disbursed_ledger: byProject.get(p.project_id) ?? 0 }))
      .sort((a, b) => b.disbursed_ledger - a.disbursed_ledger);
  }, [entries, projects]);

  const reconciliation = useMemo(
    () => reconcileDisbursed(entries, projects),
    [entries, projects],
  );

  const shown = showAll ? funded : funded.slice(0, 12);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Chip>{t("colombia.fondo.projects.count", { n: String(funded.length) })}</Chip>
        <Chip tone={reconciliation.matches ? "good" : "warn"}>
          {reconciliation.matches
            ? t("colombia.fondo.projects.reconcile_ok")
            : t("colombia.fondo.projects.reconcile_delta")}
        </Chip>
        <span className="font-mono text-[10px] text-[var(--ink-3)]">
          {t("colombia.fondo.projects.reconcile_detail")}
        </span>
        <CopAmount cop={Math.abs(reconciliation.delta_cop)} size="xs" mode="exact" />
      </div>

      <div className="mt-3 overflow-x-auto border border-[var(--hairline)] rounded-[2px]">
        <table className="w-full min-w-[820px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--hairline)] bg-[var(--bg-soft)] text-left font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">
              <th className="px-3 py-1.5 font-normal">{t("colombia.fondo.projects.col_name")}</th>
              <th className="px-3 py-1.5 font-normal">{t("colombia.fondo.projects.col_sector")}</th>
              <th className="px-3 py-1.5 font-normal">{t("colombia.fondo.projects.col_status")}</th>
              <th className="px-3 py-1.5 text-right font-normal">
                {t("colombia.fondo.projects.col_budget")}
              </th>
              <th className="px-3 py-1.5 text-right font-normal">
                {t("colombia.fondo.projects.col_disbursed")}
              </th>
              <th className="px-3 py-1.5 font-normal">
                {t("colombia.fondo.projects.col_progress")}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ project, disbursed_ledger }) => {
              const financialPct = project.budget_cop
                ? Math.min(100, (disbursed_ledger / project.budget_cop) * 100)
                : 0;
              const ahead = financialPct - project.physical_progress_pct;
              return (
                <tr
                  key={project.project_id}
                  className="border-b border-[var(--hairline-2)] transition-colors hover:bg-[var(--paper-2)]"
                >
                  <td className="px-3 py-2">
                    <CrossStreamLink
                      to={`/colombia/reconstruccion/${project.project_id}`}
                      className="text-[12px] text-[var(--ink)] hover:text-[var(--accent)]"
                    >
                      {project.name}
                    </CrossStreamLink>
                    <div className="mt-0.5 font-mono text-[9px] text-[var(--ink-3)]">
                      {project.project_id} · {COLOMBIA_DEPT_NAMES[project.dept_code]}
                      {project.municipality ? ` · ${project.municipality}` : ""}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-2)]">
                    {t(`colombia.fondo.sector.${project.sector}`)}
                  </td>
                  <td className="px-3 py-2 font-mono text-[10px] text-[var(--ink-2)]">
                    {t(`colombia.fondo.status.${project.status}`)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <CopAmount cop={project.budget_cop} size="xs" />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <CopAmount cop={disbursed_ledger} size="xs" />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <div className="w-full max-w-[120px]">
                        <Bar pct={project.physical_progress_pct} tone="seq" />
                      </div>
                      <span className="font-mono text-[10px] tabular-nums text-[var(--ink-2)]">
                        {project.physical_progress_pct}%
                      </span>
                      {ahead > 25 && (
                        <span
                          className="font-mono text-[9px] text-[var(--warn)]"
                          title={t("colombia.fondo.projects.ahead_hint")}
                        >
                          ▲{ahead.toFixed(0)}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[9px] text-[var(--ink-3)]">
                      {t("colombia.fondo.projects.financial_pct", { pct: financialPct.toFixed(0) })}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {funded.length > 12 && (
        <div className="mt-2">
          <Pill onClick={() => setShowAll((v) => !v)}>
            {showAll
              ? t("colombia.fondo.projects.show_less")
              : t("colombia.fondo.projects.show_all", { n: String(funded.length) })}
          </Pill>
        </div>
      )}
    </div>
  );
}
