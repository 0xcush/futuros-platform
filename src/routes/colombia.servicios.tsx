import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { PageShell } from "@/components/PageShell";
import { useT } from "@/i18n/I18nProvider";
import { RevealGroup } from "@/components/colombia/shared/motion";
import { HonestyMeter } from "@/components/colombia/servicios/HonestyMeter";
import { SectorCard } from "@/components/colombia/servicios/SectorCard";
import {
  honestyMeter,
  summarizeAll,
  SERVICE_SECTORS,
} from "@/components/colombia/servicios/services";
import {
  useRegisterRealCitations,
  useServicesStatus,
} from "@/components/colombia/servicios/useServicesStatus";

/**
 * /colombia/servicios — the infrastructure restoration board.
 *
 * Restoration status is scattered across Aerocivil bulletins, a presidential
 * address, UNGRD counts and press; no consolidated board exists anywhere.
 * This page is that consolidation, from the real data: every figure is
 * cited to its bulletin, and every asset whose status has no citable source
 * says `sin_datos` instead of guessing. The strip at the top — how much of
 * the board carries a source versus not — is the pitch, not an apology.
 */
export function ColombiaServiciosPage() {
  const t = useT();
  useRegisterRealCitations();
  const q = useServicesStatus();

  const entries = q.data?.services;
  const summaries = useMemo(() => (entries ? summarizeAll(entries) : null), [entries]);
  const meter = useMemo(() => (entries ? honestyMeter(entries) : null), [entries]);

  return (
    <PageShell crumb={t("colombia-n.crumb")} width="wide">
      <header>
        <div className="kicker text-[var(--ink-3)]">{t("colombia-n.kicker")}</div>
        <h1 className="text-xl font-medium tracking-[-0.02em] text-[var(--ink)] mt-1">
          {t("colombia-n.title")}
        </h1>
        <p className="text-sm text-[var(--ink-2)] mt-2 max-w-[78ch] leading-relaxed">
          {t("colombia-n.lead")}
        </p>
      </header>

      {q.isPending && (
        <div className="mt-6 kicker text-[var(--ink-3)]">{t("colombia-n.loading")}</div>
      )}
      {q.isError && (
        <div className="mt-6 kicker text-[var(--bad)]">{t("colombia-n.failed")}</div>
      )}

      {entries && summaries && meter && (
        <>
          <div className="mt-5">
            <HonestyMeter meter={meter} sectors={summaries} />
          </div>

          <RevealGroup className="mt-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {SERVICE_SECTORS.map((sector) => (
              <SectorCard
                key={sector}
                summary={summaries.find((s) => s.sector === sector)!}
                entries={entries.filter((e) => e.sector === sector)}
              />
            ))}
          </RevealGroup>

          <section className="mt-6 border-t border-[var(--hairline)] pt-4">
            <div className="kicker">{t("colombia-n.method.kicker")}</div>
            <p className="text-xs text-[var(--ink-2)] mt-2 max-w-[92ch] leading-relaxed">
              {t("colombia-n.method.p1")}
            </p>
            <p className="text-xs text-[var(--ink-2)] mt-2 max-w-[92ch] leading-relaxed">
              {t("colombia-n.method.p2")}
            </p>
            {q.data && (
              <p className="font-mono text-[10px] text-[var(--ink-3)] mt-3">
                {t("colombia-n.method.retrieved")} {q.data.ingest.retrieved_at.slice(0, 16).replace("T", " ")} UTC
                {" · "}
                {q.data.ingest.status}
              </p>
            )}
          </section>

          <section className="mt-6">
            <div className="kicker">{t("colombia-n.related.kicker")}</div>
            <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-3 max-w-[640px]">
              <RelatedCard to="/colombia" label={t("colombia-n.related.sala")} sub={t("colombia-n.related.salaSub")} />
              <RelatedCard to="/colombia/briefing" label={t("colombia-n.related.briefing")} sub={t("colombia-n.related.briefingSub")} />
            </div>
          </section>
        </>
      )}
    </PageShell>
  );
}

/** Sibling link card — the atlas list-row primitive, kept identical on purpose. */
function RelatedCard({ to, label, sub }: { to: string; label: string; sub: string }) {
  return (
    <Link
      to={to}
      className="block text-left border border-[var(--hairline)] hover:border-[var(--accent)] hover:bg-[var(--paper-2)] transition-colors px-2.5 py-2 rounded-[2px] group"
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-[13px] text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors truncate">
          {label}
        </span>
        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">→</span>
      </div>
      <div className="kicker mt-0.5 text-[var(--ink-3)] truncate">{sub}</div>
    </Link>
  );
}
