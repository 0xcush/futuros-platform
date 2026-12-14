import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";
import {
  useAffectedZones,
  useMissingPersons,
  useShelters,
} from "@/components/colombia/shared/useColombiaData";
import { FilterPill, useRegisterColombiaCitations } from "@/components/colombia/personas/atoms";
import {
  CaseSearch,
  FinderStats,
  PersonsDemoBanner,
} from "@/components/colombia/personas/PersonFinder";
import { ReportWizard } from "@/components/colombia/personas/ReportWizard";
import { CrossMatchBoard } from "@/components/colombia/personas/CrossMatchBoard";

/**
 * /colombia/desaparecidos — the Person Finder.
 *
 * 496 people were still missing when the President spoke on 2026-08-12, and he
 * named finding them the government's first priority. Today a family searches
 * for them by physically visiting hospitals, shelters and morgues one at a
 * time, because the three institutions that hold the answer keep three separate
 * lists. Google Person Finder solved exactly this in Haiti in 2010 by making
 * the lists one searchable surface; this page is that pattern, built on the
 * platform's provenance rules.
 *
 * The 496 is real and cited. Every individual case on this page is synthetic
 * and labeled — the demo shows the machine working without publishing a single
 * real person's situation.
 */

type Tab = "buscar" | "reportar" | "cruces";

export function ColombiaDesaparecidosPage() {
  const t = useT();
  const [tab, setTab] = useState<Tab>("buscar");

  const casesQ = useMissingPersons();
  const sheltersQ = useShelters();
  const zonesQ = useAffectedZones();
  // Registers the Colombia sources so the <Traced/> markers below resolve to the
  // real record (title, publisher, link) rather than a reconstructed one.
  useRegisterColombiaCitations();

  const loading = casesQ.isLoading || sheltersQ.isLoading || zonesQ.isLoading;
  const failed = casesQ.isError || sheltersQ.isError || zonesQ.isError;
  const cases = casesQ.data?.cases ?? [];
  const shelters = sheltersQ.data?.shelters ?? [];
  const zones = zonesQ.data?.zones ?? [];

  return (
    <PageShell crumb={t("colombia.d.des.crumb")} width="wide">
      <header className="mb-4">
        <h1 className="text-xl text-[var(--ink)] tracking-[-0.02em]">{t("colombia.d.des.title")}</h1>
        <p className="text-sm text-[var(--ink-2)] mt-2 max-w-[72ch] leading-relaxed">
          {t("colombia.d.des.lede")}
        </p>
        <nav className="flex flex-wrap items-center gap-2 mt-3">
          <Link
            to="/colombia"
            className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
          >
            ← {t("colombia.d.nav.sala")}
          </Link>
          <span className="w-px h-3 bg-[var(--hairline)]" aria-hidden />
          <Link
            to="/colombia/albergues"
            className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
          >
            {t("colombia.d.nav.albergues")} →
          </Link>
        </nav>
      </header>

      <div className="mb-4">
        <PersonsDemoBanner />
      </div>

      {failed ? (
        <div className="border border-[var(--hairline)] rounded-[2px] px-4 py-8 text-center">
          <div className="kicker text-[var(--warn)]">{t("colombia.d.error_kicker")}</div>
          <p className="text-xs text-[var(--ink-3)] mt-1.5">{t("colombia.d.error")}</p>
        </div>
      ) : loading ? (
        <p className="kicker text-[var(--ink-3)]">{t("colombia.d.loading")}</p>
      ) : (
        <div className="grid gap-4">
          <FinderStats cases={cases} />

          <nav className="flex flex-wrap items-center gap-2 border-t border-[var(--hairline)] pt-3">
            {(["buscar", "reportar", "cruces"] as Tab[]).map((x) => (
              <FilterPill key={x} active={tab === x} onClick={() => setTab(x)}>
                {t(`colombia.d.des.tab.${x}`)}
              </FilterPill>
            ))}
          </nav>

          {tab === "buscar" && <CaseSearch cases={cases} />}
          {tab === "reportar" && <ReportWizard zones={zones} />}
          {tab === "cruces" && <CrossMatchBoard cases={cases} shelters={shelters} />}
        </div>
      )}
    </PageShell>
  );
}
