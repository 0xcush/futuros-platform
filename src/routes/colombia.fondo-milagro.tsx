import { useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Traced } from "@/components/Traced";
import { CiteRef } from "@/components/citations/CiteRef";
import { useT } from "@/i18n/I18nProvider";
import { useCitations } from "@/components/citations/CitationDrawer";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import {
  useColombiaCitations,
  useFondoLedger,
  usePromises,
  useReconstructionProjects,
} from "@/components/colombia/shared/useColombiaData";
import { HeroCounters } from "@/components/colombia/fondo/HeroCounters";
import { VerifyPanel } from "@/components/colombia/fondo/VerifyPanel";
import { FlowDiagram } from "@/components/colombia/fondo/FlowDiagram";
import {
  applyFilters,
  EMPTY_FILTERS,
  LedgerTable,
  type AmountBucket,
  type DirectionFilter,
  type LedgerFilters,
} from "@/components/colombia/fondo/LedgerTable";
import { ProjectAllocation } from "@/components/colombia/fondo/ProjectAllocation";
import { ContributePanel } from "@/components/colombia/fondo/ContributePanel";
import { OpenDataPanel } from "@/components/colombia/fondo/OpenDataPanel";
import { InternationalSection } from "@/components/colombia/fondo/international/InternationalSection";
import { computeTotals } from "@/components/colombia/fondo/totals";
import { CrossStreamLink, Section } from "@/components/colombia/fondo/ui";
import type { ChainResult } from "@/components/colombia/fondo/chain";
import type {
  ColombiaDeptCode,
  CounterpartyType,
  FondoLedgerFile,
  ReconstructionProject,
} from "@/types/colombia";

/**
 * /colombia/fondo-milagro — the Fondo Milagro's public book.
 *
 * The address announced a fund that would channel national and international
 * contributions into reconstruction. This page is the reference implementation
 * of the accountability half of that announcement: every contribution in, every
 * disbursement out, hash-chained, verifiable in the reader's own browser, and
 * downloadable in full.
 *
 * Honesty posture, stated once here and enforced by the components:
 *   • The fund's aggregate context (the emergency, the fiscal situation, what
 *     was promised) is REAL and carries a citation chip.
 *   • Every ledger row is SYNTHETIC — the fund does not legally exist yet, so no
 *     peso in this file has moved. The DemoBanner says so above the numbers, and
 *     the pledge form queues to localStorage instead of a payment rail.
 * The hash chain, by contrast, is genuinely real: those digests verify.
 */

const ADDRESS_CITE = "col-adle-alocucion-2026-08-12";

/** Search-param keys this surface round-trips, so a filtered view is shareable. */
const PARAM = {
  dir: "dir",
  type: "type",
  dept: "dept",
  amount: "amount",
  q: "q",
} as const;

function readFiltersFromUrl(): LedgerFilters {
  if (typeof window === "undefined") return EMPTY_FILTERS;
  const p = new URLSearchParams(window.location.search);
  const dir = p.get(PARAM.dir);
  const type = p.get(PARAM.type);
  const dept = p.get(PARAM.dept);
  const amount = p.get(PARAM.amount);
  return {
    direction: dir === "in" || dir === "out" ? (dir as DirectionFilter) : "all",
    type: (type as CounterpartyType | null) ?? "all",
    dept: (dept as ColombiaDeptCode | null) ?? "all",
    amount: (amount as AmountBucket | null) ?? "all",
    q: p.get(PARAM.q) ?? "",
  };
}

function writeFiltersToUrl(filters: LedgerFilters): void {
  if (typeof window === "undefined") return;
  const p = new URLSearchParams(window.location.search);
  const set = (key: string, value: string) => {
    if (value && value !== "all") p.set(key, value);
    else p.delete(key);
  };
  set(PARAM.dir, filters.direction);
  set(PARAM.type, filters.type);
  set(PARAM.dept, filters.dept);
  set(PARAM.amount, filters.amount);
  set(PARAM.q, filters.q);
  const qs = p.toString();
  window.history.replaceState(
    null,
    "",
    `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`,
  );
}

export function FondoMilagroPage() {
  const t = useT();
  const ledgerQuery = useFondoLedger();
  const projectsQuery = useReconstructionProjects();
  const citationsQuery = useColombiaCitations();
  const promisesQuery = usePromises();
  const { registerCitations } = useCitations();

  const [filters, setFilters] = useState<LedgerFilters>(readFiltersFromUrl);
  const [chain, setChain] = useState<ChainResult | null>(null);

  // Register the Colombia sources so the chips on this page resolve to the real
  // record (title, publisher, retrieval date) instead of a reconstruction.
  useEffect(() => {
    const cites = citationsQuery.data?.citations;
    if (!cites?.length) return;
    registerCitations(
      cites.map((c) => ({
        id: c.id,
        source: c.source,
        title: c.title,
        url: c.url,
        retrieved_at: c.retrieved_at,
        year: c.year,
        notes: c.note,
      })),
    );
  }, [citationsQuery.data, registerCitations]);

  const updateFilters = (next: LedgerFilters) => {
    setFilters(next);
    writeFiltersToUrl(next);
  };

  const ledgerFile = ledgerQuery.data;
  const entries = useMemo(() => ledgerFile?.entries ?? [], [ledgerFile]);
  const projects: ReconstructionProject[] = useMemo(
    () => projectsQuery.data?.projects ?? [],
    [projectsQuery.data],
  );
  const totals = useMemo(() => computeTotals(entries, projects), [entries, projects]);

  const projectDept = useMemo(() => {
    const map = new Map(projects.map((p) => [p.project_id, p.dept_code]));
    return (projectId: string | undefined) => (projectId ? map.get(projectId) : undefined);
  }, [projects]);
  const filteredEntries = useMemo(
    () => applyFilters(entries, filters, projectDept),
    [entries, filters, projectDept],
  );

  const fondoPromise = promisesQuery.data?.promises.find(
    (p) => p.promise_id === "fondo-milagro-creacion",
  );

  const loading = ledgerQuery.isLoading || projectsQuery.isLoading;
  const failed = ledgerQuery.isError || projectsQuery.isError;

  return (
    <PageShell crumb={t("colombia.fondo.crumb")} title={t("colombia.fondo.title")} width="full">
      <div className="mx-auto w-full max-w-[1320px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
          <div className="min-w-0">
            <p className="max-w-[68ch] text-base leading-relaxed text-[var(--ink-2)]">
              {t("colombia.fondo.lede")}
            </p>

            {fondoPromise && (
              <blockquote className="mt-4 max-w-[68ch] border-l-2 border-[var(--accent)] pl-3">
                <p className="text-sm leading-relaxed text-[var(--ink)]">
                  «{fondoPromise.quote_es}»
                </p>
                <footer className="mt-1 font-mono text-[9px] uppercase tracking-wider text-[var(--ink-3)]">
                  {t("colombia.fondo.quote_attribution")} ·{" "}
                  <Traced display={t("colombia.fondo.quote_date")} cite={ADDRESS_CITE} />
                </footer>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--ink-3)]">
                  {t("colombia.fondo.quote_provenance")}
                </p>
              </blockquote>
            )}
          </div>

          {/* Narrative cites the sentence itself (CiteRef underline), not a chip. */}
          <aside className="min-w-0 self-start border border-[var(--hairline)] rounded-[2px] bg-[var(--paper)] px-4 py-3">
            <div className="kicker">{t("colombia.fondo.context_kicker")}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-2)]">
              <CiteRef id={ADDRESS_CITE}>{t("colombia.fondo.fiscal_context")}</CiteRef>
            </p>
          </aside>
        </div>

        <div className="mt-5">
          <DemoBanner detail={t("colombia.fondo.demo_detail")} />
        </div>

        {loading && (
          <p className="mt-6 font-mono text-[11px] text-[var(--ink-3)]">
            {t("colombia.fondo.loading")}
          </p>
        )}
        {failed && (
          <p className="mt-6 font-mono text-[11px] text-[var(--bad)]">
            {t("colombia.fondo.load_error")}
          </p>
        )}

        {!loading && !failed && ledgerFile && (
          <>
            <div className="mt-6">
              <HeroCounters totals={totals} now={new Date()} chainOk={chain?.ok ?? null} />
            </div>

            <Section
              kicker={t("colombia.fondo.verify.kicker")}
              title={t("colombia.fondo.verify.title")}
              note={t("colombia.fondo.verify.note")}
            >
              <VerifyPanel entries={entries} onResult={setChain} />
            </Section>

            <Section
              kicker={t("colombia.fondo.flow.kicker")}
              title={t("colombia.fondo.flow.title")}
              note={t("colombia.fondo.flow.note")}
            >
              <FlowDiagram entries={entries} projects={projects} />
            </Section>

            <Section
              kicker={t("colombia.fondo.ledger.kicker")}
              title={t("colombia.fondo.ledger.title")}
              note={t("colombia.fondo.ledger.note")}
            >
              <LedgerTable
                entries={entries}
                projects={projects}
                filters={filters}
                onFilters={updateFilters}
              />
            </Section>

            <Section
              kicker={t("colombia.fondo.projects.kicker")}
              title={t("colombia.fondo.projects.title")}
              note={t("colombia.fondo.projects.note")}
            >
              <ProjectAllocation entries={entries} projects={projects} />
            </Section>

            <Section
              kicker={t("colombia.fondo.contribute.kicker")}
              title={t("colombia.fondo.contribute.title")}
              note={t("colombia.fondo.contribute.note")}
            >
              <ContributePanel />
            </Section>

            <Section
              kicker={t("colombia.fondo.open.kicker")}
              title={t("colombia.fondo.open.title")}
            >
              <OpenDataPanel
                file={ledgerFile as FondoLedgerFile}
                entries={entries}
                filteredEntries={filteredEntries}
              />
            </Section>

          </>
        )}

        {/* Real data, independent of the demo ledger above: international
            pledges render (and degrade) on their own data, so a fixture
            failure never hides the one cited-real section of the page. */}
        <InternationalSection />

        {!loading && !failed && ledgerFile && <SiblingSurfaces />}
      </div>
    </PageShell>
  );
}

/** Footer grid back into the rest of the crisis suite. */
function SiblingSurfaces() {
  const t = useT();
  const links: Array<{ to: string; key: string }> = [
    { to: "/colombia", key: "sala" },
    { to: "/colombia/reconstruccion", key: "reconstruccion" },
    { to: "/colombia/registro", key: "registro" },
    { to: "/colombia/logistica", key: "logistica" },
    { to: "/colombia/briefing", key: "briefing" },
  ];
  return (
    <section className="mt-10 border-t border-[var(--hairline)] pt-5">
      <div className="kicker">{t("colombia.fondo.siblings.kicker")}</div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {links.map((l) => (
          <CrossStreamLink
            key={l.to}
            to={l.to}
            className="block rounded-[2px] border border-[var(--hairline)] bg-[var(--paper)] px-3 py-2.5 transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--paper-2)]"
          >
            <div className="text-[13px] text-[var(--ink)]">
              {t(`colombia.fondo.siblings.${l.key}`)}
            </div>
            <div className="kicker mt-0.5 truncate">{l.to}</div>
          </CrossStreamLink>
        ))}
      </div>
    </section>
  );
}
