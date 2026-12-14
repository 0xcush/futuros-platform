import { useMemo, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useLang, useT } from "@/i18n/I18nProvider";
import { COLOMBIA_DEPT_NAMES, type ReconstructionProject } from "@/types/colombia";
import { CopAmount } from "@/components/colombia/shared/CopAmount";
import type { ProjectRiskFlag } from "./risk-rules";
import { SEVERITY_ORDER, financialProgressPct } from "./risk-rules";
import { SEVERITY_COLOR, STATUS_COLOR, formatCount, formatPct, statusLabelKey } from "./labels";

const ROW_HEIGHT = 44;

/**
 * The project pipeline, every work in one scrollable table.
 *
 * Virtualized through `@tanstack/react-virtual`: 83 rows is comfortable today,
 * but the honest version of this portfolio has thousands — 11.347 destroyed
 * homes do not get rebuilt by 14 projects — and a table that degrades the day
 * the data gets real is a demo, not infrastructure. The row height is fixed so
 * the measurement is exact and the scrollbar never lies about length.
 *
 * Sorting is deliberately not user-controllable. Rows come in risk order
 * (gravest flag first, then progress), because the reader this table is built
 * for is looking for what is going wrong, not browsing an inventory.
 */
export function ProjectTable({
  projects,
  flagsByProject,
}: {
  projects: readonly ReconstructionProject[];
  flagsByProject: Map<string, ProjectRiskFlag[]>;
}) {
  const t = useT();
  const { lang } = useLang();
  const scrollRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => {
    const weight = (p: ReconstructionProject) => {
      const flags = flagsByProject.get(p.project_id);
      if (!flags?.length) return 9;
      return Math.min(...flags.map((f) => SEVERITY_ORDER[f.severity]));
    };
    return [...projects].sort(
      (a, b) =>
        weight(a) - weight(b) ||
        b.physical_progress_pct - a.physical_progress_pct ||
        a.project_id.localeCompare(b.project_id),
    );
  }, [projects, flagsByProject]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  if (!rows.length) {
    return (
      <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-8 text-center">
        <div className="kicker">{t("colombia-f.table.empty_kicker")}</div>
        <p className="mt-1.5 text-xs text-[var(--ink-3)]">{t("colombia-f.table.empty")}</p>
      </div>
    );
  }

  return (
    <div className="border border-[var(--hairline)] rounded-[2px]">
      <div className="overflow-x-auto">
        <div className="min-w-[880px]">
          <div
            className="grid items-center gap-2 px-2.5 py-2 border-b border-[var(--hairline)] bg-[var(--bg-soft)] font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]"
            style={{ gridTemplateColumns: COLUMNS }}
          >
            <span>{t("colombia-f.table.col_project")}</span>
            <span>{t("colombia-f.table.col_status")}</span>
            <span className="text-right">{t("colombia-f.table.col_budget")}</span>
            <span className="text-right">{t("colombia-f.table.col_committed")}</span>
            <span className="text-right">{t("colombia-f.table.col_disbursed")}</span>
            <span>{t("colombia-f.table.col_progress")}</span>
            <span>{t("colombia-f.table.col_contractor")}</span>
            <span className="text-right">{t("colombia-f.table.col_flags")}</span>
          </div>

          <div ref={scrollRef} className="max-h-[560px] overflow-y-auto">
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualizer.getVirtualItems().map((item) => {
                const p = rows[item.index];
                return (
                  <div
                    key={p.project_id}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: item.size,
                      transform: `translateY(${item.start}px)`,
                    }}
                  >
                    <ProjectRow p={p} flags={flagsByProject.get(p.project_id) ?? []} lang={lang} />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="px-2.5 py-1.5 border-t border-[var(--hairline)] font-mono text-[10px] text-[var(--ink-3)]">
        {t("colombia-f.table.count", { count: formatCount(rows.length, lang) }) /* @traced-sim — fixture reconstruction portfolio (demo data) */}
      </div>
    </div>
  );
}

const COLUMNS = "minmax(200px,1.6fr) 96px 96px 96px 96px 120px minmax(120px,1fr) 64px";

function ProjectRow({
  p,
  flags,
  lang,
}: {
  p: ReconstructionProject;
  flags: readonly ProjectRiskFlag[];
  lang: string;
}) {
  const t = useT();
  const financial = financialProgressPct(p);
  const worst = flags.length
    ? flags.reduce((a, b) => (SEVERITY_ORDER[a.severity] <= SEVERITY_ORDER[b.severity] ? a : b))
    : null;

  return (
    <Link
      to="/colombia/reconstruccion/$projectId"
      params={{ projectId: p.project_id }}
      className="grid items-center gap-2 px-2.5 h-[44px] border-b border-[var(--hairline-2)] hover:bg-[var(--paper-2)] transition-colors group"
      style={{ gridTemplateColumns: COLUMNS }}
    >
      <span className="min-w-0">
        <span className="block text-[13px] text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
          {p.name}
        </span>
        <span className="block font-mono text-[9px] text-[var(--ink-3)] truncate">
          {p.municipality ?? "—"} · {COLOMBIA_DEPT_NAMES[p.dept_code]}
        </span>
      </span>

      <span className="flex items-center gap-1.5 min-w-0">
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: STATUS_COLOR[p.status] }}
          aria-hidden
        />
        <span className="text-[11px] text-[var(--ink-2)] truncate">{t(statusLabelKey(p.status))}</span>
      </span>

      <span className="text-right">
        <CopAmount cop={p.budget_cop} size="xs" className="items-end" />
      </span>
      <span className="text-right">
        <CopAmount cop={p.committed_cop} size="xs" className="items-end" />
      </span>
      <span className="text-right">
        <CopAmount cop={p.disbursed_cop} size="xs" className="items-end" />
      </span>

      <span className="min-w-0">
        <ProgressPair physical={p.physical_progress_pct} financial={financial} lang={lang} />
      </span>

      <span className="text-[11px] text-[var(--ink-2)] truncate">
        {p.contractor ?? <span className="text-[var(--ink-3)]">—</span>}
      </span>

      <span className="text-right font-mono text-[10px] tabular-nums">
        {worst ? (
          <span style={{ color: SEVERITY_COLOR[worst.severity] }}>◆ {flags.length}</span>
        ) : (
          <span className="text-[var(--ink-3)]">·</span>
        )}
      </span>
    </Link>
  );
}

/**
 * Two stacked 3px bars: obra on top, plata below.
 *
 * Stacking them is the whole point — a reader scanning the column sees the two
 * bars diverge before reading a single number, which is exactly the pattern the
 * `avance_financiero_adelantado` rule formalises.
 */
function ProgressPair({
  physical,
  financial,
  lang,
}: {
  physical: number;
  financial: number;
  lang: string;
}) {
  const t = useT();
  return (
    <span className="flex items-center gap-1.5">
      <span className="flex-1 flex flex-col gap-0.5 min-w-[48px]">
        <span
          className="h-[3px] bg-[var(--hairline)] block"
          title={t("colombia-f.table.physical_title")}
        >
          <span
            className="h-full block"
            style={{ width: `${Math.min(100, physical)}%`, backgroundColor: "var(--toc-outcome)" }}
          />
        </span>
        <span
          className="h-[3px] bg-[var(--hairline)] block"
          title={t("colombia-f.table.financial_title")}
        >
          <span
            className="h-full block"
            style={{ width: `${Math.min(100, financial)}%`, backgroundColor: "var(--seq-6)" }}
          />
        </span>
      </span>
      <span className="font-mono text-[10px] text-[var(--ink-2)] tabular-nums shrink-0">
        {formatPct(physical, lang) /* @traced-sim — fixture reconstruction portfolio (demo data) */}%
      </span>
    </span>
  );
}
