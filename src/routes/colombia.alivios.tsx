import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, useT } from "@/i18n/I18nProvider";
import { Traced } from "@/components/Traced";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import { CountUp, RevealGroup } from "@/components/colombia/shared/motion";
import {
  latestReport,
  useHouseholds,
  useRegisterColombiaCitations,
  useReliefPrograms,
  useSituationReports,
} from "@/components/colombia/shared/useColombiaData";
import { ProgramCard } from "@/components/colombia/registro/ProgramCard";
import { StatusChecker } from "@/components/colombia/registro/StatusChecker";
import { tallyPrograms } from "@/components/colombia/registro/rules";
import { UNGRD_CITE } from "@/components/colombia/registro/RegistrySummary";
import { SectionHeader, Stat, fmtInt } from "@/components/colombia/registro/ui";

/**
 * /colombia/alivios — the relief-programs board.
 *
 * Five measures were announced on 2026-08-12 and none of them has a decree yet.
 * That is the state of play this page has to show honestly: the announcement is
 * real and cited, the pipeline behind it is empty, and the only thing that can
 * be computed today is who WOULD qualify under a transparent rule set applied to
 * the registry. Eligibility here is explainable per household by construction —
 * that is the whole argument against a subsidy queue negotiated in offices.
 */
export function ColombiaAliviosPage() {
  const t = useT();
  const { lang } = useLang();
  useRegisterColombiaCitations();

  const programs = useReliefPrograms();
  const households = useHouseholds();
  const reports = useSituationReports();

  const all = households.data?.households ?? [];
  const latest = latestReport(reports.data?.reports);
  const tallies = useMemo(() => tallyPrograms(all), [all]);
  const tallyById = useMemo(
    () => Object.fromEntries(tallies.map((x) => [x.program, x])),
    [tallies],
  );

  const list = programs.data?.programs ?? [];
  const decreed = list.filter((p) => p.status !== "anunciado").length;
  const loading = programs.isLoading || households.isLoading || reports.isLoading;

  return (
    <PageShell crumb={t("colombia.c.alivios.crumb")} width="wide">
      <header className="mb-6">
        <div className="kicker">{t("colombia.c.alivios.kicker")}</div>
        <h1 className="text-3xl sm:text-4xl font-medium tracking-tight mt-1">
          {t("colombia.c.alivios.title")}
        </h1>
        <p className="text-sm text-[var(--ink-2)] mt-2 max-w-[68ch] leading-relaxed">
          {t("colombia.c.alivios.lede")}
        </p>
        <div className="flex flex-wrap items-center gap-3 mt-3">
          <Link
            to="/colombia/registro"
            className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
          >
            ← {t("colombia.c.alivios.to_registro")}
          </Link>
        </div>
      </header>

      {loading ? (
        <div className="kicker text-[var(--ink-3)]">{t("colombia.c.loading")}</div>
      ) : (
        <>
          <RevealGroup className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
            <Stat
              label={t("colombia.c.alivios.stat.announced")}
              value={
                <CountUp value={list.length}>
                  {fmtInt(list.length, lang) /* @traced-sim — row count over the fixture relief-program registry (demo data) */}
                </CountUp>
              }
              sub={t("colombia.c.alivios.stat.announced_sub")}
              size="lg"
            />
            <Stat
              label={t("colombia.c.alivios.stat.decreed")}
              value={
                <CountUp value={decreed}>
                  {fmtInt(decreed, lang) /* @traced-sim — row count over the fixture relief-program registry (demo data) */}
                </CountUp>
              }
              sub={t("colombia.c.alivios.stat.decreed_sub")}
            />
            <Stat
              label={t("colombia.c.alivios.stat.families")}
              value={
                latest ? (
                  <CountUp value={latest.figures.families_affected}>
                    <Traced
                      value={latest.figures.families_affected}
                      display={fmtInt(latest.figures.families_affected, lang)}
                      cite={UNGRD_CITE}
                    />
                  </CountUp>
                ) : (
                  "—"
                )
              }
              sub={t("colombia.c.alivios.stat.families_sub")}
            />
            <Stat
              label={t("colombia.c.alivios.stat.registry")}
              value={
                <CountUp value={all.length}>
                  {fmtInt(all.length, lang) /* @traced-sim — row count over the fixture relief-program registry (demo data) */}
                </CountUp>
              }
              sub={t("colombia.c.alivios.stat.registry_sub")}
            />
          </RevealGroup>

          <section className="mb-8">
            <SectionHeader
              kicker={t("colombia.c.board.kicker")}
              title={t("colombia.c.board.title")}
              note={t("colombia.c.board.note")}
            />
            <RevealGroup className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {list.map((p) => (
                <ProgramCard
                  key={p.id}
                  program={p}
                  tally={tallyById[p.id]}
                  registrySize={all.length}
                />
              ))}
            </RevealGroup>
            <p className="text-[11px] text-[var(--ink-3)] mt-3 leading-relaxed max-w-[80ch]">
              {t("colombia.c.board.rules_disclaimer")}
            </p>
          </section>

          <DemoBanner className="mb-8" detail={t("colombia.c.alivios.demo_detail")} />

          <StatusChecker households={all} />
        </>
      )}
    </PageShell>
  );
}
