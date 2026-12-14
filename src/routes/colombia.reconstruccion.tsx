import { useMemo, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import {
  latestReport,
  useReconstructionProjects,
  useSituationReports,
} from "@/components/colombia/shared/useColombiaData";
import { SectorScoreboard } from "@/components/colombia/obras/SectorScoreboard";
import { StatusStrip } from "@/components/colombia/obras/StatusStrip";
import { ProjectFilters } from "@/components/colombia/obras/ProjectFilters";
import { ProjectTable } from "@/components/colombia/obras/ProjectTable";
import { FlagsBoard } from "@/components/colombia/obras/FlagsBoard";
import { SatellitePanel } from "@/components/colombia/obras/satellite/SatellitePanel";
import { useObrasCitations } from "@/components/colombia/obras/useObrasCitations";
import { buildScoreboard, scoreboardTotals, statusDistribution } from "@/components/colombia/obras/scoreboard";
import { evaluatePortfolio } from "@/components/colombia/obras/risk-rules";
import { EMPTY_FILTERS, applyProjectFilters } from "@/components/colombia/obras/filters";

/**
 * /colombia/reconstruccion — the public works tracker for the Fondo Milagro.
 *
 * The reconstruction bill is enumerated and enormous: 11.347 destroyed homes,
 * 1.819 damaged school sites, 179 health centres, 203 roads. It will be spent
 * under *urgencia manifiesta*, the emergency contracting regime that has
 * historically been where Colombian disaster money leaks. The President promised
 * every peso would be exposed. This page is what that promise looks like when
 * it is built rather than announced.
 *
 * Reading order is the argument:
 *
 *   1. the **gap** — official damage against the works that exist, in the two
 *      different units they are honestly counted in;
 *   2. the **pipeline** — every work, filterable, with money and physical
 *      progress side by side;
 *   3. the **flags** — what the risk engine found, with the arithmetic shown.
 *
 * The flags board reads the whole portfolio, never the filtered subset: an
 * oversight surface that hides a critical finding behind an unselected filter
 * has failed at its only job.
 */
export function ColombiaReconstruccionPage() {
  const t = useT();
  useObrasCitations();

  const projectsQ = useReconstructionProjects();
  const reportsQ = useSituationReports();
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  const projects = useMemo(() => projectsQ.data?.projects ?? [], [projectsQ.data]);
  const figures = latestReport(reportsQ.data?.reports)?.figures;

  const { byProject, all: allFlags } = useMemo(() => evaluatePortfolio(projects), [projects]);

  const rows = useMemo(() => buildScoreboard(projects, figures), [projects, figures]);
  const totals = useMemo(() => scoreboardTotals(rows), [rows]);

  const filtered = useMemo(
    () => applyProjectFilters(projects, filters, byProject),
    [projects, filters, byProject],
  );
  const distribution = useMemo(() => statusDistribution(filtered), [filtered]);

  const nameFor = useMemo(() => {
    const index = new Map(projects.map((p) => [p.project_id, p.name]));
    return (id: string) => index.get(id);
  }, [projects]);

  return (
    <PageShell crumb={t("colombia-f.crumb")} width="wide">
      <header className="mb-6">
        <div className="kicker">{t("colombia-f.kicker")}</div>
        <h1 className="mt-1 text-xl font-medium tracking-[-0.02em] text-[var(--ink)]">
          {t("colombia-f.title")}
        </h1>
        <p className="mt-2 text-sm text-[var(--ink-2)] leading-relaxed max-w-[68ch]">
          {t("colombia-f.intro")}
        </p>
      </header>

      <DemoBanner detail={t("colombia-f.demo_detail")} className="mb-6" />

      {projectsQ.isLoading ? (
        <p className="text-xs text-[var(--ink-3)]">{t("colombia-f.loading")}</p>
      ) : projectsQ.isError ? (
        <p className="text-xs text-[var(--bad)]">{t("colombia-f.error")}</p>
      ) : (
        <div className="flex flex-col gap-8">
          <SectorScoreboard rows={rows} totals={totals} hasOfficialFigures={Boolean(figures)} />

          <section>
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <h2 className="kicker">{t("colombia-f.pipeline.kicker")}</h2>
              <p className="text-[11px] text-[var(--ink-3)]">{t("colombia-f.pipeline.sort_note")}</p>
            </div>

            <div className="mt-2 flex flex-col gap-4">
              <ProjectFilters filters={filters} onChange={setFilters} />
              <StatusStrip distribution={distribution} total={filtered.length} />
              <ProjectTable projects={filtered} flagsByProject={byProject} />
            </div>
          </section>

          <FlagsBoard flags={allFlags} nameFor={nameFor} />
        </div>
      )}

      {/* Real data with its own loading state — independent of the demo portfolio above. */}
      <div className="mt-8">
        <SatellitePanel />
      </div>
    </PageShell>
  );
}
