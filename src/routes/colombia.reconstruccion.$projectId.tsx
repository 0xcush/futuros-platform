import { useMemo } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, useT } from "@/i18n/I18nProvider";
import { COLOMBIA_DEPT_NAMES } from "@/types/colombia";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import { useFondoLedger, useReconstructionProjects } from "@/components/colombia/shared/useColombiaData";
import { CitizenLens } from "@/components/colombia/obras/CitizenLens";
import { FinancialTrace } from "@/components/colombia/obras/FinancialTrace";
import { MilestoneTimeline } from "@/components/colombia/obras/MilestoneTimeline";
import { PhotoGrid } from "@/components/colombia/obras/PhotoGrid";
import { ProgressDivergenceChart } from "@/components/colombia/obras/ProgressDivergenceChart";
import { ReportInconsistency } from "@/components/colombia/obras/ReportInconsistency";
import { RiskFlagList } from "@/components/colombia/obras/RiskFlagList";
import { useObrasCitations } from "@/components/colombia/obras/useObrasCitations";
import { evaluatePortfolio } from "@/components/colombia/obras/risk-rules";
import { STATUS_COLOR, formatPct, sectorLabelKey, statusLabelKey } from "@/components/colombia/obras/labels";

/**
 * /colombia/reconstruccion/$projectId — one work, fully inspectable.
 *
 * The page is ordered for the citizen first and the auditor second: the plain
 * four-question box leads, then the money, then the risk flags, then the
 * evidence that is still missing. That ordering is a choice — a reviewer can
 * scroll, and someone arriving from a shared link about the school in their
 * neighbourhood usually cannot decode a committed-versus-disbursed split.
 *
 * The risk flags are recomputed here over the whole portfolio rather than read
 * off the record, because three of the five rules are cohort-relative: "atypical
 * budget" only means something against the sector, and a stored flag would go
 * stale the moment the portfolio changed around it.
 */
export function ColombiaProjectPage() {
  const t = useT();
  const { lang } = useLang();
  useObrasCitations();

  const { projectId } = useParams({ strict: false }) as { projectId: string };
  const projectsQ = useReconstructionProjects();
  const ledgerQ = useFondoLedger();

  const projects = useMemo(() => projectsQ.data?.projects ?? [], [projectsQ.data]);
  const project = useMemo(
    () => projects.find((p) => p.project_id === projectId),
    [projects, projectId],
  );

  const { byProject } = useMemo(() => evaluatePortfolio(projects), [projects]);
  const flags = project ? (byProject.get(project.project_id) ?? []) : [];

  const cohort = useMemo(
    () => (project ? projects.filter((p) => p.sector === project.sector) : []),
    [projects, project],
  );

  /** Fondo Milagro rows naming this work, newest first. */
  const entries = useMemo(() => {
    const all = ledgerQ.data?.entries ?? [];
    return all
      .filter((e) => e.project_id === projectId)
      .sort((a, b) => (a.ts < b.ts ? 1 : -1));
  }, [ledgerQ.data, projectId]);

  if (projectsQ.isLoading) {
    return (
      <PageShell crumb={t("colombia-f.crumb")} width="wide">
        <p className="text-xs text-[var(--ink-3)]">{t("colombia-f.loading")}</p>
      </PageShell>
    );
  }

  if (!project) {
    return (
      <PageShell crumb={t("colombia-f.crumb")} width="wide">
        <div className="kicker">{t("colombia-f.detail.not_found_kicker")}</div>
        <p className="mt-1.5 text-sm text-[var(--ink-2)]">
          {t("colombia-f.detail.not_found", { id: projectId })}
        </p>
        <Link
          to="/colombia/reconstruccion"
          className="mt-3 inline-block px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]"
        >
          {t("colombia-f.detail.back")}
        </Link>
      </PageShell>
    );
  }

  return (
    <PageShell crumb={t("colombia-f.crumb")} width="wide">
      <nav className="kicker mb-4">
        <Link
          to="/colombia/reconstruccion"
          className="text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
        >
          ← {t("colombia-f.detail.back")}
        </Link>
      </nav>

      <header className="mb-5">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: STATUS_COLOR[project.status] }}
            aria-hidden
          />
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-2)]">
            {t(statusLabelKey(project.status))}
          </span>
          <span className="w-px h-3 bg-[var(--hairline)]" />
          <span className="font-mono text-[10px] text-[var(--ink-3)]">
            {t(sectorLabelKey(project.sector))}
          </span>
          <span className="w-px h-3 bg-[var(--hairline)]" />
          <span className="font-mono text-[10px] text-[var(--ink-3)]">{project.project_id}</span>
        </div>

        <h1 className="mt-1.5 text-xl font-medium tracking-[-0.02em] text-[var(--ink)]">
          {project.name}
        </h1>
        <p className="mt-1 text-xs text-[var(--ink-2)]">
          {project.municipality ?? "—"} · {COLOMBIA_DEPT_NAMES[project.dept_code]} ·{" "}
          {t("colombia-f.detail.physical", {
            pct: formatPct(project.physical_progress_pct, lang), // @traced-sim — fixture reconstruction portfolio (demo data)
          })}
        </p>
      </header>

      <DemoBanner detail={t("colombia-f.demo_detail")} className="mb-5" />

      <div className="flex flex-col gap-8">
        <CitizenLens project={project} />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <FinancialTrace
            project={project}
            entries={entries}
            ledgerLoading={ledgerQ.isLoading}
          />
          <MilestoneTimeline project={project} />
        </div>

        <ProgressDivergenceChart project={project} cohort={cohort} />

        <section>
          <h2 className="kicker">{t("colombia-f.detail.flags_kicker")}</h2>
          <div className="mt-2">
            <RiskFlagList flags={flags} emptyLabel={t("colombia-f.detail.flags_empty")} />
          </div>
        </section>

        <PhotoGrid project={project} />

        <section>
          <h2 className="kicker">{t("colombia-f.report.section_kicker")}</h2>
          <div className="mt-2">
            <ReportInconsistency project={project} />
          </div>
        </section>
      </div>
    </PageShell>
  );
}
