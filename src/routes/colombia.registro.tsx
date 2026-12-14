import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useLang, useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import {
  latestReport,
  useAffectedZones,
  useHouseholds,
  useSituationReports,
} from "@/components/colombia/shared/useColombiaData";
import type { DamnificadoHousehold, EligibilityStatus, ReliefProgramId } from "@/types/colombia";
import { COLOMBIA_DEPT_NAMES } from "@/types/colombia";
import { computeCoverage, municipalitiesOf } from "@/components/colombia/registro/coverage";
import { DedupPanel } from "@/components/colombia/registro/DedupPanel";
import { HouseholdDetail } from "@/components/colombia/registro/HouseholdDetail";
import { RegisterWizard } from "@/components/colombia/registro/RegisterWizard";
import { RegistrySummary } from "@/components/colombia/registro/RegistrySummary";
import { PROGRAM_ORDER, RegistryTable } from "@/components/colombia/registro/RegistryTable";
import { Pill, SectionHeader } from "@/components/colombia/registro/ui";

/**
 * /colombia/registro — el Registro Único de Damnificados.
 *
 * Every relief measure announced on 2026-08-12 depends on one artifact the state
 * does not have: a clean, deduplicated list of who was affected and what they
 * lost. Mocoa 2017 and Providencia 2020 both stalled here. This console is the
 * demonstration of that artifact — capture, coverage against the official
 * denominator, deduplication with a recorded decision, and per-program
 * eligibility that can be interrogated household by household.
 *
 * Every person-level record on this page is synthetic. The only real numbers are
 * the UNGRD counters, and those wear a citation.
 */
export function ColombiaRegistroPage() {
  const t = useT();
  const { lang } = useLang();

  const households = useHouseholds();
  const zones = useAffectedZones();
  const reports = useSituationReports();

  const [query, setQuery] = useState("");
  const [dept, setDept] = useState<string>("");
  const [municipality, setMunicipality] = useState<string>("");
  const [dwelling, setDwelling] = useState<string>("");
  const [program, setProgram] = useState<ReliefProgramId | "">("");
  const [programStatus, setProgramStatus] = useState<EligibilityStatus | "">("");
  const [selected, setSelected] = useState<DamnificadoHousehold | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  const all = households.data?.households ?? [];
  const latest = latestReport(reports.data?.reports);
  const coverage = useMemo(
    () => computeCoverage(all, zones.data?.zones, latest),
    [all, zones.data, latest],
  );
  const municipalities = useMemo(() => municipalitiesOf(all, lang), [all, lang]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((h) => {
      if (dept && h.dept_code !== dept) return false;
      if (municipality && h.municipality !== municipality) return false;
      if (dwelling && h.dwelling_status !== dwelling) return false;
      if (program && programStatus && h.eligibility[program] !== programStatus) return false;
      if (program && !programStatus && h.eligibility[program] === "no_elegible") return false;
      if (!q) return true;
      return (
        h.household_id.toLowerCase().includes(q) ||
        h.municipality.toLowerCase().includes(q) ||
        (h.head_alias ?? "").toLowerCase().includes(q) ||
        (h.shelter_id ?? "").toLowerCase().includes(q) ||
        h.needs.some((n) => n.includes(q))
      );
    });
  }, [all, query, dept, municipality, dwelling, program, programStatus]);

  const loading = households.isLoading || zones.isLoading || reports.isLoading;
  const failed = households.isError;

  return (
    <PageShell crumb={t("colombia.c.registro.crumb")} width="wide">
      <header className="mb-6">
        <div className="kicker">{t("colombia.c.registro.kicker")}</div>
        <h1 className="text-3xl sm:text-4xl font-medium tracking-tight mt-1">
          {t("colombia.c.registro.title")}
        </h1>
        <p className="text-sm text-[var(--ink-2)] mt-2 max-w-[68ch] leading-relaxed">
          {t("colombia.c.registro.lede")}
        </p>
        <div className="flex flex-wrap items-center gap-3 mt-3">
          <Link
            to="/colombia/alivios"
            className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--accent)] hover:text-[var(--accent-2)] transition-colors"
          >
            {t("colombia.c.registro.to_alivios")} →
          </Link>
          <span className="w-px h-3 bg-[var(--hairline)]" />
          <button
            type="button"
            onClick={() => setWizardOpen((v) => !v)}
            className="border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--accent-2)] transition-colors"
          >
            {t(wizardOpen ? "colombia.c.registro.close_wizard" : "colombia.c.registro.open_wizard")}
          </button>
        </div>
      </header>

      <DemoBanner className="mb-6" detail={t("colombia.c.registro.demo_detail")} />

      {failed && (
        <div className="border border-[var(--bad)]/40 rounded-[2px] px-4 py-3 mb-6">
          <div className="kicker text-[var(--bad)]">{t("colombia.c.error.kicker")}</div>
          <p className="text-xs text-[var(--ink-2)] mt-1">{t("colombia.c.error.body")}</p>
        </div>
      )}

      {loading ? (
        <div className="kicker text-[var(--ink-3)]">{t("colombia.c.loading")}</div>
      ) : (
        <>
          <RegistrySummary coverage={coverage} zones={zones.data?.zones} />

          {wizardOpen && (
            <div className="mb-8 max-w-[520px]">
              <RegisterWizard municipalities={municipalities} onClose={() => setWizardOpen(false)} />
            </div>
          )}

          <section className="mb-8">
            <SectionHeader
              kicker={t("colombia.c.registry.kicker")}
              title={t("colombia.c.registry.title")}
              note={t("colombia.c.registry.note")}
            />

            {/* Filters */}
            <div className="grid gap-2 mb-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("colombia.c.filter.search_ph")}
                  className="border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-[11px] font-mono text-[var(--ink)] w-[220px]"
                />
                <span className="w-px h-4 bg-[var(--hairline)]" />
                <Pill active={dept === ""} onClick={() => setDept("")}>
                  {t("colombia.c.filter.all_depts")}
                </Pill>
                {(Object.keys(COLOMBIA_DEPT_NAMES) as Array<keyof typeof COLOMBIA_DEPT_NAMES>).map(
                  (code) => (
                    <Pill key={code} active={dept === code} onClick={() => setDept(dept === code ? "" : code)}>
                      {COLOMBIA_DEPT_NAMES[code]}
                    </Pill>
                  ),
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Pill active={dwelling === ""} onClick={() => setDwelling("")}>
                  {t("colombia.c.filter.all_dwellings")}
                </Pill>
                {["destruida", "danada", "habitable"].map((d) => (
                  <Pill key={d} active={dwelling === d} onClick={() => setDwelling(dwelling === d ? "" : d)}>
                    {t(`colombia.c.dwelling.${d}`)}
                  </Pill>
                ))}
                <span className="w-px h-4 bg-[var(--hairline)]" />
                <select
                  value={municipality}
                  onChange={(e) => setMunicipality(e.target.value)}
                  className="border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-[11px] font-mono text-[var(--ink-2)]"
                >
                  <option value="">{t("colombia.c.filter.all_municipalities")}</option>
                  {municipalities.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  value={program}
                  onChange={(e) => setProgram(e.target.value as ReliefProgramId | "")}
                  className="border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-[11px] font-mono text-[var(--ink-2)]"
                >
                  <option value="">{t("colombia.c.filter.all_programs")}</option>
                  {PROGRAM_ORDER.map((p) => (
                    <option key={p} value={p}>
                      {t(`colombia.c.program.${p}.name`)}
                    </option>
                  ))}
                </select>
                <select
                  value={programStatus}
                  disabled={!program}
                  onChange={(e) => setProgramStatus(e.target.value as EligibilityStatus | "")}
                  className="border border-[var(--hairline)] rounded-[2px] bg-[var(--bg)] px-2 py-1 text-[11px] font-mono text-[var(--ink-2)] disabled:opacity-40"
                >
                  <option value="">{t("colombia.c.filter.any_status")}</option>
                  {(["elegible", "en_revision", "aprobado", "pagado", "no_elegible"] as const).map((s) => (
                    <option key={s} value={s}>
                      {t(`colombia.c.eligibility.${s}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-3 items-start">
              <RegistryTable
                households={filtered}
                selectedId={selected?.household_id}
                onSelect={(h) => setSelected(h)}
              />
              <div className="lg:sticky lg:top-4">
                {selected ? (
                  <HouseholdDetail household={selected} onClose={() => setSelected(null)} />
                ) : (
                  <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-8 text-center">
                    <div className="kicker">{t("colombia.c.detail.none.kicker")}</div>
                    <p className="text-xs text-[var(--ink-2)] mt-1">{t("colombia.c.detail.none.body")}</p>
                  </div>
                )}
              </div>
            </div>
          </section>

          <DedupPanel households={all} />
        </>
      )}
    </PageShell>
  );
}
