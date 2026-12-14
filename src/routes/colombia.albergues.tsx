import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";
import { DemoBanner } from "@/components/colombia/shared/DemoBanner";
import {
  useAffectedZones,
  useHouseholds,
  useShelters,
} from "@/components/colombia/shared/useColombiaData";
import { useRegisterColombiaCitations } from "@/components/colombia/personas/atoms";
import { ShelterNetwork } from "@/components/colombia/albergues/ShelterNetwork";
import { CapacityPlanner } from "@/components/colombia/albergues/CapacityPlanner";

/**
 * /colombia/albergues — the shelter network.
 *
 * Two questions, in the order a coordinator asks them at 6am: how full is the
 * network we have, and where does the next shelter go. The first is a table
 * with an occupancy bar; the second is a subtraction printed on the page, which
 * is the only form a recommendation about public money is allowed to take here.
 *
 * The municipalities, their damage counters at national level, and the services
 * the response committed to (free medical, psychosocial and funeral support,
 * announced from the podium on 2026-08-12) are real. Every individual shelter,
 * its capacity and its occupancy are demo data.
 */

export function ColombiaAlberguesPage() {
  const t = useT();

  const sheltersQ = useShelters();
  const zonesQ = useAffectedZones();
  const householdsQ = useHouseholds();
  // Registers the Colombia sources so the <Traced/> marker in the capacity
  // planner resolves to the real UNGRD record.
  useRegisterColombiaCitations();

  const loading = sheltersQ.isLoading || zonesQ.isLoading || householdsQ.isLoading;
  const failed = sheltersQ.isError || zonesQ.isError || householdsQ.isError;
  const shelters = sheltersQ.data?.shelters ?? [];
  const zones = zonesQ.data?.zones ?? [];
  const households = householdsQ.data?.households ?? [];

  return (
    <PageShell crumb={t("colombia.d.alb.crumb")} width="wide">
      <header className="mb-4">
        <h1 className="text-xl text-[var(--ink)] tracking-[-0.02em]">{t("colombia.d.alb.title")}</h1>
        <p className="text-sm text-[var(--ink-2)] mt-2 max-w-[72ch] leading-relaxed">
          {t("colombia.d.alb.lede")}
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
            to="/colombia/desaparecidos"
            className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-3)] hover:text-[var(--accent)] transition-colors"
          >
            {t("colombia.d.nav.desaparecidos")} →
          </Link>
        </nav>
      </header>

      <div className="mb-4">
        <DemoBanner detail={t("colombia.d.demo.shelters")} />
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
          <ShelterNetwork shelters={shelters} zones={zones} households={households} />
          <CapacityPlanner zones={zones} shelters={shelters} />
        </div>
      )}
    </PageShell>
  );
}
