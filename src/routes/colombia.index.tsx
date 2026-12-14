import { useEffect, useMemo } from "react";
import { TopNav } from "@/components/TopNav";
import { useCitations } from "@/components/citations/CitationDrawer";
import {
  useAffectedZones,
  useAidShipments,
  useColombiaCitations,
  usePromises,
  useShelters,
  useSituationReports,
} from "@/components/colombia/shared/useColombiaData";
import { DeptMap } from "@/components/colombia/sala/DeptMap";
import { KpiWall } from "@/components/colombia/sala/KpiWall";
import { MunicipalityPanel } from "@/components/colombia/sala/MunicipalityPanel";
import { PromiseTracker } from "@/components/colombia/sala/PromiseTracker";
import { ReportTimeline } from "@/components/colombia/sala/ReportTimeline";
import { ResponsePanel } from "@/components/colombia/sala/ResponsePanel";
import { SurfaceGrid } from "@/components/colombia/sala/SurfaceGrid";
import { IntensityTable } from "@/components/colombia/sala/seismic/IntensityTable";
import { SeismicSection } from "@/components/colombia/sala/seismic/SeismicSection";
import { newestReport, reportBefore, sortReports } from "@/components/colombia/sala/kpi-model";
import { useSalaUrlState } from "@/components/colombia/sala/useSalaUrlState";
import { useT } from "@/i18n/I18nProvider";
import type { Citation } from "@/types/parameter";
import type { ColombiaCitation } from "@/types/colombia";

/**
 * /colombia — the Sala de Crisis command center.
 *
 * One screen answering the four questions a crisis cabinet opens the morning
 * with: what is the situation, where is it worst, what was promised, and is the
 * response keeping pace. Two panes like /atlas — the map anchors on the left,
 * the dossier scrolls on the right.
 *
 * This surface carries no DemoBanner of its own: every aggregate on it is an
 * official figure with a citation. The one place synthetic data reaches the page
 * is the aid and shelter columns of the response strip, and those columns label
 * themselves.
 */
export function ColombiaSalaPage() {
  const t = useT();
  const reports = useSituationReports();
  const zones = useAffectedZones();
  const shipments = useAidShipments();
  const shelters = useShelters();
  const promises = usePromises();
  const citations = useColombiaCitations();

  // Register the Colombia citation records so every <Traced/> chip on this page
  // resolves to the real publisher, title and link instead of the source
  // registry's synthetic reconstruction from the id.
  const { registerCitations } = useCitations();
  useEffect(() => {
    if (citations.data?.citations) {
      registerCitations(citations.data.citations.map(toPlatformCitation));
    }
  }, [citations.data, registerCitations]);

  const { dept, reportId, selectDept, selectReport } = useSalaUrlState();

  const sorted = useMemo(() => sortReports(reports.data?.reports ?? []), [reports.data]);
  const selected =
    sorted.find((r) => r.report_id === reportId) ?? newestReport(sorted) ?? undefined;
  const previous = reportBefore(sorted, selected?.report_id);

  return (
    <div className="flex flex-col md:h-[100svh] md:overflow-hidden">
      <TopNav crumb={<span className="kicker text-[var(--ink-2)]">{t("colombia-a.crumb")}</span>} />

      <main className="flex-1 flex flex-col md:flex-row min-h-0">
        <section className="md:w-[38%] md:max-w-[38%] shrink-0 border-b md:border-b-0 md:border-r border-[var(--hairline)] md:overflow-y-auto px-4 sm:px-5 py-4">
          <header>
            <div className="kicker text-[var(--accent)]">{t("colombia-a.kicker")}</div>
            <h1 className="text-xl text-[var(--ink)] font-medium tracking-tight mt-1">
              {t("colombia-a.title")}
            </h1>
            <p className="mt-2 text-xs text-[var(--ink-2)] leading-relaxed">
              {t("colombia-a.lede")}
            </p>
          </header>

          <div className="mt-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="kicker text-[var(--accent)]">{t("colombia-a.map.title")}</h2>
              <span className="font-mono text-[10px] text-[var(--ink-3)]">
                {t("colombia-a.map.hint")}
              </span>
            </div>
            <div className="mt-2">
              <DeptMap zones={zones.data?.zones} selected={dept} onSelect={selectDept} />
            </div>
          </div>

          <div className="mt-4">
            <MunicipalityPanel
              zones={zones.data?.zones}
              deptCode={dept}
              onSelect={selectDept}
            />
          </div>

          <div className="mt-4">
            <IntensityTable />
          </div>
        </section>

        <section className="flex-1 min-h-0 min-w-0 md:overflow-y-auto px-4 sm:px-5 py-4 pb-24 md:pb-8">
          {reports.isError ? (
            <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-3">
              <div className="kicker text-[var(--warn)]">{t("colombia-a.error")}</div>
              <button
                type="button"
                onClick={() => void reports.refetch()}
                className="mt-2 px-2 py-0.5 text-[11px] font-mono rounded-[2px] border border-[var(--hairline)] text-[var(--ink-2)] hover:border-[var(--accent)]/40 hover:text-[var(--ink)] transition-colors"
              >
                {t("colombia-a.retry")}
              </button>
            </div>
          ) : !selected ? (
            <div className="kicker text-[var(--ink-3)]">{t("colombia-a.loading")}</div>
          ) : (
            <div className="flex flex-col gap-6">
              <ReportTimeline
                reports={sorted}
                selectedId={selected.report_id}
                onSelect={(id) =>
                  selectReport(id === newestReport(sorted)?.report_id ? null : id)
                }
              />
              <KpiWall report={selected} previous={previous} />
              {promises.data && <PromiseTracker promises={promises.data.promises} />}
              <ResponsePanel
                zones={zones.data?.zones}
                shipments={shipments.data?.shipments}
                shelters={shelters.data?.shelters}
                deptCode={dept}
              />
              <SeismicSection />
              <SurfaceGrid latest={newestReport(sorted)} />
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

/** The Colombia citation record in the shape the platform's registry speaks. */
function toPlatformCitation(c: ColombiaCitation): Citation {
  return {
    id: c.id,
    source: c.source,
    title: c.title,
    url: c.url,
    year: c.year,
    retrieved_at: c.retrieved_at,
    notes: c.note,
  };
}
